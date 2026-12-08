import { NextResponse } from 'next/server';
import { z } from 'zod';
import { setSessionCookie, verifyPassword } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { jsonError, parseJsonBody } from '@/app/api/_lib/helpers';
import type { LanguageCode, TeacherSessionUser } from '@/types';

const loginSchema = z.object({
  email: z.string().trim().email('Format email tidak valid'),
  password: z.string().min(1, 'Kata sandi wajib diisi').max(128),
});

export async function POST(request: Request): Promise<NextResponse> {
  const parsed = await parseJsonBody(request, loginSchema);
  if (!parsed.ok) return parsed.response;

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const db = getDb();

  const row = db
    .prepare(
      `SELECT id, name, email, password_hash, preferred_language
       FROM teachers
       WHERE email = ? COLLATE NOCASE`
    )
    .get(normalizedEmail) as
    | {
        id: string;
        name: string;
        email: string;
        password_hash: string;
        preferred_language: LanguageCode;
      }
    | undefined;

  if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
    return jsonError('Email atau kata sandi tidak cocok.', 401);
  }

  const teacherUser: TeacherSessionUser = {
    role: 'teacher',
    id: row.id,
    name: row.name,
    email: row.email,
    preferredLanguage: row.preferred_language,
  };

  const response = NextResponse.json({ teacher: teacherUser }, { status: 200 });
  setSessionCookie(response, teacherUser, { request });
  return response;
}
