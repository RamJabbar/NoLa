import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  MIN_PASSWORD_LENGTH,
  hashPassword,
  setSessionCookie,
} from '@/lib/auth';
import { getDb } from '@/lib/db';
import { generateId, sanitizeText } from '@/lib/security';
import { jsonError } from '@/app/api/_lib/helpers';
import {
  enrollStudentAccountInClass,
  mapelToLanguage,
  toStudentSessionUser,
  toTeacherSessionUser,
} from '@/app/api/_lib/auth-service';
import type { MapelCode } from '@/types';

const VALID_MAPEL = new Set<MapelCode>(['EN', 'ID', 'DE']);

const rawRegisterSchema = z.object({
  isGuru: z.boolean().optional(),
  is_guru: z.boolean().optional(),
  nama: z.string().trim().optional(),
  name: z.string().trim().optional(),
  kelas: z.string().trim().optional(),
  nis: z.string().trim().optional(),
  email: z.string().trim().optional().nullable(),
  mapel: z.string().trim().optional(),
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

  const parsed = rawRegisterSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError('Format pendaftaran tidak valid.', 400);
  }

  const data = parsed.data;
  const isGuru = Boolean(data.isGuru ?? data.is_guru ?? false);
  const cleanNama = sanitizeText(data.nama ?? data.name ?? '', 80);
  const rawPassword = data.password ?? data.pw ?? '';

  if (cleanNama.length < 2) {
    return jsonError('Nama minimal 2 karakter.', 400);
  }

  if (rawPassword.length < MIN_PASSWORD_LENGTH || rawPassword.length > 128) {
    return jsonError(
      `Password minimal ${MIN_PASSWORD_LENGTH} karakter (maksimal 128 karakter).`,
      400
    );
  }

  const db = getDb();
  const now = new Date().toISOString();
  const passwordHash = hashPassword(rawPassword);

  if (isGuru) {
    const emailRaw = (data.email ?? '').trim().toLowerCase();
    const emailCheck = z.string().email().max(160).safeParse(emailRaw);
    if (!emailCheck.success) {
      return jsonError('Email guru wajib diisi dan harus valid.', 400);
    }

    const mapelUpper = (data.mapel ?? '').trim().toUpperCase() as MapelCode;
    if (!VALID_MAPEL.has(mapelUpper)) {
      return jsonError('Mapel guru harus salah satu dari EN, ID, atau DE.', 400);
    }

    const existingTeacher = db
      .prepare('SELECT id FROM teachers WHERE email = ? COLLATE NOCASE')
      .get(emailRaw);
    if (existingTeacher) {
      return jsonError('Email guru sudah terdaftar. Silakan login.', 409);
    }

    const id = generateId('teacher');
    const preferredLang = mapelToLanguage(mapelUpper);

    db.prepare(
      `INSERT INTO teachers (id, name, email, mapel, password_hash, preferred_language, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, cleanNama, emailRaw, mapelUpper, passwordHash, preferredLang, now, now);

    const teacherUser = toTeacherSessionUser({
      id,
      name: cleanNama,
      email: emailRaw,
      mapel: mapelUpper,
      preferred_language: preferredLang,
    });

    const issued = { token: '', tokenType: 'Bearer' as const, expiresIn: 0, expiresAt: '' };
    const response = NextResponse.json(
      {
        id,
        nama: cleanNama,
        email: emailRaw,
        mapel: mapelUpper,
        isGuru: true,
        teacher: teacherUser,
        token: issued.token,
        tokenType: issued.tokenType,
        expiresIn: issued.expiresIn,
        expiresAt: issued.expiresAt,
      },
      { status: 201 }
    );

    const cookieResult = setSessionCookie(response, teacherUser, { request });
    // Re-serialize body with issued JWT claims while preserving HTTP-only Set-Cookie header
    const finalRes = NextResponse.json(
      {
        id,
        nama: cleanNama,
        email: emailRaw,
        mapel: mapelUpper,
        isGuru: true,
        token: cookieResult.token,
        tokenType: cookieResult.tokenType,
        expiresIn: cookieResult.expiresIn,
        expiresAt: cookieResult.expiresAt,
        teacher: teacherUser,
      },
      { status: 201 }
    );
    setSessionCookie(finalRes, teacherUser, {
      request,
      token: cookieResult.token,
      ttlSeconds: cookieResult.expiresIn,
    });
    return finalRes;
  }

  // Student registration (isGuru = false)
  const cleanKelas = sanitizeText(data.kelas ?? '', 60);
  const cleanNis = sanitizeText(data.nis ?? '', 40).replace(/\s+/g, '');
  const optionalEmailRaw = data.email ? data.email.trim().toLowerCase() : '';

  if (cleanKelas.length < 1) {
    return jsonError('Kelas siswa wajib diisi.', 400);
  }
  if (cleanNis.length < 3) {
    return jsonError('NIS wajib diisi minimal 3 karakter.', 400);
  }

  let verifiedEmail: string | null = null;
  if (optionalEmailRaw) {
    const emailCheck = z.string().email().max(160).safeParse(optionalEmailRaw);
    if (!emailCheck.success) {
      return jsonError('Format email opsional tidak valid.', 400);
    }
    const existingStudentEmail = db
      .prepare('SELECT id FROM student_accounts WHERE email = ? COLLATE NOCASE')
      .get(optionalEmailRaw);
    if (existingStudentEmail) {
      return jsonError('Email sudah digunakan oleh akun siswa lain.', 409);
    }
    verifiedEmail = optionalEmailRaw;
  }

  const existingNis = db
    .prepare('SELECT id FROM student_accounts WHERE nis = ? COLLATE NOCASE')
    .get(cleanNis);
  if (existingNis) {
    return jsonError('NIS sudah terdaftar. Silakan login dengan akun Anda.', 409);
  }

  const accountId = generateId('stuacct');
  db.prepare(
    `INSERT INTO student_accounts (id, nama, kelas, email, nis, password_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(accountId, cleanNama, cleanKelas, verifiedEmail, cleanNis, passwordHash, now, now);

  // If kelas matches a live classroom code/name, automatically enroll student
  const enrollment = enrollStudentAccountInClass(
    db,
    { id: accountId, nama: cleanNama },
    cleanKelas
  );

  const studentUser = toStudentSessionUser(
    {
      id: accountId,
      nama: cleanNama,
      kelas: cleanKelas,
      email: verifiedEmail,
      nis: cleanNis,
    },
    enrollment
  );

  const response = NextResponse.json({ ok: true }, { status: 201 });
  const cookieResult = setSessionCookie(response, studentUser, { request });

  const finalRes = NextResponse.json(
    {
      id: accountId,
      nama: cleanNama,
      kelas: cleanKelas,
      email: verifiedEmail,
      nis: cleanNis,
      isGuru: false,
      token: cookieResult.token,
      tokenType: cookieResult.tokenType,
      expiresIn: cookieResult.expiresIn,
      expiresAt: cookieResult.expiresAt,
      student: studentUser,
    },
    { status: 201 }
  );
  setSessionCookie(finalRes, studentUser, {
    request,
    token: cookieResult.token,
    ttlSeconds: cookieResult.expiresIn,
  });
  return finalRes;
}
