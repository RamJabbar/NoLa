import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBothSessions, getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { generateId, sanitizeText } from '@/lib/security';
import {
  computeQuizStats,
  emitToSession,
  jsonError,
  mapQuizRow,
  parseJsonBody,
  type QuizDbRow,
  quizStatusToDb,
  safeJsonParse,
  stripQuizAnswers,
} from '@/app/api/_lib/helpers';
import type { ActiveQuizState, QuizQuestion } from '@/types';

const quizQuestionPatchSchema = z
  .object({
    id: z.string().trim().max(80).optional(),
    type: z.enum(['mcq', 'fill_blank', 'speaking']),
    prompt: z.string().trim().min(2).max(600),
    options: z.array(z.string().trim().min(1).max(200)).max(6).optional(),
    correctAnswer: z.string().trim().min(1).max(300),
    explanation: z.string().trim().max(600).optional(),
    language: z.enum(['id', 'en', 'de']).optional(),
    targetSentence: z.string().trim().max(400).optional(),
  })
  .superRefine((q, ctx) => {
    if (q.type === 'mcq' && (!q.options || q.options.length < 2)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Soal pilihan ganda membutuhkan minimal 2 opsi jawaban.',
        path: ['options'],
      });
    }
  });

const patchQuizSchema = z.object({
  title: z.string().trim().min(2).max(150).optional(),
  language: z.enum(['id', 'en', 'de']).optional(),
  questions: z.array(quizQuestionPatchSchema).min(1).max(30).optional(),
  status: z.enum(['draft', 'live', 'closed']).optional(),
  sessionId: z.string().trim().nullable().optional(),
  currentQuestionIndex: z.number().int().min(0).max(100).optional(),
  showResults: z.boolean().optional(),
  clearFromBoard: z.boolean().optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const { teacher, student } = await getBothSessions(request);

  if (!teacher && !student) {
    return jsonError('Autentikasi diperlukan.', 401);
  }

  const db = getDb();
  const row = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id) as
    | QuizDbRow
    | undefined;
  if (!row) {
    return jsonError('Kuis tidak ditemukan.', 404);
  }

  const isOwner = Boolean(teacher && teacher.id === row.teacher_id);
  const isClassStudent = Boolean(student && student.classId === row.class_id);

  if (!isOwner && !isClassStudent) {
    return jsonError('Anda tidak memiliki akses ke kuis ini.', 403);
  }

  const quiz = mapQuizRow(row);
  const stats = computeQuizStats(quiz.id, quiz.questions);

  const questionSummaries = stats.questions.map((qs) => ({
    ...qs,
    correctPercent:
      qs.totalResponses > 0
        ? Math.round((qs.correctCount / qs.totalResponses) * 100)
        : 0,
  }));

  if (isOwner) {
    return NextResponse.json(
      {
        quiz,
        status: quiz.status,
        stats,
        questionSummaries,
        answeredCount: stats.totalParticipants,
      },
      { status: 200 }
    );
  }

  if (quiz.status === 'draft') {
    return jsonError('Kuis ini masih berstatus draf dan belum dibuka oleh guru.', 403);
  }

  // Student view: hide correctAnswer while live; include student's own submitted question IDs
  const myRows = db
    .prepare(
      `SELECT question_id, answer, is_correct, score, answered_at
       FROM quiz_responses
       WHERE quiz_id = ? AND student_id = ?`
    )
    .all(quiz.id, student!.id) as Array<{
    question_id: string;
    answer: string;
    is_correct: number;
    score: number;
    answered_at: string;
  }>;

  const submittedQuestionIds = myRows.map((r) => r.question_id);
  const myResponses = myRows.map((r) => ({
    questionId: r.question_id,
    answer: r.answer,
    ...(quiz.status === 'closed'
      ? { isCorrect: r.is_correct === 1, score: r.score }
      : {}),
    answeredAt: r.answered_at,
  }));

  const safeQuiz =
    quiz.status === 'live'
      ? {
          ...quiz,
          questions: stripQuizAnswers(quiz.questions),
        }
      : quiz;

  return NextResponse.json(
    {
      quiz: safeQuiz,
      status: quiz.status,
      submittedQuestionIds,
      myResponses,
      stats: quiz.status === 'closed' ? stats : {
        quizId: stats.quizId,
        totalParticipants: stats.totalParticipants,
        totalResponses: stats.totalResponses,
        averageScore: 0,
        questions: [],
      },
      ...(quiz.status === 'closed' ? { questionSummaries } : {}),
    },
    { status: 200 }
  );
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk mengubah kuis.', 401);
  }

  const db = getDb();
  const row = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id) as
    | QuizDbRow
    | undefined;
  if (!row) {
    return jsonError('Kuis tidak ditemukan.', 404);
  }
  if (row.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin mengubah kuis ini.', 403);
  }

  const parsed = await parseJsonBody(request, patchQuizSchema);
  if (!parsed.ok) return parsed.response;

  const currentQuiz = mapQuizRow(row);
  const nextStatus = parsed.data.status ?? currentQuiz.status;

  // Only allow editing questions/title when draft (or transitioning back to draft)
  const isEditingContent =
    parsed.data.title !== undefined || parsed.data.questions !== undefined;
  if (isEditingContent && currentQuiz.status !== 'draft' && nextStatus !== 'draft') {
    return jsonError(
      'Judul dan soal kuis hanya dapat diedit saat berstatus draft.',
      409
    );
  }

  const nextTitle =
    parsed.data.title !== undefined
      ? sanitizeText(parsed.data.title, 150)
      : currentQuiz.title;
  if (parsed.data.title !== undefined && nextTitle.length < 2) {
    return jsonError('Judul kuis minimal 2 karakter setelah sanitasi.', 400);
  }
  const nextLanguage = parsed.data.language ?? currentQuiz.language;

  const nextQuestions: QuizQuestion[] =
    parsed.data.questions !== undefined
      ? parsed.data.questions.map((q, idx) => {
          const cleanOptions = q.options
            ?.map((opt) => sanitizeText(opt, 200))
            .filter((opt) => opt.length > 0);
          const cleanExplanation = q.explanation ? sanitizeText(q.explanation, 600) : '';
          const cleanTargetSentence = q.targetSentence ? sanitizeText(q.targetSentence, 400) : '';

          return {
            id: sanitizeText(q.id || `q-${idx + 1}-${generateId().slice(0, 8)}`, 80),
            type: q.type,
            prompt: sanitizeText(q.prompt, 600),
            ...(cleanOptions && cleanOptions.length > 0 ? { options: cleanOptions } : {}),
            correctAnswer: sanitizeText(q.correctAnswer, 300),
            ...(cleanExplanation ? { explanation: cleanExplanation } : {}),
            language: q.language ?? nextLanguage,
            ...(cleanTargetSentence ? { targetSentence: cleanTargetSentence } : {}),
          };
        })
      : currentQuiz.questions;

  if (parsed.data.questions !== undefined) {
    for (const q of nextQuestions) {
      if (q.prompt.length < 2 || q.correctAnswer.length < 1) {
        return jsonError(
          'Setiap soal harus memiliki pertanyaan (min 2 karakter) dan jawaban benar yang valid.',
          400
        );
      }
      if (q.type === 'mcq' && (!q.options || q.options.length < 2)) {
        return jsonError('Soal pilihan ganda membutuhkan minimal 2 opsi jawaban yang valid.', 400);
      }
    }
  }

  // Resolve target sessionId (explicitly provided, existing on quiz, or class's active session)
  let targetSessionId =
    parsed.data.sessionId !== undefined ? parsed.data.sessionId : currentQuiz.sessionId;

  if (!targetSessionId && nextStatus === 'live') {
    const activeSess = db
      .prepare(
        `SELECT id FROM sessions
         WHERE class_id = ? AND is_active = 1
         ORDER BY started_at DESC
         LIMIT 1`
      )
      .get(row.class_id) as { id: string } | undefined;
    targetSessionId = activeSess?.id ?? null;
  }

  const now = new Date().toISOString();
  const nextIsActiveDb = quizStatusToDb(nextStatus);

  let nextActiveQuizState: ActiveQuizState | null = null;
  if (targetSessionId) {
    const sessRow = db
      .prepare('SELECT active_quiz_json FROM sessions WHERE id = ? AND class_id = ?')
      .get(targetSessionId, row.class_id) as { active_quiz_json: string | null } | undefined;

    if (!sessRow) {
      return jsonError('Sesi kelas tujuan tidak ditemukan.', 404);
    }

    const existingActive = safeJsonParse<ActiveQuizState | null>(
      sessRow.active_quiz_json,
      null
    );

    if (nextStatus === 'live') {
      const idx = Math.min(
        Math.max(0, parsed.data.currentQuestionIndex ?? existingActive?.currentQuestionIndex ?? 0),
        Math.max(0, nextQuestions.length - 1)
      );
      nextActiveQuizState = {
        quizId: row.id,
        title: nextTitle,
        questions: nextQuestions,
        currentQuestionIndex: idx,
        isOpen: true,
        showResults: parsed.data.showResults ?? false,
        startedAt: existingActive?.quizId === row.id ? existingActive.startedAt : now,
      };
    } else if (nextStatus === 'closed' && !parsed.data.clearFromBoard) {
      nextActiveQuizState = {
        quizId: row.id,
        title: nextTitle,
        questions: nextQuestions,
        currentQuestionIndex:
          parsed.data.currentQuestionIndex ?? existingActive?.currentQuestionIndex ?? 0,
        isOpen: false,
        showResults: true,
        startedAt: existingActive?.quizId === row.id ? existingActive.startedAt : now,
      };
    } else {
      nextActiveQuizState = null;
    }
  }

  const updateTx = db.transaction(() => {
    // If transitioning to live, close any other live quiz in the same session
    if (nextStatus === 'live' && targetSessionId) {
      db.prepare(
        `UPDATE quizzes
         SET is_active = 2, updated_at = ?
         WHERE session_id = ? AND id != ? AND is_active = 1`
      ).run(now, targetSessionId, row.id);
    }

    db.prepare(
      `UPDATE quizzes
       SET title = ?, language = ?, questions_json = ?, session_id = ?,
           is_active = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      nextTitle,
      nextLanguage,
      JSON.stringify(nextQuestions),
      targetSessionId,
      nextIsActiveDb,
      now,
      row.id
    );

    if (targetSessionId) {
      db.prepare(
        'UPDATE sessions SET active_quiz_json = ?, updated_at = ? WHERE id = ?'
      ).run(
        nextActiveQuizState ? JSON.stringify(nextActiveQuizState) : null,
        now,
        targetSessionId
      );
    }
  });

  updateTx();

  const updatedRow = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(row.id) as QuizDbRow;
  const updatedQuiz = mapQuizRow(updatedRow);
  const stats = computeQuizStats(updatedQuiz.id, updatedQuiz.questions);

  if (targetSessionId) {
    // Strip correct answers in real-time broadcast while live so students cannot inspect them
    const broadcastQuiz: ActiveQuizState | null =
      nextActiveQuizState && nextActiveQuizState.isOpen
        ? {
            ...nextActiveQuizState,
            questions: stripQuizAnswers(nextActiveQuizState.questions) as QuizQuestion[],
          }
        : nextActiveQuizState;

    emitToSession(targetSessionId, 'quiz_state', {
      sessionId: targetSessionId,
      quiz: broadcastQuiz,
      stats,
    });
  }

  return NextResponse.json(
    {
      quiz: updatedQuiz,
      status: updatedQuiz.status,
      stats,
    },
    { status: 200 }
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk menghapus kuis.', 401);
  }

  const db = getDb();
  const row = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(id) as
    | QuizDbRow
    | undefined;
  if (!row) {
    return jsonError('Kuis tidak ditemukan.', 404);
  }
  if (row.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin menghapus kuis ini.', 403);
  }

  const now = new Date().toISOString();
  db.prepare('DELETE FROM quizzes WHERE id = ?').run(row.id);

  if (row.session_id && row.is_active === 1) {
    db.prepare(
      'UPDATE sessions SET active_quiz_json = NULL, updated_at = ? WHERE id = ?'
    ).run(now, row.session_id);
    emitToSession(row.session_id, 'quiz_state', {
      sessionId: row.session_id,
      quiz: null,
      stats: null,
    });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
