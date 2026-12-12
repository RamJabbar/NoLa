import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBothSessions, getTeacherSession } from '@/lib/auth';
import { DEFAULT_POINT_WEIGHTS, getDb } from '@/lib/db';
import { generateId, sanitizeText } from '@/lib/security';
import {
  jsonError,
  parseJsonBody,
  safeJsonParse,
  stripQuizAnswers,
} from '@/app/api/_lib/helpers';
import type { Difficulty, LanguageCode, PointWeights, QuizQuestion } from '@/types';

const patchQuestionSchema = z
  .object({
    id: z.string().trim().max(80).optional(),
    type: z.enum(['mcq', 'fill_blank', 'speaking']),
    prompt: z.string().trim().min(2).max(600),
    options: z.array(z.string().trim().min(1).max(200)).max(6).optional(),
    correctAnswer: z.string().trim().min(1).max(400).optional(),
    explanation: z.string().trim().max(600).optional(),
    language: z.enum(['id', 'en', 'de']).optional(),
    targetSentence: z.string().trim().max(400).optional(),
  })
  .superRefine((q, ctx) => {
    if (q.type === 'mcq' && (!q.options || q.options.length < 2)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Soal pilihan ganda membutuhkan minimal 2 opsi.',
        path: ['options'],
      });
    }
    if (q.type === 'speaking') {
      if (!q.targetSentence?.trim() && !q.correctAnswer?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Soal berbicara membutuhkan kalimat target (targetSentence).',
          path: ['targetSentence'],
        });
      }
    } else if (!q.correctAnswer?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Jawaban benar wajib diisi.',
        path: ['correctAnswer'],
      });
    }
  });

const patchChallengeSchema = z.object({
  title: z.string().trim().min(2).max(150).optional(),
  description: z.string().trim().max(2000).optional(),
  materialSummary: z.string().trim().max(2000).optional(),
  language: z.enum(['id', 'en', 'de']).optional(),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
  questions: z.array(patchQuestionSchema).min(1).max(30).optional(),
  dueAt: z.string().trim().nullable().optional(),
  maxAttempts: z.number().int().min(1).max(10).optional(),
  isActive: z.boolean().optional(),
});

interface ChallengeWithClassRow {
  id: string;
  class_id: string;
  teacher_id: string;
  title: string;
  description: string;
  language: LanguageCode;
  difficulty: Difficulty;
  questions_json: string;
  due_at: string | null;
  max_attempts: number;
  share_code: string;
  is_active: number;
  created_at: string;
  updated_at: string;
  point_weights_json: string;
  class_name: string;
}

function loadChallengeWithClass(id: string): ChallengeWithClassRow | undefined {
  const db = getDb();
  return db
    .prepare(
      `SELECT ch.*, c.point_weights_json, c.name AS class_name
       FROM challenges ch
       JOIN classes c ON c.id = ch.class_id
       WHERE ch.id = ?`
    )
    .get(id) as ChallengeWithClassRow | undefined;
}

