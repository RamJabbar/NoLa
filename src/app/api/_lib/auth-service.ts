import type Database from 'better-sqlite3';
import { emitToSession, listSessionAttendance } from '@/app/api/_lib/helpers';
import { generateId, normalizeClassCode, sanitizeNickname } from '@/lib/security';
import type { AdminSessionUser, MapelCode, LanguageCode, StudentSessionUser, TeacherSessionUser } from '@/types';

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
 * Finds the student account's most recent classroom enrollment (if any) for quiz/board FKs.
 */
export function findLatestStudentEnrollment(
  db: Database.Database,
  accountId: string
): EnrolledClassInfo | null {
  const row = db
    .prepare(
      `SELECT s.id AS student_record_id, s.nickname, c.id AS class_id, c.class_code, c.name AS class_name,
              (SELECT sess.id FROM sessions sess WHERE sess.class_id = c.id AND sess.is_active = 1 ORDER BY sess.started_at DESC LIMIT 1) AS active_session_id
       FROM students s
       JOIN classes c ON c.id = s.class_id
       WHERE s.account_id = ?
       ORDER BY s.updated_at DESC
       LIMIT 1`
    )
    .get(accountId) as
    | {
        student_record_id: string;
        nickname: string;
        class_id: string;
        class_code: string;
        class_name: string;
        active_session_id: string | null;
      }
    | undefined;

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
  const nickname = sanitizeNickname(account.nama) || 'Siswa';

  let existing = db
    .prepare(
      `SELECT id, nickname, account_id
       FROM students
       WHERE class_id = ? AND (account_id = ? OR nickname = ? COLLATE NOCASE)
       LIMIT 1`
    )
    .get(cls.id, account.id, nickname) as
    | { id: string; nickname: string; account_id: string | null }
    | undefined;

  if (existing) {
    if (!existing.account_id) {
      db.prepare('UPDATE students SET account_id = ?, updated_at = ? WHERE id = ?').run(
        account.id,
        now,
        existing.id
      );
    }
  } else {
    const studentRecordId = generateId('student');
    db.prepare(
      `INSERT INTO students (id, class_id, account_id, nickname, pin_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?)`
    ).run(studentRecordId, cls.id, account.id, nickname, now, now);
    existing = { id: studentRecordId, nickname, account_id: account.id };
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
