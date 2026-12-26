import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { NextResponse } from 'next/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { STUDENT_COOKIE_NAME, TEACHER_COOKIE_NAME } from '@/lib/auth';
import { closeDb, getDb } from '@/lib/db';
import type { BoardElement, QuizQuestion, WheelGroup } from '@/types';

import { POST as teacherRegisterPost } from '@/app/api/auth/register/route';
import { POST as teacherLoginPost } from '@/app/api/auth/login/route';
import { POST as teacherDemoPost } from '@/app/api/auth/teacher/demo/route';
import { POST as studentJoinPost } from '@/app/api/auth/student/join/route';
import { GET as classesGet, POST as classesPost } from '@/app/api/classes/route';
import { GET as classDetailGet } from '@/app/api/classes/[id]/route';
import { GET as sessionsGet } from '@/app/api/sessions/route';
import { GET as sessionStreamGet } from '@/app/api/sessions/[id]/stream/route';
import {
  GET as sessionDetailGet,
  PATCH as sessionDetailPatch,
} from '@/app/api/sessions/[id]/route';
import {
  GET as attendanceGet,
  PATCH as attendancePatch,
} from '@/app/api/sessions/[id]/attendance/route';
import { POST as editAccessPost } from '@/app/api/sessions/[id]/edit-access/route';
import { POST as wheelPost } from '@/app/api/sessions/[id]/wheel/route';
import { POST as voiceCommandPost } from '@/app/api/ai/voice-command/route';
import { POST as translatePost } from '@/app/api/ai/translate/route';
import { POST as generateQuizPost } from '@/app/api/ai/generate-quiz/route';
import { GET as quizzesGet, POST as quizzesPost } from '@/app/api/quizzes/route';
import {
  GET as quizDetailGet,
  PATCH as quizDetailPatch,
} from '@/app/api/quizzes/[id]/route';
import { POST as quizRespondPost } from '@/app/api/quizzes/[id]/respond/route';
import { POST as materialsPost } from '@/app/api/materials/route';
import { GET as materialShareGet } from '@/app/api/materials/share/[token]/route';

function extractCookieHeader(response: NextResponse, cookieName: string): string {
  const cookie = response.cookies.get(cookieName);
  expect(cookie?.value, `Expected cookie "${cookieName}" to be set`).toBeTruthy();
  return `${cookieName}=${encodeURIComponent(cookie!.value)}`;
}

