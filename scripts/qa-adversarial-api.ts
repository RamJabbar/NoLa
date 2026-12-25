/**
 * Adversarial API, Authorization, Privacy & 40-Student Concurrency QA Script
 * Runs against a local isolated server (temp SQLite DB — never touches production Firebase!).
 */

const BASE = 'http://127.0.0.1:3000';

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

const checks: Check[] = [];
function rec(name: string, ok: boolean, detail: string) {
  checks.push({ name, ok, detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name} — ${detail}`);
}

async function main() {
  // 1. Unauthenticated checks (401)
  const unauthGet = await fetch(`${BASE}/api/sessions/session-demo-1/pronunciation`);
  rec('Unauth GET /pronunciation returns 401', unauthGet.status === 401, `HTTP ${unauthGet.status}`);

  const unauthPost = await fetch(`${BASE}/api/sessions/session-demo-1/pronunciation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  rec('Unauth POST /pronunciation returns 401', unauthPost.status === 401, `HTTP ${unauthPost.status}`);

  const unauthRem = await fetch(`${BASE}/api/ai/board-agent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'remediation' }),
  });
  rec('Unauth POST /api/ai/board-agent remediation returns 401', unauthRem.status === 401, `HTTP ${unauthRem.status}`);

  // 2. WASM/Worker/Worklet static assets & MIME check
  const wasmRes = await fetch(`${BASE}/wasm/nola_dsp.wasm`);
  const wasmBytes = await wasmRes.arrayBuffer();
  rec(
    'Served /wasm/nola_dsp.wasm with valid WASM MIME & non-empty',
    wasmRes.status === 200 && (wasmRes.headers.get('content-type') || '').includes('wasm') && wasmBytes.byteLength > 1000,
    `HTTP ${wasmRes.status} type=${wasmRes.headers.get('content-type')} bytes=${wasmBytes.byteLength}`
  );

  // 3. Login as Demo Teacher
  const teacherLogin = await fetch(`${BASE}/api/auth/teacher/demo`, { method: 'POST' });
  const teacherCookie = teacherLogin.headers.get('set-cookie')?.split(';')[0] ?? '';
  rec('Demo teacher login', teacherLogin.status === 200 && Boolean(teacherCookie), `HTTP ${teacherLogin.status}`);

  // 4. Malformed & privacy-violating payloads rejected (400)
  const badJson = await fetch(`${BASE}/api/sessions/session-demo-1/pronunciation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: teacherCookie },
    body: '{bad json',
  });
  rec('Malformed JSON rejected with 400', badJson.status === 400, `HTTP ${badJson.status}`);

  const rawAudioTry = await fetch(`${BASE}/api/sessions/session-demo-1/pronunciation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: teacherCookie },
    body: JSON.stringify({
      sessionId: 'session-demo-1',
      exerciseId: 'spk-de-01',
      language: 'de',
      targetPhoneme: 'yː',
      status: 'error',
      score: 0.3,
      confidence: 0.8,
      audioQuality: 'good',
      phase: 'pre',
      clientTimestamp: new Date().toISOString(),
      audioBase64: 'SGVsbG8=',
    }),
  });
  rec('Raw audioBase64 payload strictly rejected (400)', rawAudioTry.status === 400, `HTTP ${rawAudioTry.status}`);

  // 5. Cross-session mismatch rejected (400) & nonexistent session (404)
  const mismatch = await fetch(`${BASE}/api/sessions/session-demo-1/pronunciation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: teacherCookie },
    body: JSON.stringify({
      sessionId: 'other-session-xyz',
      exerciseId: 'spk-de-01',
      language: 'de',
      targetPhoneme: 'yː',
      status: 'error',
      score: 0.3,
      confidence: 0.8,
      audioQuality: 'good',
      phase: 'pre',
      clientTimestamp: new Date().toISOString(),
    }),
  });
  rec('Session ID mismatch rejected (400)', mismatch.status === 400, `HTTP ${mismatch.status}`);

  const ghost = await fetch(`${BASE}/api/sessions/does-not-exist-999/pronunciation`, {
    headers: { Cookie: teacherCookie },
  });
  rec('Nonexistent session returns 404', ghost.status === 404, `HTTP ${ghost.status}`);

  // 6. Tampered client score on noisy audio downgraded server-side to uncertain/null
  const tamperedRes = await fetch(`${BASE}/api/sessions/session-demo-1/pronunciation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: teacherCookie },
    body: JSON.stringify({
      sessionId: 'session-demo-1',
      exerciseId: 'adv-tamper-1',
      language: 'de',
      targetPhoneme: 'yː',
      status: 'correct',
      score: 1.0,
      confidence: 0.99,
      audioQuality: 'noisy',
      phase: 'pre',
      clientTimestamp: new Date().toISOString(),
    }),
  });
  const tamperedJson = (await tamperedRes.json()) as {
    snapshot?: { uncertainEvents?: number };
  };
  rec(
    'Tampered correct+1.0 on noisy audio downgraded to uncertain',
    tamperedRes.status === 201 && (tamperedJson.snapshot?.uncertainEvents ?? 0) >= 1,
    `HTTP ${tamperedRes.status} uncertain=${tamperedJson.snapshot?.uncertainEvents}`
  );

  // 7. 40 concurrent students join + submit pronunciation metadata in parallel
  const studentCookies: string[] = [];
  await Promise.all(
    Array.from({ length: 40 }, async (_, idx) => {
      const res = await fetch(`${BASE}/api/auth/student/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classCode: 'NOLA26',
          nickname: `QAStudent${idx + 1}`,
        }),
      });
      if (res.ok) {
        const c = res.headers.get('set-cookie')?.split(';')[0] ?? '';
        if (c) studentCookies.push(c);
      }
    })
  );
  rec('40 concurrent student joins succeed', studentCookies.length === 40, `joined=${studentCookies.length}/40`);

  const t0 = performance.now();
  const latencies: number[] = [];
  let postOk = 0;
  await Promise.all(
    studentCookies.map(async (cookie, idx) => {
      const ts = performance.now();
      const res = await fetch(`${BASE}/api/sessions/session-demo-1/pronunciation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          sessionId: 'session-demo-1',
          exerciseId: 'conc-de-pre',
          language: 'de',
          targetPhoneme: 'yː',
          status: idx < 26 ? 'error' : 'correct',
          score: idx < 26 ? 0.36 : 0.87,
          confidence: 0.88,
          audioQuality: 'good',
          phase: 'pre',
          clientTimestamp: new Date().toISOString(),
        }),
      });
      latencies.push(performance.now() - ts);
      if (res.status === 201) postOk += 1;
    })
  );
  const totalConcMs = Math.round(performance.now() - t0);
  latencies.sort((a, b) => a - b);
  const p95 = Math.round(latencies[Math.floor(latencies.length * 0.95)] ?? 0);
  rec(
    '40 concurrent student pronunciation metadata POSTs (<2s p95)',
    postOk === 40 && p95 < 2000,
    `ok=${postOk}/40 total=${totalConcMs}ms p95=${p95}ms`
  );

  // 8. Duplicate submission deduplication check (same student re-submits same exercise/phoneme/phase)
  const beforeSnap = (await (
    await fetch(`${BASE}/api/sessions/session-demo-1/pronunciation?language=de`, {
      headers: { Cookie: teacherCookie },
    })
  ).json()) as { completedEvents: number; joinedParticipants: number };

  await fetch(`${BASE}/api/sessions/session-demo-1/pronunciation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: studentCookies[0] },
    body: JSON.stringify({
      sessionId: 'session-demo-1',
      exerciseId: 'conc-de-pre',
      language: 'de',
      targetPhoneme: 'yː',
      status: 'correct',
      score: 0.92,
      confidence: 0.93,
      audioQuality: 'good',
      phase: 'pre',
      clientTimestamp: new Date().toISOString(),
    }),
  });

  const afterSnap = (await (
    await fetch(`${BASE}/api/sessions/session-demo-1/pronunciation?language=de`, {
      headers: { Cookie: teacherCookie },
    })
  ).json()) as { completedEvents: number; joinedParticipants: number };

  rec(
    'Duplicate event deduplicated without inflating counts',
    beforeSnap.completedEvents === afterSnap.completedEvents,
    `before=${beforeSnap.completedEvents} after=${afterSnap.completedEvents}`
  );

  // 9. Student cannot call teacher-only ADK remediation endpoint (401)
  const stuRem = await fetch(`${BASE}/api/ai/board-agent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: studentCookies[0] },
    body: JSON.stringify({ mode: 'remediation' }),
  });
  rec('Student blocked from teacher ADK remediation endpoint', stuRem.status === 401 || stuRem.status === 403, `HTTP ${stuRem.status}`);

  // 10. Student GET /pronunciation does NOT expose per-bucket teacher diagnostic arrays
  const stuView = (await (
    await fetch(`${BASE}/api/sessions/session-demo-1/pronunciation?language=de`, {
      headers: { Cookie: studentCookies[0] },
    })
  ).json()) as Record<string, unknown>;
  rec('Student view hides detailed teacher phoneme buckets', !('phonemes' in stuView) && !('abilityDistribution' in stuView), `keys=${Object.keys(stuView).join(',')}`);

  // 11. Regression smoke: key NoLa pages return HTTP 200
  for (const route of ['/', '/app', '/app/dictionary', '/app/mading', '/app/login', '/app/speaking', '/app/offline/board']) {
    const r = await fetch(`${BASE}${route}`);
    rec(`Route ${route} returns HTTP 200`, r.status === 200, `HTTP ${r.status}`);
  }

  const failed = checks.filter((c) => !c.ok);
  console.log(`\n=== Adversarial API QA Summary: ${checks.length - failed.length} PASS, ${failed.length} FAIL ===`);
  if (failed.length > 0) process.exit(1);
}

void main();
