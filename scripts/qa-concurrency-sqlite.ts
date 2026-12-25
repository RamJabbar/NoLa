/**
 * Isolated Adversarial API & 40-Student Concurrency Test
 * Runs real Next.js App Router handlers directly under Bun + isolated SQLite DB.
 * Zero mutation to production Firebase RTDB.
 */

process.env.NOLA_DATA_STORE = 'sqlite';
process.env.NOLA_DISABLE_FIREBASE = '1';
process.env.NOLA_AUTH_SECRET = 'nola-qa-isolated-secret-2026-xyz';
process.env.NOLA_DB_PATH = `${process.cwd()}/qa-artifacts/live-pronunciation/qa-conc.db`;

import { unlinkSync, existsSync } from 'fs';
for (const ext of ['', '-wal', '-shm']) {
  const f = `${process.env.NOLA_DB_PATH}${ext}`;
  if (existsSync(f)) unlinkSync(f);
}

import { getDb, DEMO_IDS } from '../src/lib/db';
import { signSessionToken, AUTH_COOKIE_NAME } from '../src/lib/auth';
import { GET as pronGet, POST as pronPost } from '../src/app/api/sessions/[id]/pronunciation/route';
import { POST as boardAgentPost } from '../src/app/api/ai/board-agent/route';

const checks: Array<{ name: string; ok: boolean; detail: string }> = [];
function rec(name: string, ok: boolean, detail: string) {
  checks.push({ name, ok, detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name} — ${detail}`);
}

function cookieHeader(token: string): string {
  return `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`;
}

async function main() {
  const db = getDb();
  const teacherRow = db.prepare('SELECT id, name, email, mapel, preferred_language FROM teachers WHERE id = ?').get(DEMO_IDS.teacherId) as {
    id: string; name: string; email: string; mapel: 'EN' | 'ID' | 'DE'; preferred_language: 'id' | 'en' | 'de';
  };
  const teacherToken = signSessionToken({
    id: teacherRow.id,
    role: 'teacher',
    name: teacherRow.name,
    email: teacherRow.email,
    mapel: teacherRow.mapel,
    preferredLanguage: teacherRow.preferred_language,
  });

  // Create 40 isolated students in demo class
  const insertStudent = db.prepare(
    `INSERT OR IGNORE INTO students (id, class_id, nickname, pin_hash, created_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?)`
  );
  const now = new Date().toISOString();
  const studentTokens: string[] = [];
  for (let i = 0; i < 40; i++) {
    const sid = `qa-stu-${i}`;
    insertStudent.run(sid, DEMO_IDS.classId, `QA_${i}`, now, now);
    studentTokens.push(
      signSessionToken({
        id: sid,
        role: 'student',
        classId: DEMO_IDS.classId,
        classCode: 'NOLA26',
        nickname: `QA_${i}`,
      })
    );
  }

  // Create a second teacher & class to test cross-class isolation (403)
  db.prepare(
    `INSERT OR IGNORE INTO teachers (id, name, email, mapel, password_hash, preferred_language, created_at, updated_at)
     VALUES ('qa-other-t', 'Other Teacher', 'other@test.edu', 'EN', 'x', 'en', ?, ?)`
  ).run(now, now);
  db.prepare(
    `INSERT OR IGNORE INTO classes (id, teacher_id, name, description, language, class_code, leaderboard_enabled, point_weights_json, created_at, updated_at)
     VALUES ('qa-other-c', 'qa-other-t', 'Other Class', 'desc', 'en', 'OTH999', 0, '{"easy":100,"medium":200,"hard":300}', ?, ?)`
  ).run(now, now);
  db.prepare(
    `INSERT OR IGNORE INTO students (id, class_id, nickname, pin_hash, created_at, updated_at)
     VALUES ('qa-other-stu', 'qa-other-c', 'Outsider', NULL, ?, ?)`
  ).run(now, now);
  const outsiderToken = signSessionToken({
    id: 'qa-other-stu',
    role: 'student',
    classId: 'qa-other-c',
    classCode: 'OTH999',
    nickname: 'Outsider',
  });

  const ctx = { params: Promise.resolve({ id: DEMO_IDS.sessionId }) };

  // 1. Unauthenticated 401
  const rUnauth = await pronGet(new Request('http://local/api/sessions/x/pronunciation'), ctx);
  rec('Unauth GET returns 401', rUnauth.status === 401, `HTTP ${rUnauth.status}`);

  // 2. Cross-class outsider 403
  const rCross = await pronGet(
    new Request('http://local/api/sessions/x/pronunciation', { headers: { Cookie: cookieHeader(outsiderToken) } }),
    ctx
  );
  rec('Cross-class student GET blocked with 403', rCross.status === 403, `HTTP ${rCross.status}`);

  // 3. Raw audioBase64 rejected 400
  const rAudio = await pronPost(
    new Request('http://local/api/sessions/x/pronunciation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(studentTokens[0]) },
      body: JSON.stringify({
        sessionId: DEMO_IDS.sessionId,
        exerciseId: 'ex-1',
        language: 'de',
        targetPhoneme: 'yː',
        status: 'error',
        score: 0.3,
        confidence: 0.85,
        audioQuality: 'good',
        phase: 'pre',
        clientTimestamp: now,
        audioBase64: 'AAA=',
      }),
    }),
    ctx
  );
  rec('Raw audioBase64 rejected with 400', rAudio.status === 400, `HTTP ${rAudio.status}`);

  // 4. Tampered score on noisy audio downgraded to uncertain
  const rTamper = await pronPost(
    new Request('http://local/api/sessions/x/pronunciation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(studentTokens[0]) },
      body: JSON.stringify({
        sessionId: DEMO_IDS.sessionId,
        exerciseId: 'ex-tamper',
        language: 'de',
        targetPhoneme: 'yː',
        status: 'correct',
        score: 1.0,
        confidence: 0.99,
        audioQuality: 'noisy',
        phase: 'pre',
        clientTimestamp: now,
      }),
    }),
    ctx
  );
  const tJson = (await rTamper.json()) as { snapshot?: { uncertainEvents?: number } };
  rec('Tampered score on noisy audio downgraded to uncertain', rTamper.status === 201 && (tJson.snapshot?.uncertainEvents ?? 0) === 1, `HTTP ${rTamper.status} uncertain=${tJson.snapshot?.uncertainEvents}`);

  // 5. 40 concurrent students POST pre + post remediation
  const times: number[] = [];
  let okCount = 0;
  await Promise.all(
    studentTokens.map(async (tok, idx) => {
      const t0 = performance.now();
      const r = await pronPost(
        new Request('http://local/api/sessions/x/pronunciation', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(tok) },
          body: JSON.stringify({
            sessionId: DEMO_IDS.sessionId,
            exerciseId: 'conc-pre',
            language: 'de',
            targetPhoneme: 'yː',
            status: idx < 28 ? 'error' : 'correct',
            score: idx < 28 ? 0.32 : 0.88,
            confidence: 0.9,
            audioQuality: 'good',
            phase: 'pre',
            clientTimestamp: now,
          }),
        }),
        ctx
      );
      times.push(performance.now() - t0);
      if (r.status === 201) okCount += 1;
    })
  );
  times.sort((a, b) => a - b);
  const p95 = Math.round(times[Math.floor(times.length * 0.95)] ?? 0);
  rec('40 concurrent student POSTs succeed (<2s p95)', okCount === 40 && p95 < 2000, `ok=${okCount}/40 p95=${p95}ms`);

  // 6. Duplicate dedupe check
  const snapBefore = (await (
    await pronGet(
      new Request('http://local/api/sessions/x/pronunciation?language=de', { headers: { Cookie: cookieHeader(teacherToken) } }),
      ctx
    )
  ).json()) as { completedEvents: number; joinedParticipants: number };

  await pronPost(
    new Request('http://local/api/sessions/x/pronunciation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(studentTokens[0]) },
      body: JSON.stringify({
        sessionId: DEMO_IDS.sessionId,
        exerciseId: 'conc-pre',
        language: 'de',
        targetPhoneme: 'yː',
        status: 'correct',
        score: 0.95,
        confidence: 0.95,
        audioQuality: 'good',
        phase: 'pre',
        clientTimestamp: now,
      }),
    }),
    ctx
  );

  const snapAfter = (await (
    await pronGet(
      new Request('http://local/api/sessions/x/pronunciation?language=de', { headers: { Cookie: cookieHeader(teacherToken) } }),
      ctx
    )
  ).json()) as { completedEvents: number; joinedParticipants: number };

  rec('Duplicate student submission deduplicated cleanly', snapBefore.completedEvents === snapAfter.completedEvents && snapAfter.joinedParticipants === 40, `events=${snapAfter.completedEvents} students=${snapAfter.joinedParticipants}`);

  // 7. Student GET hides teacher diagnostic phoneme buckets
  const stuView = (await (
    await pronGet(
      new Request('http://local/api/sessions/x/pronunciation?language=de', { headers: { Cookie: cookieHeader(studentTokens[0]) } }),
      ctx
    )
  ).json()) as Record<string, unknown>;
  rec('Student GET hides detailed teacher buckets', !('phonemes' in stuView) && !('abilityDistribution' in stuView), `keys=${Object.keys(stuView).join(',')}`);

  // 8. Student blocked from teacher-only ADK remediation route (401)
  const stuRem = await boardAgentPost(
    new Request('http://local/api/ai/board-agent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieHeader(studentTokens[0]) },
      body: JSON.stringify({ mode: 'remediation' }),
    })
  );
  rec('Student blocked from teacher ADK remediation (401)', stuRem.status === 401, `HTTP ${stuRem.status}`);

  const failed = checks.filter((c) => !c.ok);
  console.log(`\n=== Isolated Adversarial API & Concurrency Summary: ${checks.length - failed.length} PASS, ${failed.length} FAIL ===`);
  if (failed.length > 0) process.exit(1);
}

void main();
