import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  MIN_PASSWORD_LENGTH,
  hashPassword,
  signPasswordResetToken,
  verifyPasswordResetToken,
} from '@/lib/auth';
import { getDb } from '@/lib/db';
import { jsonError } from '@/app/api/_lib/helpers';

const resetRequestSchema = z.object({
  action: z.literal('request'),
  email: z.string().trim().email('Format email tidak valid'),
});

const resetConfirmSchema = z.object({
  action: z.literal('confirm'),
  email: z.string().trim().email('Format email tidak valid'),
  token: z.string().trim().min(10, 'Token reset tidak valid'),
  password: z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Password baru minimal ${MIN_PASSWORD_LENGTH} karakter`)
    .max(128),
});

export async function POST(request: Request): Promise<NextResponse> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError('Body permintaan harus berupa JSON yang valid.', 400);
  }

  const db = getDb();
  const actionObj = raw as { action?: string } | null;

  if (actionObj?.action === 'confirm') {
    const parsed = resetConfirmSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? 'Data reset tidak valid.', 400);
    }

    const email = parsed.data.email.toLowerCase();
    const teacher = db
      .prepare('SELECT id, email, password_hash FROM teachers WHERE email = ? COLLATE NOCASE')
      .get(email) as { id: string; email: string; password_hash: string } | undefined;

    if (teacher) {
      const claims = verifyPasswordResetToken(parsed.data.token, teacher.password_hash);
      if (!claims || claims.sub !== teacher.id || claims.email !== email) {
        return jsonError('Token reset password tidak valid atau sudah kedaluwarsa.', 400);
      }
      db.prepare('UPDATE teachers SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        hashPassword(parsed.data.password),
        new Date().toISOString(),
        teacher.id
      );
      return NextResponse.json({ ok: true, isGuru: true }, { status: 200 });
    }

    const student = db
      .prepare('SELECT id, email, password_hash FROM student_accounts WHERE email = ? COLLATE NOCASE')
      .get(email) as { id: string; email: string; password_hash: string } | undefined;

    if (student) {
      const claims = verifyPasswordResetToken(parsed.data.token, student.password_hash);
      if (!claims || claims.sub !== student.id || claims.email !== email) {
        return jsonError('Token reset password tidak valid atau sudah kedaluwarsa.', 400);
      }
      db.prepare('UPDATE student_accounts SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        hashPassword(parsed.data.password),
        new Date().toISOString(),
        student.id
      );
      return NextResponse.json({ ok: true, isGuru: false }, { status: 200 });
    }

    return jsonError('Akun dengan email tersebut tidak ditemukan.', 404);
  }

  const parsed = resetRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Email tidak valid.', 400);
  }

  const email = parsed.data.email.toLowerCase();
  const teacher = db
    .prepare('SELECT id, email, password_hash FROM teachers WHERE email = ? COLLATE NOCASE')
    .get(email) as { id: string; email: string; password_hash: string } | undefined;

  if (teacher) {
    const resetToken = signPasswordResetToken({
      id: teacher.id,
      role: 'teacher',
      email: teacher.email,
      passwordHash: teacher.password_hash,
    });
    return NextResponse.json({ ok: true, resetToken, expiresIn: 900 }, { status: 200 });
  }

  const student = db
    .prepare('SELECT id, email, password_hash FROM student_accounts WHERE email = ? COLLATE NOCASE')
    .get(email) as { id: string; email: string; password_hash: string } | undefined;

  if (student && student.email) {
    const resetToken = signPasswordResetToken({
      id: student.id,
      role: 'student',
      email: student.email,
      passwordHash: student.password_hash,
    });
    return NextResponse.json({ ok: true, resetToken, expiresIn: 900 }, { status: 200 });
  }

  return jsonError('Tidak ada akun terdaftar dengan email tersebut.', 404);
}
