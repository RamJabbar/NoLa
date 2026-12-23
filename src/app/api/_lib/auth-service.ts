import type Database from 'better-sqlite3';
import { getDb } from '@/lib/db';
import { listFirebaseTable, transactFirebase, type FirebaseSnapshot } from '@/lib/db/firebase-store';
import {
  eqNoCase,
  isFirebaseDataStore,
  normalizeAttendance,
  normalizeClass,
  normalizeSession,
  normalizeStudent,
  snapPut,
  snapRows,
} from '@/lib/db/firebase-utils';
import { emitToSession, listSessionAttendance } from '@/app/api/_lib/helpers';
import { generateId, normalizeClassCode, sanitizeNickname } from '@/lib/security';
import type { AdminSessionUser, AttendanceRecord, MapelCode, LanguageCode, StudentSessionUser, TeacherSessionUser } from '@/types';

export interface AdminUserDbRow {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: 'superadmin' | 'admin';
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export function toAdminSessionUser(
  row: Pick<AdminUserDbRow, 'id' | 'name' | 'email' | 'role'>
): AdminSessionUser {
  return {
    role: row.role,
    id: row.id,
    name: row.name,
    email: row.email,
    isSuperAdmin: row.role === 'superadmin',
  };
}

export interface TeacherDbRow {
  id: string;
  name: string;
  email: string;
  mapel: MapelCode;
  password_hash: string;
  preferred_language: LanguageCode;
  created_at: string;
  updated_at: string;
}

export interface StudentAccountDbRow {
  id: string;
  nama: string;
  kelas: string;
  email: string | null;
  nis: string;
  password_hash: string;
  created_at: string;
  updated_at: string;
}

export interface EnrolledClassInfo {
  studentRecordId: string;
  classId: string;
  classCode: string;
  className: string;
  nickname: string;
  activeSessionId: string | null;
}

export function mapelToLanguage(mapel: MapelCode): LanguageCode {
  if (mapel === 'EN') return 'en';
  if (mapel === 'ID') return 'id';
  return 'de';
}

export function toTeacherSessionUser(row: Pick<TeacherDbRow, 'id' | 'name' | 'email' | 'mapel' | 'preferred_language'>): TeacherSessionUser {
  const mapel = (row.mapel || row.preferred_language?.toUpperCase() || 'DE') as MapelCode;
  return {
    role: 'teacher',
    id: row.id,
    name: row.name,
    email: row.email,
    mapel,
    preferredLanguage: row.preferred_language ?? mapelToLanguage(mapel),
    isGuru: true,
  };
}

/**
 * Finds the student account's preferred (if enrolled) or most recent classroom enrollment.
 */
export function findLatestStudentEnrollment(
  db: Database.Database,
  accountId: string,
  preferredClassId?: string
): EnrolledClassInfo | null {
  type EnrollmentRow = {
    student_record_id: string;
    nickname: string;
    class_id: string;
    class_code: string;
    class_name: string;
    active_session_id: string | null;
  };

  let row: EnrollmentRow | undefined;
  if (preferredClassId) {
    row = db
      .prepare(
        `SELECT s.id AS student_record_id, s.nickname, c.id AS class_id, c.class_code, c.name AS class_name,
                (SELECT sess.id FROM sessions sess WHERE sess.class_id = c.id AND sess.is_active = 1 ORDER BY sess.started_at DESC LIMIT 1) AS active_session_id
         FROM students s
         JOIN classes c ON c.id = s.class_id
         WHERE s.account_id = ? AND c.id = ?
         LIMIT 1`
      )
      .get(accountId, preferredClassId) as EnrollmentRow | undefined;
  }

  if (!row) {
    row = db
      .prepare(
        `SELECT s.id AS student_record_id, s.nickname, c.id AS class_id, c.class_code, c.name AS class_name,
                (SELECT sess.id FROM sessions sess WHERE sess.class_id = c.id AND sess.is_active = 1 ORDER BY sess.started_at DESC LIMIT 1) AS active_session_id
         FROM students s
         JOIN classes c ON c.id = s.class_id
         WHERE s.account_id = ?
         ORDER BY s.updated_at DESC
         LIMIT 1`
      )
      .get(accountId) as EnrollmentRow | undefined;
  }

  if (!row) return null;
  return {
    studentRecordId: row.student_record_id,
    classId: row.class_id,
    classCode: row.class_code,
    className: row.class_name,
    nickname: row.nickname,
    activeSessionId: row.active_session_id ?? null,
  };
}

function makeUniqueClassNickname(baseNickname: string, takenLower: Set<string>): string {
  const base = sanitizeNickname(baseNickname) || 'Siswa';
  if (!takenLower.has(base.toLowerCase())) return base;
  for (let i = 2; i < 1000; i++) {
    const suffix = ` ${i}`;
    const candidate = `${base.slice(0, Math.max(1, 32 - suffix.length))}${suffix}`;
    if (!takenLower.has(candidate.toLowerCase())) return candidate;
  }
  return `${base.slice(0, 25)} ${generateId().slice(0, 6)}`;
}

/**
 * Enrolls a registered student account into a class matching a code or exact class name,
 * marking them present in any active session. Returns null if no class matches.
 */
export function enrollStudentAccountInClass(
  db: Database.Database,
  account: { id: string; nama: string },
  classCodeOrName: string
): EnrolledClassInfo | null {
  const cleanCode = normalizeClassCode(classCodeOrName);
  const rawName = classCodeOrName.trim();
  if (!cleanCode && !rawName) return null;

  const cls = db
    .prepare(
      `SELECT id, name, class_code
       FROM classes
       WHERE class_code = ? COLLATE NOCASE OR name = ? COLLATE NOCASE
       LIMIT 1`
    )
    .get(cleanCode || rawName, rawName) as
    | { id: string; name: string; class_code: string }
    | undefined;

  if (!cls) return null;

  const now = new Date().toISOString();
  const baseNickname = sanitizeNickname(account.nama) || 'Siswa';

  let existing = db
    .prepare(
      `SELECT id, nickname, account_id
       FROM students
       WHERE class_id = ? AND account_id = ?
       LIMIT 1`
    )
    .get(cls.id, account.id) as
    | { id: string; nickname: string; account_id: string | null }
    | undefined;

  if (existing) {
    db.prepare('UPDATE students SET updated_at = ? WHERE id = ?').run(now, existing.id);
  } else {
    const takenRows = db
      .prepare('SELECT nickname FROM students WHERE class_id = ?')
      .all(cls.id) as Array<{ nickname: string }>;
    const takenLower = new Set(takenRows.map((r) => r.nickname.toLowerCase()));
    const uniqueNickname = makeUniqueClassNickname(baseNickname, takenLower);
    const studentRecordId = generateId('student');
    db.prepare(
      `INSERT INTO students (id, class_id, account_id, nickname, pin_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?)`
    ).run(studentRecordId, cls.id, account.id, uniqueNickname, now, now);
    existing = { id: studentRecordId, nickname: uniqueNickname, account_id: account.id };
  }

  const activeSession = db
    .prepare(
      `SELECT id FROM sessions
       WHERE class_id = ? AND is_active = 1
       ORDER BY started_at DESC
       LIMIT 1`
    )
    .get(cls.id) as { id: string } | undefined;

  if (activeSession) {
    db.prepare(
      `INSERT INTO attendance (id, session_id, student_id, status, joined_at, updated_at)
       VALUES (?, ?, ?, 'present', ?, ?)
       ON CONFLICT(session_id, student_id)
       DO UPDATE SET status = 'present', updated_at = excluded.updated_at`
    ).run(generateId('att'), activeSession.id, existing.id, now, now);

    const attendance = listSessionAttendance(activeSession.id);
    emitToSession(activeSession.id, 'attendance_state', {
      sessionId: activeSession.id,
      attendance,
    });
  }

  return {
    studentRecordId: existing.id,
    classId: cls.id,
    classCode: cls.class_code,
    className: cls.name,
    nickname: existing.nickname,
    activeSessionId: activeSession?.id ?? null,
  };
}

export function toStudentSessionUser(
  account: Pick<StudentAccountDbRow, 'id' | 'nama' | 'kelas' | 'email' | 'nis'>,
  enrollment: EnrolledClassInfo | null
): StudentSessionUser {
  return {
    role: 'student',
    id: enrollment?.studentRecordId ?? account.id,
    accountId: account.id,
    classId: enrollment?.classId ?? '',
    classCode: enrollment?.classCode ?? '',
    nickname: enrollment?.nickname ?? sanitizeNickname(account.nama),
    nama: account.nama,
    kelas: account.kelas,
    nis: account.nis,
    email: account.email,
    isGuru: false,
  };
}

export async function findLatestStudentEnrollmentAsync(
  accountId: string,
  preferredClassId?: string
): Promise<EnrolledClassInfo | null> {
  if (!isFirebaseDataStore()) {
    return findLatestStudentEnrollment(getDb(), accountId, preferredClassId);
  }
  const [studentRows, classRows, sessionRows] = await Promise.all([
    listFirebaseTable<Record<string, unknown>>('students'),
    listFirebaseTable<Record<string, unknown>>('classes'),
    listFirebaseTable<Record<string, unknown>>('sessions'),
  ]);
  const classMap = new Map(classRows.map((c) => {
    const cls = normalizeClass(c);
    return [cls.id, cls];
  }));
  const students = studentRows
    .map(normalizeStudent)
    .filter((s) => s.account_id === accountId && classMap.has(s.class_id))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const selected =
    (preferredClassId ? students.find((s) => s.class_id === preferredClassId) : undefined) ??
    students[0];
  if (!selected) return null;
  const cls = classMap.get(selected.class_id)!;
  const activeSession = sessionRows
    .map(normalizeSession)
    .filter((s) => s.class_id === cls.id && s.is_active === 1)
    .sort((a, b) => b.started_at.localeCompare(a.started_at))[0];

  return {
    studentRecordId: selected.id,
    classId: cls.id,
    classCode: cls.class_code,
    className: cls.name,
    nickname: selected.nickname,
    activeSessionId: activeSession?.id ?? null,
  };
}

export function enrollStudentAccountInSnapshot(
  data: FirebaseSnapshot,
  account: { id: string; nama: string },
  classCodeOrName: string,
  now = new Date().toISOString()
): { enrollment: EnrolledClassInfo; attendance: AttendanceRecord[] } | null {
  const cleanCode = normalizeClassCode(classCodeOrName);
  const rawName = classCodeOrName.trim();
  if (!cleanCode && !rawName) return null;

  const classes = snapRows<Record<string, unknown>>(data, 'classes').map(normalizeClass);
  const cls = classes.find(
    (c) =>
      eqNoCase(c.class_code, cleanCode || rawName) ||
      eqNoCase(c.name, rawName)
  );
  if (!cls) return null;

  const baseNickname = sanitizeNickname(account.nama) || 'Siswa';
  const students = snapRows<Record<string, unknown>>(data, 'students').map(normalizeStudent);
  const classStudents = students.filter((s) => s.class_id === cls.id);
  let existing = classStudents.find((s) => s.account_id === account.id);

  if (existing) {
    existing = {
      ...existing,
      updated_at: now,
    };
    snapPut(data, 'students', [existing.id], existing as unknown as Record<string, unknown>);
  } else {
    const takenLower = new Set(classStudents.map((s) => s.nickname.toLowerCase()));
    const uniqueNickname = makeUniqueClassNickname(baseNickname, takenLower);
    const studentRecordId = generateId('student');
    existing = {
      id: studentRecordId,
      class_id: cls.id,
      account_id: account.id,
      nickname: uniqueNickname,
      pin_hash: null,
      created_at: now,
      updated_at: now,
    };
    snapPut(data, 'students', [studentRecordId], existing as unknown as Record<string, unknown>);
  }

  const activeSession = snapRows<Record<string, unknown>>(data, 'sessions')
    .map(normalizeSession)
    .filter((s) => s.class_id === cls.id && s.is_active === 1)
    .sort((a, b) => b.started_at.localeCompare(a.started_at))[0];

  let attendance: AttendanceRecord[] = [];
  if (activeSession) {
    const allAtt = snapRows<Record<string, unknown>>(data, 'attendance').map(normalizeAttendance);
    const prevAtt = allAtt.find(
      (a) => a.session_id === activeSession.id && a.student_id === existing!.id
    );
    const attRow = prevAtt
      ? { ...prevAtt, status: 'present' as const, updated_at: now }
      : {
          id: generateId('att'),
          session_id: activeSession.id,
          student_id: existing.id,
          status: 'present' as const,
          joined_at: now,
          updated_at: now,
        };
    snapPut(data, 'attendance', [attRow.id], attRow as unknown as Record<string, unknown>);

    const studentMap = new Map(
      snapRows<Record<string, unknown>>(data, 'students')
        .map(normalizeStudent)
        .map((st) => [st.id, st])
    );
    attendance = snapRows<Record<string, unknown>>(data, 'attendance')
      .map(normalizeAttendance)
      .filter((a) => a.session_id === activeSession.id && studentMap.has(a.student_id))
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

  return {
    enrollment: {
      studentRecordId: existing.id,
      classId: cls.id,
      classCode: cls.class_code,
      className: cls.name,
      nickname: existing.nickname,
      activeSessionId: activeSession?.id ?? null,
    },
    attendance,
  };
}

export async function enrollStudentAccountInClassAsync(
  account: { id: string; nama: string },
  classCodeOrName: string
): Promise<EnrolledClassInfo | null> {
  if (!isFirebaseDataStore()) {
    return enrollStudentAccountInClass(getDb(), account, classCodeOrName);
  }
  const now = new Date().toISOString();
  const txResult = await transactFirebase((data) =>
    enrollStudentAccountInSnapshot(data, account, classCodeOrName, now)
  );
  if (!txResult) return null;
  if (txResult.enrollment.activeSessionId) {
    emitToSession(txResult.enrollment.activeSessionId, 'attendance_state', {
      sessionId: txResult.enrollment.activeSessionId,
      attendance: txResult.attendance,
    });
  }
  return txResult.enrollment;
}
