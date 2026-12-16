import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AUTH_COOKIE_NAME, STUDENT_COOKIE_NAME, TEACHER_COOKIE_NAME } from '@/lib/auth';
import { firebaseTables, transactFirebase, type FirebaseSnapshot, type FirebaseTable } from '@/lib/db/firebase-store';

import { POST as registerPost } from '@/app/api/auth/register/route';
import { POST as loginPost } from '@/app/api/auth/login/route';
import { GET as meGet } from '@/app/api/auth/me/route';
import { POST as studentJoinPost } from '@/app/api/auth/student/join/route';
import { POST as teacherDemoPost } from '@/app/api/auth/teacher/demo/route';
import { POST as resetPasswordPost } from '@/app/api/auth/reset-password/route';
import { GET as adminGet, POST as adminPost, DELETE as adminDelete } from '@/app/api/admin/manage/route';
import { GET as studentProfileGet } from '@/app/api/student/profile/route';
import { GET as classesGet, POST as classesPost } from '@/app/api/classes/route';
import { GET as classDetailGet, PATCH as classDetailPatch } from '@/app/api/classes/[id]/route';
import { GET as sessionsGet, POST as sessionsPost } from '@/app/api/sessions/route';
import { GET as sessionDetailGet, PATCH as sessionDetailPatch } from '@/app/api/sessions/[id]/route';
import { GET as attendanceGet, PATCH as attendancePatch } from '@/app/api/sessions/[id]/attendance/route';
import { POST as editAccessPost } from '@/app/api/sessions/[id]/edit-access/route';
import { POST as wheelPost } from '@/app/api/sessions/[id]/wheel/route';
import { GET as dashboardGet } from '@/app/api/dashboard/route';
import { GET as quizzesGet, POST as quizzesPost } from '@/app/api/quizzes/route';
import { GET as quizDetailGet, PATCH as quizDetailPatch, DELETE as quizDetailDelete } from '@/app/api/quizzes/[id]/route';
import { POST as quizRespondPost } from '@/app/api/quizzes/[id]/respond/route';

function createEmptySnapshot(): FirebaseSnapshot {
  const tables = {} as FirebaseSnapshot['tables'];
  for (const table of firebaseTables) {
    tables[table] = {
      columns: [],
      primaryKey: table === 'password_reset_codes' ? ['email'] : ['id'],
      rowCount: 0,
      rows: {},
    };
  }
  return { schemaVersion: 1, tables };
}

function stripNulls<T>(val: T): T {
  return JSON.parse(
    JSON.stringify(val, (_k, v) => (v === null ? undefined : v))
  ) as T;
}

class MockRtdbServer {
  snapshot: FirebaseSnapshot = createEmptySnapshot();
  version = 1;
  failNextPut412 = false;

  private get etag(): string {
    return `"v${this.version}"`;
  }

  fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? new URL(input) : input instanceof URL ? input : new URL(input.url);
    const method = (init?.method ?? 'GET').toUpperCase();
    const pathname = url.pathname;

    if (!pathname.startsWith('/nola_private_data/v1')) {
      return new Response(null, { status: 404 });
    }

    const reqHeaders = new Headers(init?.headers);
    const wantEtag = reqHeaders.get('X-Firebase-ETag') === 'true';

    // Root snapshot: /nola_private_data/v1.json
    if (pathname === '/nola_private_data/v1.json') {
      if (method === 'GET') {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (wantEtag) headers['etag'] = this.etag;
        return new Response(JSON.stringify(this.snapshot), { status: 200, headers });
      }
      if (method === 'PUT') {
        const ifMatch = reqHeaders.get('If-Match');
        if (this.failNextPut412) {
          this.failNextPut412 = false;
          return new Response(null, { status: 412 });
        }
        if (ifMatch && ifMatch !== this.etag) {
          return new Response(null, { status: 412 });
        }
        const incoming = JSON.parse(String(init?.body ?? '{}')) as FirebaseSnapshot;
        this.snapshot = stripNulls(incoming);
        for (const t of firebaseTables) {
          this.snapshot.tables[t].rows ??= {};
          this.snapshot.tables[t].rowCount = Object.keys(this.snapshot.tables[t].rows).length;
        }
        this.version += 1;
        return new Response(JSON.stringify(this.snapshot), { status: 200 });
      }
    }

