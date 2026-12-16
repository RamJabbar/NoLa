import type Database from 'better-sqlite3';
import { z } from 'zod';
import {
  MIN_PASSWORD_LENGTH,
  hashPassword,
  hashPasswordBatch,
} from '@/lib/auth';
import { DEFAULT_POINT_WEIGHTS, getDb } from '@/lib/db';
import { listFirebaseTable, transactFirebase } from '@/lib/db/firebase-store';
import {
  cascadeDeleteAdminUser,
  cascadeDeleteClass,
  cascadeDeleteStudentAccount,
  cascadeDeleteTeacher,
  eqNoCase,
  isFirebaseDataStore,
  normalizeAdminUser,
  normalizeClass,
  normalizeStudent,
  normalizeStudentAccount,
  normalizeTeacher,
  snapGet,
  snapPut,
  snapRows,
} from '@/lib/db/firebase-utils';
import {
  generateClassCode,
  generateId,
  sanitizeText,
} from '@/lib/security';
import {
  enrollStudentAccountInClass,
  enrollStudentAccountInSnapshot,
  mapelToLanguage,
} from '@/app/api/_lib/auth-service';
import { emitToSession } from '@/app/api/_lib/helpers';
import type { AdminSessionUser, AttendanceRecord, MapelCode } from '@/types';

export class ManagementError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const VALID_MAPEL = new Set<MapelCode>(['EN', 'ID', 'DE']);

export interface ProvisionResult {
  action: 'create_admin' | 'create_teacher' | 'create_student' | 'create_class';
  status: 'created' | 'skipped' | 'error';
  id?: string;
  identifier?: string;
  detail: string;
  data?: Record<string, unknown>;
}

