import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getStudentSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { readFirebaseRecord, transactFirebase } from '@/lib/db/firebase-store';
import {
  FirebaseDomainError,
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeQuiz,
  normalizeQuizResponse,
  normalizeSession,
  snapGet,
  snapPut,
  snapRows,
} from '@/lib/db/firebase-utils';
import { gradeChallengeSubmission } from '@/lib/logic/scoring';
import { generateId, sanitizeText } from '@/lib/security';
import {
  computeQuizStats,
  computeQuizStatsFromResponses,
  emitToSession,
  jsonError,
  mapQuizRow,
  parseJsonBody,
  type QuizDbRow,
  safeJsonParse,
  stripQuizAnswers,
} from '@/app/api/_lib/helpers';
import type { ActiveQuizState, QuizQuestion } from '@/types';

const respondSchema = z.object({
  questionId: z.string().trim().min(1, 'questionId wajib diisi'),
  answer: z.string().trim().min(1, 'Jawaban tidak boleh kosong').max(500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const student = await getStudentSession(request);
  if (!student) {
    return jsonError('Masuk sebagai siswa untuk menjawab kuis.', 401);
  }

  if (isFirebaseDataStore()) {
    try {
      const rawRow = await readFirebaseRecord<Record<string, unknown>>('quizzes', [id]);
      if (!rawRow) return jsonError('Kuis tidak ditemukan.', 404);
      const preRow = normalizeQuiz(rawRow);
      if (student.classId !== preRow.class_id) {
        return jsonError('Anda tidak terdaftar di kelas untuk kuis ini.', 403);
      }
      const preQuiz = mapQuizRow(preRow as QuizDbRow);
      if (preQuiz.status !== 'live') {
        return jsonError('Kuis ini sedang tidak dibuka untuk menjawab.', 400);
      }

      const parsed = await parseJsonBody(request, respondSchema);
      if (!parsed.ok) return parsed.response;

      const preQuestion = preQuiz.questions.find((q) => q.id === parsed.data.questionId);
      if (!preQuestion) {
        return jsonError('Pertanyaan tidak ditemukan dalam kuis ini.', 404);
      }

      const cleanAnswer = sanitizeText(parsed.data.answer, 500);
      if (!cleanAnswer) {
        return jsonError('Jawaban tidak boleh kosong setelah sanitasi.', 400);
      }

      const responseId = generateId('qresp');
      const answeredAt = new Date().toISOString();

      const txRes = await transactFirebase((snap) => {
        const latestRaw = snapGet<Record<string, unknown>>(snap, 'quizzes', [id]);
        if (!latestRaw) {
          throw new FirebaseDomainError(404, 'QUIZ_NOT_FOUND', 'Kuis tidak ditemukan.');
        }
        const row = normalizeQuiz(latestRaw);
        if (student.classId !== row.class_id) {
          throw new FirebaseDomainError(
            403,
            'FORBIDDEN',
            'Anda tidak terdaftar di kelas untuk kuis ini.'
          );
        }
        const quiz = mapQuizRow(row as QuizDbRow);
        if (quiz.status !== 'live') {
          throw new FirebaseDomainError(
            400,
            'QUIZ_NOT_LIVE',
            'Kuis ini sedang tidak dibuka untuk menjawab.'
          );
        }

        const question = quiz.questions.find((q) => q.id === parsed.data.questionId);
        if (!question) {
          throw new FirebaseDomainError(
            404,
            'QUESTION_NOT_FOUND',
            'Pertanyaan tidak ditemukan dalam kuis ini.'
          );
        }

        const allResponses = snapRows<Record<string, unknown>>(snap, 'quiz_responses').map(
          normalizeQuizResponse
        );
        const duplicate = allResponses.find(
          (r) =>
            r.quiz_id === quiz.id &&
            r.student_id === student.id &&
            r.question_id === question.id
        );
        if (duplicate) {
          throw new FirebaseDomainError(
            409,
            'DUPLICATE_RESPONSE',
            'Anda sudah menjawab pertanyaan ini sebelumnya.'
          );
        }

        const graded = gradeChallengeSubmission([question], { [question.id]: cleanAnswer });
        const isCorrect = graded.correctCount === 1;
        const score = isCorrect ? 100 : 0;

        const newResp = normalizeQuizResponse({
          id: responseId,
          quiz_id: quiz.id,
          session_id: quiz.sessionId,
          student_id: student.id,
          question_id: question.id,
          answer: cleanAnswer,
          is_correct: isCorrect ? 1 : 0,
          score,
          answered_at: answeredAt,
        });
        snapPut(snap, 'quiz_responses', [responseId], newResp as unknown as Record<string, unknown>);

        const quizResponses = [...allResponses.filter((r) => r.quiz_id === quiz.id), newResp];
        const stats = computeQuizStatsFromResponses(quiz.id, quiz.questions, quizResponses);

        let activeQuiz: ActiveQuizState | null = null;
        if (quiz.sessionId) {
          const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [quiz.sessionId]);
          const sess = rawSess ? normalizeSession(rawSess) : null;
          activeQuiz = safeJsonParse<ActiveQuizState | null>(sess?.active_quiz_json, null);
        }

        return { quiz, questionId: question.id, stats, activeQuiz };
      });

      if (txRes.quiz.sessionId) {
        const broadcastQuiz: ActiveQuizState | null =
          txRes.activeQuiz && txRes.activeQuiz.isOpen
            ? {
                ...txRes.activeQuiz,
                questions: stripQuizAnswers(txRes.activeQuiz.questions) as QuizQuestion[],
              }
            : txRes.activeQuiz;

        emitToSession(txRes.quiz.sessionId, 'quiz_state', {
          sessionId: txRes.quiz.sessionId,
          quiz: broadcastQuiz,
          stats: txRes.stats,
        });
      }

      return NextResponse.json(
        {
          response: {
            id: responseId,
            quizId: txRes.quiz.id,
            questionId: txRes.questionId,
            answer: cleanAnswer,
            answeredAt,
          },
          stats: {
            quizId: txRes.stats.quizId,
            totalParticipants: txRes.stats.totalParticipants,
            totalResponses: txRes.stats.totalResponses,
          },
        },
        { status: 201 }
      );
    } catch (err) {
      const fbErr = handleFirebaseRouteError(err);
      if (fbErr) return fbErr;
      throw err;
    }
  }

  const db = getDb();
  const row = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id) as
    | QuizDbRow
    | undefined;
  if (!row) {
    return jsonError('Kuis tidak ditemukan.', 404);
  }
  if (student.classId !== row.class_id) {
    return jsonError('Anda tidak terdaftar di kelas untuk kuis ini.', 403);
  }

  const quiz = mapQuizRow(row);
  if (quiz.status !== 'live') {
    return jsonError('Kuis ini sedang tidak dibuka untuk menjawab.', 400);
  }

  const parsed = await parseJsonBody(request, respondSchema);
  if (!parsed.ok) return parsed.response;

  const question = quiz.questions.find((q) => q.id === parsed.data.questionId);
  if (!question) {
    return jsonError('Pertanyaan tidak ditemukan dalam kuis ini.', 404);
  }

  const cleanAnswer = sanitizeText(parsed.data.answer, 500);
  if (!cleanAnswer) {
    return jsonError('Jawaban tidak boleh kosong setelah sanitasi.', 400);
  }
  const graded = gradeChallengeSubmission([question], { [question.id]: cleanAnswer });
  const isCorrect = graded.correctCount === 1;
  const score = isCorrect ? 100 : 0;
  const responseId = generateId('qresp');
  const answeredAt = new Date().toISOString();

  try {
    db.prepare(
      `INSERT INTO quiz_responses (
         id, quiz_id, session_id, student_id, question_id,
         answer, is_correct, score, answered_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      responseId,
      quiz.id,
      quiz.sessionId,
      student.id,
      question.id,
      cleanAnswer,
      isCorrect ? 1 : 0,
      score,
      answeredAt
    );
  } catch (err: unknown) {
    const sqliteErr = err as { code?: string; message?: string };
    if (
      sqliteErr?.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
      sqliteErr?.message?.includes('UNIQUE constraint failed')
    ) {
      return jsonError('Anda sudah menjawab pertanyaan ini sebelumnya.', 409);
    }
    throw err;
  }

  const stats = computeQuizStats(quiz.id, quiz.questions);

  if (quiz.sessionId) {
    const sessRow = db
      .prepare('SELECT active_quiz_json FROM sessions WHERE id = ?')
      .get(quiz.sessionId) as { active_quiz_json: string | null } | undefined;
    const activeQuiz = safeJsonParse<ActiveQuizState | null>(
      sessRow?.active_quiz_json,
      null
    );

    const broadcastQuiz: ActiveQuizState | null =
      activeQuiz && activeQuiz.isOpen
        ? {
            ...activeQuiz,
            questions: stripQuizAnswers(activeQuiz.questions) as QuizQuestion[],
          }
        : activeQuiz;

    emitToSession(quiz.sessionId, 'quiz_state', {
      sessionId: quiz.sessionId,
      quiz: broadcastQuiz,
      stats,
    });
  }

  return NextResponse.json(
    {
      response: {
        id: responseId,
        quizId: quiz.id,
        questionId: question.id,
        answer: cleanAnswer,
        answeredAt,
      },
      stats: {
        quizId: stats.quizId,
        totalParticipants: stats.totalParticipants,
        totalResponses: stats.totalResponses,
      },
    },
    { status: 201 }
  );
}
