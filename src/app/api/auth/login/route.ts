import { NextResponse } from 'next/server';
import { z } from 'zod';
import { setSessionCookie, verifyPassword } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { jsonError } from '@/app/api/_lib/helpers';
import {
  findLatestStudentEnrollment,
  toStudentSessionUser,
  toTeacherSessionUser,
  type StudentAccountDbRow,
  type TeacherDbRow,
} from '@/app/api/_lib/auth-service';

const loginSchema = z.object({
  isGuru: z.boolean().optional(),
  is_guru: z.boolean().optional(),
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

  const db = getDb();
  const explicitRole = data.isGuru ?? data.is_guru;

  // Check teacher login when isGuru=true OR when no explicit role & email provided
  if (explicitRole === true || (explicitRole === undefined && identifierRaw.includes('@'))) {
    const teacherRow = db
      .prepare(
        `SELECT id, name, email, mapel, password_hash, preferred_language, created_at, updated_at
         FROM teachers
         WHERE email = ? COLLATE NOCASE
         LIMIT 1`
      )
      .get(identifierRaw.toLowerCase()) as TeacherDbRow | undefined;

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
  const studentRow = db
    .prepare(
      `SELECT id, nama, kelas, email, nis, password_hash, created_at, updated_at
       FROM student_accounts
       WHERE nis = ? COLLATE NOCASE OR email = ? COLLATE NOCASE
       LIMIT 1`
    )
    .get(cleanNis, identifierRaw.toLowerCase()) as StudentAccountDbRow | undefined;

  if (studentRow && verifyPassword(rawPassword, studentRow.password_hash)) {
    const enrollment = findLatestStudentEnrollment(db, studentRow.id);
    const studentUser = toStudentSessionUser(studentRow, enrollment);
    const dummy = NextResponse.json({}, { status: 200 });
    const issued = setSessionCookie(dummy, studentUser, { request });

    const redirectTo = studentUser.classCode
      ? `/app/class/${encodeURIComponent(studentUser.classCode)}`
      : '/app/join';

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
}
