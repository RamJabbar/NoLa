import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import type { Server as SocketIOServer } from 'socket.io';
import type { ZodType, ZodTypeDef } from 'zod';
import { getDb } from '@/lib/db';
import { listFirebaseTable } from '@/lib/db/firebase-store';
import {
  isFirebaseDataStore,
  normalizeAttendance,
  normalizeQuizResponse,
  normalizeStudent,
  normalizeSubmission,
} from '@/lib/db/firebase-utils';
import { calculateStudentLevel } from '@/lib/logic/scoring';
import {
  buildSafeBoardBroadcastPayload,
  publishSessionEventToFirebase,
} from '@/lib/realtime/firebase-rtdb';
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
  if (!sessionId) return;
  const io = getIo();
  if (io) {
    io.to(`session:${sessionId}`).emit(event, ...args);
  }

  if (event === 'attendance_state') {
    void publishSessionEventToFirebase(sessionId, 'attendance', args[0]);
  } else if (event === 'quiz_state') {
    void publishSessionEventToFirebase(sessionId, 'activeQuiz', args[0]);
  } else if (event === 'wheel_result') {
    void publishSessionEventToFirebase(sessionId, 'wheelResult', args[0]);
  } else if (event === 'edit_access_state') {
    void publishSessionEventToFirebase(sessionId, 'editAccess', args[0]);
  }
}

export function emitBoardState(
  sessionId: string,
  payload: Parameters<ServerToClientEvents['board_state']>[0]
): void {
  if (!sessionId) return;
  const safePayload = buildSafeBoardBroadcastPayload(payload);
  const io = getIo();
  if (io) {
    io.to(`session:${sessionId}:teacher`).emit('board_state', payload);
    io.to(`session:${sessionId}:student`).emit('board_state', safePayload);
  }
  void publishSessionEventToFirebase(sessionId, 'board', safePayload);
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
  const joinUrl = `${origin}/app/join?code=${encodeURIComponent(classCode)}`;
  const [qrDataUrl, qrSvg] = await Promise.all([
    QRCode.toDataURL(joinUrl, {
      width: 256,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    }),
    QRCode.toString(joinUrl, {
      type: 'svg',
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    }),
  ]);
  return { joinUrl, qrDataUrl, qrSvg };
}

export function computeLevelFromPoints(totalPoints: number): {
  level: number;
  currentLevelMin: number;
  nextLevelMin: number;
  progressPercent: number;
} {
  return calculateStudentLevel(totalPoints);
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

export function getStudentPointsAndLevelFromSubmissions(
  studentId: string,
  submissions: Array<{ student_id: string; challenge_id: string; points_awarded: number }>
): {
  totalPoints: number;
  completedChallenges: number;
  level: number;
  currentLevelMin: number;
  nextLevelMin: number;
  progressPercent: number;
} {
  const bestByChallenge = new Map<string, number>();
  for (const sub of submissions) {
    if (sub.student_id !== studentId) continue;
    const prev = bestByChallenge.get(sub.challenge_id) ?? -Infinity;
    if (sub.points_awarded > prev) {
      bestByChallenge.set(sub.challenge_id, sub.points_awarded);
    }
  }
  let totalPoints = 0;
  for (const pts of bestByChallenge.values()) {
    totalPoints += pts;
  }
  return {
    totalPoints,
    completedChallenges: bestByChallenge.size,
    ...computeLevelFromPoints(totalPoints),
  };
}

export async function getStudentPointsAndLevelAsync(studentId: string): Promise<{
  totalPoints: number;
  completedChallenges: number;
  level: number;
  currentLevelMin: number;
  nextLevelMin: number;
  progressPercent: number;
}> {
  if (!isFirebaseDataStore()) {
    return getStudentPointsAndLevel(studentId);
  }
  const rows = (await listFirebaseTable<Record<string, unknown>>('submissions')).map(
    normalizeSubmission
  );
  return getStudentPointsAndLevelFromSubmissions(studentId, rows);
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

export function stripQuizAnswers(
  questions: QuizQuestion[]
): Array<Omit<QuizQuestion, 'correctAnswer' | 'explanation'>> {
  return questions.map((q) => {
    const { correctAnswer: _hidden, explanation: _exp, ...rest } = q;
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

export async function listSessionAttendanceAsync(sessionId: string): Promise<AttendanceRecord[]> {
  if (!isFirebaseDataStore()) {
    return listSessionAttendance(sessionId);
  }
  const [attRows, studentRows] = await Promise.all([
    listFirebaseTable<Record<string, unknown>>('attendance'),
    listFirebaseTable<Record<string, unknown>>('students'),
  ]);
  const studentMap = new Map(
    studentRows.map((r) => {
      const st = normalizeStudent(r);
      return [st.id, st];
    })
  );

  return attRows
    .map(normalizeAttendance)
    .filter((a) => a.session_id === sessionId && studentMap.has(a.student_id))
    .sort((a, b) => a.joined_at.localeCompare(b.joined_at))
    .map((a) => ({
      id: a.id,
      sessionId: a.session_id,
      studentId: a.student_id,
      nickname: studentMap.get(a.student_id)!.nickname,
      status: a.status,
      joinedAt: a.joined_at,
      updatedAt: a.updated_at,
    }));
}

export function computeQuizStatsFromResponses(
  quizId: string,
  questions: QuizQuestion[],
  rows: Array<{ student_id: string; question_id: string; answer: string; is_correct: number }>
): QuizStats {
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

export async function computeQuizStatsAsync(
  quizId: string,
  questions: QuizQuestion[]
): Promise<QuizStats> {
  if (!isFirebaseDataStore()) {
    return computeQuizStats(quizId, questions);
  }
  const rows = (await listFirebaseTable<Record<string, unknown>>('quiz_responses'))
    .map(normalizeQuizResponse)
    .filter((r) => r.quiz_id === quizId);
  return computeQuizStatsFromResponses(quizId, questions, rows);
}
