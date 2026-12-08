import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import type { Server as SocketIOServer } from 'socket.io';
import type { ZodType, ZodTypeDef } from 'zod';
import { getDb } from '@/lib/db';
import type {
  ActiveQuizState,
  AttendanceRecord,
  BoardElement,
  ClassRoom,
  ClassSession,
  ClientToServerEvents,
  EditAccessRequest,
  LanguageCode,
  Material,
  PointWeights,
  Quiz,
  QuizQuestion,
  QuizQuestionStats,
  QuizStats,
  ServerToClientEvents,
} from '@/types';

type NoLaIO = SocketIOServer<ClientToServerEvents, ServerToClientEvents>;

export function getIo(): NoLaIO | undefined {
  const g = globalThis as unknown as { __nolaIo?: NoLaIO };
  return g.__nolaIo;
}

export function emitToSession<K extends keyof ServerToClientEvents>(
  sessionId: string,
  event: K,
  ...args: Parameters<ServerToClientEvents[K]>
): void {
  const io = getIo();
  if (!io || !sessionId) return;
  io.to(`session:${sessionId}`).emit(event, ...args);
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function jsonError(
  message: string,
  status = 400,
  extra?: Record<string, unknown>
): NextResponse {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export async function parseJsonBody<T>(
  request: Request,
  schema: ZodType<T, ZodTypeDef, unknown>
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      ok: false,
      response: jsonError('Body permintaan harus berupa JSON yang valid.', 400),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const detail = firstIssue
      ? `${firstIssue.path.join('.') || 'input'}: ${firstIssue.message}`
      : 'Data permintaan tidak valid.';
    return {
      ok: false,
      response: jsonError(detail, 400, { issues: parsed.error.issues }),
    };
  }

  return { ok: true, data: parsed.data };
}

export function getRequestOrigin(request: Request): string {
  const forwardedHost = request.headers.get('x-forwarded-host');
  const host = forwardedHost || request.headers.get('host');
  const proto =
    request.headers.get('x-forwarded-proto') ||
    (request.url.startsWith('https://') ? 'https' : 'http');

  if (host) {
    return `${proto}://${host}`;
  }
  try {
    return new URL(request.url).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export async function generateJoinQr(
  origin: string,
  classCode: string
): Promise<{ joinUrl: string; qrDataUrl: string; qrSvg: string }> {
  const joinUrl = `${origin}/join?code=${encodeURIComponent(classCode)}`;
  const [qrDataUrl, qrSvg] = await Promise.all([
    QRCode.toDataURL(joinUrl, {
      width: 256,
      margin: 2,
      color: { dark: '#1c1917', light: '#ffffff' },
    }),
    QRCode.toString(joinUrl, {
      type: 'svg',
      margin: 2,
      color: { dark: '#1c1917', light: '#ffffff' },
    }),
  ]);
  return { joinUrl, qrDataUrl, qrSvg };
}

// Progressive level thresholds aligned with src/lib/logic/scoring.ts:
// L1=0, L2=200, L3=500, L4=900, L5=1400, L6=2000, +700 each level after.
const LEVEL_THRESHOLDS = [0, 200, 500, 900, 1400, 2000];

export function computeLevelFromPoints(totalPoints: number): {
  level: number;
  currentLevelMin: number;
  nextLevelMin: number;
  progressPercent: number;
} {
  const safePoints = Math.max(0, Math.floor(totalPoints));

  if (safePoints < 2000) {
    let levelIdx = 0;
    for (let i = 0; i < LEVEL_THRESHOLDS.length; i++) {
      if (safePoints >= LEVEL_THRESHOLDS[i]) {
        levelIdx = i;
      }
    }
    const currentLevelMin = LEVEL_THRESHOLDS[levelIdx];
    const nextLevelMin = LEVEL_THRESHOLDS[levelIdx + 1] ?? currentLevelMin + 700;
    const span = Math.max(1, nextLevelMin - currentLevelMin);
    const progressPercent = Math.min(
      100,
      Math.round(((safePoints - currentLevelMin) / span) * 100)
    );
    return {
      level: levelIdx + 1,
      currentLevelMin,
      nextLevelMin,
      progressPercent,
    };
  }

  const extraLevels = Math.floor((safePoints - 2000) / 700);
  const level = 6 + extraLevels;
  const currentLevelMin = 2000 + extraLevels * 700;
  const nextLevelMin = currentLevelMin + 700;
  const progressPercent = Math.min(
    100,
    Math.round(((safePoints - currentLevelMin) / 700) * 100)
  );
  return {
    level,
    currentLevelMin,
    nextLevelMin,
    progressPercent,
  };
}

export function getStudentPointsAndLevel(studentId: string): {
  totalPoints: number;
  completedChallenges: number;
  level: number;
  currentLevelMin: number;
  nextLevelMin: number;
  progressPercent: number;
} {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(best_pts), 0) AS total_points, COUNT(*) AS completed_challenges
       FROM (
         SELECT challenge_id, MAX(points_awarded) AS best_pts
         FROM submissions
         WHERE student_id = ?
         GROUP BY challenge_id
       )`
    )
    .get(studentId) as { total_points: number; completed_challenges: number } | undefined;

  const totalPoints = Number(row?.total_points ?? 0);
  const completedChallenges = Number(row?.completed_challenges ?? 0);
  return {
    totalPoints,
    completedChallenges,
    ...computeLevelFromPoints(totalPoints),
  };
}

// ============================================================================
// Database Row Mappers & Shared Queries
// ============================================================================

export interface ClassDbRow {
  id: string;
  teacher_id: string;
  name: string;
  description: string;
  language: LanguageCode;
  class_code: string;
  leaderboard_enabled: number;
  point_weights_json: string;
  created_at: string;
  updated_at: string;
}

export function mapClassRow(row: ClassDbRow): ClassRoom {
  const weights = safeJsonParse<PointWeights>(row.point_weights_json, {
    easy: 100,
    medium: 200,
    hard: 300,
  });
  return {
    id: row.id,
    teacherId: row.teacher_id,
    name: row.name,
    description: row.description,
    language: row.language,
    classCode: row.class_code,
    leaderboardEnabled: row.leaderboard_enabled === 1,
    pointWeights: weights,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface SessionDbRow {
  id: string;
  class_id: string;
  title: string;
  board_state_json: string;
  active_quiz_json: string | null;
  edit_lock_student_id: string | null;
  edit_requests_json: string;
  is_active: number;
  started_at: string;
  ended_at: string | null;
  updated_at: string;
}

export function mapSessionRow(row: SessionDbRow): ClassSession {
  return {
    id: row.id,
    classId: row.class_id,
    title: row.title,
    boardState: safeJsonParse<BoardElement[]>(row.board_state_json, []),
    activeQuiz: safeJsonParse<ActiveQuizState | null>(row.active_quiz_json, null),
    editLockStudentId: row.edit_lock_student_id,
    editRequests: safeJsonParse<EditAccessRequest[]>(row.edit_requests_json, []),
    isActive: row.is_active === 1,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    updatedAt: row.updated_at,
  };
}

export interface MaterialDbRow {
  id: string;
  class_id: string;
  session_id: string | null;
  teacher_id: string;
  title: string;
  summary: string;
  language: LanguageCode;
  board_elements_json: string;
  share_token: string;
  is_published: number;
  created_at: string;
  updated_at: string;
}

export function mapMaterialRow(row: MaterialDbRow): Material {
  return {
    id: row.id,
    classId: row.class_id,
    sessionId: row.session_id,
    teacherId: row.teacher_id,
    title: row.title,
    summary: row.summary,
    language: row.language,
    boardElements: safeJsonParse<BoardElement[]>(row.board_elements_json, []),
    shareToken: row.share_token,
    isPublished: row.is_published === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export type QuizLifecycleStatus = 'draft' | 'live' | 'closed';

export interface QuizDbRow {
  id: string;
  class_id: string;
  session_id: string | null;
  teacher_id: string;
  title: string;
  language: LanguageCode;
  questions_json: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export function quizStatusFromDb(isActive: number): QuizLifecycleStatus {
  if (isActive === 1) return 'live';
  if (isActive === 2) return 'closed';
  return 'draft';
}

export function quizStatusToDb(status: QuizLifecycleStatus): number {
  if (status === 'live') return 1;
  if (status === 'closed') return 2;
  return 0;
}

export function mapQuizRow(row: QuizDbRow): Quiz & { status: QuizLifecycleStatus } {
  return {
    id: row.id,
    classId: row.class_id,
    sessionId: row.session_id,
    teacherId: row.teacher_id,
    title: row.title,
    language: row.language,
    questions: safeJsonParse<QuizQuestion[]>(row.questions_json, []),
    isActive: row.is_active === 1,
    status: quizStatusFromDb(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function stripQuizAnswers(questions: QuizQuestion[]): Array<Omit<QuizQuestion, 'correctAnswer'>> {
  return questions.map((q) => {
    const { correctAnswer: _hidden, ...rest } = q;
    return rest;
  });
}

export function normalizeQuizAnswer(value: string): string {
  return value
    .normalize('NFC')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.!?,;:]+$/g, '')
    .trim();
}

export function listSessionAttendance(sessionId: string): AttendanceRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT a.id, a.session_id, a.student_id, st.nickname, a.status, a.joined_at, a.updated_at
       FROM attendance a
       JOIN students st ON st.id = a.student_id
       WHERE a.session_id = ?
       ORDER BY a.joined_at ASC`
    )
    .all(sessionId) as Array<{
    id: string;
    session_id: string;
    student_id: string;
    nickname: string;
    status: 'present' | 'absent';
    joined_at: string;
    updated_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    studentId: r.student_id,
    nickname: r.nickname,
    status: r.status,
    joinedAt: r.joined_at,
    updatedAt: r.updated_at,
  }));
}

