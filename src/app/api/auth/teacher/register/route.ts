import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hashPassword, setSessionCookie } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { generateId, sanitizeText } from '@/lib/security';
import { jsonError, parseJsonBody } from '@/app/api/_lib/helpers';
import type { TeacherSessionUser } from '@/types';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(80, 'Nama maksimal 80 karakter'),
  email: z.string().trim().email('Format email tidak valid').max(160),
  password: z.string().min(6, 'Kata sandi minimal 6 karakter').max(128),
  preferredLanguage: z.enum(['id', 'en', 'de']).optional().default('id'),
});

export async function POST(request: Request): Promise<NextResponse> {
  const parsed = await parseJsonBody(request, registerSchema);
  if (!parsed.ok) return parsed.response;

  const cleanName = sanitizeText(parsed.data.name, 80);
  const normalizedEmail = parsed.data.email.trim().toLowerCase();

  if (cleanName.length < 2) {
    return jsonError('Nama guru minimal 2 karakter.', 400);
  }

  const db = getDb();
  const existing = db
    .prepare('SELECT id FROM teachers WHERE email = ? COLLATE NOCASE')
    .get(normalizedEmail);
  if (existing) {
    return jsonError('Email sudah terdaftar. Silakan masuk dengan akun Anda.', 409);
  }

  const id = generateId('teacher');
  const now = new Date().toISOString();
  const passwordHash = hashPassword(parsed.data.password);

  db.prepare(
    `INSERT INTO teachers (id, name, email, password_hash, preferred_language, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, cleanName, normalizedEmail, passwordHash, parsed.data.preferredLanguage, now, now);

  const teacherUser: TeacherSessionUser = {
    role: 'teacher',
    id,
    name: cleanName,
    email: normalizedEmail,
    preferredLanguage: parsed.data.preferredLanguage,
  };

  const response = NextResponse.json({ teacher: teacherUser }, { status: 201 });
  setSessionCookie(response, teacherUser, { request });
  return response;
}
