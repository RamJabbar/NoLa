import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBothSessions, getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, readFirebaseRecord, transactFirebase } from '@/lib/db/firebase-store';
import {
  cascadeDeleteQuiz,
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
import { generateId, sanitizeText } from '@/lib/security';
import {
  computeQuizStats,
  computeQuizStatsAsync,
  computeQuizStatsFromResponses,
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

  if (isFirebaseDataStore()) {
    try {
      const rawRow = await readFirebaseRecord<Record<string, unknown>>('quizzes', [id]);
      if (!rawRow) return jsonError('Kuis tidak ditemukan.', 404);
      const row = normalizeQuiz(rawRow);

      const isOwner = Boolean(teacher && teacher.id === row.teacher_id);
      const isClassStudent = Boolean(student && student.classId === row.class_id);
      if (!isOwner && !isClassStudent) {
        return jsonError('Anda tidak memiliki akses ke kuis ini.', 403);
      }

      const quiz = mapQuizRow(row as QuizDbRow);
      const allQuizResponses = (await listFirebaseTable<Record<string, unknown>>('quiz_responses'))
        .map(normalizeQuizResponse)
        .filter((r) => r.quiz_id === quiz.id);
      const stats = computeQuizStatsFromResponses(quiz.id, quiz.questions, allQuizResponses);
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

      const myRows = allQuizResponses.filter((r) => r.student_id === student!.id);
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
          stats:
            quiz.status === 'closed'
              ? stats
              : {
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

  if (isFirebaseDataStore()) {
    const parsed = await parseJsonBody(request, patchQuizSchema);
    if (!parsed.ok) return parsed.response;

    try {
      const now = new Date().toISOString();
      const txRes = await transactFirebase((snap) => {
        const rawRow = snapGet<Record<string, unknown>>(snap, 'quizzes', [id]);
        if (!rawRow) {
          throw new FirebaseDomainError(404, 'QUIZ_NOT_FOUND', 'Kuis tidak ditemukan.');
        }
        const row = normalizeQuiz(rawRow);
        if (row.teacher_id !== teacher.id) {
          throw new FirebaseDomainError(
            403,
            'FORBIDDEN',
            'Anda tidak memiliki izin mengubah kuis ini.'
          );
        }

        const currentQuiz = mapQuizRow(row as QuizDbRow);
        const nextStatus = parsed.data.status ?? currentQuiz.status;

        const isEditingContent =
          parsed.data.title !== undefined || parsed.data.questions !== undefined;
        if (isEditingContent && currentQuiz.status !== 'draft' && nextStatus !== 'draft') {
          throw new FirebaseDomainError(
            409,
            'NOT_DRAFT',
            'Judul dan soal kuis hanya dapat diedit saat berstatus draft.'
          );
        }

        const nextTitle =
          parsed.data.title !== undefined
            ? sanitizeText(parsed.data.title, 150)
            : currentQuiz.title;
        if (parsed.data.title !== undefined && nextTitle.length < 2) {
          throw new FirebaseDomainError(
            400,
            'INVALID_TITLE',
            'Judul kuis minimal 2 karakter setelah sanitasi.'
          );
        }
        const nextLanguage = parsed.data.language ?? currentQuiz.language;

        const nextQuestions: QuizQuestion[] =
          parsed.data.questions !== undefined
            ? parsed.data.questions.map((q, idx) => {
                const cleanOptions = q.options
                  ?.map((opt) => sanitizeText(opt, 200))
                  .filter((opt) => opt.length > 0);
                const cleanExplanation = q.explanation ? sanitizeText(q.explanation, 600) : '';
                const cleanTargetSentence = q.targetSentence
                  ? sanitizeText(q.targetSentence, 400)
                  : '';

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
              throw new FirebaseDomainError(
                400,
                'INVALID_QUESTION',
                'Setiap soal harus memiliki pertanyaan (min 2 karakter) dan jawaban benar yang valid.'
              );
            }
            if (q.type === 'mcq' && (!q.options || q.options.length < 2)) {
              throw new FirebaseDomainError(
                400,
                'INVALID_OPTIONS',
                'Soal pilihan ganda membutuhkan minimal 2 opsi jawaban yang valid.'
              );
            }
          }
        }

        let targetSessionId =
          parsed.data.sessionId !== undefined ? parsed.data.sessionId : currentQuiz.sessionId;
        if (!targetSessionId && nextStatus === 'live') {
          const activeSess = snapRows<Record<string, unknown>>(snap, 'sessions')
            .map(normalizeSession)
            .filter((s) => s.class_id === row.class_id && s.is_active === 1)
            .sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
          targetSessionId = activeSess?.id ?? null;
        }

        const nextIsActiveDb = quizStatusToDb(nextStatus);
        let nextActiveQuizState: ActiveQuizState | null = null;
        let targetSess: ReturnType<typeof normalizeSession> | null = null;

        if (targetSessionId) {
          const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [targetSessionId]);
          const sess = rawSess ? normalizeSession(rawSess) : null;
          if (!sess || sess.class_id !== row.class_id) {
            throw new FirebaseDomainError(
              404,
              'SESSION_NOT_FOUND',
              'Sesi kelas tujuan tidak ditemukan.'
            );
          }
          targetSess = sess;
          const existingActive = safeJsonParse<ActiveQuizState | null>(
            sess.active_quiz_json,
            null
          );

          if (nextStatus === 'live') {
            const idx = Math.min(
              Math.max(
                0,
                parsed.data.currentQuestionIndex ?? existingActive?.currentQuestionIndex ?? 0
              ),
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

        if (nextStatus === 'live' && targetSessionId) {
          const otherLive = snapRows<Record<string, unknown>>(snap, 'quizzes')
            .map(normalizeQuiz)
            .filter(
              (q) => q.session_id === targetSessionId && q.id !== row.id && q.is_active === 1
            );
          for (const q of otherLive) {
            snapPut(snap, 'quizzes', [q.id], { ...q, is_active: 2, updated_at: now });
          }
        }

        const updatedRow = normalizeQuiz({
          ...row,
          title: nextTitle,
          language: nextLanguage,
          questions_json: JSON.stringify(nextQuestions),
          session_id: targetSessionId,
          is_active: nextIsActiveDb,
          updated_at: now,
        });
        snapPut(snap, 'quizzes', [row.id], updatedRow as unknown as Record<string, unknown>);

        if (targetSess) {
          snapPut(snap, 'sessions', [targetSess.id], {
            ...targetSess,
            active_quiz_json: nextActiveQuizState ? JSON.stringify(nextActiveQuizState) : null,
            updated_at: now,
          });
        }

        const updatedQuiz = mapQuizRow(updatedRow as QuizDbRow);
        const quizResponses = snapRows<Record<string, unknown>>(snap, 'quiz_responses')
          .map(normalizeQuizResponse)
          .filter((r) => r.quiz_id === updatedQuiz.id);
        const stats = computeQuizStatsFromResponses(
          updatedQuiz.id,
          updatedQuiz.questions,
          quizResponses
        );

        return {
          updatedQuiz,
          stats,
          targetSessionId,
          nextActiveQuizState,
        };
      });

      if (txRes.targetSessionId) {
        const broadcastQuiz: ActiveQuizState | null =
          txRes.nextActiveQuizState && txRes.nextActiveQuizState.isOpen
            ? {
                ...txRes.nextActiveQuizState,
                questions: stripQuizAnswers(
                  txRes.nextActiveQuizState.questions
                ) as QuizQuestion[],
              }
            : txRes.nextActiveQuizState;

        emitToSession(txRes.targetSessionId, 'quiz_state', {
          sessionId: txRes.targetSessionId,
          quiz: broadcastQuiz,
          stats: txRes.stats,
        });
      }

      return NextResponse.json(
        {
          quiz: txRes.updatedQuiz,
          status: txRes.updatedQuiz.status,
          stats: txRes.stats,
        },
        { status: 200 }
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

  if (isFirebaseDataStore()) {
    try {
      const now = new Date().toISOString();
      const deleted = await transactFirebase((snap) => {
        const rawRow = snapGet<Record<string, unknown>>(snap, 'quizzes', [id]);
        if (!rawRow) {
          throw new FirebaseDomainError(404, 'QUIZ_NOT_FOUND', 'Kuis tidak ditemukan.');
        }
        const row = normalizeQuiz(rawRow);
        if (row.teacher_id !== teacher.id) {
          throw new FirebaseDomainError(
            403,
            'FORBIDDEN',
            'Anda tidak memiliki izin menghapus kuis ini.'
          );
        }

        cascadeDeleteQuiz(snap, row.id);

        if (row.session_id && row.is_active === 1) {
          const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [row.session_id]);
          if (rawSess) {
            const sess = normalizeSession(rawSess);
            snapPut(snap, 'sessions', [sess.id], {
              ...sess,
              active_quiz_json: null,
              updated_at: now,
            });
          }
          return { sessionIdToClear: row.session_id };
        }
        return { sessionIdToClear: null };
      });

      if (deleted.sessionIdToClear) {
        emitToSession(deleted.sessionIdToClear, 'quiz_state', {
          sessionId: deleted.sessionIdToClear,
          quiz: null,
          stats: null,
        });
      }

      return NextResponse.json({ ok: true }, { status: 200 });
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