export function createManagedAccount(
  db: Database.Database,
  actor: AdminSessionUser,
  input: {
    role: 'superadmin' | 'admin' | 'teacher' | 'student';
    nama: string;
    email?: string | null;
    password: string;
    mapel?: string;
    kelas?: string;
    nis?: string;
  },
  options?: { fastHash?: boolean; onDuplicate?: 'throw' | 'skip' }
): ProvisionResult {
  const cleanNama = sanitizeText(input.nama, 80);
  if (cleanNama.length < 1) {
    throw new ManagementError('Nama wajib diisi.', 400);
  }

  if (!input.password || input.password.length < MIN_PASSWORD_LENGTH || input.password.length > 128) {
    throw new ManagementError(
      `Password wajib minimal ${MIN_PASSWORD_LENGTH} karakter.`,
      400
    );
  }

  const hashFn = options?.fastHash ? hashPasswordBatch : hashPassword;
  const now = new Date().toISOString();

  if (input.role === 'superadmin') {
    throw new ManagementError(
      'Superadmin dibatasi maksimal 2 akun sistem dan tidak dapat ditambah lagi.',
      403
    );
  }

  if (input.role === 'admin') {
    if (actor.role !== 'superadmin') {
      throw new ManagementError('Hanya Superadmin yang dapat membuat akun Admin.', 403);
    }

    const email = (input.email ?? '').trim().toLowerCase();
    if (!z.string().email().max(160).safeParse(email).success) {
      throw new ManagementError('Email admin wajib diisi dan valid.', 400);
    }

    const exists = db
      .prepare('SELECT id FROM admin_users WHERE email = ? COLLATE NOCASE')
      .get(email) as { id: string } | undefined;
    if (exists) {
      if (options?.onDuplicate === 'skip') {
        return {
          action: 'create_admin',
          status: 'skipped',
          identifier: email,
          detail: `Email admin ${email} sudah terdaftar.`,
        };
      }
      throw new ManagementError(`Email admin ${email} sudah terdaftar.`, 409);
    }

    const id = generateId('admin');
    db.prepare(
      `INSERT INTO admin_users (id, name, email, password_hash, role, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'admin', ?, ?, ?)`
    ).run(id, cleanNama, email, hashFn(input.password), actor.id, now, now);

    return {
      action: 'create_admin',
      status: 'created',
      id,
      identifier: email,
      detail: `Admin ${cleanNama} (${email}) dibuat.`,
      data: { id, nama: cleanNama, email, role: 'admin' },
    };
  }

  if (input.role === 'teacher') {
    const email = (input.email ?? '').trim().toLowerCase();
    if (!z.string().email().max(160).safeParse(email).success) {
      throw new ManagementError('Email guru wajib diisi dan valid.', 400);
    }
    const mapel = (input.mapel ?? 'DE').trim().toUpperCase() as MapelCode;
    if (!VALID_MAPEL.has(mapel)) {
      throw new ManagementError('Mapel guru harus salah satu dari EN, ID, atau DE.', 400);
    }

    const exists = db
      .prepare('SELECT id FROM teachers WHERE email = ? COLLATE NOCASE')
      .get(email) as { id: string } | undefined;
    if (exists) {
      if (options?.onDuplicate === 'skip') {
        return {
          action: 'create_teacher',
          status: 'skipped',
          identifier: email,
          detail: `Email guru ${email} sudah terdaftar.`,
        };
      }
      throw new ManagementError(`Email guru ${email} sudah terdaftar.`, 409);
    }

    const id = generateId('teacher');
    const preferredLang = mapelToLanguage(mapel);
    db.prepare(
      `INSERT INTO teachers (id, name, email, mapel, password_hash, preferred_language, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, cleanNama, email, mapel, hashFn(input.password), preferredLang, now, now);

    return {
      action: 'create_teacher',
      status: 'created',
      id,
      identifier: email,
      detail: `Guru ${cleanNama} (${email}, ${mapel}) dibuat.`,
      data: { id, nama: cleanNama, email, mapel, isGuru: true },
    };
  }

  // Student account creation
  const cleanKelas = sanitizeText(input.kelas ?? '', 60);
  const cleanNis = sanitizeText(input.nis ?? '', 40).replace(/\s+/g, '');
  const optionalEmail = input.email ? input.email.trim().toLowerCase() : '';

  if (cleanKelas.length < 1) {
    throw new ManagementError('Kelas siswa wajib diisi.', 400);
  }
  if (cleanNis.length < 3) {
    throw new ManagementError('NIS siswa wajib diisi minimal 3 karakter.', 400);
  }

  let verifiedEmail: string | null = null;
  if (optionalEmail) {
    if (!z.string().email().max(160).safeParse(optionalEmail).success) {
      throw new ManagementError('Format email siswa tidak valid.', 400);
    }
    const emailTaken = db
      .prepare('SELECT id FROM student_accounts WHERE email = ? COLLATE NOCASE')
      .get(optionalEmail);
    if (emailTaken) {
      if (options?.onDuplicate === 'skip') {
        return {
          action: 'create_student',
          status: 'skipped',
          identifier: optionalEmail,
          detail: `Email siswa ${optionalEmail} sudah terdaftar.`,
        };
      }
      throw new ManagementError(`Email siswa ${optionalEmail} sudah digunakan.`, 409);
    }
    verifiedEmail = optionalEmail;
  }

  const nisTaken = db
    .prepare('SELECT id FROM student_accounts WHERE nis = ? COLLATE NOCASE')
    .get(cleanNis);
  if (nisTaken) {
    if (options?.onDuplicate === 'skip') {
      return {
        action: 'create_student',
        status: 'skipped',
        identifier: cleanNis,
        detail: `NIS ${cleanNis} sudah terdaftar.`,
      };
    }
    throw new ManagementError(`NIS ${cleanNis} sudah terdaftar.`, 409);
  }

  const id = generateId('stuacct');
  db.prepare(
    `INSERT INTO student_accounts (id, nama, kelas, email, nis, password_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, cleanNama, cleanKelas, verifiedEmail, cleanNis, hashFn(input.password), now, now);

  enrollStudentAccountInClass(db, { id, nama: cleanNama }, cleanKelas);

  return {
    action: 'create_student',
    status: 'created',
    id,
    identifier: cleanNis,
    detail: `Siswa ${cleanNama} (NIS ${cleanNis}, kelas ${cleanKelas}) dibuat.`,
    data: { id, nama: cleanNama, kelas: cleanKelas, nis: cleanNis, email: verifiedEmail, isGuru: false },
  };
}

export function createManagedClass(
  db: Database.Database,
  input: {
    name: string;
    description?: string;
    language?: string;
    teacherId?: string;
    teacherEmail?: string;
  }
): ProvisionResult {
  const cleanName = sanitizeText(input.name, 100);
  if (cleanName.length < 2) {
    throw new ManagementError('Nama kelas minimal 2 karakter.', 400);
  }

  const rawLang = (input.language ?? 'de').trim().toLowerCase();
  const language = rawLang === 'id' || rawLang === 'en' || rawLang === 'de' ? rawLang : 'de';

  let teacherRow: { id: string; name: string } | undefined;
  if (input.teacherId) {
    teacherRow = db
      .prepare('SELECT id, name FROM teachers WHERE id = ?')
      .get(input.teacherId) as { id: string; name: string } | undefined;
  } else if (input.teacherEmail) {
    teacherRow = db
      .prepare('SELECT id, name FROM teachers WHERE email = ? COLLATE NOCASE')
      .get(input.teacherEmail.trim().toLowerCase()) as { id: string; name: string } | undefined;
  } else {
    teacherRow = db
      .prepare('SELECT id, name FROM teachers ORDER BY created_at ASC LIMIT 1')
      .get() as { id: string; name: string } | undefined;
  }

  if (!teacherRow) {
    throw new ManagementError('Guru pengampu kelas belum tersedia. Buat akun guru terlebih dahulu.', 400);
  }

  let classCode = '';
  for (let i = 0; i < 12; i++) {
    const cand = generateClassCode(6);
    if (!db.prepare('SELECT id FROM classes WHERE class_code = ? COLLATE NOCASE').get(cand)) {
      classCode = cand;
      break;
    }
  }
  if (!classCode) {
    throw new ManagementError('Gagal membuat kode kelas unik.', 500);
  }

  const classId = generateId('class');
  const sessionId = generateId('session');
  const now = new Date().toISOString();
  const cleanDesc = sanitizeText(input.description ?? '', 400);

  db.prepare(
    `INSERT INTO classes (
       id, teacher_id, name, description, language, class_code,
       leaderboard_enabled, point_weights_json, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
  ).run(
    classId,
    teacherRow.id,
    cleanName,
    cleanDesc,
    language,
    classCode,
    JSON.stringify(DEFAULT_POINT_WEIGHTS),
    now,
    now
  );

  db.prepare(
    `INSERT INTO sessions (
       id, class_id, title, board_state_json, active_quiz_json,
       edit_lock_student_id, edit_requests_json, is_active,
       started_at, ended_at, updated_at
     ) VALUES (?, ?, ?, '[]', NULL, NULL, '[]', 1, ?, NULL, ?)`
  ).run(sessionId, classId, `Pertemuan 1 — ${cleanName}`, now, now);

  return {
    action: 'create_class',
    status: 'created',
    id: classId,
    identifier: classCode,
    detail: `Kelas "${cleanName}" (${classCode}) dibuat untuk ${teacherRow.name}.`,
    data: { id: classId, name: cleanName, classCode, language, teacherName: teacherRow.name },
  };
}

export function deleteManagedEntity(
  db: Database.Database,
  actor: AdminSessionUser,
  entityType: 'admin' | 'teacher' | 'student' | 'class',
  id: string
): void {
  if (entityType === 'admin') {
    if (actor.role !== 'superadmin') {
      throw new ManagementError('Hanya Superadmin yang dapat menghapus akun Admin.', 403);
    }
    const target = db
      .prepare('SELECT id, role FROM admin_users WHERE id = ?')
      .get(id) as { id: string; role: string } | undefined;
    if (!target) throw new ManagementError('Akun admin tidak ditemukan.', 404);
    if (target.role === 'superadmin') {
      throw new ManagementError('Akun Superadmin sistem tidak dapat dihapus.', 403);
    }
    if (target.id === actor.id) {
      throw new ManagementError('Tidak dapat menghapus akun yang sedang aktif.', 400);
    }
    db.prepare('DELETE FROM admin_users WHERE id = ?').run(id);
    return;
  }

  if (entityType === 'teacher') {
    const info = db.prepare('DELETE FROM teachers WHERE id = ?').run(id);
    if (info.changes === 0) throw new ManagementError('Akun guru tidak ditemukan.', 404);
    return;
  }

  if (entityType === 'student') {
    const info = db.prepare('DELETE FROM student_accounts WHERE id = ?').run(id);
    if (info.changes === 0) throw new ManagementError('Akun siswa tidak ditemukan.', 404);
    return;
  }

  const info = db.prepare('DELETE FROM classes WHERE id = ?').run(id);
  if (info.changes === 0) throw new ManagementError('Kelas tidak ditemukan.', 404);
}

export function getAdminOverview(db: Database.Database, actor: AdminSessionUser) {
  const admins = db
    .prepare(
      `SELECT id, name, email, role, created_at
       FROM admin_users
       ORDER BY CASE role WHEN 'superadmin' THEN 0 ELSE 1 END, created_at ASC`
    )
    .all();

  const teachers = db
    .prepare(
      `SELECT id, name, email, mapel, preferred_language, created_at
       FROM teachers
       ORDER BY created_at DESC`
    )
    .all();

  const students = db
    .prepare(
      `SELECT id, nama, kelas, email, nis, created_at
       FROM student_accounts
       ORDER BY created_at DESC`
    )
    .all();

  const classes = db
    .prepare(
      `SELECT c.id, c.name, c.description, c.language, c.class_code, c.teacher_id,
              t.name AS teacher_name, t.email AS teacher_email,
              (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS student_count,
              c.created_at
       FROM classes c
       LEFT JOIN teachers t ON t.id = c.teacher_id
       ORDER BY c.created_at DESC`
    )
    .all();

  return {
    actor,
    superadminCount: admins.filter((a) => (a as { role: string }).role === 'superadmin').length,
    maxSuperadminCount: 2,
    counts: {
      admins: admins.length,
      teachers: teachers.length,
      students: students.length,
      classes: classes.length,
    },
    admins,
    teachers,
    students,
    classes,
  };
}

export async function createManagedAccountAsync(
  actor: AdminSessionUser,
  input: {
    role: 'superadmin' | 'admin' | 'teacher' | 'student';
    nama: string;
    email?: string | null;
    password: string;
    mapel?: string;
    kelas?: string;
    nis?: string;
  },
  options?: { fastHash?: boolean; onDuplicate?: 'throw' | 'skip' }
): Promise<ProvisionResult> {
  if (!isFirebaseDataStore()) {
    return createManagedAccount(getDb(), actor, input, options);
  }

  const cleanNama = sanitizeText(input.nama, 80);
  if (cleanNama.length < 1) {
    throw new ManagementError('Nama wajib diisi.', 400);
  }
  if (!input.password || input.password.length < MIN_PASSWORD_LENGTH || input.password.length > 128) {
    throw new ManagementError(
      `Password wajib minimal ${MIN_PASSWORD_LENGTH} karakter.`,
      400
    );
  }
  if (input.role === 'superadmin') {
    throw new ManagementError(
      'Superadmin dibatasi maksimal 2 akun sistem dan tidak dapat ditambah lagi.',
      403
    );
  }

  const hashFn = options?.fastHash ? hashPasswordBatch : hashPassword;
  const now = new Date().toISOString();

  if (input.role === 'admin') {
    if (actor.role !== 'superadmin') {
      throw new ManagementError('Hanya Superadmin yang dapat membuat akun Admin.', 403);
    }
    const email = (input.email ?? '').trim().toLowerCase();
    if (!z.string().email().max(160).safeParse(email).success) {
      throw new ManagementError('Email admin wajib diisi dan valid.', 400);
    }
    const passwordHash = hashFn(input.password);
    return transactFirebase((data) => {
      const admins = snapRows<Record<string, unknown>>(data, 'admin_users').map(normalizeAdminUser);
      const exists = admins.find((a) => eqNoCase(a.email, email));
      if (exists) {
        if (options?.onDuplicate === 'skip') {
          return {
            action: 'create_admin' as const,
            status: 'skipped' as const,
            identifier: email,
            detail: `Email admin ${email} sudah terdaftar.`,
          };
        }
        throw new ManagementError(`Email admin ${email} sudah terdaftar.`, 409);
      }
      const id = generateId('admin');
      snapPut(data, 'admin_users', [id], {
        id,
        name: cleanNama,
        email,
        password_hash: passwordHash,
        role: 'admin',
        created_by: actor.id,
        created_at: now,
        updated_at: now,
      });
      return {
        action: 'create_admin' as const,
        status: 'created' as const,
        id,
        identifier: email,
        detail: `Admin ${cleanNama} (${email}) dibuat.`,
        data: { id, nama: cleanNama, email, role: 'admin' },
      };
    });
  }

  if (input.role === 'teacher') {
    const email = (input.email ?? '').trim().toLowerCase();
    if (!z.string().email().max(160).safeParse(email).success) {
      throw new ManagementError('Email guru wajib diisi dan valid.', 400);
    }
    const mapel = (input.mapel ?? 'DE').trim().toUpperCase() as MapelCode;
    if (!VALID_MAPEL.has(mapel)) {
      throw new ManagementError('Mapel guru harus salah satu dari EN, ID, atau DE.', 400);
    }
    const preferredLang = mapelToLanguage(mapel);
    const passwordHash = hashFn(input.password);
    return transactFirebase((data) => {
      const teachers = snapRows<Record<string, unknown>>(data, 'teachers').map(normalizeTeacher);
      if (teachers.some((t) => eqNoCase(t.email, email))) {
        if (options?.onDuplicate === 'skip') {
          return {
            action: 'create_teacher' as const,
            status: 'skipped' as const,
            identifier: email,
            detail: `Email guru ${email} sudah terdaftar.`,
          };
        }
        throw new ManagementError(`Email guru ${email} sudah terdaftar.`, 409);
      }
      const id = generateId('teacher');
      snapPut(data, 'teachers', [id], {
        id,
        name: cleanNama,
        email,
        mapel,
        password_hash: passwordHash,
        preferred_language: preferredLang,
        created_at: now,
        updated_at: now,
      });
      return {
        action: 'create_teacher' as const,
        status: 'created' as const,
        id,
        identifier: email,
        detail: `Guru ${cleanNama} (${email}, ${mapel}) dibuat.`,
        data: { id, nama: cleanNama, email, mapel, isGuru: true },
      };
    });
  }

  const cleanKelas = sanitizeText(input.kelas ?? '', 60);
  const cleanNis = sanitizeText(input.nis ?? '', 40).replace(/\s+/g, '');
  const optionalEmail = input.email ? input.email.trim().toLowerCase() : '';

  if (cleanKelas.length < 1) {
    throw new ManagementError('Kelas siswa wajib diisi.', 400);
  }
  if (cleanNis.length < 3) {
    throw new ManagementError('NIS siswa wajib diisi minimal 3 karakter.', 400);
  }

  let verifiedEmail: string | null = null;
  if (optionalEmail) {
    if (!z.string().email().max(160).safeParse(optionalEmail).success) {
      throw new ManagementError('Format email siswa tidak valid.', 400);
    }
    verifiedEmail = optionalEmail;
  }

  const passwordHash = hashFn(input.password);
  const txResult = await transactFirebase<{
    result: ProvisionResult;
    sessionAttendance?: { sessionId: string; attendance: AttendanceRecord[] };
  }>((data) => {
    const accounts = snapRows<Record<string, unknown>>(data, 'student_accounts').map(
      normalizeStudentAccount
    );
    if (verifiedEmail && accounts.some((a) => a.email && eqNoCase(a.email, verifiedEmail))) {
      if (options?.onDuplicate === 'skip') {
        return {
          result: {
            action: 'create_student',
            status: 'skipped',
            identifier: verifiedEmail,
            detail: `Email siswa ${verifiedEmail} sudah terdaftar.`,
          },
        };
      }
      throw new ManagementError(`Email siswa ${verifiedEmail} sudah digunakan.`, 409);
    }
    if (accounts.some((a) => eqNoCase(a.nis, cleanNis))) {
      if (options?.onDuplicate === 'skip') {
        return {
          result: {
            action: 'create_student',
            status: 'skipped',
            identifier: cleanNis,
            detail: `NIS ${cleanNis} sudah terdaftar.`,
          },
        };
      }
      throw new ManagementError(`NIS ${cleanNis} sudah terdaftar.`, 409);
    }

    const id = generateId('stuacct');
    snapPut(data, 'student_accounts', [id], {
      id,
      nama: cleanNama,
      kelas: cleanKelas,
      email: verifiedEmail,
      nis: cleanNis,
      password_hash: passwordHash,
      created_at: now,
      updated_at: now,
    });

    const enrolled = enrollStudentAccountInSnapshot(data, { id, nama: cleanNama }, cleanKelas, now);
    return {
      result: {
        action: 'create_student',
        status: 'created',
        id,
        identifier: cleanNis,
        detail: `Siswa ${cleanNama} (NIS ${cleanNis}, kelas ${cleanKelas}) dibuat.`,
        data: { id, nama: cleanNama, kelas: cleanKelas, nis: cleanNis, email: verifiedEmail, isGuru: false },
      },
      sessionAttendance: enrolled?.enrollment.activeSessionId
        ? {
            sessionId: enrolled.enrollment.activeSessionId,
            attendance: enrolled.attendance,
          }
        : undefined,
    };
  });

  if (txResult.sessionAttendance) {
    emitToSession(txResult.sessionAttendance.sessionId, 'attendance_state', {
      sessionId: txResult.sessionAttendance.sessionId,
      attendance: txResult.sessionAttendance.attendance,
    });
  }
  return txResult.result;
}

export async function createManagedClassAsync(input: {
  name: string;
  description?: string;
  language?: string;
  teacherId?: string;
  teacherEmail?: string;
}): Promise<ProvisionResult> {
  if (!isFirebaseDataStore()) {
    return createManagedClass(getDb(), input);
  }
  const cleanName = sanitizeText(input.name, 100);
  if (cleanName.length < 2) {
    throw new ManagementError('Nama kelas minimal 2 karakter.', 400);
  }
  const rawLang = (input.language ?? 'de').trim().toLowerCase();
  const language = rawLang === 'id' || rawLang === 'en' || rawLang === 'de' ? rawLang : 'de';
  const now = new Date().toISOString();
  const cleanDesc = sanitizeText(input.description ?? '', 400);

  return transactFirebase((data) => {
    const teachers = snapRows<Record<string, unknown>>(data, 'teachers')
      .map(normalizeTeacher)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    let teacherRow = input.teacherId
      ? teachers.find((t) => t.id === input.teacherId)
      : input.teacherEmail
      ? teachers.find((t) => eqNoCase(t.email, input.teacherEmail!.trim()))
      : teachers[0];

    if (!teacherRow) {
      throw new ManagementError(
        'Guru pengampu kelas belum tersedia. Buat akun guru terlebih dahulu.',
        400
      );
    }

    const classes = snapRows<Record<string, unknown>>(data, 'classes').map(normalizeClass);
    let classCode = '';
    for (let i = 0; i < 12; i++) {
      const cand = generateClassCode(6);
      if (!classes.some((c) => eqNoCase(c.class_code, cand))) {
        classCode = cand;
        break;
      }
    }
    if (!classCode) {
      throw new ManagementError('Gagal membuat kode kelas unik.', 500);
    }

    const classId = generateId('class');
    const sessionId = generateId('session');
    snapPut(data, 'classes', [classId], {
      id: classId,
      teacher_id: teacherRow.id,
      name: cleanName,
      description: cleanDesc,
      language,
      class_code: classCode,
      leaderboard_enabled: 0,
      point_weights_json: JSON.stringify(DEFAULT_POINT_WEIGHTS),
      created_at: now,
      updated_at: now,
    });
    snapPut(data, 'sessions', [sessionId], {
      id: sessionId,
      class_id: classId,
      title: `Pertemuan 1 — ${cleanName}`,
      board_state_json: '[]',
      edit_requests_json: '[]',
      is_active: 1,
      started_at: now,
      updated_at: now,
    });

    return {
      action: 'create_class' as const,
      status: 'created' as const,
      id: classId,
      identifier: classCode,
      detail: `Kelas "${cleanName}" (${classCode}) dibuat untuk ${teacherRow.name}.`,
      data: { id: classId, name: cleanName, classCode, language, teacherName: teacherRow.name },
    };
  });
}

export async function deleteManagedEntityAsync(
  actor: AdminSessionUser,
  entityType: 'admin' | 'teacher' | 'student' | 'class',
  id: string
): Promise<void> {
  if (!isFirebaseDataStore()) {
    deleteManagedEntity(getDb(), actor, entityType, id);
    return;
  }

  await transactFirebase((data) => {
    if (entityType === 'admin') {
      if (actor.role !== 'superadmin') {
        throw new ManagementError('Hanya Superadmin yang dapat menghapus akun Admin.', 403);
      }
      const rawTarget = snapGet<Record<string, unknown>>(data, 'admin_users', [id]);
      if (!rawTarget) throw new ManagementError('Akun admin tidak ditemukan.', 404);
      const target = normalizeAdminUser(rawTarget);
      if (target.role === 'superadmin') {
        throw new ManagementError('Akun Superadmin sistem tidak dapat dihapus.', 403);
      }
      if (target.id === actor.id) {
        throw new ManagementError('Tidak dapat menghapus akun yang sedang aktif.', 400);
      }
      cascadeDeleteAdminUser(data, id);
      return;
    }

    if (entityType === 'teacher') {
      if (!cascadeDeleteTeacher(data, id)) {
        throw new ManagementError('Akun guru tidak ditemukan.', 404);
      }
      return;
    }

    if (entityType === 'student') {
      if (!cascadeDeleteStudentAccount(data, id)) {
        throw new ManagementError('Akun siswa tidak ditemukan.', 404);
      }
      return;
    }

    if (!cascadeDeleteClass(data, id)) {
      throw new ManagementError('Kelas tidak ditemukan.', 404);
    }
  });
}

export async function getAdminOverviewAsync(actor: AdminSessionUser) {
  if (!isFirebaseDataStore()) {
    return getAdminOverview(getDb(), actor);
  }

  const [rawAdmins, rawTeachers, rawAccounts, rawClasses, rawStudents] = await Promise.all([
    listFirebaseTable<Record<string, unknown>>('admin_users'),
    listFirebaseTable<Record<string, unknown>>('teachers'),
    listFirebaseTable<Record<string, unknown>>('student_accounts'),
    listFirebaseTable<Record<string, unknown>>('classes'),
    listFirebaseTable<Record<string, unknown>>('students'),
  ]);

  const admins = rawAdmins
    .map(normalizeAdminUser)
    .sort((a, b) => {
      const ra = a.role === 'superadmin' ? 0 : 1;
      const rb = b.role === 'superadmin' ? 0 : 1;
      return ra - rb || a.created_at.localeCompare(b.created_at);
    })
    .map(({ id, name, email, role, created_at }) => ({ id, name, email, role, created_at }));

  const teachersList = rawTeachers.map(normalizeTeacher);
  const teacherMap = new Map(teachersList.map((t) => [t.id, t]));

  const teachers = teachersList
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(({ id, name, email, mapel, preferred_language, created_at }) => ({
      id,
      name,
      email,
      mapel,
      preferred_language,
      created_at,
    }));

  const students = rawAccounts
    .map(normalizeStudentAccount)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map(({ id, nama, kelas, email, nis, created_at }) => ({
      id,
      nama,
      kelas,
      email,
      nis,
      created_at,
    }));

  const studentCountsByClass = new Map<string, number>();
  for (const s of rawStudents.map(normalizeStudent)) {
    studentCountsByClass.set(s.class_id, (studentCountsByClass.get(s.class_id) ?? 0) + 1);
  }

  const classes = rawClasses
    .map(normalizeClass)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((c) => {
      const t = teacherMap.get(c.teacher_id);
      return {
        id: c.id,
        name: c.name,
        description: c.description,
        language: c.language,
        class_code: c.class_code,
        teacher_id: c.teacher_id,
        teacher_name: t?.name ?? null,
        teacher_email: t?.email ?? null,
        student_count: studentCountsByClass.get(c.id) ?? 0,
        created_at: c.created_at,
      };
    });

  return {
    actor,
    superadminCount: admins.filter((a) => a.role === 'superadmin').length,
    maxSuperadminCount: 2,
    counts: {
      admins: admins.length,
      teachers: teachers.length,
      students: students.length,
      classes: classes.length,
    },
    admins,
    teachers,
    students,
    classes,
  };
}
