import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { MIN_PASSWORD_LENGTH, hashPassword } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { transactFirebase } from '@/lib/db/firebase-store';
import {
  eqNoCase,
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizePasswordResetCode,
  normalizeStudentAccount,
  normalizeTeacher,
  snapDelete,
  snapGet,
  snapPut,
  snapRows,
} from '@/lib/db/firebase-utils';
import { checkAiRateLimit, getClientIdentifier } from '@/lib/security';
import { jsonError } from '@/app/api/_lib/helpers';

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('request'), email: z.string().trim().email().max(254) }),
  z.object({ action: z.literal('confirm'), email: z.string().trim().email().max(254),
    token: z.string().regex(/^\d{6}$/), password: z.string().min(MIN_PASSWORD_LENGTH).max(128) }),
]);

function digest(email: string, code: string, secret: string) {
  return crypto.createHmac('sha256', secret).update(email + ':' + code).digest('hex');
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError('Data reset tidak valid.', 400);
  const secret = process.env.NOLA_AUTH_SECRET?.trim();
  if (!secret || secret.length < 16) return jsonError('Reset password belum dikonfigurasi.', 503);
  const { SMTP_HOST, SMTP_USER, SMTP_PASSWORD, SMTP_FROM } = process.env;
  const port = Number(process.env.SMTP_PORT || '587');
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASSWORD || !SMTP_FROM || !Number.isInteger(port) || port < 1 || port > 65535)
    return jsonError('Layanan email belum dikonfigurasi.', 503);
  const rate = checkAiRateLimit('password-reset:' + getClientIdentifier(request));
  if (!rate.allowed) return jsonError('Terlalu banyak permintaan. Coba lagi nanti.', 429);

  const useFirebase = isFirebaseDataStore();
  const email = parsed.data.email.toLowerCase();
  const now = Date.now();

  try {
    if (useFirebase) {
      if (parsed.data.action === 'request') {
        const code = crypto.randomInt(0, 1000000).toString().padStart(6, '0');
        const codeHash = digest(email, code, secret);
        const { stored, hasAccount } = await transactFirebase((snap) => {
          const teacher = snapRows<Record<string, unknown>>(snap, 'teachers')
            .map(normalizeTeacher)
            .find((t) => eqNoCase(t.email, email));
          const student = teacher
            ? undefined
            : snapRows<Record<string, unknown>>(snap, 'student_accounts')
                .map(normalizeStudentAccount)
                .find((s) => s.email && eqNoCase(s.email, email));
          const rawOld = snapGet<Record<string, unknown>>(snap, 'password_reset_codes', [email]);
          const old = rawOld ? normalizePasswordResetCode(rawOld) : null;
          if (old && now - old.requested_at < 60000) {
            return { stored: false, hasAccount: Boolean(teacher || student) };
          }
          snapPut(snap, 'password_reset_codes', [email], {
            email,
            code_hash: codeHash,
            expires_at: now + 600000,
            attempts: 0,
            requested_at: now,
          });
          return { stored: true, hasAccount: Boolean(teacher || student) };
        });

        if (stored && hasAccount) {
          try {
            const transport = nodemailer.createTransport({
              host: SMTP_HOST,
              port,
              secure: port === 465,
              requireTLS: port !== 465,
              auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
              connectionTimeout: 10000,
            });
            await transport.sendMail({
              from: SMTP_FROM,
              to: email,
              subject: 'Kode reset password NoLa',
              text: `Kode reset password NoLa: ${code}\nBerlaku selama 10 menit. Abaikan jika Anda tidak meminta reset.`,
            });
          } catch {
            await transactFirebase((snap) => {
              const cur = snapGet<Record<string, unknown>>(snap, 'password_reset_codes', [email]);
              if (cur && cur.code_hash === codeHash) {
                snapDelete(snap, 'password_reset_codes', [email]);
              }
            }).catch(() => {});
            return jsonError('Email tidak dapat dikirim. Coba lagi nanti.', 503);
          }
        }
        return Response.json(
          { ok: true, message: 'Jika email terdaftar, kode akan dikirim.' },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const token = parsed.data.token;
      const newHash = hashPassword(parsed.data.password);
      const updatedIso = new Date().toISOString();
      const valid = await transactFirebase((snap) => {
        const rawRow = snapGet<Record<string, unknown>>(snap, 'password_reset_codes', [email]);
        const row = rawRow ? normalizePasswordResetCode(rawRow) : null;
        const teacher = snapRows<Record<string, unknown>>(snap, 'teachers')
          .map(normalizeTeacher)
          .find((t) => eqNoCase(t.email, email));
        const student = teacher
          ? undefined
          : snapRows<Record<string, unknown>>(snap, 'student_accounts')
              .map(normalizeStudentAccount)
              .find((s) => s.email && eqNoCase(s.email, email));
        if (!row || row.expires_at <= now || row.attempts >= 5 || (!teacher && !student)) {
          return false;
        }
        const a = Buffer.from(row.code_hash, 'hex');
        const b = Buffer.from(digest(email, token, secret), 'hex');
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          snapPut(snap, 'password_reset_codes', [email], {
            ...row,
            attempts: row.attempts + 1,
          });
          return false;
        }
        if (teacher) {
          snapPut(snap, 'teachers', [teacher.id], {
            ...teacher,
            password_hash: newHash,
            updated_at: updatedIso,
          });
        } else if (student) {
          snapPut(snap, 'student_accounts', [student.id], {
            ...student,
            password_hash: newHash,
            updated_at: updatedIso,
          });
        }
        snapDelete(snap, 'password_reset_codes', [email]);
        return true;
      });
      if (!valid) return jsonError('Kode tidak valid atau sudah kedaluwarsa.', 400);
      return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
    }
  } catch (err) {
    const fbErr = handleFirebaseRouteError(err);
    if (fbErr) return fbErr;
    throw err;
  }

  const db = getDb();
  const account = db.prepare('SELECT id FROM teachers WHERE email = ? COLLATE NOCASE').get(email) as { id: string } | undefined;
  const student = account ? undefined : db.prepare('SELECT id FROM student_accounts WHERE email = ? COLLATE NOCASE').get(email) as { id: string } | undefined;
  if (parsed.data.action === 'request') {
    const code = crypto.randomInt(0, 1000000).toString().padStart(6, '0');
    const stored = db.transaction(() => {
      const old = db.prepare('SELECT requested_at FROM password_reset_codes WHERE email = ?').get(email) as { requested_at: number } | undefined;
      if (old && now - old.requested_at < 60000) return false;
      db.prepare('INSERT INTO password_reset_codes (email, code_hash, expires_at, attempts, requested_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(email) DO UPDATE SET code_hash=excluded.code_hash, expires_at=excluded.expires_at, attempts=0, requested_at=excluded.requested_at')
        .run(email, digest(email, code, secret), now + 600000, now);
      return true;
    })();
    if (stored && (account || student)) {
      try {
        const transport = nodemailer.createTransport({ host: SMTP_HOST, port, secure: port === 465,
          requireTLS: port !== 465, auth: { user: SMTP_USER, pass: SMTP_PASSWORD }, connectionTimeout: 10000 });
        await transport.sendMail({ from: SMTP_FROM, to: email, subject: 'Kode reset password NoLa',
          text: `Kode reset password NoLa: ${code}\nBerlaku selama 10 menit. Abaikan jika Anda tidak meminta reset.` });
      } catch {
        db.prepare('DELETE FROM password_reset_codes WHERE email = ? AND code_hash = ?').run(email, digest(email, code, secret));
        return jsonError('Email tidak dapat dikirim. Coba lagi nanti.', 503);
      }
    }
    return Response.json({ ok: true, message: 'Jika email terdaftar, kode akan dikirim.' }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const token = parsed.data.token;
  const password = parsed.data.password;
  const valid = db.transaction(() => {
    const row = db.prepare('SELECT code_hash, expires_at, attempts FROM password_reset_codes WHERE email = ?').get(email) as { code_hash: string; expires_at: number; attempts: number } | undefined;
    if (!row || row.expires_at <= now || row.attempts >= 5 || (!account && !student)) return false;
    const a = Buffer.from(row.code_hash, 'hex');
    const b = Buffer.from(digest(email, token, secret), 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      db.prepare('UPDATE password_reset_codes SET attempts = attempts + 1 WHERE email = ?').run(email);
      return false;
    }
    const hash = hashPassword(password);
    if (account) db.prepare('UPDATE teachers SET password_hash = ?, updated_at = ? WHERE id = ?').run(hash, new Date().toISOString(), account.id);
    else db.prepare('UPDATE student_accounts SET password_hash = ?, updated_at = ? WHERE id = ?').run(hash, new Date().toISOString(), student!.id);
    db.prepare('DELETE FROM password_reset_codes WHERE email = ?').run(email);
    return true;
  })();
  if (!valid) return jsonError('Kode tidak valid atau sudah kedaluwarsa.', 400);
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
