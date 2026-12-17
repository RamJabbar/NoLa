import { NextResponse } from 'next/server';
import { z } from 'zod';
import { setSessionCookie, verifyPassword } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable } from '@/lib/db/firebase-store';
import {
  eqNoCase,
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeAdminUser,
  normalizeStudentAccount,
  normalizeTeacher,
} from '@/lib/db/firebase-utils';
import { jsonError } from '@/app/api/_lib/helpers';
import {
  findLatestStudentEnrollment,
  findLatestStudentEnrollmentAsync,
  toAdminSessionUser,
  toStudentSessionUser,
  toTeacherSessionUser,
  type AdminUserDbRow,
  type StudentAccountDbRow,
  type TeacherDbRow,
} from '@/app/api/_lib/auth-service';

const loginSchema = z.object({
  isGuru: z.boolean().optional(),
  is_guru: z.boolean().optional(),
  role: z.enum(['teacher', 'student', 'admin', 'superadmin', 'management']).optional(),
  identifier: z.string().trim().optional(),
  email: z.string().trim().optional(),
  nis: z.string().trim().optional(),
  pw: z.string().optional(),
  password: z.string().optional(),
});

export async function POST(request: Request): Promise<NextResponse> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError('Body permintaan harus berupa JSON yang valid.', 400);
  }

  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError('Format login tidak valid.', 400);
  }

  const data = parsed.data;
  const rawPassword = data.password ?? data.pw ?? '';
  const identifierRaw = (data.identifier ?? data.email ?? data.nis ?? '').trim();

  if (!identifierRaw || !rawPassword) {
    return jsonError('Email / NIS dan password wajib diisi.', 400);
  }

  const useFirebase = isFirebaseDataStore();
  const db = useFirebase ? null : getDb();
  const explicitRole = data.isGuru ?? data.is_guru;
  const requestedRole = data.role;

  try {
  // Management portal login (Superadmin or Admin ONLY)
  if (
    requestedRole === 'management' ||
    requestedRole === 'admin' ||
    requestedRole === 'superadmin' ||
    (explicitRole === undefined && identifierRaw.includes('@'))
  ) {
    const adminRow = useFirebase
      ? (await listFirebaseTable<Record<string, unknown>>('admin_users'))
          .map(normalizeAdminUser)
          .find((a) => eqNoCase(a.email, identifierRaw))
      : (db!
          .prepare(
            `SELECT id, name, email, password_hash, role, created_by, created_at, updated_at
             FROM admin_users
             WHERE email = ? COLLATE NOCASE
             LIMIT 1`
          )
          .get(identifierRaw.toLowerCase()) as AdminUserDbRow | undefined);

    if (adminRow && verifyPassword(rawPassword, adminRow.password_hash)) {
      const adminUser = toAdminSessionUser(adminRow);
      const scratch = NextResponse.json({}, { status: 200 });
      const issued = setSessionCookie(scratch, adminUser, { request });

      const response = NextResponse.json(
        {
          id: adminUser.id,
          nama: adminUser.name,
          email: adminUser.email,
          role: adminUser.role,
          isSuperAdmin: adminUser.isSuperAdmin,
          isGuru: false,
          token: issued.token,
          tokenType: issued.tokenType,
          expiresIn: issued.expiresIn,
          expiresAt: issued.expiresAt,
          admin: adminUser,
          redirectTo: '/app/manajemen',
        },
        { status: 200 }
      );
      setSessionCookie(response, adminUser, {
        request,
        token: issued.token,
        ttlSeconds: issued.expiresIn,
      });
      return response;
    }

    if (
      requestedRole === 'management' ||
      requestedRole === 'admin' ||
      requestedRole === 'superadmin'
    ) {
      return jsonError('Email atau password akun manajemen tidak cocok.', 401);
    }
  }

  // Check teacher login when isGuru=true OR when no explicit role & email provided
  if (explicitRole === true || (explicitRole === undefined && identifierRaw.includes('@'))) {
    const teacherRow = useFirebase
      ? (await listFirebaseTable<Record<string, unknown>>('teachers'))
          .map(normalizeTeacher)
          .find((t) => eqNoCase(t.email, identifierRaw))
      : (db!
          .prepare(
            `SELECT id, name, email, mapel, password_hash, preferred_language, created_at, updated_at
             FROM teachers
             WHERE email = ? COLLATE NOCASE
             LIMIT 1`
          )
          .get(identifierRaw.toLowerCase()) as TeacherDbRow | undefined);

    if (teacherRow && verifyPassword(rawPassword, teacherRow.password_hash)) {
      const teacherUser = toTeacherSessionUser(teacherRow);
      const dummy = NextResponse.json({}, { status: 200 });
      const issued = setSessionCookie(dummy, teacherUser, { request });

      const response = NextResponse.json(
        {
          id: teacherRow.id,
          nama: teacherRow.name,
          email: teacherRow.email,
          mapel: teacherUser.mapel,
          isGuru: true,
          token: issued.token,
          tokenType: issued.tokenType,
          expiresIn: issued.expiresIn,
          expiresAt: issued.expiresAt,
          teacher: teacherUser,
          redirectTo: '/app/teacher',
        },
        { status: 200 }
      );
      setSessionCookie(response, teacherUser, {
        request,
        token: issued.token,
        ttlSeconds: issued.expiresIn,
      });
      return response;
    }

    if (explicitRole === true) {
      return jsonError('Email atau password guru tidak cocok.', 401);
    }
  }

  // Student login by NIS or optional email
  const cleanNis = identifierRaw.replace(/\s+/g, '');
  const studentRow = useFirebase
    ? (await listFirebaseTable<Record<string, unknown>>('student_accounts'))
        .map(normalizeStudentAccount)
        .find(
          (s) =>
            eqNoCase(s.nis, cleanNis) ||
            (s.email !== null && eqNoCase(s.email, identifierRaw))
        )
    : (db!
        .prepare(
          `SELECT id, nama, kelas, email, nis, password_hash, created_at, updated_at
           FROM student_accounts
           WHERE nis = ? COLLATE NOCASE OR email = ? COLLATE NOCASE
           LIMIT 1`
        )
        .get(cleanNis, identifierRaw.toLowerCase()) as StudentAccountDbRow | undefined);

  if (studentRow && verifyPassword(rawPassword, studentRow.password_hash)) {
    const enrollment = useFirebase
      ? await findLatestStudentEnrollmentAsync(studentRow.id)
      : findLatestStudentEnrollment(db!, studentRow.id);
    const studentUser = toStudentSessionUser(studentRow, enrollment);
    const dummy = NextResponse.json({}, { status: 200 });
    const issued = setSessionCookie(dummy, studentUser, { request });

    const redirectTo = studentUser.classId
      ? `/app/class/${encodeURIComponent(studentUser.classId)}`
      : '/app/student/classes';

    const response = NextResponse.json(
      {
        id: studentRow.id,
        nama: studentRow.nama,
        kelas: studentRow.kelas,
        email: studentRow.email,
        nis: studentRow.nis,
        isGuru: false,
        token: issued.token,
        tokenType: issued.tokenType,
        expiresIn: issued.expiresIn,
        expiresAt: issued.expiresAt,
        student: studentUser,
        redirectTo,
      },
      { status: 200 }
    );
    setSessionCookie(response, studentUser, {
      request,
      token: issued.token,
      ttlSeconds: issued.expiresIn,
    });
    return response;
  }

  return jsonError('Kredensial login tidak cocok. Periksa kembali Email/NIS dan password.', 401);
  } catch (err) {
    const fbErr = handleFirebaseRouteError(err);
    if (fbErr) return fbErr;
    throw err;
  }
}
