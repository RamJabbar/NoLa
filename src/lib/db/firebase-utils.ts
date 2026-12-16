import { NextResponse } from 'next/server';
import {
  firebaseRowKey,
  FirebaseStoreError,
  usesFirebaseDataStore,
  type FirebaseRow,
  type FirebaseSnapshot,
  type FirebaseTable,
} from './firebase-store';
import type { LanguageCode, MapelCode } from '@/types';

export function isFirebaseDataStore(): boolean {
  return usesFirebaseDataStore();
}

export class FirebaseDomainError extends Error {
  status: number;
  code: string;
  extra?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    extra?: Record<string, unknown>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function handleFirebaseRouteError(err: unknown): NextResponse | null {
  if (err instanceof FirebaseDomainError) {
    return NextResponse.json(
      { error: err.message, code: err.code, ...err.extra },
      { status: err.status }
    );
  }
  if (err instanceof FirebaseStoreError) {
    console.warn('[NoLa] Firebase storage:', err.message);
    return NextResponse.json(
      { error: 'Layanan penyimpanan Firebase sementara tidak tersedia.' },
      { status: 503 }
    );
  }
  return null;
}

// ============================================================================
// Normalization & Snapshot Primitive Helpers
// ============================================================================

export function normStr(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value == null ? fallback : String(value);
}

export function normNullableStr(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? value : String(value);
}

export function normNum(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function eqNoCase(a: unknown, b: string): boolean {
  if (typeof a !== 'string') return false;
  return a.toLowerCase() === b.toLowerCase();
}

export function snapRows<T = FirebaseRow>(
  data: FirebaseSnapshot,
  table: FirebaseTable
): T[] {
  const rows = data.tables[table]?.rows;
  if (!rows) return [];
  return Object.values(rows) as T[];
}

export function snapGet<T = FirebaseRow>(
  data: FirebaseSnapshot,
  table: FirebaseTable,
  pk: readonly (string | number)[]
): T | null {
  const rows = data.tables[table]?.rows;
  if (!rows) return null;
  return (rows[firebaseRowKey(pk)] as T | undefined) ?? null;
}

export function toFirebaseRow(record: Record<string, unknown>): FirebaseRow {
  const clean: FirebaseRow = {};
  for (const [k, v] of Object.entries(record)) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      clean[k] = v;
    }
  }
  return clean;
}

export function snapPut(
  data: FirebaseSnapshot,
  table: FirebaseTable,
  pk: readonly (string | number)[],
  record: Record<string, unknown>
): void {
  data.tables[table].rows ??= {};
  data.tables[table].rows[firebaseRowKey(pk)] = toFirebaseRow(record);
}

export function snapDelete(
  data: FirebaseSnapshot,
  table: FirebaseTable,
  pk: readonly (string | number)[]
): boolean {
  const rows = data.tables[table]?.rows;
  if (!rows) return false;
  const key = firebaseRowKey(pk);
  if (!(key in rows)) return false;
  delete rows[key];
  return true;
}

export function snapDeleteWhere(
  data: FirebaseSnapshot,
  table: FirebaseTable,
  pred: (row: FirebaseRow) => boolean
): string[] {
  const rows = data.tables[table]?.rows;
  if (!rows) return [];
  const deletedIds: string[] = [];
  for (const [key, row] of Object.entries(rows)) {
    if (pred(row)) {
      if (typeof row.id === 'string') {
        deletedIds.push(row.id);
      }
      delete rows[key];
    }
  }
  return deletedIds;
}

export function snapUpdateWhere(
  data: FirebaseSnapshot,
  table: FirebaseTable,
  pred: (row: FirebaseRow) => boolean,
  updater: (row: FirebaseRow) => void
): number {
  const rows = data.tables[table]?.rows;
  if (!rows) return 0;
  let updated = 0;
  for (const [key, row] of Object.entries(rows)) {
    if (pred(row)) {
      const next = { ...row };
      updater(next);
      rows[key] = toFirebaseRow(next);
      updated += 1;
    }
  }
  return updated;
}

// ============================================================================
// Typed Row Normalizers (Restore RTDB-omitted null fields)
// ============================================================================

