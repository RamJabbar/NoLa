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

function buildOtpEmailContent(code: string) {
  const safeCode = code.replace(/[^0-9]/g, '');
  const text = [
    'Halo,',
    '',
    `Kode One-Time Password (OTP) reset password NoLa Anda adalah: ${safeCode}`,
    '',
    'Kode berlaku selama 10 menit. Jangan bagikan kode ini kepada siapa pun.',
    'Abaikan email ini jika Anda tidak meminta reset password.',
    '',
    'Terima kasih telah menggunakan NoLa!',
  ].join('\n');

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Kode OTP Reset Password NoLa</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:#F7F1E6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0B1A33;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:520px;margin:0 auto;background-color:#FFFFFF;border:1px solid #EBE3D9;border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:28px 32px 16px;text-align:center;">
        <h1 style="margin:0;font-size:26px;font-weight:800;letter-spacing:-0.02em;color:#2563EB;">Email OTP</h1>
        <p style="margin:6px 0 0;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#64748B;">NoLa &bull; Reset Password</p>
      </td>
    </tr>
    <tr>
      <td style="padding:0 32px;">
        <div style="height:1px;background-color:#E5E7EB;"></div>
      </td>
    </tr>
    <tr>
      <td style="padding:24px 32px 12px;">
        <p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#1E293B;">Halo,</p>
        <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#1E293B;">Kode One-Time Password (OTP) Anda untuk reset password adalah:</p>
        <div style="margin:0 auto 24px;padding:18px 16px;text-align:center;background-color:#F0FDF4;border:1px solid #BBF7D0;border-radius:12px;">
          <span style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:38px;font-weight:800;letter-spacing:8px;color:#16A34A;display:inline-block;padding-left:8px;">${safeCode}</span>
        </div>
        <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">Gunakan kode OTP ini untuk membuat password baru Anda. Kode berlaku selama <strong>10 menit</strong>. Jangan bagikan kode ini kepada siapa pun.</p>
        <p style="margin:0 0 8px;font-size:14px;line-height:1.6;color:#334155;">Abaikan email ini jika Anda tidak meminta reset password.</p>
        <p style="margin:18px 0 0;font-size:14px;font-weight:600;color:#0B1A33;">Terima kasih telah menggunakan NoLa!</p>
      </td>
    </tr>
    <tr>
      <td style="padding:20px 32px 26px;text-align:center;border-top:1px solid #F1ECE4;background-color:#FCF9F5;">
        <p style="margin:0;font-size:12px;color:#64748B;">&copy; 2026 NoLa. All rights reserved.</p>
        <p style="margin:4px 0 0;font-size:12px;color:#94A3B8;">Papan Tulis Pintar untuk Pembelajaran Bahasa</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { text, html };
}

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
            const { text, html } = buildOtpEmailContent(code);
            await transport.sendMail({
              from: SMTP_FROM,
              to: email,
              subject: 'Kode OTP Reset Password NoLa',
              text,
              html,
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
        const { text, html } = buildOtpEmailContent(code);
        await transport.sendMail({
          from: SMTP_FROM,
          to: email,
          subject: 'Kode OTP Reset Password NoLa',
          text,
          html,
        });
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
