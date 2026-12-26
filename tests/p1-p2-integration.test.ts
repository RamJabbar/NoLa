import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, getDb } from '@/lib/db';

import { POST as registerTeacher } from '@/app/api/auth/register/route';
import { POST as demoLogin } from '@/app/api/auth/teacher/demo/route';
import { POST as joinStudent } from '@/app/api/auth/student/join/route';
import { POST as createClass, GET as listClasses } from '@/app/api/classes/route';
import { PATCH as patchClass } from '@/app/api/classes/[id]/route';
import { POST as createMaterial } from '@/app/api/materials/route';
import { GET as listChallenges, POST as createChallenge } from '@/app/api/challenges/route';
import { GET as getChallenge, PATCH as patchChallenge } from '@/app/api/challenges/[id]/route';
import { POST as submitChallenge } from '@/app/api/challenges/[id]/submit/route';
import { GET as getChallengeResults } from '@/app/api/challenges/[id]/results/route';
import { GET as getSpeakingSentences } from '@/app/api/speaking/sentences/route';
import { POST as submitSpeakingAttempt } from '@/app/api/speaking/attempts/route';
import { GET as listMading, POST as createMading } from '@/app/api/mading/route';
import { PATCH as patchMading, DELETE as deleteMading } from '@/app/api/mading/[id]/route';
import { GET as getDashboard } from '@/app/api/dashboard/route';
import { GET as getStudentProfile } from '@/app/api/student/profile/route';
import { GET as getDictionary, POST as addDictionaryWord } from '@/app/api/dictionary/route';
import { GET as listShares, POST as createShare } from '@/app/api/challenges/shares/route';
import { PATCH as decideShare } from '@/app/api/challenges/shares/[id]/route';

function extractCookieHeader(response: Response): string {
  const headers = response.headers as unknown as {
    getSetCookie?: () => string[];
    get: (k: string) => string | null;
  };
  const list =
    typeof headers.getSetCookie === 'function'
      ? headers.getSetCookie()
      : headers.get('set-cookie')
        ? [headers.get('set-cookie')!]
        : [];
  return list.map((raw) => raw.split(';')[0]).join('; ');
}

