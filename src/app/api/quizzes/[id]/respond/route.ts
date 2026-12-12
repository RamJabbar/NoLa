import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getStudentSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { gradeChallengeSubmission } from '@/lib/logic/scoring';
import { generateId, sanitizeText } from '@/lib/security';
import {
  computeQuizStats,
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