function isPastDue(dueAt: string | null): boolean {
  if (!dueAt) return false;
  const ts = Date.parse(dueAt);
  return !Number.isNaN(ts) && Date.now() > ts;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const { teacher, student } = await getBothSessions(request);

  if (!teacher && !student) {
    return jsonError('Autentikasi diperlukan untuk membuka challenge.', 401);
  }

  const row = loadChallengeWithClass(id);
  if (!row) {
    return jsonError('Challenge tidak ditemukan.', 404);
  }

  const isOwner = Boolean(teacher && teacher.id === row.teacher_id);
  const isClassStudent = Boolean(student && student.classId === row.class_id);

  if (!isOwner && !isClassStudent) {
    return jsonError('Anda tidak memiliki akses ke challenge ini.', 403);
  }

  const url = new URL(request.url);
  const roleParam = url.searchParams.get('role')?.trim();
  const useStudentView = isClassStudent && (!isOwner || roleParam === 'student');

  const questions = safeJsonParse<QuizQuestion[]>(row.questions_json, []);
  const pointWeights = safeJsonParse<PointWeights>(
    row.point_weights_json,
    DEFAULT_POINT_WEIGHTS
  );
  const db = getDb();

  const baseChallenge = {
    id: row.id,
    classId: row.class_id,
    teacherId: row.teacher_id,
    className: row.class_name,
    materialId: null,
    title: row.title,
    description: row.description,
    materialSummary: row.description,
    language: row.language,
    difficulty: row.difficulty,
    dueAt: row.due_at,
    maxAttempts: row.max_attempts,
    shareCode: row.share_code,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  if (useStudentView && student) {
    const myRows = db
      .prepare(
        `SELECT id, attempt_number, score, max_score, points_awarded, submitted_at
         FROM submissions
         WHERE challenge_id = ? AND student_id = ?
         ORDER BY attempt_number ASC`
      )
      .all(row.id, student.id) as Array<{
      id: string;
      attempt_number: number;
      score: number;
      max_score: number;
      points_awarded: number;
      submitted_at: string;
    }>;

    const mySubmissions = myRows.map((s) => ({
      id: s.id,
      attemptNumber: s.attempt_number,
      score: Math.round(Number(s.score)),
      maxScore: Math.round(Number(s.max_score)),
      pointsAwarded: s.points_awarded,
      submittedAt: s.submitted_at,
    }));

    const attemptsUsed = mySubmissions.length;
    const remainingAttempts = Math.max(0, row.max_attempts - attemptsUsed);

    return NextResponse.json(
      {
        challenge: {
          ...baseChallenge,
          questions: stripQuizAnswers(questions),
        },
        mySubmissions,
        attemptsUsed,
        remainingAttempts,
        isPastDue: isPastDue(row.due_at),
        pointWeights,
      },
      { status: 200 }
    );
  }

  // Teacher owner view
  const subRows = db
    .prepare(
      `SELECT sub.id, sub.student_id, st.nickname, sub.attempt_number,
              sub.score, sub.max_score, sub.points_awarded, sub.submitted_at
       FROM submissions sub
       JOIN students st ON st.id = sub.student_id
       WHERE sub.challenge_id = ?
       ORDER BY sub.submitted_at DESC`
    )
    .all(row.id) as Array<{
    id: string;
    student_id: string;
    nickname: string;
    attempt_number: number;
    score: number;
    max_score: number;
    points_awarded: number;
    submitted_at: string;
  }>;

  const submissions = subRows.map((s) => ({
    id: s.id,
    studentId: s.student_id,
    nickname: s.nickname,
    attemptNumber: s.attempt_number,
    score: Math.round(Number(s.score)),
    maxScore: Math.round(Number(s.max_score)),
    pointsAwarded: s.points_awarded,
    submittedAt: s.submitted_at,
  }));

  return NextResponse.json(
    {
      challenge: {
        ...baseChallenge,
        questions,
      },
      submissions,
      pointWeights,
      isPastDue: isPastDue(row.due_at),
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
    return jsonError('Masuk sebagai guru untuk mengubah challenge.', 401);
  }

  const row = loadChallengeWithClass(id);
  if (!row) {
    return jsonError('Challenge tidak ditemukan.', 404);
  }
  if (row.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin mengubah challenge ini.', 403);
  }

  const parsed = await parseJsonBody(request, patchChallengeSchema);
  if (!parsed.ok) return parsed.response;

  const nextTitle =
    parsed.data.title !== undefined ? sanitizeText(parsed.data.title, 150) : row.title;
  if (parsed.data.title !== undefined && nextTitle.length < 2) {
    return jsonError('Judul challenge minimal 2 karakter setelah sanitasi.', 400);
  }
  const nextDescription =
    parsed.data.materialSummary !== undefined
      ? sanitizeText(parsed.data.materialSummary, 2000)
      : parsed.data.description !== undefined
        ? sanitizeText(parsed.data.description, 2000)
        : row.description;
  const nextLanguage = parsed.data.language ?? row.language;
  const nextDifficulty = parsed.data.difficulty ?? row.difficulty;
  const nextMaxAttempts = parsed.data.maxAttempts ?? row.max_attempts;
  const nextIsActive =
    parsed.data.isActive !== undefined ? (parsed.data.isActive ? 1 : 0) : row.is_active;

  let nextDueAt = row.due_at;
  if (parsed.data.dueAt !== undefined) {
    if (!parsed.data.dueAt || !parsed.data.dueAt.trim()) {
      nextDueAt = null;
    } else {
      const dt = new Date(parsed.data.dueAt);
      if (Number.isNaN(dt.getTime())) {
        return jsonError('Format tenggat waktu (dueAt) tidak valid.', 400);
      }
      nextDueAt = dt.toISOString();
    }
  }

  let nextQuestions: QuizQuestion[];
  if (parsed.data.questions !== undefined) {
    nextQuestions = parsed.data.questions.map((q, idx) => {
      const cleanOptions = q.options
        ?.map((o) => sanitizeText(o, 200))
        .filter((o) => o.length > 0);
      const targetSentence = q.targetSentence
        ? sanitizeText(q.targetSentence, 400)
        : undefined;
      const correctAnswer = sanitizeText(q.correctAnswer || targetSentence || '', 400);
      const cleanExplanation = q.explanation ? sanitizeText(q.explanation, 600) : '';

      return {
        id: sanitizeText(q.id || `chq-${idx + 1}-${generateId().slice(0, 8)}`, 80),
        type: q.type,
        prompt: sanitizeText(q.prompt, 600),
        ...(cleanOptions && cleanOptions.length > 0 ? { options: cleanOptions } : {}),
        correctAnswer,
        ...(cleanExplanation ? { explanation: cleanExplanation } : {}),
        language: q.language ?? nextLanguage,
        ...(q.type === 'speaking'
          ? { targetSentence: targetSentence || correctAnswer }
          : targetSentence
            ? { targetSentence }
            : {}),
      };
    });

    for (const q of nextQuestions) {
      if (q.prompt.length < 2) {
        return jsonError('Pertanyaan setiap soal minimal 2 karakter setelah sanitasi.', 400);
      }
      if (q.type === 'mcq' && (!q.options || q.options.length < 2)) {
        return jsonError('Soal pilihan ganda membutuhkan minimal 2 opsi jawaban yang valid.', 400);
      }
      if (q.type === 'speaking') {
        if (!(q.targetSentence || q.correctAnswer || '').length) {
          return jsonError('Soal berbicara membutuhkan kalimat target yang valid.', 400);
        }
      } else if (!q.correctAnswer.length) {
        return jsonError('Jawaban benar setiap soal tidak boleh kosong setelah sanitasi.', 400);
      }
    }
  } else {
    nextQuestions = safeJsonParse<QuizQuestion[]>(row.questions_json, []);
  }

  const now = new Date().toISOString();
  const db = getDb();

  db.prepare(
    `UPDATE challenges
     SET title = ?, description = ?, language = ?, difficulty = ?,
         questions_json = ?, due_at = ?, max_attempts = ?, is_active = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextTitle,
    nextDescription,
    nextLanguage,
    nextDifficulty,
    JSON.stringify(nextQuestions),
    nextDueAt,
    nextMaxAttempts,
    nextIsActive,
    now,
    row.id
  );

  return NextResponse.json(
    {
      challenge: {
        id: row.id,
        classId: row.class_id,
        teacherId: row.teacher_id,
        materialId: null,
        title: nextTitle,
        description: nextDescription,
        materialSummary: nextDescription,
        language: nextLanguage,
        difficulty: nextDifficulty,
        questions: nextQuestions,
        dueAt: nextDueAt,
        maxAttempts: nextMaxAttempts,
        shareCode: row.share_code,
        isActive: nextIsActive === 1,
        createdAt: row.created_at,
        updatedAt: now,
      },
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
    return jsonError('Masuk sebagai guru untuk menghapus challenge.', 401);
  }

  const db = getDb();
  const row = db
    .prepare('SELECT id, teacher_id FROM challenges WHERE id = ?')
    .get(id) as { id: string; teacher_id: string } | undefined;

  if (!row) {
    return jsonError('Challenge tidak ditemukan.', 404);
  }
  if (row.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin menghapus challenge ini.', 403);
  }

  db.prepare('DELETE FROM challenges WHERE id = ?').run(row.id);
  return NextResponse.json({ ok: true }, { status: 200 });
}
