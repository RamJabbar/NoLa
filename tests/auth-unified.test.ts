const mail = vi.hoisted(() => ({ text: '' }));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async (message: { text: string }) => { mail.text = message.text; } }) } }));
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AUTH_COOKIE_NAME, verifyJwtClaims } from '@/lib/auth';
import { closeDb, getDb } from '@/lib/db';
import { POST as registerPost } from '@/app/api/auth/register/route';
import { POST as loginPost } from '@/app/api/auth/login/route';
import { GET as meGet } from '@/app/api/auth/me/route';
import { POST as resetPost } from '@/app/api/auth/reset-password/route';

function makeReq(url: string, method: 'GET' | 'POST', body?: unknown, headers?: Record<string, string>): Request {
  return new Request(url, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe('Unified Single-Session HS256 Auth Backend', () => {
  const originalDbPath = process.env.NOLA_DB_PATH;
  let tempDir = '';

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nola-auth-unified-'));
    process.env.NOLA_DB_PATH = path.join(tempDir, 'test.db');
    Object.assign(process.env, { NOLA_AUTH_SECRET: 'test-secret-at-least-16-characters', SMTP_HOST: 'localhost', SMTP_USER: 'test', SMTP_PASSWORD: 'test', SMTP_FROM: 'test@example.com' });
    closeDb();
    getDb();
  });

  afterAll(() => {
    closeDb();
    if (originalDbPath === undefined) {
      delete process.env.NOLA_DB_PATH;
    } else {
      process.env.NOLA_DB_PATH = originalDbPath;
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('registers student with NIS, optional email, min 8 char pw, and issues 3-part HS256 JWT', async () => {
    // Reject password shorter than 8 characters
    const shortPw = await registerPost(
      makeReq('http://localhost:3000/api/auth/register', 'POST', {
        isGuru: false,
        nama: 'Budi Santoso',
        kelas: '10A',
        nis: '20269991',
        pw: '1234567',
      })
    );
    expect(shortPw.status).toBe(400);

    // Valid student registration (isGuru: false) with NOLA26 auto-enrollment
    const regRes = await registerPost(
      makeReq('http://localhost:3000/api/auth/register', 'POST', {
        isGuru: false,
        nama: 'Budi Santoso',
        kelas: 'NOLA26',
        nis: '20269991',
        email: 'budi@siswa.sch.id',
        pw: 'rahasia88',
      })
    );
    expect(regRes.status).toBe(201);

    const data = (await regRes.json()) as {
      id: string;
      nama: string;
      kelas: string;
      nis: string;
      email: string | null;
      isGuru: boolean;
      token: string;
      expiresIn: number;
      expiresAt: string;
      pw?: string;
      password?: string;
    };

    expect(data.nama).toBe('Budi Santoso');
    expect(data.kelas).toBe('NOLA26');
    expect(data.nis).toBe('20269991');
    expect(data.email).toBe('budi@siswa.sch.id');
    expect(data.isGuru).toBe(false);
    expect(data.pw).toBeUndefined();
    expect(data.password).toBeUndefined();
    expect(data.expiresIn).toBe(86400);

    // Verify standard 3-part HS256 JWT
    expect(data.token.split('.')).toHaveLength(3);
    const claims = verifyJwtClaims(data.token);
    expect(claims?.role).toBe('student');
    expect(claims?.isGuru).toBe(false);

    // Verify unified single cookie is set and legacy cookies cleared
    expect(regRes.cookies.get(AUTH_COOKIE_NAME)?.value).toBeTruthy();
    expect(regRes.cookies.get('nola_teacher_session')?.value).toBe('');
    expect(regRes.cookies.get('nola_student_session')?.value).toBe('');

    // Duplicate NIS rejected (409)
    const dupNis = await registerPost(
      makeReq('http://localhost:3000/api/auth/register', 'POST', {
        isGuru: false,
        nama: 'Budi Lain',
        kelas: '10A',
        nis: '20269991',
        pw: 'password123',
      })
    );
    expect(dupNis.status).toBe(409);

    // /api/auth/me with Bearer token returns ONLY student, NEVER teacher
    const meRes = await meGet(
      makeReq('http://localhost:3000/api/auth/me', 'GET', undefined, {
        Authorization: `Bearer ${data.token}`,
      })
    );
    expect(meRes.status).toBe(200);
    const meData = (await meRes.json()) as {
      teacher: unknown;
      student: { nis?: string; classCode?: string } | null;
      isGuru: boolean;
    };
    expect(meData.teacher).toBeNull();
    expect(meData.student?.nis).toBe('20269991');
    expect(meData.student?.classCode).toBe('NOLA26');
    expect(meData.isGuru).toBe(false);
  });

  it('registers teacher with unique email, strict mapel [EN, ID, DE], min 8 char pw, and issues JWT', async () => {
    // Reject invalid mapel
    const badMapel = await registerPost(
      makeReq('http://localhost:3000/api/auth/register', 'POST', {
        isGuru: true,
        nama: 'Pak Rudi',
        email: 'rudi@nola.edu',
        mapel: 'FR',
        password: 'password88',
      })
    );
    expect(badMapel.status).toBe(400);

    // Register teacher with mapel: 'EN'
    const regRes = await registerPost(
      makeReq('http://localhost:3000/api/auth/register', 'POST', {
        isGuru: true,
        nama: 'Pak Rudi',
        email: 'rudi@nola.edu',
        mapel: 'EN',
        password: 'password88',
      })
    );
    expect(regRes.status).toBe(201);
    const data = (await regRes.json()) as {
      id: string;
      nama: string;
      email: string;
      mapel: string;
      isGuru: boolean;
      token: string;
    };
    expect(data.nama).toBe('Pak Rudi');
    expect(data.email).toBe('rudi@nola.edu');
    expect(data.mapel).toBe('EN');
    expect(data.isGuru).toBe(true);
    expect(data.token.split('.')).toHaveLength(3);

    // Duplicate email rejected (409)
    const dupEmail = await registerPost(
      makeReq('http://localhost:3000/api/auth/register', 'POST', {
        isGuru: true,
        nama: 'Pak Rudi 2',
        email: 'rudi@nola.edu',
        mapel: 'DE',
        password: 'password88',
      })
    );
    expect(dupEmail.status).toBe(409);

    // Login again for teacher issues fresh JWT and authenticates /api/auth/me strictly as teacher
    const loginRes = await loginPost(
      makeReq('http://localhost:3000/api/auth/login', 'POST', {
        isGuru: true,
        email: 'rudi@nola.edu',
        password: 'password88',
      })
    );
    expect(loginRes.status).toBe(200);
    const loginData = (await loginRes.json()) as { token: string; isGuru: boolean };
    expect(loginData.isGuru).toBe(true);

    const meRes = await meGet(
      makeReq('http://localhost:3000/api/auth/me', 'GET', undefined, {
        Authorization: `Bearer ${loginData.token}`,
      })
    );
    const meJson = (await meRes.json()) as { teacher: { email: string } | null; student: unknown };
    expect(meJson.teacher?.email).toBe('rudi@nola.edu');
    expect(meJson.student).toBeNull();
  });

  it('supports student login by NIS and password reset via optional email', async () => {
    // Request password reset token for student's optional email
    const reqReset = await resetPost(
      makeReq('http://localhost:3000/api/auth/reset-password', 'POST', {
        action: 'request',
        email: 'budi@siswa.sch.id',
      })
    );
    expect(reqReset.status).toBe(200);
    const result = await reqReset.json();
    expect(result.resetToken).toBeUndefined();
    const resetToken = mail.text.match(/\b\d{6}\b/)?.[0];
    expect(resetToken).toBeTruthy();

    const wrong = resetToken === '000000' ? '000001' : '000000';
    for (let attempt = 0; attempt < 4; attempt++) {
      const denied = await resetPost(makeReq('http://localhost/api/auth/reset-password', 'POST', { action: 'confirm', email: 'budi@siswa.sch.id', token: wrong, password: 'newpassword99' }));
      expect(denied.status).toBe(400);
    }

    // Confirm password reset with new 8+ char password
    const confirmReset = await resetPost(
      makeReq('http://localhost:3000/api/auth/reset-password', 'POST', {
        action: 'confirm',
        email: 'budi@siswa.sch.id',
        token: resetToken,
        password: 'newpassword99',
      })
    );
    expect(confirmReset.status).toBe(200);
    const reused = await resetPost(makeReq('http://localhost/api/auth/reset-password', 'POST', { action: 'confirm', email: 'budi@siswa.sch.id', token: resetToken, password: 'anotherpassword' }));
    expect(reused.status).toBe(400);

    // Login using NIS + new password
    const loginRes = await loginPost(
      makeReq('http://localhost:3000/api/auth/login', 'POST', {
        isGuru: false,
        nis: '20269991',
        pw: 'newpassword99',
      })
    );
    expect(loginRes.status).toBe(200);
    const loginData = (await loginRes.json()) as { isGuru: boolean; token: string };
    expect(loginData.isGuru).toBe(false);
    expect(verifyJwtClaims(loginData.token)?.sub).toBeTruthy();
  });
});
