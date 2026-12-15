import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, getDb } from '@/lib/db';
import { POST as loginPost } from '@/app/api/auth/login/route';
import { GET as meGet } from '@/app/api/auth/me/route';
import {
  DELETE as manageDelete,
  GET as manageGet,
  POST as managePost,
} from '@/app/api/admin/manage/route';
import { POST as agentPost } from '@/app/api/admin/agent/route';

function makeReq(
  url: string,
  method: 'GET' | 'POST' | 'DELETE',
  body?: unknown,
  token?: string
): Request {
  return new Request(url, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe('Superadmin, Admin RBAC & AI Agent JS Sandbox', () => {
  const originalDbPath = process.env.NOLA_DB_PATH;
  let tempDir = '';
  let superadminToken = '';
  let regularAdminToken = '';
  let createdAdminId = '';

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nola-superadmin-'));
    process.env.NOLA_DB_PATH = path.join(tempDir, 'test.db');
    closeDb();
    getDb();

    // Sign in as Superadmin #1
    const res = await loginPost(
      makeReq('http://localhost:3000/api/auth/login', 'POST', {
        role: 'management',
        email: 'superadmin1@nola.edu',
        password: 'SuperAdmin1!2026',
      })
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { token: string; isSuperAdmin: boolean };
    expect(json.isSuperAdmin).toBe(true);
    superadminToken = json.token;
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

  it('enforces strictly max 2 superadmin credentials at DB & API level', async () => {
    const db = getDb();
    const countRow = db
      .prepare("SELECT COUNT(*) AS cnt FROM admin_users WHERE role = 'superadmin'")
      .get() as { cnt: number };
    expect(countRow.cnt).toBe(2);

    // SQLite trigger blocks 3rd superadmin
    expect(() =>
      db
        .prepare(
          `INSERT INTO admin_users (id, name, email, password_hash, role, created_at, updated_at)
           VALUES ('sup-3', 'Fake Super', 'fake@nola.edu', 'hash', 'superadmin', '2026', '2026')`
        )
        .run()
    ).toThrow(/SUPERADMIN_LIMIT_REACHED/);

    // Superadmin #2 also works
    const res2 = await loginPost(
      makeReq('http://localhost:3000/api/auth/login', 'POST', {
        role: 'management',
        email: 'superadmin2@nola.edu',
        password: 'SuperAdmin2#2026',
      })
    );
    expect(res2.status).toBe(200);

    // Teacher email rejected on management portal (401)
    const teacherAttempt = await loginPost(
      makeReq('http://localhost:3000/api/auth/login', 'POST', {
        role: 'management',
        email: 'guru@nola.edu',
        password: 'nola2026',
      })
    );
    expect(teacherAttempt.status).toBe(401);
  });

  it('executes AI agent tool-calling JS sandbox to create Admins X, Y, Z & 100 Students rapidly', async () => {
    // 1. Natural language command: Create Admins X, Y, Z with password 12836183
    const adminAgentRes = await agentPost(
      makeReq(
        'http://localhost:3000/api/admin/agent',
        'POST',
        {
          mode: 'run',
          prompt: 'Buatkan akun admin dengan nama X, Y, Z dan masing masing passwordnya 12836183',
        },
        superadminToken
      )
    );
    expect(adminAgentRes.status).toBe(200);
    const adminReport = (await adminAgentRes.json()) as {
      report: { summary: { created: number; errors: number } };
    };
    expect(adminReport.report.summary.created).toBe(3);
    expect(adminReport.report.summary.errors).toBe(0);

    // Verify Admin X can immediately log in via management portal
    const xLogin = await loginPost(
      makeReq('http://localhost:3000/api/auth/login', 'POST', {
        role: 'management',
        email: 'x@admin.nola.edu',
        password: '12836183',
      })
    );
    expect(xLogin.status).toBe(200);
    const xJson = (await xLogin.json()) as { id: string; token: string; isSuperAdmin: boolean };
    expect(xJson.isSuperAdmin).toBe(false);
    regularAdminToken = xJson.token;
    createdAdminId = xJson.id;

    // 2. Massive batch: 100 Student accounts via JS sandbox
    const studentBatchRes = await agentPost(
      makeReq(
        'http://localhost:3000/api/admin/agent',
        'POST',
        {
          mode: 'run',
          prompt: 'Buatkan 100 akun siswa kelas 10A dari NIS 20268001 password siswa2026',
        },
        superadminToken
      )
    );
    expect(studentBatchRes.status).toBe(200);
    const studentReport = (await studentBatchRes.json()) as {
      report: { summary: { created: number; errors: number }; durationMs: number };
    };
    expect(studentReport.report.summary.created).toBe(100);
    expect(studentReport.report.summary.errors).toBe(0);
    expect(studentReport.report.durationMs).toBeLessThan(3000);
  });

  it('enforces Admin restrictions: Admin can create teacher/student/class but NOT admin or superadmin', async () => {
    // Admin CANNOT create another Admin via REST API (403)
    const forbidAdmin = await managePost(
      makeReq(
        'http://localhost:3000/api/admin/manage',
        'POST',
        {
          type: 'account',
          role: 'admin',
          nama: 'Illegal Admin',
          email: 'illegal@admin.nola.edu',
          password: 'password123',
        },
        regularAdminToken
      )
    );
    expect(forbidAdmin.status).toBe(403);

    // Admin CANNOT create Admin via AI Agent JS Sandbox (403)
    const forbidSandbox = await agentPost(
      makeReq(
        'http://localhost:3000/api/admin/agent',
        'POST',
        {
          mode: 'execute',
          script: `createAdmin({ nama: "Bypass", email: "bypass@admin.nola.edu", password: "password123" });`,
        },
        regularAdminToken
      )
    );
    expect(forbidSandbox.status).toBe(403);

    // Admin CAN create Teacher, Student, and Class
    const okTeacher = await managePost(
      makeReq(
        'http://localhost:3000/api/admin/manage',
        'POST',
        {
          type: 'account',
          role: 'teacher',
          nama: 'Guru Baru Admin',
          email: 'gurubaru@nola.edu',
          mapel: 'ID',
          password: 'password123',
        },
        regularAdminToken
      )
    );
    expect(okTeacher.status).toBe(201);

    const okClass = await managePost(
      makeReq(
        'http://localhost:3000/api/admin/manage',
        'POST',
        {
          type: 'class',
          name: 'Kelas Baru Admin 12A',
          language: 'de',
        },
        regularAdminToken
      )
    );
    expect(okClass.status).toBe(201);

    // Admin CANNOT delete Admin account (403), Superadmin CAN
    const forbidDel = await manageDelete(
      makeReq(
        'http://localhost:3000/api/admin/manage',
        'DELETE',
        { entityType: 'admin', id: createdAdminId },
        regularAdminToken
      )
    );
    expect(forbidDel.status).toBe(403);

    const superDel = await manageDelete(
      makeReq(
        'http://localhost:3000/api/admin/manage',
        'DELETE',
        { entityType: 'admin', id: createdAdminId },
        superadminToken
      )
    );
    expect(superDel.status).toBe(200);

    // Verify /api/auth/me exposes isSuperAdmin cleanly
    const meRes = await meGet(
      makeReq('http://localhost:3000/api/auth/me', 'GET', undefined, superadminToken)
    );
    const meJson = (await meRes.json()) as { isSuperAdmin: boolean; isAdmin: boolean; teacher: unknown };
    expect(meJson.isSuperAdmin).toBe(true);
    expect(meJson.isAdmin).toBe(true);
    expect(meJson.teacher).toBeNull();
  });

  it('isolates JS sandbox from host globals (process, require)', async () => {
    const evilRes = await agentPost(
      makeReq(
        'http://localhost:3000/api/admin/agent',
        'POST',
        {
          mode: 'execute',
          script: `const fs = require('fs'); process.exit(1);`,
        },
        superadminToken
      )
    );
    expect(evilRes.status).toBe(400);

    const overview = await manageGet(
      makeReq('http://localhost:3000/api/admin/manage', 'GET', undefined, superadminToken)
    );
    expect(overview.status).toBe(200);
  });
});
