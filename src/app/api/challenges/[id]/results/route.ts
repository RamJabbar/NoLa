import { NextResponse } from 'next/server';
import { getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, readFirebaseRecord, usesFirebaseDataStore } from '@/lib/db/firebase-store';
import { normalizeChallenge, normalizeSubmission } from '@/lib/db/firebase-utils';
import { firebasePublicationResponse, requireOwned } from '@/lib/db/publications';
import { jsonError, safeJsonParse } from '@/app/api/_lib/helpers';
import type { Difficulty, LanguageCode, QuizQuestion } from '@/types';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk melihat hasil challenge.', 401);
  }

  if (usesFirebaseDataStore()) return firebasePublicationResponse(async () => {
    const raw = requireOwned(await readFirebaseRecord<Record<string, unknown> & { teacher_id: string }>('challenges', [id]),
      teacher.id, 'Challenge tidak ditemukan.', 'Anda tidak memiliki izin melihat hasil challenge ini.');
    const [submissions, students] = await Promise.all([
      listFirebaseTable<Record<string, unknown>>('submissions'),
      listFirebaseTable<{ id: string; nickname: string }>('students'),
    ]);
    const nicknames = new Map(students.map(row => [row.id, row.nickname]));
    const rows = submissions.map(normalizeSubmission).flatMap(row => {
      const nickname = nicknames.get(row.student_id);
      return row.challenge_id === id && nickname !== undefined ? [{ ...row, nickname }] : [];
    }).sort((a, b) => a.nickname.localeCompare(b.nickname) || a.attempt_number - b.attempt_number);
    return resultsResponse(normalizeChallenge(raw), rows);
  });

  const db = getDb();
  const row = db
    .prepare('SELECT * FROM challenges WHERE id = ?')
    .get(id) as
    | {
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
        created_at: string;
      }
    | undefined;

  if (!row) {
    return jsonError('Challenge tidak ditemukan.', 404);
  }
  if (row.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin melihat hasil challenge ini.', 403);
  }

  const subRows = db
    .prepare(
      `SELECT sub.id, sub.student_id, st.nickname, sub.attempt_number,
              sub.score, sub.max_score, sub.points_awarded, sub.submitted_at
       FROM submissions sub
       JOIN students st ON st.id = sub.student_id
       WHERE sub.challenge_id = ?
       ORDER BY st.nickname ASC, sub.attempt_number ASC`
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

  return resultsResponse(row, subRows);
}

function resultsResponse(row: {
  id: string; class_id: string; title: string; description: string; language: LanguageCode;
  difficulty: Difficulty; questions_json: string; due_at: string | null; max_attempts: number;
  share_code: string; created_at: string;
}, subRows: Array<{
  id: string; student_id: string; nickname: string; attempt_number: number;
  score: number; max_score: number; points_awarded: number; submitted_at: string;
}>) {
  const byStudent = new Map<
    string,
    {
      studentId: string;
      nickname: string;
      attemptsUsed: number;
      bestScore: number;
      latestScore: number;
      totalPointsEarned: number;
      submissions: Array<{
        id: string;
        attemptNumber: number;
        score: number;
        pointsAwarded: number;
        submittedAt: string;
      }>;
    }
  >();

  for (const s of subRows) {
    const score = Math.round(Number(s.score));
    const entry = byStudent.get(s.student_id) ?? {
      studentId: s.student_id,
      nickname: s.nickname,
      attemptsUsed: 0,
      bestScore: 0,
      latestScore: 0,
      totalPointsEarned: 0,
      submissions: [],
    };
    entry.attemptsUsed += 1;
    entry.bestScore = Math.max(entry.bestScore, score);
    entry.latestScore = score;
    entry.totalPointsEarned = Math.max(entry.totalPointsEarned, s.points_awarded);
    entry.submissions.push({
      id: s.id,
      attemptNumber: s.attempt_number,
      score,
      pointsAwarded: s.points_awarded,
      submittedAt: s.submitted_at,
    });
    byStudent.set(s.student_id, entry);
  }

  const results = Array.from(byStudent.values()).sort(
    (a, b) => b.bestScore - a.bestScore || a.nickname.localeCompare(b.nickname)
  );

  return NextResponse.json(
    {
      challenge: {
        id: row.id,
        classId: row.class_id,
        title: row.title,
        description: row.description,
        materialSummary: row.description,
        language: row.language,
        difficulty: row.difficulty,
        questions: safeJsonParse<QuizQuestion[]>(row.questions_json, []),
        dueAt: row.due_at,
        maxAttempts: row.max_attempts,
        shareCode: row.share_code,
        createdAt: row.created_at,
      },
      results,
    },
    { status: 200 }
  );
}