export function computeQuizStats(quizId: string, questions: QuizQuestion[]): QuizStats {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT student_id, question_id, answer, is_correct
       FROM quiz_responses
       WHERE quiz_id = ?`
    )
    .all(quizId) as Array<{
    student_id: string;
    question_id: string;
    answer: string;
    is_correct: number;
  }>;

  const participantSet = new Set<string>();
  let totalCorrect = 0;

  const perQuestionMap = new Map<
    string,
    { totalResponses: number; correctCount: number; optionCounts: Record<string, number> }
  >();

  for (const q of questions) {
    perQuestionMap.set(q.id, {
      totalResponses: 0,
      correctCount: 0,
      optionCounts: {},
    });
  }

  for (const r of rows) {
    participantSet.add(r.student_id);
    if (r.is_correct === 1) totalCorrect += 1;

    const bucket = perQuestionMap.get(r.question_id) ?? {
      totalResponses: 0,
      correctCount: 0,
      optionCounts: {},
    };
    bucket.totalResponses += 1;
    if (r.is_correct === 1) bucket.correctCount += 1;
    const ansKey = r.answer.trim();
    bucket.optionCounts[ansKey] = (bucket.optionCounts[ansKey] ?? 0) + 1;
    perQuestionMap.set(r.question_id, bucket);
  }

  const questionStats: QuizQuestionStats[] = questions.map((q) => {
    const bucket = perQuestionMap.get(q.id) ?? {
      totalResponses: 0,
      correctCount: 0,
      optionCounts: {},
    };
    return {
      questionId: q.id,
      totalResponses: bucket.totalResponses,
      correctCount: bucket.correctCount,
      optionCounts: bucket.optionCounts,
    };
  });

  const totalResponses = rows.length;
  const averageScore =
    totalResponses > 0 ? Math.round((totalCorrect / totalResponses) * 100) : 0;

  return {
    quizId,
    totalParticipants: participantSet.size,
    totalResponses,
    averageScore,
    questions: questionStats,
  };
}
