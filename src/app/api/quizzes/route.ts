import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBothSessions, getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, readFirebaseRecord, transactFirebase } from '@/lib/db/firebase-store';
import {
  FirebaseDomainError,
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeClass,
  normalizeQuiz,
  normalizeQuizResponse,
  normalizeSession,
  snapGet,
  snapPut,
} from '@/lib/db/firebase-utils';
import { generateId, sanitizeText } from '@/lib/security';
import {
  computeQuizStats,
  computeQuizStatsAsync,
  computeQuizStatsFromResponses,
  jsonError,
  mapQuizRow,
  parseJsonBody,
  type QuizDbRow,
  stripQuizAnswers,
} from '@/app/api/_lib/helpers';
import type { QuizQuestion } from '@/types';

const quizQuestionInputSchema = z
  .object({
    id: z.string().trim().max(80).optional(),
    type: z.enum(['mcq', 'fill_blank', 'speaking']),
    prompt: z.string().trim().min(2, 'Pertanyaan wajib diisi').max(600),
    options: z.array(z.string().trim().min(1).max(200)).max(6).optional(),
    correctAnswer: z.string().trim().min(1, 'Jawaban benar wajib diisi').max(300),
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

const createQuizSchema = z.object({
  classId: z.string().trim().min(1, 'classId wajib diisi'),
  sessionId: z.string().trim().nullable().optional(),
  title: z.string().trim().min(2, 'Judul kuis minimal 2 karakter').max(150),
  language: z.enum(['id', 'en', 'de']).optional().default('id'),
  questions: z
    .array(quizQuestionInputSchema)
    .min(1, 'Kuis membutuhkan minimal 1 soal')
    .max(30, 'Kuis maksimal 30 soal'),
});

export async function GET(request: Request): Promise<NextResponse> {
  const { teacher, student } = await getBothSessions(request);
  if (!teacher && !student) {
    return jsonError('Autentikasi diperlukan.', 401);
  }

  const url = new URL(request.url);
  const classId = url.searchParams.get('classId')?.trim();
  const sessionId = url.searchParams.get('sessionId')?.trim();

  if (isFirebaseDataStore()) {
    try {
      let rows: QuizDbRow[] = [];
      let isTeacherOwner = false;

      if (sessionId) {
        const rawSess = await readFirebaseRecord<Record<string, unknown>>('sessions', [sessionId]);
        if (!rawSess) return jsonError('Sesi tidak ditemukan.', 404);
        const sess = normalizeSession(rawSess);
        const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [sess.class_id]);
        if (!rawCls) return jsonError('Sesi tidak ditemukan.', 404);
        const cls = normalizeClass(rawCls);

        isTeacherOwner = Boolean(teacher && teacher.id === cls.teacher_id);
        const isClassStudent = Boolean(student && student.classId === sess.class_id);
        if (!isTeacherOwner && !isClassStudent) {
          return jsonError('Anda tidak memiliki akses ke kuis sesi ini.', 403);
        }

        rows = (await listFirebaseTable<Record<string, unknown>>('quizzes'))
          .map(normalizeQuiz)
          .filter(
            (q) => q.session_id === sessionId || (q.class_id === sess.class_id && q.session_id === null)
          )
          .sort((a, b) => b.created_at.localeCompare(a.created_at)) as QuizDbRow[];
      } else if (classId) {
        const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [classId]);
        if (!rawCls) return jsonError('Kelas tidak ditemukan.', 404);
        const cls = normalizeClass(rawCls);

        isTeacherOwner = Boolean(teacher && teacher.id === cls.teacher_id);
        const isClassStudent = Boolean(student && student.classId === cls.id);
        if (!isTeacherOwner && !isClassStudent) {
          return jsonError('Anda tidak memiliki akses ke kuis kelas ini.', 403);
        }

        rows = (await listFirebaseTable<Record<string, unknown>>('quizzes'))
          .map(normalizeQuiz)
          .filter((q) => q.class_id === classId)
          .sort((a, b) => b.created_at.localeCompare(a.created_at)) as QuizDbRow[];
      } else if (teacher) {
        isTeacherOwner = true;
        rows = (await listFirebaseTable<Record<string, unknown>>('quizzes'))
          .map(normalizeQuiz)
          .filter((q) => q.teacher_id === teacher.id)
          .sort((a, b) => b.created_at.localeCompare(a.created_at)) as QuizDbRow[];
      } else if (student) {
        rows = (await listFirebaseTable<Record<string, unknown>>('quizzes'))
          .map(normalizeQuiz)
          .filter((q) => q.class_id === student.classId)
          .sort((a, b) => b.created_at.localeCompare(a.created_at)) as QuizDbRow[];
      }

      const allResponses = (await listFirebaseTable<Record<string, unknown>>('quiz_responses')).map(
        normalizeQuizResponse
      );
      const responsesByQuiz = new Map<string, typeof allResponses>();
      for (const r of allResponses) {
        const list = responsesByQuiz.get(r.quiz_id) ?? [];
        list.push(r);
        responsesByQuiz.set(r.quiz_id, list);
      }

      const quizzes = rows
        .map((row) => mapQuizRow(row))
        .filter((mapped) => isTeacherOwner || mapped.status !== 'draft')
        .map((mapped) => {
          const stats = computeQuizStatsFromResponses(
            mapped.id,
            mapped.questions,
            responsesByQuiz.get(mapped.id) ?? []
          );
          const safeQuestions =
            !isTeacherOwner && mapped.status !== 'closed'
              ? stripQuizAnswers(mapped.questions)
              : mapped.questions;

          return {
            ...mapped,
            questions: safeQuestions,
            questionCount: mapped.questions.length,
            stats,
          };
        });

      return NextResponse.json({ quizzes }, { status: 200 });
    } catch (err) {
      const fbErr = handleFirebaseRouteError(err);
      if (fbErr) return fbErr;
      throw err;
    }
  }

  const db = getDb();
  let rows: QuizDbRow[] = [];
  let isTeacherOwner = false;

  if (sessionId) {
    const sess = db
      .prepare(
        `SELECT s.id, s.class_id, c.teacher_id
         FROM sessions s
         JOIN classes c ON c.id = s.class_id
         WHERE s.id = ?`
      )
      .get(sessionId) as { id: string; class_id: string; teacher_id: string } | undefined;

    if (!sess) {
      return jsonError('Sesi tidak ditemukan.', 404);
    }

    isTeacherOwner = Boolean(teacher && teacher.id === sess.teacher_id);
    const isClassStudent = Boolean(student && student.classId === sess.class_id);
    if (!isTeacherOwner && !isClassStudent) {
      return jsonError('Anda tidak memiliki akses ke kuis sesi ini.', 403);
    }

    rows = db
      .prepare(
        `SELECT * FROM quizzes
         WHERE session_id = ? OR (class_id = ? AND session_id IS NULL)
         ORDER BY created_at DESC`
      )
      .all(sessionId, sess.class_id) as QuizDbRow[];
  } else if (classId) {
    const cls = db
      .prepare('SELECT id, teacher_id FROM classes WHERE id = ?')
      .get(classId) as { id: string; teacher_id: string } | undefined;
    if (!cls) {
      return jsonError('Kelas tidak ditemukan.', 404);
    }

    isTeacherOwner = Boolean(teacher && teacher.id === cls.teacher_id);
    const isClassStudent = Boolean(student && student.classId === cls.id);
    if (!isTeacherOwner && !isClassStudent) {
      return jsonError('Anda tidak memiliki akses ke kuis kelas ini.', 403);
    }

    rows = db
      .prepare('SELECT * FROM quizzes WHERE class_id = ? ORDER BY created_at DESC')
      .all(classId) as QuizDbRow[];
  } else if (teacher) {
    isTeacherOwner = true;
    rows = db
      .prepare('SELECT * FROM quizzes WHERE teacher_id = ? ORDER BY created_at DESC')
      .all(teacher.id) as QuizDbRow[];
  } else if (student) {
    rows = db
      .prepare('SELECT * FROM quizzes WHERE class_id = ? ORDER BY created_at DESC')
      .all(student.classId) as QuizDbRow[];
  }

  const quizzes = rows
    .map((row) => mapQuizRow(row))
    .filter((mapped) => isTeacherOwner || mapped.status !== 'draft')
    .map((mapped) => {
      const stats = computeQuizStats(mapped.id, mapped.questions);
      const safeQuestions =
        !isTeacherOwner && mapped.status !== 'closed'
          ? stripQuizAnswers(mapped.questions)
          : mapped.questions;

      return {
        ...mapped,
        questions: safeQuestions,
        questionCount: mapped.questions.length,
        stats,
      };
    });

  return NextResponse.json({ quizzes }, { status: 200 });
}