    // Table read: /nola_private_data/v1/tables/<table>.json
    const tableMatch = /^\/nola_private_data\/v1\/tables\/([a-z_]+)\.json$/.exec(pathname);
    if (tableMatch && method === 'GET') {
      const table = tableMatch[1] as FirebaseTable;
      const tbl = this.snapshot.tables[table];
      if (!tbl) return Response.json(null, { status: 404 });
      return Response.json(tbl);
    }

    // Row read: /nola_private_data/v1/tables/<table>/rows/<key>.json
    const rowMatch = /^\/nola_private_data\/v1\/tables\/([a-z_]+)\/rows\/([^/]+)\.json$/.exec(pathname);
    if (rowMatch) {
      const table = rowMatch[1] as FirebaseTable;
      const key = rowMatch[2];
      const tbl = this.snapshot.tables[table];
      if (!tbl) return Response.json(null, { status: 404 });
      if (method === 'GET') {
        const row = tbl.rows?.[key] ?? null;
        return Response.json(row);
      }
    }

    return new Response(null, { status: 400 });
  };
}

function makeJsonRequest(
  url: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  body?: unknown,
  cookie?: string
): Request {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function cookieFrom(res: Response, name = AUTH_COOKIE_NAME): string {
  const anyRes = res as Response & { cookies?: { get: (n: string) => { value: string } | undefined } };
  const val = anyRes.cookies?.get(name)?.value;
  if (val) return `${name}=${encodeURIComponent(val)}`;
  const rawSetCookie = res.headers.get('set-cookie') ?? '';
  const match = new RegExp(`${name}=([^;]+)`).exec(rawSetCookie);
  if (!match) throw new Error(`Cookie ${name} not found in response`);
  return `${name}=${match[1]}`;
}

describe('Firebase Native Async RTDB Store Integration (NOLA_DATA_STORE=firebase)', () => {
  const originalFetch = globalThis.fetch;
  const savedEnv: Record<string, string | undefined> = {};
  const envKeys = [
    'NOLA_DATA_STORE',
    'FIREBASE_DATABASE_URL',
    'FIREBASE_DATABASE_SECRET',
    'NOLA_DB_PATH',
    'NOLA_AUTH_SECRET',
    'NOLA_DISABLE_FIREBASE',
  ];

  let rtdb: MockRtdbServer;

  beforeEach(() => {
    for (const k of envKeys) savedEnv[k] = process.env[k];
    rtdb = new MockRtdbServer();
    process.env.NOLA_DATA_STORE = 'firebase';
    process.env.FIREBASE_DATABASE_URL = 'https://nola-test.firebaseio.com';
    process.env.FIREBASE_DATABASE_SECRET = 'test-secret-only';
    process.env.NOLA_DB_PATH = '/dev/null/forbidden-sqlite.db';
    process.env.NOLA_AUTH_SECRET = 'nola-firebase-integration-test-secret-32c';
    process.env.NOLA_DISABLE_FIREBASE = '1';
    globalThis.fetch = rtdb.fetch as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const k of envKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  it('runs unified auth, demo provisioning, and superadmin RBAC invariants entirely on Firebase RTDB', async () => {
    // 1. Seed demo teacher & class lazily via demo endpoint
    const demoRes = await teacherDemoPost(makeJsonRequest('http://localhost/api/auth/teacher/demo', 'POST'));
    expect(demoRes.status).toBe(200);
    const demoJson = await demoRes.json();
    expect(demoJson.demoClassCode).toBe('NOLA26');
    const demoCookie = cookieFrom(demoRes, TEACHER_COOKIE_NAME);

    // Verify auth/me works with Firebase
    const meDemo = await meGet(makeJsonRequest('http://localhost/api/auth/me', 'GET', undefined, demoCookie));
    expect(meDemo.status).toBe(200);
    const meDemoJson = await meDemo.json();
    expect(meDemoJson.role).toBe('teacher');
    expect(meDemoJson.teacher.email).toBe('guru@nola.edu');

    // 2. Register a second teacher & test login + duplicate 409
    const regTeacher = await registerPost(
      makeJsonRequest('http://localhost/api/auth/register', 'POST', {
        isGuru: true,
        nama: 'Pak Budi',
        email: 'budi@nola.edu',
        mapel: 'EN',
        pw: 'Password123!',
      })
    );
    expect(regTeacher.status).toBe(201);
    const dupTeacher = await registerPost(
      makeJsonRequest('http://localhost/api/auth/register', 'POST', {
        isGuru: true,
        nama: 'Pak Budi Duplikat',
        email: 'budi@nola.edu',
        mapel: 'EN',
        pw: 'Password123!',
      })
    );
    expect(dupTeacher.status).toBe(409);

    const loginTeacher = await loginPost(
      makeJsonRequest('http://localhost/api/auth/login', 'POST', {
        isGuru: true,
        identifier: 'budi@nola.edu',
        pw: 'Password123!',
      })
    );
    expect(loginTeacher.status).toBe(200);

    // 3. Register student with class code -> auto-enrolls & marks present
    const regStudent = await registerPost(
      makeJsonRequest('http://localhost/api/auth/register', 'POST', {
        isGuru: false,
        nama: 'Dina',
        kelas: 'NOLA26',
        nis: '2026999',
        email: 'dina@siswa.edu',
        pw: 'Siswa12345',
      })
    );
    expect(regStudent.status).toBe(201);
    const regStudentJson = await regStudent.json();
    expect(regStudentJson.student.classCode).toBe('NOLA26');

    const studentCookie = cookieFrom(regStudent, STUDENT_COOKIE_NAME);
    const profileRes = await studentProfileGet(
      makeJsonRequest('http://localhost/api/student/profile', 'GET', undefined, studentCookie)
    );
    expect(profileRes.status).toBe(200);
    const profileJson = await profileRes.json();
    expect(profileJson.student.classCode).toBe('NOLA26');

    // 4. Seed 2 superadmins in mock snapshot, verify 3rd superadmin creation is blocked + admin CRUD & cascade delete
    const { hashPassword } = await import('@/lib/auth');
    const saHash = hashPassword('SuperPass!2026');
    const now = new Date().toISOString();
    await transactFirebase((snap) => {
      const k1 = 'k_' + Buffer.from(JSON.stringify(['sa-1'])).toString('base64url');
      const k2 = 'k_' + Buffer.from(JSON.stringify(['sa-2'])).toString('base64url');
      snap.tables.admin_users.rows[k1] = {
        id: 'sa-1',
        name: 'SA Satu',
        email: 'sa1@nola.edu',
        password_hash: saHash,
        role: 'superadmin',
        created_at: now,
        updated_at: now,
      };
      snap.tables.admin_users.rows[k2] = {
        id: 'sa-2',
        name: 'SA Dua',
        email: 'sa2@nola.edu',
        password_hash: saHash,
        role: 'superadmin',
        created_at: now,
        updated_at: now,
      };
    });

    const saLogin = await loginPost(
      makeJsonRequest('http://localhost/api/auth/login', 'POST', {
        role: 'superadmin',
        identifier: 'sa1@nola.edu',
        pw: 'SuperPass!2026',
      })
    );
    expect(saLogin.status).toBe(200);
    const saCookie = cookieFrom(saLogin, AUTH_COOKIE_NAME);

    const saOverview = await adminGet(
      makeJsonRequest('http://localhost/api/admin/manage', 'GET', undefined, saCookie)
    );
    expect(saOverview.status).toBe(200);
    expect((await saOverview.json()).superadminCount).toBe(2);

    const blocked3rdSa = await adminPost(
      makeJsonRequest(
        'http://localhost/api/admin/manage',
        'POST',
        {
          type: 'account',
          role: 'superadmin',
          nama: 'SA Tiga',
          email: 'sa3@nola.edu',
          password: 'Password123!',
        },
        saCookie
      )
    );
    expect(blocked3rdSa.status).toBe(403);

    const createAdmin = await adminPost(
      makeJsonRequest(
        'http://localhost/api/admin/manage',
        'POST',
        {
          type: 'account',
          role: 'admin',
          nama: 'Admin Sekolah',
          email: 'admin@nola.edu',
          password: 'Password123!',
        },
        saCookie
      )
    );
    expect(createAdmin.status).toBe(201);
    const createdAdminId = (await createAdmin.json()).result.id as string;

    const delAdmin = await adminDelete(
      makeJsonRequest(
        'http://localhost/api/admin/manage',
        'DELETE',
        { entityType: 'admin', id: createdAdminId },
        saCookie
      )
    );
    expect(delAdmin.status).toBe(200);

    // Ensure password_reset_codes primaryKey check runs cleanly (returns 503 if SMTP unconfigured)
    const resetRes = await resetPasswordPost(
      makeJsonRequest('http://localhost/api/auth/reset-password', 'POST', {
        action: 'request',
        email: 'budi@nola.edu',
      })
    );
    expect(resetRes.status).toBe(503);
  });

  it('runs classes, sessions, draft-protected board edits, edit-access, wheel, dashboard, quizzes, and HTTP 412 ETag retries', async () => {
    // 1. Register teacher & create class
    const reg = await registerPost(
      makeJsonRequest('http://localhost/api/auth/register', 'POST', {
        isGuru: true,
        nama: 'Frau Anna',
        email: 'anna@nola.edu',
        mapel: 'DE',
        pw: 'Password123!',
      })
    );
    const teacherCookie = cookieFrom(reg, TEACHER_COOKIE_NAME);

    // Simulate one HTTP 412 ETag conflict on class creation to prove transactFirebase retry succeeds
    rtdb.failNextPut412 = true;
    const clsRes = await classesPost(
      makeJsonRequest(
        'http://localhost/api/classes',
        'POST',
        { name: 'Deutsch A1', language: 'de', description: 'Kelas dasar' },
        teacherCookie
      )
    );
    expect(clsRes.status).toBe(201);
    const clsJson = await clsRes.json();
    const classId = clsJson.classRoom.id as string;
    const classCode = clsJson.classRoom.classCode as string;
    const sessionId = clsJson.session.id as string;

    const listCls = await classesGet(
      makeJsonRequest('http://localhost/api/classes', 'GET', undefined, teacherCookie)
    );
    expect(listCls.status).toBe(200);
    expect((await listCls.json()).classes).toHaveLength(1);

    const patchCls = await classDetailPatch(
      makeJsonRequest(
        `http://localhost/api/classes/${classId}`,
        'PATCH',
        { leaderboardEnabled: true },
        teacherCookie
      ),
      { params: Promise.resolve({ id: classId }) }
    );
    expect(patchCls.status).toBe(200);
    expect((await patchCls.json()).classRoom.leaderboardEnabled).toBe(true);

    // 2. Quick-join student into class -> marks present
    const joinRes = await studentJoinPost(
      makeJsonRequest('http://localhost/api/auth/student/join', 'POST', {
        classCode,
        nickname: 'Bimo',
      })
    );
    expect(joinRes.status).toBe(201);
    const joinJson = await joinRes.json();
    const studentId = joinJson.student.id as string;
    const studentCookie = cookieFrom(joinRes, STUDENT_COOKIE_NAME);

    const attGetRes = await attendanceGet(
      makeJsonRequest(`http://localhost/api/sessions/${sessionId}/attendance`, 'GET', undefined, teacherCookie),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(attGetRes.status).toBe(200);
    expect((await attGetRes.json()).presentCount).toBe(1);

    // 3. Teacher posts 1 public + 1 draft element on board
    const teacherBoardRes = await sessionDetailPatch(
      makeJsonRequest(
        `http://localhost/api/sessions/${sessionId}`,
        'PATCH',
        {
          boardElements: [
            {
              id: 'el-pub',
              type: 'text',
              x: 10,
              y: 10,
              width: 200,
              height: 100,
              content: { text: 'Guten Morgen' },
              isDraft: false,
            },
            {
              id: 'el-draft',
              type: 'text',
              x: 40,
              y: 40,
              width: 200,
              height: 100,
              content: { text: 'Teacher Answer Key Draft' },
              isDraft: true,
            },
          ],
        },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(teacherBoardRes.status).toBe(200);

    // Student cannot see draft
    const stuSessGet = await sessionDetailGet(
      makeJsonRequest(`http://localhost/api/sessions/${sessionId}`, 'GET', undefined, studentCookie),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(stuSessGet.status).toBe(200);
    const stuSessJson = await stuSessGet.json();
    expect(stuSessJson.boardElements.map((e: { id: string }) => e.id)).toEqual(['el-pub']);

    // 4. Edit-access request -> grant -> student board update preserves hidden draft -> revoke
    const reqEdit = await editAccessPost(
      makeJsonRequest(
        `http://localhost/api/sessions/${sessionId}/edit-access`,
        'POST',
        { action: 'request' },
        studentCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(reqEdit.status).toBe(200);
    expect((await reqEdit.json()).editRequests).toHaveLength(1);

    const grantEdit = await editAccessPost(
      makeJsonRequest(
        `http://localhost/api/sessions/${sessionId}/edit-access`,
        'POST',
        { action: 'grant', studentId },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(grantEdit.status).toBe(200);
    expect((await grantEdit.json()).editLockStudentId).toBe(studentId);

    const stuBoardRes = await sessionDetailPatch(
      makeJsonRequest(
        `http://localhost/api/sessions/${sessionId}`,
        'PATCH',
        {
          boardElements: [
            {
              id: 'el-pub',
              type: 'text',
              x: 10,
              y: 10,
              width: 200,
              height: 100,
              content: { text: 'Edited by Bimo' },
            },
          ],
        },
        studentCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(stuBoardRes.status).toBe(200);

    // Verify teacher still sees preserved hidden draft!
    const teacherSessAfter = await sessionDetailGet(
      makeJsonRequest(`http://localhost/api/sessions/${sessionId}`, 'GET', undefined, teacherCookie),
      { params: Promise.resolve({ id: sessionId }) }
    );
    const afterIds = (await teacherSessAfter.json()).boardElements.map((e: { id: string }) => e.id);
    expect(afterIds).toContain('el-draft');
    expect(afterIds).toContain('el-pub');

    const revokeEdit = await editAccessPost(
      makeJsonRequest(
        `http://localhost/api/sessions/${sessionId}/edit-access`,
        'POST',
        { action: 'revoke', studentId },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(revokeEdit.status).toBe(200);
    expect((await revokeEdit.json()).editLockStudentId).toBeNull();

    // 5. Spin wheel and post to board + verify attendance toggle & dashboard
    const wheelRes = await wheelPost(
      makeJsonRequest(
        `http://localhost/api/sessions/${sessionId}/wheel`,
        'POST',
        { mode: 'pick_one', postToBoard: true },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(wheelRes.status).toBe(200);
    expect((await wheelRes.json()).result.winner.studentId).toBe(studentId);

    const attToggle = await attendancePatch(
      makeJsonRequest(
        `http://localhost/api/sessions/${sessionId}/attendance`,
        'PATCH',
        { studentId, status: 'absent' },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(attToggle.status).toBe(200);
    expect((await attToggle.json()).absentCount).toBe(1);

    const dashRes = await dashboardGet(
      makeJsonRequest(`http://localhost/api/dashboard?classId=${classId}`, 'GET', undefined, teacherCookie)
    );
    expect(dashRes.status).toBe(200);
    expect((await dashRes.json()).classInfo.code).toBe(classCode);

    // Start new session carrying over board
    const sess2Res = await sessionsPost(
      makeJsonRequest(
        'http://localhost/api/sessions',
        'POST',
        { classId, carryOverBoard: true },
        teacherCookie
      )
    );
    expect(sess2Res.status).toBe(201);
    const sess2Json = await sess2Res.json();
    expect(sess2Json.session.boardState.length).toBeGreaterThanOrEqual(2);

    const sessionsList = await sessionsGet(
      makeJsonRequest(`http://localhost/api/sessions?classId=${classId}`, 'GET', undefined, teacherCookie)
    );
    expect(sessionsList.status).toBe(200);
    expect((await sessionsList.json()).sessions).toHaveLength(2);

    // 6. Quizzes full lifecycle: create -> launch live -> student view hides answer -> respond + duplicate 409 -> delete cascades responses
    const createQuiz = await quizzesPost(
      makeJsonRequest(
        'http://localhost/api/quizzes',
        'POST',
        {
          classId,
          sessionId: sess2Json.session.id,
          title: 'Artikel Quiz',
          language: 'de',
          questions: [
            {
              id: 'q1',
              type: 'mcq',
              prompt: 'Artikel untuk Buch?',
              options: ['der Buch', 'die Buch', 'das Buch'],
              correctAnswer: 'das Buch',
            },
          ],
        },
        teacherCookie
      )
    );
    expect(createQuiz.status).toBe(201);
    const quizId = (await createQuiz.json()).quiz.id as string;

    const launchQuiz = await quizDetailPatch(
      makeJsonRequest(
        `http://localhost/api/quizzes/${quizId}`,
        'PATCH',
        { status: 'live' },
        teacherCookie
      ),
      { params: Promise.resolve({ id: quizId }) }
    );
    expect(launchQuiz.status).toBe(200);

    const stuQuizGet = await quizDetailGet(
      makeJsonRequest(`http://localhost/api/quizzes/${quizId}`, 'GET', undefined, studentCookie),
      { params: Promise.resolve({ id: quizId }) }
    );
    expect(stuQuizGet.status).toBe(200);
    const stuQuizJson = await stuQuizGet.json();
    expect(stuQuizJson.quiz.questions[0].correctAnswer).toBeUndefined();

    const listQuizzes = await quizzesGet(
      makeJsonRequest(`http://localhost/api/quizzes?classId=${classId}`, 'GET', undefined, studentCookie)
    );
    expect(listQuizzes.status).toBe(200);
    expect((await listQuizzes.json()).quizzes).toHaveLength(1);

    const respondOk = await quizRespondPost(
      makeJsonRequest(
        `http://localhost/api/quizzes/${quizId}/respond`,
        'POST',
        { questionId: 'q1', answer: 'das Buch' },
        studentCookie
      ),
      { params: Promise.resolve({ id: quizId }) }
    );
    expect(respondOk.status).toBe(201);

    const respondDup = await quizRespondPost(
      makeJsonRequest(
        `http://localhost/api/quizzes/${quizId}/respond`,
        'POST',
        { questionId: 'q1', answer: 'das Buch' },
        studentCookie
      ),
      { params: Promise.resolve({ id: quizId }) }
    );
    expect(respondDup.status).toBe(409);

    const delQuiz = await quizDetailDelete(
      makeJsonRequest(`http://localhost/api/quizzes/${quizId}`, 'DELETE', undefined, teacherCookie),
      { params: Promise.resolve({ id: quizId }) }
    );
    expect(delQuiz.status).toBe(200);
    expect(Object.keys(rtdb.snapshot.tables.quiz_responses.rows)).toHaveLength(0);

    const classDetailCheck = await classDetailGet(
      makeJsonRequest(`http://localhost/api/classes/${classId}`, 'GET', undefined, teacherCookie),
      { params: Promise.resolve({ id: classId }) }
    );
    expect(classDetailCheck.status).toBe(200);
  });
});