function makeJsonReq(url: string, method: string, body?: unknown, cookie?: string): Request {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('P1 (1-8) & P2 End-to-End API Integration', () => {
  let tempDir = '';
  let dbPath = '';
  let teacherACookie = '';
  let teacherBCookie = '';
  let studentCookie = '';
  let classAId = '';
  let classACode = '';
  let classBId = '';
  let classBCode = '';
  let materialId = '';
  let challengeId = '';
  let madingId = '';

  beforeAll(async () => {
    closeDb();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nola-p1-p2-'));
    dbPath = path.join(tempDir, 'test.db');
    process.env.NOLA_DB_PATH = dbPath;
    getDb();

    // Teacher A via 1-click demo
    const demoRes = await demoLogin(
      makeJsonReq('http://localhost/api/auth/teacher/demo', 'POST')
    );
    expect(demoRes.status).toBe(200);
    teacherACookie = extractCookieHeader(demoRes);

    // Create Class A
    const cARes = await createClass(
      makeJsonReq(
        'http://localhost/api/classes',
        'POST',
        { name: 'Kelas Bahasa Jerman P1', language: 'de' },
        teacherACookie
      )
    );
    expect(cARes.status).toBe(201);
    const cAData = await cARes.json();
    classAId = cAData.classRoom.id;
    classACode = cAData.classRoom.classCode;

    // Student joins Class A (no email!)
    const joinRes = await joinStudent(
      makeJsonReq('http://localhost/api/auth/student/join', 'POST', {
        classCode: classACode,
        nickname: 'Sinta',
      })
    );
    expect(joinRes.status).toBe(201);
    studentCookie = extractCookieHeader(joinRes);

    // Save Material in Class A
    const matRes = await createMaterial(
      makeJsonReq(
        'http://localhost/api/materials',
        'POST',
        {
          classId: classAId,
          title: 'Kosakata Makanan Jerman',
          summary: 'der Apfel, der Käse, das Brot',
          language: 'de',
          boardElements: [
            {
              id: 'el-1',
              type: 'text',
              x: 40,
              y: 40,
              width: 300,
              height: 120,
              title: 'Contoh Kalimat',
              content: { text: 'Ich esse jeden Morgen einen Apfel und Käse.' },
              language: 'de',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        },
        teacherACookie
      )
    );
    expect(matRes.status).toBe(201);
    materialId = (await matRes.json()).material.id;

    // Register Teacher B + Class B for P2.2 cross-teacher sharing
    const regB = await registerTeacher(
      makeJsonReq('http://localhost/api/auth/register', 'POST', {
        isGuru: true,
        name: 'Bu Nadia',
        email: 'nadia@nola.edu',
        password: 'password123',
        mapel: 'EN',
      })
    );
    expect(regB.status).toBe(201);
    teacherBCookie = extractCookieHeader(regB);

    const cBRes = await createClass(
      makeJsonReq(
        'http://localhost/api/classes',
        'POST',
        { name: 'Kelas Inggris 11B', language: 'en' },
        teacherBCookie
      )
    );
    expect(cBRes.status).toBe(201);
    const cBData = await cBRes.json();
    classBId = cBData.classRoom.id;
    classBCode = cBData.classRoom.classCode;
  });

  afterAll(() => {
    closeDb();
    delete process.env.NOLA_DB_PATH;
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('P1.1 & P1.6: creates challenge with MCQ, fill_blank, and speaking; enforces retry decay & maxAttempts', async () => {
    const createRes = await createChallenge(
      makeJsonReq(
        'http://localhost/api/challenges',
        'POST',
        {
          classId: classAId,
          materialId,
          title: 'Challenge Makanan Jerman',
          materialSummary: 'Artikel der/die/das dan pengucapan umlaut',
          language: 'de',
          difficulty: 'medium',
          maxAttempts: 2,
          questions: [
            {
              id: 'q1',
              type: 'mcq',
              prompt: 'Artikel yang benar untuk Käse adalah...',
              options: ['der', 'die', 'das', 'den'],
              correctAnswer: 'der',
              language: 'de',
            },
            {
              id: 'q2',
              type: 'fill_blank',
              prompt: 'Bahasa Jerman untuk roti adalah ___ Brot.',
              correctAnswer: 'das',
              language: 'de',
            },
            {
              id: 'q3',
              type: 'speaking',
              prompt: 'Ucapkan kalimat berikut:',
              targetSentence: 'Die Straße ist schön',
              correctAnswer: 'Die Straße ist schön',
              language: 'de',
            },
          ],
        },
        teacherACookie
      )
    );
    expect(createRes.status).toBe(201);
    challengeId = (await createRes.json()).challenge.id;

    // Student fetches challenge without answers leaked
    const studentGet = await getChallenge(
      makeJsonReq(`http://localhost/api/challenges/${challengeId}`, 'GET', undefined, studentCookie),
      { params: Promise.resolve({ id: challengeId }) }
    );
    expect(studentGet.status).toBe(200);
    const getBody = await studentGet.json();
    for (const q of getBody.challenge.questions) {
      expect(q.correctAnswer).toBeUndefined();
    }

    // Attempt 1: 2/3 correct (speaking clearly mispronounced -> server anti-forgery overrides forged accuracy: 1.0)
    const sub1 = await submitChallenge(
      makeJsonReq(
        `http://localhost/api/challenges/${challengeId}/submit`,
        'POST',
        {
          answers: {
            q1: 'der',
            q2: 'das',
            q3: { spokenText: 'Der Haus ist schon', accuracy: 1.0 },
          },
        },
        studentCookie
      ),
      { params: Promise.resolve({ id: challengeId }) }
    );
    expect(sub1.status).toBe(201);
    const sub1Data = await sub1.json();
    expect(sub1Data.submission.attemptNumber).toBe(1);
    expect(sub1Data.submission.correctCount).toBe(2);
    expect(sub1Data.submission.pointsAwarded).toBeGreaterThan(0);

    // Attempt 2: 3/3 correct -> retry multiplier 0.75 * 200 = 150 points
    const sub2 = await submitChallenge(
      makeJsonReq(
        `http://localhost/api/challenges/${challengeId}/submit`,
        'POST',
        {
          answers: {
            q1: 'der',
            q2: 'das',
            q3: { spokenText: 'Die Straße ist schön' },
          },
        },
        studentCookie
      ),
      { params: Promise.resolve({ id: challengeId }) }
    );
    expect(sub2.status).toBe(201);
    const sub2Data = await sub2.json();
    expect(sub2Data.submission.attemptNumber).toBe(2);
    expect(sub2Data.submission.correctCount).toBe(3);
    expect(sub2Data.submission.pointsAwarded).toBe(150);
    expect(sub2Data.remainingAttempts).toBe(0);

    // Attempt 3: blocked because maxAttempts = 2
    const sub3 = await submitChallenge(
      makeJsonReq(
        `http://localhost/api/challenges/${challengeId}/submit`,
        'POST',
        { answers: { q1: 'der', q2: 'das', q3: 'Die Straße ist schön' } },
        studentCookie
      ),
      { params: Promise.resolve({ id: challengeId }) }
    );
    expect(sub3.status).toBe(403);

    // Teacher sees results
    const resRes = await getChallengeResults(
      makeJsonReq(
        `http://localhost/api/challenges/${challengeId}/results`,
        'GET',
        undefined,
        teacherACookie
      ),
      { params: Promise.resolve({ id: challengeId }) }
    );
    expect(resRes.status).toBe(200);
    const resBody = await resRes.json();
    expect(resBody.results).toHaveLength(1);
    expect(resBody.results[0].nickname).toBe('Sinta');
    expect(resBody.results[0].attemptsUsed).toBe(2);
  });

  it('P1.2 & P1.7: serves teacher material + builtin speaking sentences and logs text-only attempts (no audio)', async () => {
    const sentRes = await getSpeakingSentences(
      makeJsonReq(
        `http://localhost/api/speaking/sentences?language=de&classId=${classAId}`,
        'GET',
        undefined,
        studentCookie
      )
    );
    expect(sentRes.status).toBe(200);
    const sentBody = await sentRes.json();
    expect(sentBody.sentences.some((s: { source: string }) => s.source === 'teacher_material')).toBe(
      true
    );
    expect(sentBody.sentences.some((s: { source: string }) => s.source === 'builtin')).toBe(true);

    const attemptRes = await submitSpeakingAttempt(
      makeJsonReq(
        'http://localhost/api/speaking/attempts',
        'POST',
        {
          targetSentence: 'Ich möchte bitte ein Glas Wasser',
          spokenText: 'Ich mochte bitte ein Glas Wasser',
          language: 'de',
          classId: classAId,
        },
        studentCookie
      )
    );
    expect(attemptRes.status).toBe(201);
    const attemptBody = await attemptRes.json();
    expect(attemptBody.saved).toBe(true);
    expect(attemptBody.evaluation.wrongWords).toContain('möchte');
  });

  it('P1.3: Mading Digital supports teacher CRUD from material & read-only student filter/search', async () => {
    const pubRes = await createMading(
      makeJsonReq(
        'http://localhost/api/mading',
        'POST',
        { materialId, title: 'Mading Makanan Jerman' },
        teacherACookie
      )
    );
    expect(pubRes.status).toBe(201);
    madingId = (await pubRes.json()).entry.id;

    // Student cannot post to mading
    const studentPost = await createMading(
      makeJsonReq(
        'http://localhost/api/mading',
        'POST',
        { materialId, title: 'Hacked' },
        studentCookie
      )
    );
    expect(studentPost.status).toBe(401);

    // Search & filter
    const listRes = await listMading(
      makeJsonReq('http://localhost/api/mading?language=de&q=Makanan', 'GET')
    );
    expect(listRes.status).toBe(200);
    const listBody = await listMading(
      makeJsonReq('http://localhost/api/mading?language=de&q=Makanan', 'GET')
    ).then((r) => r.json());
    expect(listBody.entries.some((e: { id: string }) => e.id === madingId)).toBe(true);

    // Teacher edit & delete
    const editRes = await patchMading(
      makeJsonReq(
        `http://localhost/api/mading/${madingId}`,
        'PATCH',
        { title: 'Mading Makanan Jerman (Revisi)' },
        teacherACookie
      ),
      { params: Promise.resolve({ id: madingId }) }
    );
    expect(editRes.status).toBe(200);

    const delRes = await deleteMading(
      makeJsonReq(`http://localhost/api/mading/${madingId}`, 'DELETE', undefined, teacherACookie),
      { params: Promise.resolve({ id: madingId }) }
    );
    expect(delRes.status).toBe(200);
  });

  it('P1.4 & P1.5: Dashboard analytics, frequent missed words, custom point weights, and OFF-by-default leaderboard', async () => {
    // Profile has leaderboard OFF by default
    const profOff = await getStudentProfile(
      makeJsonReq('http://localhost/api/student/profile', 'GET', undefined, studentCookie)
    );
    expect(profOff.status).toBe(200);
    const profOffData = await profOff.json();
    expect(profOffData.leaderboardEnabled).toBe(false);
    expect(profOffData.leaderboard).toBeNull();
    expect(profOffData.student.totalPoints).toBeGreaterThan(0);

    // Teacher views dashboard with student progress & missed words
    const dashRes = await getDashboard(
      makeJsonReq(
        `http://localhost/api/dashboard?classId=${classAId}`,
        'GET',
        undefined,
        teacherACookie
      )
    );
    expect(dashRes.status).toBe(200);
    const dashData = await dashRes.json();
    expect(dashData.summary.activeStudentsCount).toBe(1);
    expect(dashData.students[0].nickname).toBe('Sinta');
    expect(dashData.topMissedWords.length).toBeGreaterThan(0);

    // Teacher updates pointWeights and enables leaderboard
    const patchRes = await patchClass(
      makeJsonReq(
        `http://localhost/api/classes/${classAId}`,
        'PATCH',
        {
          leaderboardEnabled: true,
          pointWeights: { easy: 120, medium: 240, hard: 360 },
        },
        teacherACookie
      ),
      { params: Promise.resolve({ id: classAId }) }
    );
    expect(patchRes.status).toBe(200);

    const profOn = await getStudentProfile(
      makeJsonReq('http://localhost/api/student/profile', 'GET', undefined, studentCookie)
    );
    const profOnData = await profOn.json();
    expect(profOnData.leaderboardEnabled).toBe(true);
    expect(Array.isArray(profOnData.leaderboard)).toBe(true);
    expect(profOnData.leaderboard[0].nickname).toBe('Sinta');
  });

  it('P1.8: Dictionary supports fast bundled lookup & teacher custom word with German umlauts', async () => {
    const addRes = await addDictionaryWord(
      makeJsonReq(
        'http://localhost/api/dictionary',
        'POST',
        {
          classId: classAId,
          word: 'Übung',
          language: 'de',
          article: 'die',
          meaningId: 'latihan',
          meaningEn: 'exercise',
          meaningDe: 'Übung',
          example: 'Die Übung ist sehr hilfreich.',
        },
        teacherACookie
      )
    );
    expect(addRes.status).toBe(201);

    const dictRes = await getDictionary(
      makeJsonReq('http://localhost/api/dictionary?q=Übung&includeBundled=true', 'GET')
    );
    expect(dictRes.status).toBe(200);
    const dictData = await dictRes.json();
    expect(dictData.totalBundled).toBeGreaterThanOrEqual(180);
    expect(dictData.customEntries.some((e: { word: string }) => e.word === 'Übung')).toBe(true);
  });

  it('P2.2: Cross-teacher challenge sharing requires owning teacher approval before cloning to target class', async () => {
    // Teacher A shares challenge to Teacher B's class using Class B code
    const reqShare = await createShare(
      makeJsonReq(
        'http://localhost/api/challenges/shares',
        'POST',
        { challengeId, targetClassCode: classBCode },
        teacherACookie
      )
    );
    expect(reqShare.status).toBe(201);
    const shareId = (await reqShare.json()).share.id;

    // Teacher A cannot self-approve share to Teacher B's class
    const selfApprove = await decideShare(
      makeJsonReq(
        `http://localhost/api/challenges/shares/${shareId}`,
        'PATCH',
        { action: 'accept' },
        teacherACookie
      ),
      { params: Promise.resolve({ id: shareId }) }
    );
    expect(selfApprove.status).toBe(403);

    // Before approval, Class B has 0 challenges
    const beforeList = await listChallenges(
      makeJsonReq(
        `http://localhost/api/challenges?classId=${classBId}`,
        'GET',
        undefined,
        teacherBCookie
      )
    );
    expect((await beforeList.json()).challenges).toHaveLength(0);

    // Teacher B sees incoming share and approves it
    const bShares = await listShares(
      makeJsonReq('http://localhost/api/challenges/shares', 'GET', undefined, teacherBCookie)
    );
    const bSharesData = await bShares.json();
    expect(bSharesData.incoming.some((s: { id: string }) => s.id === shareId)).toBe(true);

    const approveRes = await decideShare(
      makeJsonReq(
        `http://localhost/api/challenges/shares/${shareId}`,
        'PATCH',
        { action: 'accept' },
        teacherBCookie
      ),
      { params: Promise.resolve({ id: shareId }) }
    );
    expect(approveRes.status).toBe(200);
    const approveData = await approveRes.json();
    expect(approveData.share.status).toBe('accepted');
    expect(approveData.clonedChallenge.classId).toBe(classBId);

    // After approval, Class B now has the cloned challenge!
    const afterList = await listChallenges(
      makeJsonReq(
        `http://localhost/api/challenges?classId=${classBId}`,
        'GET',
        undefined,
        teacherBCookie
      )
    );
    const afterData = await afterList.json();
    expect(afterData.challenges).toHaveLength(1);
    expect(afterData.challenges[0].title).toBe('Challenge Makanan Jerman');
    // Confirm listClasses still healthy
    const clsRes = await listClasses(
      makeJsonReq('http://localhost/api/classes', 'GET', undefined, teacherBCookie)
    );
    expect(clsRes.status).toBe(200);
  });

  it('rejects nonexistent sessionId on POST /api/speaking/attempts (400) and invalid mcq options: [] on PATCH /api/challenges/[id] (400)', async () => {
    const badSpeakingRes = await submitSpeakingAttempt(
      makeJsonReq(
        'http://localhost/api/speaking/attempts',
        'POST',
        {
          sessionId: 'sess-does-not-exist-999',
          targetSentence: 'Ich lerne Deutsch',
          spokenText: 'Ich lerne Deutsch',
          language: 'de',
        },
        studentCookie
      )
    );
    expect(badSpeakingRes.status).toBe(400);

    const badChallengePatchRes = await patchChallenge(
      makeJsonReq(
        `http://localhost/api/challenges/${challengeId}`,
        'PATCH',
        {
          questions: [
            {
              id: 'q-invalid-mcq',
              type: 'mcq',
              prompt: 'Apa arti dari Apfel?',
              options: [],
              correctAnswer: 'apel',
              language: 'de',
            },
          ],
        },
        teacherACookie
      ),
      { params: Promise.resolve({ id: challengeId }) }
    );
    expect(badChallengePatchRes.status).toBe(400);
  });
});