export async function POST(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk membuat kuis.', 401);
  }

  const parsed = await parseJsonBody(request, createQuizSchema);
  if (!parsed.ok) return parsed.response;

  if (isFirebaseDataStore()) {
    try {
      const cleanTitle = sanitizeText(parsed.data.title, 150);
      if (cleanTitle.length < 2) {
        return jsonError('Judul kuis minimal 2 karakter setelah sanitasi.', 400);
      }

      const sanitizedQuestions: QuizQuestion[] = parsed.data.questions.map((q, idx) => {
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
          language: q.language ?? parsed.data.language,
          ...(cleanTargetSentence ? { targetSentence: cleanTargetSentence } : {}),
        };
      });

      for (const q of sanitizedQuestions) {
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

      const quizId = generateId('quiz');
      const now = new Date().toISOString();
      const row = await transactFirebase((snap) => {
        const rawCls = snapGet<Record<string, unknown>>(snap, 'classes', [parsed.data.classId]);
        if (!rawCls) {
          throw new FirebaseDomainError(404, 'CLASS_NOT_FOUND', 'Kelas tidak ditemukan.');
        }
        const cls = normalizeClass(rawCls);
        if (cls.teacher_id !== teacher.id) {
          throw new FirebaseDomainError(
            403,
            'FORBIDDEN',
            'Anda tidak memiliki izin membuat kuis di kelas ini.'
          );
        }

        let validSessionId: string | null = null;
        if (parsed.data.sessionId) {
          const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [
            parsed.data.sessionId,
          ]);
          const sess = rawSess ? normalizeSession(rawSess) : null;
          if (!sess || sess.class_id !== cls.id) {
            throw new FirebaseDomainError(
              404,
              'SESSION_NOT_FOUND',
              'Sesi kelas tidak ditemukan.'
            );
          }
          validSessionId = sess.id;
        }

        const quizRow = normalizeQuiz({
          id: quizId,
          class_id: cls.id,
          session_id: validSessionId,
          teacher_id: teacher.id,
          title: cleanTitle,
          language: parsed.data.language,
          questions_json: JSON.stringify(sanitizedQuestions),
          is_active: 0,
          created_at: now,
          updated_at: now,
        });
        snapPut(snap, 'quizzes', [quizId], quizRow as unknown as Record<string, unknown>);
        return quizRow;
      });

      const quiz = mapQuizRow(row as QuizDbRow);
      return NextResponse.json(
        {
          quiz,
          stats: await computeQuizStatsAsync(quiz.id, quiz.questions),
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
  const cls = db
    .prepare('SELECT id, teacher_id FROM classes WHERE id = ?')
    .get(parsed.data.classId) as { id: string; teacher_id: string } | undefined;

  if (!cls) {
    return jsonError('Kelas tidak ditemukan.', 404);
  }
  if (cls.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin membuat kuis di kelas ini.', 403);
  }

  let validSessionId: string | null = null;
  if (parsed.data.sessionId) {
    const sess = db
      .prepare('SELECT id FROM sessions WHERE id = ? AND class_id = ?')
      .get(parsed.data.sessionId, cls.id) as { id: string } | undefined;
    if (!sess) {
      return jsonError('Sesi kelas tidak ditemukan.', 404);
    }
    validSessionId = sess.id;
  }

  const cleanTitle = sanitizeText(parsed.data.title, 150);
  if (cleanTitle.length < 2) {
    return jsonError('Judul kuis minimal 2 karakter setelah sanitasi.', 400);
  }

  const sanitizedQuestions: QuizQuestion[] = parsed.data.questions.map((q, idx) => {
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
      language: q.language ?? parsed.data.language,
      ...(cleanTargetSentence ? { targetSentence: cleanTargetSentence } : {}),
    };
  });

  for (const q of sanitizedQuestions) {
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

  const quizId = generateId('quiz');
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO quizzes (
       id, class_id, session_id, teacher_id, title, language,
       questions_json, is_active, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    quizId,
    cls.id,
    validSessionId,
    teacher.id,
    cleanTitle,
    parsed.data.language,
    JSON.stringify(sanitizedQuestions),
    now,
    now
  );

  const row = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId) as QuizDbRow;
  const quiz = mapQuizRow(row);

  return NextResponse.json(
    {
      quiz,
      stats: computeQuizStats(quiz.id, quiz.questions),
    },
    { status: 201 }
  );
}
