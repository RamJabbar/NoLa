import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBothSessions, getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { generateId, generateShareCode, sanitizeText } from '@/lib/security';
import {
  jsonError,
  parseJsonBody,
  safeJsonParse,
  stripQuizAnswers,
} from '@/app/api/_lib/helpers';
import type { Difficulty, LanguageCode, QuizQuestion } from '@/types';

const challengeQuestionSchema = z
  .object({
    id: z.string().trim().max(80).optional(),
    type: z.enum(['mcq', 'fill_blank', 'speaking']),
    prompt: z.string().trim().min(2, 'Pertanyaan wajib diisi').max(600),
    options: z.array(z.string().trim().min(1).max(200)).max(6).optional(),
    correctAnswer: z.string().trim().min(1, 'Jawaban benar wajib diisi').max(400).optional(),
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

const createChallengeSchema = z.object({
  classId: z.string().trim().min(1, 'classId wajib diisi'),
  materialId: z.string().trim().nullable().optional(),
  title: z.string().trim().min(2, 'Judul challenge minimal 2 karakter').max(150),
  description: z.string().trim().max(2000).optional(),
  materialSummary: z.string().trim().max(2000).optional(),
  language: z.enum(['id', 'en', 'de']).optional().default('de'),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional().default('medium'),
  questions: z
    .array(challengeQuestionSchema)
    .min(1, 'Challenge membutuhkan minimal 1 soal')
    .max(30, 'Challenge maksimal 30 soal'),
  dueAt: z.string().trim().nullable().optional(),
  maxAttempts: z.number().int().min(1).max(10).optional().default(3),
});

interface ChallengeDbRow {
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
}

function isDuePassed(dueAt: string | null): boolean {
  if (!dueAt) return false;
  const parsed = Date.parse(dueAt);
  if (Number.isNaN(parsed)) return false;
  return Date.now() > parsed;
}

export async function GET(request: Request): Promise<NextResponse> {
  const { teacher, student } = await getBothSessions(request);
  if (!teacher && !student) {
    return jsonError('Autentikasi diperlukan untuk melihat daftar challenge.', 401);
  }

  const url = new URL(request.url);
  const classIdParam = url.searchParams.get('classId')?.trim();
  const roleParam = url.searchParams.get('role')?.trim();
  const db = getDb();

  // Decide whether caller wants student view (when only student is logged in, or role=student)
  const useStudentView = Boolean(
    student && (!teacher || roleParam === 'student')
  );

  if (useStudentView && student) {
    const rows = db
      .prepare(
        `SELECT * FROM challenges
         WHERE class_id = ? AND is_active = 1
         ORDER BY created_at DESC`
      )
      .all(student.classId) as ChallengeDbRow[];

    const challenges = rows.map((row) => {
      const questions = safeJsonParse<QuizQuestion[]>(row.questions_json, []);
      const subSummary = db
        .prepare(
          `SELECT COUNT(*) AS attempts_used,
                  COALESCE(MAX(score), 0) AS best_score,
                  COALESCE(MAX(points_awarded), 0) AS best_points
           FROM submissions
           WHERE challenge_id = ? AND student_id = ?`
        )
        .get(row.id, student.id) as
        | { attempts_used: number; best_score: number; best_points: number }
        | undefined;

      const attemptsUsed = Number(subSummary?.attempts_used ?? 0);
      const remainingAttempts = Math.max(0, row.max_attempts - attemptsUsed);

      return {
        id: row.id,
        classId: row.class_id,
        materialId: null,
        title: row.title,
        description: row.description,
        materialSummary: row.description,
        language: row.language,
        difficulty: row.difficulty,
        questions: stripQuizAnswers(questions),
        questionCount: questions.length,
        dueAt: row.due_at,
        maxAttempts: row.max_attempts,
        shareCode: row.share_code,
        isActive: row.is_active === 1,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        attemptsUsed,
        remainingAttempts,
        bestScore: attemptsUsed > 0 ? Math.round(Number(subSummary?.best_score ?? 0)) : null,
        bestPoints: Number(subSummary?.best_points ?? 0),
        isPastDue: isDuePassed(row.due_at),
      };
    });

    return NextResponse.json({ challenges }, { status: 200 });
  }

  // Teacher view
  if (!teacher) {
    return jsonError('Autentikasi guru diperlukan.', 401);
  }

  let rows: ChallengeDbRow[];
  if (classIdParam) {
    const cls = db
      .prepare('SELECT id, teacher_id FROM classes WHERE id = ?')
      .get(classIdParam) as { id: string; teacher_id: string } | undefined;
    if (!cls) {
      return jsonError('Kelas tidak ditemukan.', 404);
    }
    if (cls.teacher_id !== teacher.id) {
      return jsonError('Anda tidak memiliki akses ke challenge kelas ini.', 403);
    }
    rows = db
      .prepare('SELECT * FROM challenges WHERE class_id = ? ORDER BY created_at DESC')
      .all(classIdParam) as ChallengeDbRow[];
  } else {
    rows = db
      .prepare('SELECT * FROM challenges WHERE teacher_id = ? ORDER BY created_at DESC')
      .all(teacher.id) as ChallengeDbRow[];
  }

  const challenges = rows.map((row) => {
    const questions = safeJsonParse<QuizQuestion[]>(row.questions_json, []);
    const statsRow = db
      .prepare(
        `SELECT COUNT(*) AS submission_count,
                COUNT(DISTINCT student_id) AS participant_count,
                COALESCE(AVG(score), 0) AS avg_score
         FROM submissions
         WHERE challenge_id = ?`
      )
      .get(row.id) as
      | { submission_count: number; participant_count: number; avg_score: number }
      | undefined;

    const submissionCount = Number(statsRow?.submission_count ?? 0);

    return {
      id: row.id,
      classId: row.class_id,
      teacherId: row.teacher_id,
      materialId: null,
      title: row.title,
      description: row.description,
      materialSummary: row.description,
      language: row.language,
      difficulty: row.difficulty,
      questions,
      questionCount: questions.length,
      dueAt: row.due_at,
      maxAttempts: row.max_attempts,
      shareCode: row.share_code,
      isActive: row.is_active === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      submissionCount,
      participantCount: Number(statsRow?.participant_count ?? 0),
      avgScore: submissionCount > 0 ? Math.round(Number(statsRow?.avg_score ?? 0)) : 0,
      isPastDue: isDuePassed(row.due_at),
    };
  });

  return NextResponse.json({ challenges }, { status: 200 });
}

export async function POST(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk membuat challenge.', 401);
  }

  const parsed = await parseJsonBody(request, createChallengeSchema);
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const cls = db
    .prepare('SELECT id, teacher_id FROM classes WHERE id = ?')
    .get(parsed.data.classId) as { id: string; teacher_id: string } | undefined;

  if (!cls) {
    return jsonError('Kelas tidak ditemukan.', 404);
  }
  if (cls.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin membuat challenge di kelas ini.', 403);
  }

  let normalizedDueAt: string | null = null;
  if (parsed.data.dueAt && parsed.data.dueAt.trim()) {
    const dt = new Date(parsed.data.dueAt);
    if (Number.isNaN(dt.getTime())) {
      return jsonError('Format tenggat waktu (dueAt) tidak valid.', 400);
    }
    normalizedDueAt = dt.toISOString();
  }

  // Optional source material summary fallback when materialId provided
  let fallbackSummary = '';
  if (parsed.data.materialId) {
    const mat = db
      .prepare('SELECT summary FROM materials WHERE id = ? AND teacher_id = ?')
      .get(parsed.data.materialId, teacher.id) as { summary: string } | undefined;
    if (mat?.summary) {
      fallbackSummary = mat.summary;
    }
  }

  const cleanTitle = sanitizeText(parsed.data.title, 150);
  if (cleanTitle.length < 2) {
    return jsonError('Judul challenge minimal 2 karakter setelah sanitasi.', 400);
  }
  const cleanSummary = sanitizeText(
    parsed.data.materialSummary ?? parsed.data.description ?? fallbackSummary,
    2000
  );

  const sanitizedQuestions: QuizQuestion[] = parsed.data.questions.map((q, idx) => {
    const cleanOptions = q.options
      ?.map((o) => sanitizeText(o, 200))
      .filter((o) => o.length > 0);
    const targetSentence = q.targetSentence
      ? sanitizeText(q.targetSentence, 400)
      : undefined;
    const correctAnswer = sanitizeText(
      q.correctAnswer || targetSentence || '',
      400
    );
    const cleanExplanation = q.explanation ? sanitizeText(q.explanation, 600) : '';

    return {
      id: sanitizeText(q.id || `chq-${idx + 1}-${generateId().slice(0, 8)}`, 80),
      type: q.type,
      prompt: sanitizeText(q.prompt, 600),
      ...(cleanOptions && cleanOptions.length > 0 ? { options: cleanOptions } : {}),
      correctAnswer,
      ...(cleanExplanation ? { explanation: cleanExplanation } : {}),
      language: q.language ?? parsed.data.language,
      ...(q.type === 'speaking'
        ? { targetSentence: targetSentence || correctAnswer }
        : targetSentence
          ? { targetSentence }
          : {}),
    };
  });

  for (const q of sanitizedQuestions) {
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

  let shareCode = '';
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = generateShareCode(8);
    const exists = db
      .prepare('SELECT id FROM challenges WHERE share_code = ? COLLATE NOCASE')
      .get(candidate);
    if (!exists) {
      shareCode = candidate;
      break;
    }
  }
  if (!shareCode) {
    shareCode = generateId().slice(0, 8).toUpperCase();
  }

  const challengeId = generateId('ch');
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO challenges (
       id, class_id, teacher_id, title, description, language, difficulty,
       questions_json, due_at, max_attempts, share_code, is_active,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    challengeId,
    cls.id,
    teacher.id,
    cleanTitle,
    cleanSummary,
    parsed.data.language,
    parsed.data.difficulty,
    JSON.stringify(sanitizedQuestions),
    normalizedDueAt,
    parsed.data.maxAttempts,
    shareCode,
    now,
    now
  );

  return NextResponse.json(
    {
      challenge: {
        id: challengeId,
        classId: cls.id,
        teacherId: teacher.id,
        materialId: parsed.data.materialId ?? null,
        title: cleanTitle,
        description: cleanSummary,
        materialSummary: cleanSummary,
        language: parsed.data.language,
        difficulty: parsed.data.difficulty,
        questions: sanitizedQuestions,
        dueAt: normalizedDueAt,
        maxAttempts: parsed.data.maxAttempts,
        shareCode,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    },
    { status: 201 }
  );
}