export interface AdminUserRecord {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: 'superadmin' | 'admin';
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export function normalizeAdminUser(raw: Record<string, unknown>): AdminUserRecord {
  return {
    id: normStr(raw.id),
    name: normStr(raw.name),
    email: normStr(raw.email),
    password_hash: normStr(raw.password_hash),
    role: raw.role === 'superadmin' ? 'superadmin' : 'admin',
    created_by: normNullableStr(raw.created_by),
    created_at: normStr(raw.created_at),
    updated_at: normStr(raw.updated_at),
  };
}

export interface TeacherRecord {
  id: string;
  name: string;
  email: string;
  mapel: MapelCode;
  password_hash: string;
  preferred_language: LanguageCode;
  created_at: string;
  updated_at: string;
}

export function normalizeTeacher(raw: Record<string, unknown>): TeacherRecord {
  const mapel = raw.mapel === 'EN' || raw.mapel === 'ID' || raw.mapel === 'DE' ? raw.mapel : 'DE';
  const lang =
    raw.preferred_language === 'id' || raw.preferred_language === 'en' || raw.preferred_language === 'de'
      ? raw.preferred_language
      : 'id';
  return {
    id: normStr(raw.id),
    name: normStr(raw.name),
    email: normStr(raw.email),
    mapel,
    password_hash: normStr(raw.password_hash),
    preferred_language: lang,
    created_at: normStr(raw.created_at),
    updated_at: normStr(raw.updated_at),
  };
}

export interface StudentAccountRecord {
  id: string;
  nama: string;
  kelas: string;
  email: string | null;
  nis: string;
  password_hash: string;
  created_at: string;
  updated_at: string;
}

export function normalizeStudentAccount(raw: Record<string, unknown>): StudentAccountRecord {
  return {
    id: normStr(raw.id),
    nama: normStr(raw.nama),
    kelas: normStr(raw.kelas),
    email: normNullableStr(raw.email),
    nis: normStr(raw.nis),
    password_hash: normStr(raw.password_hash),
    created_at: normStr(raw.created_at),
    updated_at: normStr(raw.updated_at),
  };
}

export interface ClassRecord {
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

export function normalizeClass(raw: Record<string, unknown>): ClassRecord {
  const lang = raw.language === 'id' || raw.language === 'en' || raw.language === 'de' ? raw.language : 'de';
  return {
    id: normStr(raw.id),
    teacher_id: normStr(raw.teacher_id),
    name: normStr(raw.name),
    description: normStr(raw.description),
    language: lang,
    class_code: normStr(raw.class_code),
    leaderboard_enabled: normNum(raw.leaderboard_enabled, 0),
    point_weights_json: normStr(raw.point_weights_json, '{"easy":100,"medium":200,"hard":300}'),
    created_at: normStr(raw.created_at),
    updated_at: normStr(raw.updated_at),
  };
}

export interface StudentRecord {
  id: string;
  class_id: string;
  account_id: string | null;
  nickname: string;
  pin_hash: string | null;
  created_at: string;
  updated_at: string;
}

export function normalizeStudent(raw: Record<string, unknown>): StudentRecord {
  return {
    id: normStr(raw.id),
    class_id: normStr(raw.class_id),
    account_id: normNullableStr(raw.account_id),
    nickname: normStr(raw.nickname),
    pin_hash: normNullableStr(raw.pin_hash),
    created_at: normStr(raw.created_at),
    updated_at: normStr(raw.updated_at),
  };
}

export interface SessionRecord {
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

export function normalizeSession(raw: Record<string, unknown>): SessionRecord {
  return {
    id: normStr(raw.id),
    class_id: normStr(raw.class_id),
    title: normStr(raw.title),
    board_state_json: normStr(raw.board_state_json, '[]'),
    active_quiz_json: normNullableStr(raw.active_quiz_json),
    edit_lock_student_id: normNullableStr(raw.edit_lock_student_id),
    edit_requests_json: normStr(raw.edit_requests_json, '[]'),
    is_active: normNum(raw.is_active, 1),
    started_at: normStr(raw.started_at),
    ended_at: normNullableStr(raw.ended_at),
    updated_at: normStr(raw.updated_at),
  };
}

export interface AttendanceDbRecord {
  id: string;
  session_id: string;
  student_id: string;
  status: 'present' | 'absent';
  joined_at: string;
  updated_at: string;
}

export function normalizeAttendance(raw: Record<string, unknown>): AttendanceDbRecord {
  return {
    id: normStr(raw.id),
    session_id: normStr(raw.session_id),
    student_id: normStr(raw.student_id),
    status: raw.status === 'absent' ? 'absent' : 'present',
    joined_at: normStr(raw.joined_at),
    updated_at: normStr(raw.updated_at),
  };
}

export interface MaterialRecord {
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

export function normalizeMaterial(raw: Record<string, unknown>): MaterialRecord {
  const lang = raw.language === 'id' || raw.language === 'en' || raw.language === 'de' ? raw.language : 'id';
  return {
    id: normStr(raw.id),
    class_id: normStr(raw.class_id),
    session_id: normNullableStr(raw.session_id),
    teacher_id: normStr(raw.teacher_id),
    title: normStr(raw.title),
    summary: normStr(raw.summary),
    language: lang,
    board_elements_json: normStr(raw.board_elements_json, '[]'),
    share_token: normStr(raw.share_token),
    is_published: normNum(raw.is_published, 0),
    created_at: normStr(raw.created_at),
    updated_at: normStr(raw.updated_at),
  };
}

export interface QuizRecord {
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

export function normalizeQuiz(raw: Record<string, unknown>): QuizRecord {
  const lang = raw.language === 'id' || raw.language === 'en' || raw.language === 'de' ? raw.language : 'id';
  return {
    id: normStr(raw.id),
    class_id: normStr(raw.class_id),
    session_id: normNullableStr(raw.session_id),
    teacher_id: normStr(raw.teacher_id),
    title: normStr(raw.title),
    language: lang,
    questions_json: normStr(raw.questions_json, '[]'),
    is_active: normNum(raw.is_active, 0),
    created_at: normStr(raw.created_at),
    updated_at: normStr(raw.updated_at),
  };
}

export interface QuizResponseRecord {
  id: string;
  quiz_id: string;
  session_id: string | null;
  student_id: string;
  question_id: string;
  answer: string;
  is_correct: number;
  score: number;
  answered_at: string;
}

export function normalizeQuizResponse(raw: Record<string, unknown>): QuizResponseRecord {
  return {
    id: normStr(raw.id),
    quiz_id: normStr(raw.quiz_id),
    session_id: normNullableStr(raw.session_id),
    student_id: normStr(raw.student_id),
    question_id: normStr(raw.question_id),
    answer: normStr(raw.answer),
    is_correct: normNum(raw.is_correct, 0),
    score: normNum(raw.score, 0),
    answered_at: normStr(raw.answered_at),
  };
}

export interface ChallengeRecord {
  id: string;
  class_id: string;
  teacher_id: string;
  title: string;
  description: string;
  language: LanguageCode;
  difficulty: 'easy' | 'medium' | 'hard';
  questions_json: string;
  due_at: string | null;
  max_attempts: number;
  share_code: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export function normalizeChallenge(raw: Record<string, unknown>): ChallengeRecord {
  const lang = raw.language === 'id' || raw.language === 'en' || raw.language === 'de' ? raw.language : 'de';
  const diff = raw.difficulty === 'easy' || raw.difficulty === 'hard' ? raw.difficulty : 'medium';
  return {
    id: normStr(raw.id),
    class_id: normStr(raw.class_id),
    teacher_id: normStr(raw.teacher_id),
    title: normStr(raw.title),
    description: normStr(raw.description),
    language: lang,
    difficulty: diff,
    questions_json: normStr(raw.questions_json, '[]'),
    due_at: normNullableStr(raw.due_at),
    max_attempts: normNum(raw.max_attempts, 3),
    share_code: normStr(raw.share_code),
    is_active: normNum(raw.is_active, 1),
    created_at: normStr(raw.created_at),
    updated_at: normStr(raw.updated_at),
  };
}

export interface ChallengeShareRecord {
  id: string;
  challenge_id: string;
  source_teacher_id: string;
  target_class_id: string;
  status: 'pending' | 'accepted' | 'declined';
  created_at: string;
  updated_at: string;
}

export function normalizeChallengeShare(raw: Record<string, unknown>): ChallengeShareRecord {
  const status =
    raw.status === 'accepted' || raw.status === 'declined' ? raw.status : 'pending';
  return {
    id: normStr(raw.id),
    challenge_id: normStr(raw.challenge_id),
    source_teacher_id: normStr(raw.source_teacher_id),
    target_class_id: normStr(raw.target_class_id),
    status,
    created_at: normStr(raw.created_at),
    updated_at: normStr(raw.updated_at),
  };
}

export interface SubmissionRecord {
  id: string;
  challenge_id: string;
  class_id: string;
  student_id: string;
  attempt_number: number;
  answers_json: string;
  score: number;
  max_score: number;
  points_awarded: number;
  submitted_at: string;
}

export function normalizeSubmission(raw: Record<string, unknown>): SubmissionRecord {
  return {
    id: normStr(raw.id),
    challenge_id: normStr(raw.challenge_id),
    class_id: normStr(raw.class_id),
    student_id: normStr(raw.student_id),
    attempt_number: normNum(raw.attempt_number, 1),
    answers_json: normStr(raw.answers_json, '{}'),
    score: normNum(raw.score, 0),
    max_score: normNum(raw.max_score, 0),
    points_awarded: normNum(raw.points_awarded, 0),
    submitted_at: normStr(raw.submitted_at),
  };
}

export interface SpeakingAttemptRecord {
  id: string;
  class_id: string | null;
  session_id: string | null;
  student_id: string | null;
  sentence_id: string | null;
  target_sentence: string;
  spoken_text: string;
  language: LanguageCode;
  accuracy: number;
  wrong_words_json: string;
  feedback_key: string;
  created_at: string;
}

export function normalizeSpeakingAttempt(raw: Record<string, unknown>): SpeakingAttemptRecord {
  const lang = raw.language === 'id' || raw.language === 'en' || raw.language === 'de' ? raw.language : 'id';
  return {
    id: normStr(raw.id),
    class_id: normNullableStr(raw.class_id),
    session_id: normNullableStr(raw.session_id),
    student_id: normNullableStr(raw.student_id),
    sentence_id: normNullableStr(raw.sentence_id),
    target_sentence: normStr(raw.target_sentence),
    spoken_text: normStr(raw.spoken_text),
    language: lang,
    accuracy: normNum(raw.accuracy, 0),
    wrong_words_json: normStr(raw.wrong_words_json, '[]'),
    feedback_key: normStr(raw.feedback_key, 'needs_practice'),
    created_at: normStr(raw.created_at),
  };
}

export interface MadingEntryRecord {
  id: string;
  class_id: string;
  material_id: string | null;
  teacher_id: string;
  title: string;
  summary: string;
  content_json: string;
  language: LanguageCode;
  pinned: number;
  published_at: string;
  updated_at: string;
}

export function normalizeMadingEntry(raw: Record<string, unknown>): MadingEntryRecord {
  const lang = raw.language === 'id' || raw.language === 'en' || raw.language === 'de' ? raw.language : 'id';
  return {
    id: normStr(raw.id),
    class_id: normStr(raw.class_id),
    material_id: normNullableStr(raw.material_id),
    teacher_id: normStr(raw.teacher_id),
    title: normStr(raw.title),
    summary: normStr(raw.summary),
    content_json: normStr(raw.content_json, '[]'),
    language: lang,
    pinned: normNum(raw.pinned, 0),
    published_at: normStr(raw.published_at),
    updated_at: normStr(raw.updated_at),
  };
}

export interface PasswordResetCodeRecord {
  email: string;
  code_hash: string;
  expires_at: number;
  attempts: number;
  requested_at: number;
}

export function normalizePasswordResetCode(raw: Record<string, unknown>): PasswordResetCodeRecord {
  return {
    email: normStr(raw.email),
    code_hash: normStr(raw.code_hash),
    expires_at: normNum(raw.expires_at, 0),
    attempts: normNum(raw.attempts, 0),
    requested_at: normNum(raw.requested_at, 0),
  };
}

// ============================================================================
// SQLite-Parity Integrity & Cascade Delete Helpers
// ============================================================================

export function assertSuperadminSlotAvailable(data: FirebaseSnapshot): void {
  const count = snapRows(data, 'admin_users').filter(
    (r) => r.role === 'superadmin'
  ).length;
  if (count >= 2) {
    throw new FirebaseDomainError(
      403,
      'SUPERADMIN_LIMIT_REACHED',
      'SUPERADMIN_LIMIT_REACHED: Maksimal hanya 2 akun superadmin.'
    );
  }
}

export function cascadeDeleteAdminUser(data: FirebaseSnapshot, adminId: string): boolean {
  const existed = snapDelete(data, 'admin_users', [adminId]);
  if (!existed) return false;
  snapUpdateWhere(
    data,
    'admin_users',
    (r) => r.created_by === adminId,
    (r) => {
      delete r.created_by;
    }
  );
  return true;
}

export function cascadeDeleteStudentAccount(data: FirebaseSnapshot, accountId: string): boolean {
  const existed = snapDelete(data, 'student_accounts', [accountId]);
  if (!existed) return false;
  snapUpdateWhere(
    data,
    'students',
    (r) => r.account_id === accountId,
    (r) => {
      delete r.account_id;
    }
  );
  return true;
}

export function cascadeDeleteStudent(data: FirebaseSnapshot, studentId: string): boolean {
  const existed = snapDelete(data, 'students', [studentId]);
  if (!existed) return false;

  snapDeleteWhere(data, 'attendance', (r) => r.student_id === studentId);
  snapDeleteWhere(data, 'quiz_responses', (r) => r.student_id === studentId);
  snapDeleteWhere(data, 'submissions', (r) => r.student_id === studentId);
  snapUpdateWhere(
    data,
    'sessions',
    (r) => r.edit_lock_student_id === studentId,
    (r) => {
      delete r.edit_lock_student_id;
    }
  );
  snapUpdateWhere(
    data,
    'speaking_attempts',
    (r) => r.student_id === studentId,
    (r) => {
      delete r.student_id;
    }
  );
  return true;
}

export function cascadeDeleteSession(data: FirebaseSnapshot, sessionId: string): boolean {
  const existed = snapDelete(data, 'sessions', [sessionId]);
  if (!existed) return false;

  snapDeleteWhere(data, 'attendance', (r) => r.session_id === sessionId);
  for (const tbl of ['materials', 'quizzes', 'quiz_responses', 'speaking_attempts'] as const) {
    snapUpdateWhere(
      data,
      tbl,
      (r) => r.session_id === sessionId,
      (r) => {
        delete r.session_id;
      }
    );
  }
  return true;
}

export function cascadeDeleteMaterial(data: FirebaseSnapshot, materialId: string): boolean {
  const existed = snapDelete(data, 'materials', [materialId]);
  if (!existed) return false;
  snapUpdateWhere(
    data,
    'mading_entries',
    (r) => r.material_id === materialId,
    (r) => {
      delete r.material_id;
    }
  );
  return true;
}

export function cascadeDeleteQuiz(data: FirebaseSnapshot, quizId: string): boolean {
  const existed = snapDelete(data, 'quizzes', [quizId]);
  if (!existed) return false;
  snapDeleteWhere(data, 'quiz_responses', (r) => r.quiz_id === quizId);
  return true;
}

export function cascadeDeleteChallenge(data: FirebaseSnapshot, challengeId: string): boolean {
  const existed = snapDelete(data, 'challenges', [challengeId]);
  if (!existed) return false;
  snapDeleteWhere(data, 'challenge_shares', (r) => r.challenge_id === challengeId);
  snapDeleteWhere(data, 'submissions', (r) => r.challenge_id === challengeId);
  return true;
}

export function cascadeDeleteClass(data: FirebaseSnapshot, classId: string): boolean {
  const existed = snapDelete(data, 'classes', [classId]);
  if (!existed) return false;

  const studentIds = snapDeleteWhere(data, 'students', (r) => r.class_id === classId);
  const studentIdSet = new Set(studentIds);

  const sessionIds = snapDeleteWhere(data, 'sessions', (r) => r.class_id === classId);
  const sessionIdSet = new Set(sessionIds);

  snapDeleteWhere(
    data,
    'attendance',
    (r) => sessionIdSet.has(normStr(r.session_id)) || studentIdSet.has(normStr(r.student_id))
  );

  const materialIds = snapDeleteWhere(data, 'materials', (r) => r.class_id === classId);
  const materialIdSet = new Set(materialIds);

  const quizIds = snapDeleteWhere(data, 'quizzes', (r) => r.class_id === classId);
  const quizIdSet = new Set(quizIds);

  snapDeleteWhere(
    data,
    'quiz_responses',
    (r) => quizIdSet.has(normStr(r.quiz_id)) || studentIdSet.has(normStr(r.student_id))
  );

  const challengeIds = snapDeleteWhere(data, 'challenges', (r) => r.class_id === classId);
  const challengeIdSet = new Set(challengeIds);

  snapDeleteWhere(
    data,
    'challenge_shares',
    (r) => r.target_class_id === classId || challengeIdSet.has(normStr(r.challenge_id))
  );
  snapDeleteWhere(
    data,
    'submissions',
    (r) =>
      r.class_id === classId ||
      challengeIdSet.has(normStr(r.challenge_id)) ||
      studentIdSet.has(normStr(r.student_id))
  );

  snapDeleteWhere(data, 'mading_entries', (r) => r.class_id === classId);
  snapUpdateWhere(
    data,
    'mading_entries',
    (r) => materialIdSet.has(normStr(r.material_id)),
    (r) => {
      delete r.material_id;
    }
  );

  for (const tbl of ['speaking_attempts', 'custom_dictionary_entries'] as const) {
    snapUpdateWhere(
      data,
      tbl,
      (r) =>
        r.class_id === classId ||
        (tbl === 'speaking_attempts' &&
          (sessionIdSet.has(normStr(r.session_id)) || studentIdSet.has(normStr(r.student_id)))) ||
        false,
      (r) => {
        if (r.class_id === classId) delete r.class_id;
        if (sessionIdSet.has(normStr(r.session_id))) delete r.session_id;
        if (studentIdSet.has(normStr(r.student_id))) delete r.student_id;
      }
    );
  }

  return true;
}

export function cascadeDeleteTeacher(data: FirebaseSnapshot, teacherId: string): boolean {
  const existed = snapDelete(data, 'teachers', [teacherId]);
  if (!existed) return false;

  const teacherClasses = snapRows(data, 'classes')
    .filter((r) => r.teacher_id === teacherId)
    .map((r) => normStr(r.id));

  for (const classId of teacherClasses) {
    cascadeDeleteClass(data, classId);
  }

  const materialIds = snapDeleteWhere(data, 'materials', (r) => r.teacher_id === teacherId);
  const materialIdSet = new Set(materialIds);
  snapDeleteWhere(data, 'mading_entries', (r) => r.teacher_id === teacherId);
  snapUpdateWhere(
    data,
    'mading_entries',
    (r) => materialIdSet.has(normStr(r.material_id)),
    (r) => {
      delete r.material_id;
    }
  );

  const quizIds = snapDeleteWhere(data, 'quizzes', (r) => r.teacher_id === teacherId);
  const quizIdSet = new Set(quizIds);
  snapDeleteWhere(data, 'quiz_responses', (r) => quizIdSet.has(normStr(r.quiz_id)));

  const challengeIds = snapDeleteWhere(data, 'challenges', (r) => r.teacher_id === teacherId);
  const challengeIdSet = new Set(challengeIds);
  snapDeleteWhere(
    data,
    'challenge_shares',
    (r) => r.source_teacher_id === teacherId || challengeIdSet.has(normStr(r.challenge_id))
  );
  snapDeleteWhere(data, 'submissions', (r) => challengeIdSet.has(normStr(r.challenge_id)));
  snapDeleteWhere(data, 'custom_dictionary_entries', (r) => r.teacher_id === teacherId);

  return true;
}
