import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  MIN_PASSWORD_LENGTH,
  hashPassword,
  setSessionCookie,
} from '@/lib/auth';
import { getDb } from '@/lib/db';
import { generateId, sanitizeText } from '@/lib/security';
import { jsonError, parseJsonBody } from '@/app/api/_lib/helpers';
import { mapelToLanguage, toTeacherSessionUser } from '@/app/api/_lib/auth-service';
import type { MapelCode } from '@/types';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(80, 'Nama maksimal 80 karakter'),
  email: z.string().trim().email('Format email tidak valid').max(160),
  password: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter`)
    .max(128),
  mapel: z.enum(['EN', 'ID', 'DE']).optional(),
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

  const mapel = (
    parsed.data.mapel ?? parsed.data.preferredLanguage.toUpperCase()
  ) as MapelCode;
  const preferredLanguage = mapelToLanguage(mapel);

  const id = generateId('teacher');
  const now = new Date().toISOString();
  const passwordHash = hashPassword(parsed.data.password);

  db.prepare(
    `INSERT INTO teachers (id, name, email, mapel, password_hash, preferred_language, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, cleanName, normalizedEmail, mapel, passwordHash, preferredLanguage, now, now);

  const teacherUser = toTeacherSessionUser({
    id,
    name: cleanName,
    email: normalizedEmail,
    mapel,
    preferred_language: preferredLanguage,
  });

  const scratch = NextResponse.json({}, { status: 201 });
  const issued = setSessionCookie(scratch, teacherUser, { request });

  const response = NextResponse.json(
    {
      id,
      nama: cleanName,
      email: normalizedEmail,
      mapel,
      isGuru: true,
      token: issued.token,
      tokenType: issued.tokenType,
      expiresIn: issued.expiresIn,
      expiresAt: issued.expiresAt,
      teacher: teacherUser,
    },
    { status: 201 }
  );
  setSessionCookie(response, teacherUser, {
    request,
    token: issued.token,
    ttlSeconds: issued.expiresIn,
  });
  return response;
}