function makeJsonRequest(
  url: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  body?: unknown,
  cookie?: string
): Request {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (cookie) {
    headers.cookie = cookie;
  }
  return new Request(url, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe('P0 End-to-End API Integration Suite (KP 5.1 – 5.6)', () => {
  const originalDbPath = process.env.NOLA_DB_PATH;
  const originalRateLimitMax = process.env.NOLA_AI_RATE_LIMIT_MAX;
  let tempDir = '';
  let tempDbPath = '';

  // Shared chain state built progressively across the classroom demo lifecycle
  let teacherCookie = '';
  let classId = '';
  let classCode = '';
  let sessionId = '';
  let student1Id = '';
  let student1Cookie = '';
  let student2Id = '';
  let student2Cookie = '';
  let student3Id = '';
  let boardElements: BoardElement[] = [];

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nola-p0-int-'));
    tempDbPath = path.join(tempDir, 'nola-test.db');
    process.env.NOLA_DB_PATH = tempDbPath;
    process.env.NOLA_AI_RATE_LIMIT_MAX = '100';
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
    if (originalRateLimitMax === undefined) {
      delete process.env.NOLA_AI_RATE_LIMIT_MAX;
    } else {
      process.env.NOLA_AI_RATE_LIMIT_MAX = originalRateLimitMax;
    }
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('1. handles teacher register, login, 1-click demo login (guru@nola.edu), and enforces teacher-only auth', async () => {
    // Register a new teacher
    const regRes = await teacherRegisterPost(
      makeJsonRequest('http://localhost:3000/api/auth/register', 'POST', {
        isGuru: true,
        name: 'Pak Hendra Wijaya',
        email: 'hendra@nola.edu',
        password: 'password123',
        mapel: 'ID',
      })
    );
    expect(regRes.status).toBe(201);
    const regData = (await regRes.json()) as {
      teacher: { id: string; email: string; name: string };
    };
    expect(regData.teacher.email).toBe('hendra@nola.edu');
    const registeredCookie = extractCookieHeader(regRes, TEACHER_COOKIE_NAME);
    expect(registeredCookie).toContain(`${TEACHER_COOKIE_NAME}=`);

    // Wrong password rejected (401)
    const badLogin = await teacherLoginPost(
      makeJsonRequest('http://localhost:3000/api/auth/login', 'POST', {
        isGuru: true,
        email: 'hendra@nola.edu',
        password: 'wrong-password',
      })
    );
    expect(badLogin.status).toBe(401);

    // Correct password succeeds (200)
    const loginRes = await teacherLoginPost(
      makeJsonRequest('http://localhost:3000/api/auth/login', 'POST', {
        isGuru: true,
        email: 'hendra@nola.edu',
        password: 'password123',
      })
    );
    expect(loginRes.status).toBe(200);
    teacherCookie = extractCookieHeader(loginRes, TEACHER_COOKIE_NAME);

    // 1-click Demo Teacher login works as guru@nola.edu
    const demoRes = await teacherDemoPost(
      makeJsonRequest('http://localhost:3000/api/auth/teacher/demo', 'POST')
    );
    expect(demoRes.status).toBe(200);
    const demoData = (await demoRes.json()) as {
      teacher: { email: string; name: string };
    };
    expect(demoData.teacher.email).toBe('guru@nola.edu');
    extractCookieHeader(demoRes, TEACHER_COOKIE_NAME);

    // Unauthenticated requests to teacher-only endpoints return 401
    const unauthClasses = await classesGet(
      makeJsonRequest('http://localhost:3000/api/classes', 'GET')
    );
    expect(unauthClasses.status).toBe(401);

    const unauthCreateClass = await classesPost(
      makeJsonRequest('http://localhost:3000/api/classes', 'POST', {
        name: 'Unauthorized Class',
      })
    );
    expect(unauthCreateClass.status).toBe(401);
  });

  it('2. creates a class with unambiguous 6-char crypto code, QR dataUrl, and initial active session', async () => {
    const res = await classesPost(
      makeJsonRequest(
        'http://localhost:3000/api/classes',
        'POST',
        {
          name: 'Bahasa Jerman & IPA 10B',
          description: 'Kelas demo P0 NoLa',
          language: 'de',
        },
        teacherCookie
      )
    );
    expect(res.status).toBe(201);

    const data = (await res.json()) as {
      classRoom: { id: string; classCode: string; name: string; leaderboardEnabled: boolean };
      session: { id: string; isActive: boolean; classId: string };
      qrDataUrl: string;
      joinUrl: string;
    };

    expect(data.classRoom.classCode).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    expect(data.classRoom.leaderboardEnabled).toBe(false);
    expect(data.qrDataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(data.joinUrl).toContain(`/app/join?code=${data.classRoom.classCode}`);
    expect(data.session.isActive).toBe(true);
    expect(data.session.classId).toBe(data.classRoom.id);

    classId = data.classRoom.id;
    classCode = data.classRoom.classCode;
    sessionId = data.session.id;
  });

  it('3. joins students via code + nickname (zero email) + optional PIN, auto-marking them present', async () => {
    // Verify students DB table has NO email column
    const db = getDb();
    const cols = db.prepare('PRAGMA table_info(students)').all() as Array<{
      name: string;
    }>;
    expect(cols.map((c) => c.name)).not.toContain('email');

    // Student 1 joins without PIN
    const s1Res = await studentJoinPost(
      makeJsonRequest('http://localhost:3000/api/auth/student/join', 'POST', {
        classCode,
        nickname: 'Raka',
      })
    );
    expect(s1Res.status).toBe(201);
    const s1Data = (await s1Res.json()) as {
      student: { id: string; nickname: string; classCode: string };
      activeSessionId: string;
    };
    expect(s1Data.student.nickname).toBe('Raka');
    expect('email' in s1Data.student).toBe(false);
    expect(s1Data.activeSessionId).toBe(sessionId);
    student1Id = s1Data.student.id;
    student1Cookie = extractCookieHeader(s1Res, STUDENT_COOKIE_NAME);

    // Student 2 joins with optional 4-digit PIN
    const s2Res = await studentJoinPost(
      makeJsonRequest('http://localhost:3000/api/auth/student/join', 'POST', {
        classCode,
        nickname: 'Alya',
        pin: '2468',
      })
    );
    expect(s2Res.status).toBe(201);
    const s2Data = (await s2Res.json()) as {
      student: { id: string; nickname: string };
    };
    student2Id = s2Data.student.id;
    student2Cookie = extractCookieHeader(s2Res, STUDENT_COOKIE_NAME);

    // Student 2 re-join with wrong PIN fails with 401 + requiresPin: true
    const badPinRes = await studentJoinPost(
      makeJsonRequest('http://localhost:3000/api/auth/student/join', 'POST', {
        classCode,
        nickname: 'Alya',
        pin: '9999',
      })
    );
    expect(badPinRes.status).toBe(401);
    const badPinJson = (await badPinRes.json()) as { requiresPin?: boolean };
    expect(badPinJson.requiresPin).toBe(true);

    // Student 2 re-join with correct PIN succeeds (200)
    const okPinRes = await studentJoinPost(
      makeJsonRequest('http://localhost:3000/api/auth/student/join', 'POST', {
        classCode,
        nickname: 'Alya',
        pin: '2468',
      })
    );
    expect(okPinRes.status).toBe(200);

    // Student 3 joins (will later be marked absent to verify spin wheel exclusion)
    const s3Res = await studentJoinPost(
      makeJsonRequest('http://localhost:3000/api/auth/student/join', 'POST', {
        classCode,
        nickname: 'Budi',
      })
    );
    expect(s3Res.status).toBe(201);
    const s3Data = (await s3Res.json()) as { student: { id: string } };
    student3Id = s3Data.student.id;

    // Student attempting teacher-only endpoint gets 401/403
    const studentCreateClass = await classesPost(
      makeJsonRequest(
        'http://localhost:3000/api/classes',
        'POST',
        { name: 'Forbidden Class' },
        student1Cookie
      )
    );
    expect([401, 403]).toContain(studentCreateClass.status);

    // Verify all 3 students are auto-marked present in active session
    const attRes = await attendanceGet(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}/attendance`,
        'GET',
        undefined,
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(attRes.status).toBe(200);
    const attData = (await attRes.json()) as {
      presentCount: number;
      absentCount: number;
      attendance: Array<{ studentId: string; status: string }>;
    };
    expect(attData.presentCount).toBe(3);
    expect(attData.absentCount).toBe(0);
    expect(attData.attendance.every((a) => a.status === 'present')).toBe(true);
  });

  it('streams Firebase only to classroom participants and falls back when unconfigured', async () => {
    const upstream = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(
      'event: put\ndata: {"path":"/","data":null}\n\n',
      { headers: { 'Content-Type': 'text/event-stream' } }
    ));

    const url = `http://localhost:3000/api/sessions/${sessionId}/stream`;
    const context = { params: Promise.resolve({ id: sessionId }) };
    const outsider = await teacherDemoPost(
      makeJsonRequest('http://localhost:3000/api/auth/teacher/demo', 'POST')
    );
    const outsiderCookie = extractCookieHeader(outsider, TEACHER_COOKIE_NAME);

    const settings = ['FIREBASE_DATABASE_URL', 'FIREBASE_DATABASE_SECRET', 'NOLA_DISABLE_FIREBASE',
      'NOLA_REALTIME_TRANSPORT', 'NEXT_PUBLIC_NOLA_REALTIME_TRANSPORT'];
    const previous = settings.map((key) => [key, process.env[key]] as const);
    try {
      for (const key of settings) delete process.env[key];
      process.env.FIREBASE_DATABASE_URL = 'https://example.firebaseio.com';
      expect((await sessionStreamGet(makeJsonRequest(url, 'GET', undefined, teacherCookie), context)).status).toBe(204);

      process.env.FIREBASE_DATABASE_SECRET = 'test-only-secret';
      expect((await sessionStreamGet(makeJsonRequest(url, 'GET'), context)).status).toBe(401);
      expect((await sessionStreamGet(makeJsonRequest(url, 'GET', undefined, outsiderCookie), context)).status).toBe(403);
      expect(upstream).not.toHaveBeenCalled();

      const response = await sessionStreamGet(makeJsonRequest(url, 'GET', undefined, student1Cookie), context);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/event-stream');
      expect(await response.text()).toContain('event: put');
      const [firebaseUrl, options] = upstream.mock.calls[0];
      expect(String(firebaseUrl)).toBe(`https://example.firebaseio.com/nola_private_sessions/${sessionId}.json?auth=test-only-secret`);
      expect(options?.headers).toEqual({ Accept: 'text/event-stream' });
    } finally {
      upstream.mockRestore();
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('4. executes voice commands for water cycle concept map, 3 German food words, and graceful failure fallback', async () => {
    // 4a. "buat peta konsep siklus air"
    const mapRes = await voiceCommandPost(
      makeJsonRequest(
        'http://localhost:3000/api/ai/voice-command',
        'POST',
        {
          transcript: 'buat peta konsep siklus air',
          language: 'id',
          existingElements: [],
        },
        teacherCookie
      )
    );
    expect(mapRes.status).toBe(200);
    const mapJson = (await mapRes.json()) as {
      ok: boolean;
      intent: string;
      source: string;
      elements: BoardElement[];
    };
    expect(mapJson.ok).toBe(true);
    expect(mapJson.intent).toBe('concept_map');
    expect(mapJson.source).toBe('fast-path');
    expect(mapJson.elements).toHaveLength(1);
    expect(mapJson.elements[0].type).toBe('concept_map');
    expect(mapJson.elements[0].content.center).toBe('Siklus Air');

    // 4b. "tulis tiga kosakata tentang makanan dalam bahasa Jerman"
    const vocabRes = await voiceCommandPost(
      makeJsonRequest(
        'http://localhost:3000/api/ai/voice-command',
        'POST',
        {
          transcript: 'tulis tiga kosakata tentang makanan dalam bahasa Jerman',
          language: 'id',
          existingElements: mapJson.elements,
        },
        teacherCookie
      )
    );
    expect(vocabRes.status).toBe(200);
    const vocabJson = (await vocabRes.json()) as {
      ok: boolean;
      intent: string;
      elements: BoardElement[];
    };
    expect(vocabJson.ok).toBe(true);
    expect(vocabJson.intent).toBe('vocabulary_list');
    expect(vocabJson.elements).toHaveLength(1);
    expect(vocabJson.elements[0].type).toBe('list');

    const items = vocabJson.elements[0].content.items as Array<{ text: string }>;
    expect(items).toHaveLength(3);
    expect(items.every((it) => /^(der|die|das)\s+/.test(it.text))).toBe(true);
    expect(items.some((it) => /[äöüß]/.test(it.text))).toBe(true);

    boardElements = [...mapJson.elements, ...vocabJson.elements];

    // 4c. Graceful failure fallback with canUseManual: true
    const failRes = await voiceCommandPost(
      makeJsonRequest(
        'http://localhost:3000/api/ai/voice-command',
        'POST',
        {
          transcript: 'buat peta konsep siklus air',
          simulateFailure: true,
        },
        teacherCookie
      )
    );
    expect(failRes.status).toBe(502);
    const failJson = (await failRes.json()) as {
      ok: boolean;
      canUseManual: boolean;
      error: string;
    };
    expect(failJson.ok).toBe(false);
    expect(failJson.canUseManual).toBe(true);
    expect(failJson.error).toBeTruthy();
  });

  it('5. persists board elements for teacher and blocks regular student edits (403) without P2 lock', async () => {
    // Teacher saves board elements
    const saveRes = await sessionDetailPatch(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}`,
        'PATCH',
        { boardElements },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(saveRes.status).toBe(200);

    // Regular student without edit lock gets 403 trying to edit board
    const studentPatch = await sessionDetailPatch(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}`,
        'PATCH',
        { boardElements: [] },
        student1Cookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(studentPatch.status).toBe(403);

    // Verify board persisted intact on GET
    const getRes = await sessionDetailGet(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}`,
        'GET',
        undefined,
        student1Cookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(getRes.status).toBe(200);
    const getData = (await getRes.json()) as { boardElements: BoardElement[] };
    expect(getData.boardElements).toHaveLength(2);
    expect(getData.boardElements.map((e) => e.type)).toEqual([
      'concept_map',
      'list',
    ]);
  });

  it('6. translates in-board text ID->DE preserving ä, ö, ü, ß and handles failure without mutating board', async () => {
    const trSentence = await translatePost(
      makeJsonRequest(
        'http://localhost:3000/api/ai/translate',
        'POST',
        {
          text: 'Jalan itu sangat besar dan indah.',
          targetLang: 'de',
          sourceLang: 'id',
        },
        teacherCookie
      )
    );
    expect(trSentence.status).toBe(200);
    const trJson = (await trSentence.json()) as {
      ok: boolean;
      translatedText: string;
    };
    expect(trJson.ok).toBe(true);
    expect(trJson.translatedText).toBe('Die Straße ist sehr groß und schön.');
    expect(trJson.translatedText).toContain('ß');
    expect(trJson.translatedText).toContain('ö');

    // Verify ä and ü preservation too
    const trCheese = await translatePost(
      makeJsonRequest(
        'http://localhost:3000/api/ai/translate',
        'POST',
        { text: 'Keju', targetLang: 'de', sourceLang: 'id' },
        teacherCookie
      )
    );
    const cheeseJson = (await trCheese.json()) as { translatedText: string };
    expect(cheeseJson.translatedText).toContain('ä');

    const trStudent = await translatePost(
      makeJsonRequest(
        'http://localhost:3000/api/ai/translate',
        'POST',
        { text: 'Siswa', targetLang: 'de', sourceLang: 'id' },
        teacherCookie
      )
    );
    const studentJson = (await trStudent.json()) as { translatedText: string };
    expect(studentJson.translatedText).toContain('ü');

    // Simulated failure returns 502 with error, leaving persisted board unchanged
    const failTr = await translatePost(
      makeJsonRequest(
        'http://localhost:3000/api/ai/translate',
        'POST',
        {
          text: 'Siklus Air',
          targetLang: 'de',
          simulateFailure: true,
        },
        teacherCookie
      )
    );
    expect(failTr.status).toBe(502);
    const failData = (await failTr.json()) as { ok: boolean; error: string };
    expect(failData.ok).toBe(false);
    expect(failData.error).toBeTruthy();

    // Board still has original 2 elements untouched
    const checkBoard = await sessionDetailGet(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}`,
        'GET',
        undefined,
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    const checkData = (await checkBoard.json()) as { boardElements: BoardElement[] };
    expect(checkData.boardElements).toHaveLength(2);
  });

  it('7. excludes absent student in spin wheel (20 draws), posts balanced groups to board, and tracks attendance history', async () => {
    // Mark student 3 (Budi) absent
    const toggleRes = await attendancePatch(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}/attendance`,
        'PATCH',
        { studentId: student3Id, status: 'absent' },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(toggleRes.status).toBe(200);
    const toggleData = (await toggleRes.json()) as {
      presentCount: number;
      absentCount: number;
    };
    expect(toggleData.presentCount).toBe(2);
    expect(toggleData.absentCount).toBe(1);

    // Spin wheel pick_one 20 times -> NEVER picks absent student3Id (Budi)
    for (let i = 0; i < 20; i++) {
      const spinRes = await wheelPost(
        makeJsonRequest(
          `http://localhost:3000/api/sessions/${sessionId}/wheel`,
          'POST',
          { mode: 'pick_one' },
          teacherCookie
        ),
        { params: Promise.resolve({ id: sessionId }) }
      );
      expect(spinRes.status).toBe(200);
      const spinJson = (await spinRes.json()) as {
        result: { type: string; winner?: { studentId: string; nickname: string } };
      };
      expect(spinJson.result.type).toBe('winner');
      expect(spinJson.result.winner).toBeTruthy();
      expect(spinJson.result.winner!.studentId).not.toBe(student3Id);
      expect([student1Id, student2Id]).toContain(spinJson.result.winner!.studentId);
    }

    // Split into 2 groups with postToBoard: true
    const groupRes = await wheelPost(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}/wheel`,
        'POST',
        { mode: 'split_groups', groupCount: 2, postToBoard: true },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(groupRes.status).toBe(200);
    const groupJson = (await groupRes.json()) as {
      result: { type: string; groups: WheelGroup[] };
      boardElements: BoardElement[];
    };
    expect(groupJson.result.type).toBe('groups');
    expect(groupJson.result.groups).toHaveLength(2);

    const sizes = groupJson.result.groups.map((g) => g.members.length);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
    const allGroupedIds = groupJson.result.groups.flatMap((g) =>
      g.members.map((m) => m.studentId)
    );
    expect(allGroupedIds).not.toContain(student3Id);
    expect(new Set(allGroupedIds)).toEqual(new Set([student1Id, student2Id]));

    // Verify groups element persisted onto session board
    expect(groupJson.boardElements.some((el) => el.type === 'groups')).toBe(true);
    boardElements = groupJson.boardElements;

    // Verify GET /api/sessions?classId=... returns per-meeting attendance history
    const histRes = await sessionsGet(
      makeJsonRequest(
        `http://localhost:3000/api/sessions?classId=${encodeURIComponent(classId)}`,
        'GET',
        undefined,
        teacherCookie
      )
    );
    expect(histRes.status).toBe(200);
    const histJson = (await histRes.json()) as {
      sessions: Array<{
        id: string;
        presentCount: number;
        absentCount: number;
        attendance: Array<{ studentId: string; status: string }>;
      }>;
    };
    expect(histJson.sessions).toHaveLength(1);
    expect(histJson.sessions[0].id).toBe(sessionId);
    expect(histJson.sessions[0].presentCount).toBe(2);
    expect(histJson.sessions[0].absentCount).toBe(1);
    expect(histJson.sessions[0].attendance).toHaveLength(3);
  });

  it('8. runs full Live Board Quiz lifecycle: AI draft -> edit -> live (answers hidden) -> respond + 409 dup -> close + accurate % summary', async () => {
    // 8a. Generate draft questions from current board
    const genRes = await generateQuizPost(
      makeJsonRequest(
        'http://localhost:3000/api/ai/generate-quiz',
        'POST',
        {
          elements: boardElements,
          count: 4,
          language: 'id',
          includeSpeaking: false,
        },
        teacherCookie
      )
    );
    expect(genRes.status).toBe(200);
    const genJson = (await genRes.json()) as {
      ok: boolean;
      questions: QuizQuestion[];
    };
    expect(genJson.ok).toBe(true);
    expect(genJson.questions).toHaveLength(4);
    expect(
      genJson.questions.some(
        (q) =>
          /(der|die|das)/i.test(q.prompt) &&
          ['der', 'die', 'das'].includes(q.correctAnswer)
      )
    ).toBe(true);

    // 8b. Teacher saves draft quiz
    const createRes = await quizzesPost(
      makeJsonRequest(
        'http://localhost:3000/api/quizzes',
        'POST',
        {
          classId,
          sessionId,
          title: 'Draf Kuis Siklus Air & Makanan Jerman',
          language: 'id',
          questions: genJson.questions,
        },
        teacherCookie
      )
    );
    expect(createRes.status).toBe(201);
    const createJson = (await createRes.json()) as {
      quiz: { id: string; status: string; questions: QuizQuestion[] };
    };
    const quizId = createJson.quiz.id;
    expect(createJson.quiz.status).toBe('draft');

    // 8c. Teacher edits draft title while in draft status
    const editRes = await quizDetailPatch(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${quizId}`,
        'PATCH',
        { title: 'Kuis Live: Siklus Air & Artikel Jerman' },
        teacherCookie
      ),
      { params: Promise.resolve({ id: quizId }) }
    );
    expect(editRes.status).toBe(200);

    // 8d. Teacher launches quiz live
    const launchRes = await quizDetailPatch(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${quizId}`,
        'PATCH',
        { status: 'live' },
        teacherCookie
      ),
      { params: Promise.resolve({ id: quizId }) }
    );
    expect(launchRes.status).toBe(200);
    const launchJson = (await launchRes.json()) as {
      status: string;
      quiz: { questions: QuizQuestion[] };
    };
    expect(launchJson.status).toBe('live');

    const q1 = launchJson.quiz.questions[0];

    // 8e. Student fetches live quiz -> correctAnswer MUST be hidden!
    const studentQuizGet = await quizDetailGet(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${quizId}`,
        'GET',
        undefined,
        student1Cookie
      ),
      { params: Promise.resolve({ id: quizId }) }
    );
    expect(studentQuizGet.status).toBe(200);
    const studentQuizJson = (await studentQuizGet.json()) as {
      status: string;
      quiz: { questions: Array<Record<string, unknown>> };
    };
    expect(studentQuizJson.status).toBe('live');
    for (const q of studentQuizJson.quiz.questions) {
      expect(q.correctAnswer).toBeUndefined();
    }

    // 8f. Student 1 submits correct answer to Q1 -> 201
    const resp1 = await quizRespondPost(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${quizId}/respond`,
        'POST',
        { questionId: q1.id, answer: q1.correctAnswer },
        student1Cookie
      ),
      { params: Promise.resolve({ id: quizId }) }
    );
    expect(resp1.status).toBe(201);

    // 8g. Student 1 tries answering Q1 a second time -> 409 Conflict!
    const dupResp = await quizRespondPost(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${quizId}/respond`,
        'POST',
        { questionId: q1.id, answer: q1.correctAnswer },
        student1Cookie
      ),
      { params: Promise.resolve({ id: quizId }) }
    );
    expect(dupResp.status).toBe(409);

    // 8h. Student 2 submits wrong answer to Q1 -> 201
    const wrongAnswer =
      q1.options?.find((opt) => opt !== q1.correctAnswer) ?? 'jawaban-salah-xyz';
    const resp2 = await quizRespondPost(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${quizId}/respond`,
        'POST',
        { questionId: q1.id, answer: wrongAnswer },
        student2Cookie
      ),
      { params: Promise.resolve({ id: quizId }) }
    );
    expect(resp2.status).toBe(201);

    // 8i. Teacher closes quiz -> verifies accurate answered count & % correct summary
    const closeRes = await quizDetailPatch(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${quizId}`,
        'PATCH',
        { status: 'closed' },
        teacherCookie
      ),
      { params: Promise.resolve({ id: quizId }) }
    );
    expect(closeRes.status).toBe(200);

    const summaryRes = await quizDetailGet(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${quizId}`,
        'GET',
        undefined,
        teacherCookie
      ),
      { params: Promise.resolve({ id: quizId }) }
    );
    expect(summaryRes.status).toBe(200);
    const summaryJson = (await summaryRes.json()) as {
      status: string;
      answeredCount: number;
      questionSummaries: Array<{
        questionId: string;
        totalResponses: number;
        correctCount: number;
        correctPercent: number;
      }>;
    };
    expect(summaryJson.status).toBe('closed');
    expect(summaryJson.answeredCount).toBe(2);
    const q1Summary = summaryJson.questionSummaries.find(
      (s) => s.questionId === q1.id
    );
    expect(q1Summary).toBeDefined();
    expect(q1Summary!.totalResponses).toBe(2);
    expect(q1Summary!.correctCount).toBe(1);
    expect(q1Summary!.correctPercent).toBe(50);
  });

  it('9. saves board as material with crypto shareToken and exposes clean public read-only view with ZERO private leaks', async () => {
    const saveMatRes = await materialsPost(
      makeJsonRequest(
        'http://localhost:3000/api/materials',
        'POST',
        {
          classId,
          sessionId,
          title: 'Materi Siklus Air & Kosakata Makanan Jerman',
          summary: 'Ringkasan papan tulis pertemuan 1',
          language: 'de',
          boardElements,
          publishToMading: true,
        },
        teacherCookie
      )
    );
    expect(saveMatRes.status).toBe(201);
    const saveMatJson = (await saveMatRes.json()) as {
      material: { id: string; shareToken: string; title: string };
    };
    const { shareToken } = saveMatJson.material;
    expect(shareToken.length).toBeGreaterThanOrEqual(16);

    // Public unauthenticated GET /api/materials/share/[token]
    const publicRes = await materialShareGet(
      makeJsonRequest(
        `http://localhost:3000/api/materials/share/${shareToken}`,
        'GET'
      ),
      { params: Promise.resolve({ token: shareToken }) }
    );
    expect(publicRes.status).toBe(200);

    const publicJson = (await publicRes.json()) as {
      material: {
        id: string;
        title: string;
        language: string;
        boardElements: BoardElement[];
        className: string;
        teacherName: string;
      };
    };

    expect(publicJson.material.title).toBe(
      'Materi Siklus Air & Kosakata Makanan Jerman'
    );
    expect(publicJson.material.language).toBe('de');
    expect(publicJson.material.className).toBe('Bahasa Jerman & IPA 10B');
    expect(publicJson.material.teacherName).toBe('Pak Hendra Wijaya');
    expect(publicJson.material.boardElements).toHaveLength(boardElements.length);

    // Strictly verify ZERO private data is leaked in public payload
    const rawPayload = JSON.stringify(publicJson);
    expect(rawPayload).not.toContain('hendra@nola.edu');
    expect(rawPayload).not.toContain('passwordHash');
    expect(rawPayload).not.toContain('password_hash');
    expect(rawPayload).not.toContain('scrypt$');
    expect(rawPayload).not.toContain('pin_hash');
    expect(rawPayload).not.toContain('2468');
    expect(rawPayload).not.toContain(classCode);
    expect(rawPayload).not.toContain(sessionId);
  });

  it('10. enforces server-side draft filtering, live quiz stripping, PIN claim guard, absent wheel rejection, and quiz grading rules', async () => {
    // 10a. Teacher adds a draft element on the board alongside published elements
    const nowIso = new Date().toISOString();
    const draftEl: BoardElement = {
      id: 'el-draft-secret',
      type: 'vocab_card',
      x: 80,
      y: 80,
      width: 320,
      height: 180,
      language: 'de',
      title: 'Draft Kosakata Rahasia',
      isDraft: true,
      content: { topic: 'Geheim', items: [] },
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const patchBoardRes = await sessionDetailPatch(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}`,
        'PATCH',
        { boardElements: [...boardElements, draftEl] },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(patchBoardRes.status).toBe(200);

    // 10b. Teacher creates a draft quiz with explanation, then tests draft visibility & live answer/explanation stripping
    const quizQuestions: QuizQuestion[] = [
      {
        id: 'q-reg-de',
        type: 'fill_blank',
        prompt: 'Lengkapi: die ___ (jalan)',
        correctAnswer: 'die Straße',
        explanation: 'Straße ditulis dengan ß setelah vokal panjang.',
        language: 'de',
      },
      {
        id: 'q-reg-spk',
        type: 'speaking',
        prompt: 'Ucapkan:',
        targetSentence: 'Ich trinke Wasser',
        correctAnswer: 'Ich trinke Wasser',
        explanation: 'Pelafalan kalimat sederhana.',
        language: 'de',
      },
    ];
    const draftQuizRes = await quizzesPost(
      makeJsonRequest(
        'http://localhost:3000/api/quizzes',
        'POST',
        {
          classId,
          sessionId,
          title: 'Kuis Regresi Bahasa Jerman',
          language: 'de',
          questions: quizQuestions,
        },
        teacherCookie
      )
    );
    expect(draftQuizRes.status).toBe(201);
    const draftQuizId = ((await draftQuizRes.json()) as { quiz: { id: string } }).quiz.id;

    // Student cannot see draft quiz in list or fetch it directly (403)
    const studentListDraftRes = await quizzesGet(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes?classId=${classId}`,
        'GET',
        undefined,
        student1Cookie
      )
    );
    expect(studentListDraftRes.status).toBe(200);
    const studentListDraftJson = (await studentListDraftRes.json()) as {
      quizzes: Array<{ id: string }>;
    };
    expect(studentListDraftJson.quizzes.some((q) => q.id === draftQuizId)).toBe(false);

    const studentDraftDetailRes = await quizDetailGet(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${draftQuizId}`,
        'GET',
        undefined,
        student1Cookie
      ),
      { params: Promise.resolve({ id: draftQuizId }) }
    );
    expect(studentDraftDetailRes.status).toBe(403);

    // Launch quiz live
    const launchRes = await quizDetailPatch(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${draftQuizId}`,
        'PATCH',
        { status: 'live' },
        teacherCookie
      ),
      { params: Promise.resolve({ id: draftQuizId }) }
    );
    expect(launchRes.status).toBe(200);

    // 10c. GET /api/classes/[id] as student strips isDraft elements AND strips correctAnswer + explanation on open activeQuiz
    const studentClassRes = await classDetailGet(
      makeJsonRequest(
        `http://localhost:3000/api/classes/${classId}`,
        'GET',
        undefined,
        student1Cookie
      ),
      { params: Promise.resolve({ id: classId }) }
    );
    expect(studentClassRes.status).toBe(200);
    const studentClassJson = (await studentClassRes.json()) as {
      activeSession: {
        boardState: BoardElement[];
        activeQuiz: {
          isOpen: boolean;
          questions: Array<Record<string, unknown>>;
        } | null;
      };
    };
    expect(studentClassJson.activeSession.boardState.some((el) => el.id === 'el-draft-secret')).toBe(
      false
    );
    expect(studentClassJson.activeSession.activeQuiz?.isOpen).toBe(true);
    for (const q of studentClassJson.activeSession.activeQuiz?.questions ?? []) {
      expect(q.correctAnswer).toBeUndefined();
      expect(q.explanation).toBeUndefined();
    }

    // 10d. GET /api/sessions/[id] as student hides isDraft elements; PATCH by edit-lock student preserves existing teacher isDraft elements
    const studentSessionRes = await sessionDetailGet(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}`,
        'GET',
        undefined,
        student1Cookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(studentSessionRes.status).toBe(200);
    const studentSessionJson = (await studentSessionRes.json()) as {
      session: { boardState: BoardElement[] };
    };
    expect(studentSessionJson.session.boardState.some((el) => el.id === 'el-draft-secret')).toBe(
      false
    );

    // Grant edit lock to student1, let student1 PATCH boardElements without draftEl, then verify teacher still sees draftEl
    const grantRes = await sessionDetailPatch(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}`,
        'PATCH',
        { editLockStudentId: student1Id },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(grantRes.status).toBe(200);

    const studentEditRes = await sessionDetailPatch(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}`,
        'PATCH',
        { boardElements },
        student1Cookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(studentEditRes.status).toBe(200);

    const teacherAfterStudentEdit = await sessionDetailGet(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}`,
        'GET',
        undefined,
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    const teacherSessionJson = (await teacherAfterStudentEdit.json()) as {
      session: { boardState: BoardElement[] };
    };
    expect(teacherSessionJson.session.boardState.some((el) => el.id === 'el-draft-secret')).toBe(
      true
    );

    // 10e. Unauthenticated caller trying to attach a PIN to an existing PIN-less student ("Raka") gets 409
    const hijackPinRes = await studentJoinPost(
      makeJsonRequest('http://localhost:3000/api/auth/student/join', 'POST', {
        classCode,
        nickname: 'Raka',
        pin: '1234',
      })
    );
    expect(hijackPinRes.status).toBe(409);

    // 10f. Wheel endpoint returns 400 when result specifies an absent student (student3Id was marked absent)
    await attendancePatch(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}/attendance`,
        'PATCH',
        { studentId: student3Id, status: 'absent' },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    const invalidWheelRes = await wheelPost(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}/wheel`,
        'POST',
        {
          mode: 'pick_one',
          result: {
            type: 'winner',
            winner: { studentId: student3Id, nickname: 'Budi' },
          },
        },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(invalidWheelRes.status).toBe(400);

    // 10g. Quiz respond: rejects empty-after-sanitization answer (400), accepts German ß <-> ss, and grades speaking server-side
    const emptySanitizedRes = await quizRespondPost(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${draftQuizId}/respond`,
        'POST',
        { questionId: 'q-reg-de', answer: '<script>x</script>' },
        student1Cookie
      ),
      { params: Promise.resolve({ id: draftQuizId }) }
    );
    expect(emptySanitizedRes.status).toBe(400);

    const ssMatchRes = await quizRespondPost(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${draftQuizId}/respond`,
        'POST',
        { questionId: 'q-reg-de', answer: 'die Strasse' },
        student1Cookie
      ),
      { params: Promise.resolve({ id: draftQuizId }) }
    );
    expect(ssMatchRes.status).toBe(201);

    const speakingMatchRes = await quizRespondPost(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${draftQuizId}/respond`,
        'POST',
        { questionId: 'q-reg-spk', answer: 'Ich trinke Wasser' },
        student1Cookie
      ),
      { params: Promise.resolve({ id: draftQuizId }) }
    );
    expect(speakingMatchRes.status).toBe(201);

    // Close quiz and verify student1 got both ß<->ss and speaking marked correct
    await quizDetailPatch(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${draftQuizId}`,
        'PATCH',
        { status: 'closed' },
        teacherCookie
      ),
      { params: Promise.resolve({ id: draftQuizId }) }
    );

    const closedDetailRes = await quizDetailGet(
      makeJsonRequest(
        `http://localhost:3000/api/quizzes/${draftQuizId}`,
        'GET',
        undefined,
        student1Cookie
      ),
      { params: Promise.resolve({ id: draftQuizId }) }
    );
    expect(closedDetailRes.status).toBe(200);
    const closedJson = (await closedDetailRes.json()) as {
      myResponses: Array<{ questionId: string; isCorrect?: boolean }>;
    };
    const rDe = closedJson.myResponses.find((r) => r.questionId === 'q-reg-de');
    const rSpk = closedJson.myResponses.find((r) => r.questionId === 'q-reg-spk');
    expect(rDe?.isCorrect).toBe(true);
    expect(rSpk?.isCorrect).toBe(true);
  });

  it('11. handles POST /api/sessions/[id]/edit-access lifecycle (request, student grant 403, teacher grant 200, teacher revoke 200)', async () => {
    // Student requests edit access -> 200
    const reqRes = await editAccessPost(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}/edit-access`,
        'POST',
        { action: 'request' },
        student2Cookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(reqRes.status).toBe(200);
    const reqJson = (await reqRes.json()) as {
      editLockStudentId: string | null;
      editRequests: Array<{ studentId: string; nickname: string }>;
    };
    expect(reqJson.editRequests.some((r) => r.studentId === student2Id)).toBe(true);

    // Student cannot grant edit access -> 401/403
    const forbiddenGrant = await editAccessPost(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}/edit-access`,
        'POST',
        { action: 'grant', studentId: student2Id },
        student2Cookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect([401, 403]).toContain(forbiddenGrant.status);

    // Teacher grants edit access to student2 -> 200 and clears student2 from editRequests
    const grantRes = await editAccessPost(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}/edit-access`,
        'POST',
        { action: 'grant', studentId: student2Id },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(grantRes.status).toBe(200);
    const grantJson = (await grantRes.json()) as {
      editLockStudentId: string | null;
      editRequests: Array<{ studentId: string }>;
    };
    expect(grantJson.editLockStudentId).toBe(student2Id);
    expect(grantJson.editRequests.some((r) => r.studentId === student2Id)).toBe(false);

    // Teacher revokes edit access -> 200 and clears editLockStudentId
    const revokeRes = await editAccessPost(
      makeJsonRequest(
        `http://localhost:3000/api/sessions/${sessionId}/edit-access`,
        'POST',
        { action: 'revoke', studentId: student2Id },
        teacherCookie
      ),
      { params: Promise.resolve({ id: sessionId }) }
    );
    expect(revokeRes.status).toBe(200);
    const revokeJson = (await revokeRes.json()) as {
      editLockStudentId: string | null;
      editRequests: Array<{ studentId: string }>;
    };
    expect(revokeJson.editLockStudentId).toBeNull();
  });
});
