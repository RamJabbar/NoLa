import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  TEACHER_COOKIE_NAME,
  STUDENT_COOKIE_NAME,
  hashPassword,
  hashPin,
  signSessionToken,
  verifyPassword,
  verifyPin,
  verifySessionToken,
} from '@/lib/auth';
import { closeDb, getDb } from '@/lib/db';
import {
  SlidingWindowRateLimiter,
  generateClassCode,
  sanitizeNickname,
  sanitizeText,
} from '@/lib/security';
import { buildSafeBoardBroadcastPayload } from '@/lib/realtime/firebase-rtdb';
import { POST as voiceCommandPost } from '@/app/api/ai/voice-command/route';
import { POST as translatePost } from '@/app/api/ai/translate/route';
import { POST as generateQuizPost } from '@/app/api/ai/generate-quiz/route';
import type { StudentSessionUser, TeacherSessionUser } from '@/types';

describe('security & auth utilities', () => {
  describe('sanitizeText', () => {
    it('strips script/style blocks, HTML tags, javascript: URIs, and control chars', () => {
      const dirty =
        '  <b>Halo</b> <script>alert("xss")</script><style>body{}</style>javascript:void(0)\u0000 Dunia!  ';
      const cleaned = sanitizeText(dirty);
      expect(cleaned).not.toContain('<script>');
      expect(cleaned).not.toContain('alert');
      expect(cleaned).not.toContain('<style>');
      expect(cleaned).not.toContain('<b>');
      expect(cleaned).not.toContain('javascript:');
      expect(cleaned).not.toContain('\u0000');
      expect(cleaned).toContain('Halo');
      expect(cleaned).toContain('Dunia!');
    });

    it('preserves UTF-8 German umlauts (ä, ö, ü, Ä, Ö, Ü), ß, and newlines while enforcing maxLength', () => {
      const german = 'Die Straße ist groß, schön und hat Äpfel, Öl, Übungen.\nZeile 2';
      expect(sanitizeText(german)).toBe(german);
      expect(sanitizeText('abcdef', 4)).toBe('abcd');
      expect(sanitizeText(null)).toBe('');
      expect(sanitizeText(12345)).toBe('');
    });

    it('strips unclosed HTML tags and neutralizes data: URIs while keeping harmless comparisons', () => {
      const unclosed = sanitizeText('<img src=x onerror=alert(1');
      expect(unclosed).not.toContain('<img');
      expect(unclosed).not.toContain('onerror');

      const dataUri = sanitizeText('data:text/html,<script>alert(1)</script>');
      expect(dataUri.toLowerCase()).not.toContain('data:');
      expect(dataUri).not.toContain('<script>');

      expect(sanitizeText('5 < 10')).toBe('5 < 10');
    });
  });

  describe('sanitizeNickname', () => {
    it('normalizes whitespace, strips HTML, and caps length at 32 characters', () => {
      expect(sanitizeNickname('  <b>Alya</b>   Putri\nRahma  ')).toBe(
        'Alya Putri Rahma'
      );
      const longName = 'A'.repeat(60);
      expect(sanitizeNickname(longName)).toHaveLength(32);
    });
  });

  describe('generateClassCode', () => {
    const AMBIGUOUS_CHARS = /[0O1IL]/;
    const VALID_PATTERN = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;

    it('generates 6-character unambiguous uppercase codes with high randomness/uniqueness', () => {
      const generated = new Set<string>();
      for (let i = 0; i < 200; i++) {
        const code = generateClassCode();
        expect(code).toHaveLength(6);
        expect(AMBIGUOUS_CHARS.test(code)).toBe(false);
        expect(VALID_PATTERN.test(code)).toBe(true);
        generated.add(code);
      }
      // Across 200 draws from 31^6 (~887M) space, virtually all codes must be unique
      expect(generated.size).toBeGreaterThanOrEqual(198);
    });
  });

  describe('SlidingWindowRateLimiter', () => {
    it('allows requests within limit, blocks over limit, isolates keys, and resets after window', () => {
      const limiter = new SlidingWindowRateLimiter({
        windowMs: 10_000,
        maxRequests: 3,
      });

      const t0 = 1_700_000_000_000;

      // 3 allowed requests in window
      const r1 = limiter.check('teacher:1', t0);
      const r2 = limiter.check('teacher:1', t0 + 1000);
      const r3 = limiter.check('teacher:1', t0 + 2000);
      expect(r1.allowed).toBe(true);
      expect(r1.remaining).toBe(2);
      expect(r2.allowed).toBe(true);
      expect(r2.remaining).toBe(1);
      expect(r3.allowed).toBe(true);
      expect(r3.remaining).toBe(0);

      // 4th request within same 10s window is blocked
      const r4 = limiter.check('teacher:1', t0 + 3000);
      expect(r4.allowed).toBe(false);
      expect(r4.remaining).toBe(0);
      expect(r4.retryAfterSeconds).toBeGreaterThanOrEqual(1);

      // Independent key is unaffected
      const other = limiter.check('teacher:2', t0 + 3000);
      expect(other.allowed).toBe(true);

      // Once window elapses past oldest timestamp (t0 + 10_001), request is allowed again
      const afterReset = limiter.check('teacher:1', t0 + 10_001);
      expect(afterReset.allowed).toBe(true);
    });
  });

  describe('hashPassword / verifyPassword & session tokens', () => {
    it('hashes passwords with unique random scrypt salts and verifies in constant time', () => {
      const hashA = hashPassword('nola2026!');
      const hashB = hashPassword('nola2026!');

      expect(hashA.startsWith('scrypt$')).toBe(true);
      expect(hashA).not.toBe(hashB); // Random salt ensures distinct digests
      expect(verifyPassword('nola2026!', hashA)).toBe(true);
      expect(verifyPassword('nola2026!', hashB)).toBe(true);
      expect(verifyPassword('wrong-pass', hashA)).toBe(false);
      expect(verifyPassword('', hashA)).toBe(false);
      expect(verifyPassword('nola2026!', 'invalid-hash-format')).toBe(false);

      const pinHash = hashPin('4821');
      expect(verifyPin('4821', pinHash)).toBe(true);
      expect(verifyPin('0000', pinHash)).toBe(false);
    });

    it('signs and verifies HMAC-SHA256 session tokens and rejects tampered/expired tokens', () => {
      const user: TeacherSessionUser = {
        role: 'teacher',
        id: 'teacher-test-1',
        name: 'Ibu Sari',
        email: 'guru@nola.edu',
        preferredLanguage: 'id',
      };

      const token = signSessionToken(user, 3600);
      expect(verifySessionToken(token)).toEqual(user);

      // Tamper with signature
      const tampered = `${token.slice(0, -2)}xx`;
      expect(verifySessionToken(tampered)).toBeNull();

      // Expired token
      const expired = signSessionToken(user, -10);
      expect(verifySessionToken(expired)).toBeNull();
    });
  });

  describe('buildSafeBoardBroadcastPayload', () => {
    it('strips isDraft: true elements so teacher drafts never leak into Firebase RTDB', () => {
      const now = new Date().toISOString();
      const safe = buildSafeBoardBroadcastPayload({
        sessionId: 'sess-1',
        updatedAt: now,
        actorRole: 'teacher',
        actorId: 'teacher-1',
        elements: [
          {
            id: 'el-pub',
            type: 'text',
            x: 10,
            y: 10,
            width: 200,
            height: 100,
            language: 'id',
            content: { text: 'Materi Publik' },
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'el-draft',
            type: 'vocab_card',
            x: 30,
            y: 30,
            width: 250,
            height: 150,
            language: 'de',
            isDraft: true,
            content: { topic: 'Draft Rahasia', items: [] },
            createdAt: now,
            updatedAt: now,
          },
        ],
      });

      expect(safe.elements).toHaveLength(1);
      expect(safe.elements[0].id).toBe('el-pub');
      expect(safe.elements.some((el) => el.isDraft)).toBe(false);
    });
  });
});

describe('AI API route handlers (auth, rate-limit, glossary & error safety)', () => {
  const originalDbPath = process.env.NOLA_DB_PATH;

  const teacherUser: TeacherSessionUser = {
    role: 'teacher',
    id: 'teacher-demo-1',
    name: 'Ibu Sari Wulandari',
    email: 'guru@nola.edu',
    preferredLanguage: 'id',
  };

  const studentUser: StudentSessionUser = {
    role: 'student',
    id: 'student-demo-1',
    classId: 'class-demo-1',
    classCode: 'NOLA26',
    nickname: 'Raka',
  };

  let teacherCookie = '';
  let studentCookie = '';

  beforeAll(() => {
    process.env.NOLA_DB_PATH = ':memory:';
    closeDb();
    getDb();
    teacherCookie = `${TEACHER_COOKIE_NAME}=${encodeURIComponent(signSessionToken(teacherUser))}`;
    studentCookie = `${STUDENT_COOKIE_NAME}=${encodeURIComponent(signSessionToken(studentUser))}`;
  });

  afterAll(() => {
    closeDb();
    if (originalDbPath === undefined) {
      delete process.env.NOLA_DB_PATH;
    } else {
      process.env.NOLA_DB_PATH = originalDbPath;
    }
  });

  it('rejects unauthenticated requests (401) and student without edit lock (403)', async () => {
    const unauthVoice = await voiceCommandPost(
      new Request('http://localhost:3000/api/ai/voice-command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: 'buat peta konsep siklus air' }),
      })
    );
    expect(unauthVoice.status).toBe(401);

    const studentNoLock = await voiceCommandPost(
      new Request('http://localhost:3000/api/ai/voice-command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: studentCookie,
        },
        body: JSON.stringify({ transcript: 'buat peta konsep siklus air' }),
      })
    );
    expect(studentNoLock.status).toBe(403);

    const studentQuiz = await generateQuizPost(
      new Request('http://localhost:3000/api/ai/generate-quiz', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: studentCookie,
        },
        body: JSON.stringify({ elements: [], count: 3 }),
      })
    );
    expect(studentQuiz.status).toBe(403);
  });

  it('executes POST /api/ai/voice-command cleanly for authenticated teacher and handles simulated failure', async () => {
    const res = await voiceCommandPost(
      new Request('http://localhost:3000/api/ai/voice-command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: teacherCookie,
        },
        body: JSON.stringify({
          transcript: 'tulis tiga kosakata tentang makanan dalam bahasa Jerman',
          language: 'id',
        }),
      })
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      ok: boolean;
      intent: string;
      elements: Array<{ type: string; content: { items: unknown[] } }>;
      source: string;
    };
    expect(data.ok).toBe(true);
    expect(data.intent).toBe('vocabulary_list');
    expect(data.source).toBe('fast-path');
    expect(data.elements[0].content.items).toHaveLength(3);

    const failRes = await voiceCommandPost(
      new Request('http://localhost:3000/api/ai/voice-command', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: teacherCookie,
        },
        body: JSON.stringify({
          transcript: 'buat peta konsep siklus air',
          simulateFailure: true,
        }),
      })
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

  it('executes POST /api/ai/translate using bundled dictionary.json with German umlauts/ß and safe failure', async () => {
    // "kentang" is in src/data/dictionary.json ("die Kartoffel"), testing dictionary.json wiring!
    const res = await translatePost(
      new Request('http://localhost:3000/api/ai/translate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: teacherCookie,
        },
        body: JSON.stringify({
          text: 'kentang',
          targetLang: 'de',
          sourceLang: 'id',
        }),
      })
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      ok: boolean;
      translatedText: string;
      source: string;
    };
    expect(data.ok).toBe(true);
    expect(data.translatedText).toBe('die Kartoffel');

    const failRes = await translatePost(
      new Request('http://localhost:3000/api/ai/translate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: teacherCookie,
        },
        body: JSON.stringify({
          text: 'Die Straße ist groß.',
          targetLang: 'id',
          simulateFailure: true,
        }),
      })
    );
    expect(failRes.status).toBe(502);
    const failData = (await failRes.json()) as { ok: boolean; error: string };
    expect(failData.ok).toBe(false);
    expect(failData.error).toBeTruthy();
  });

  it('executes POST /api/ai/generate-quiz for authenticated teacher with board elements', async () => {
    const res = await generateQuizPost(
      new Request('http://localhost:3000/api/ai/generate-quiz', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          cookie: teacherCookie,
        },
        body: JSON.stringify({
          count: 4,
          language: 'id',
          includeSpeaking: true,
          elements: [
            {
              id: 'el-1',
              type: 'table',
              x: 40,
              y: 40,
              width: 400,
              height: 200,
              language: 'de',
              content: {
                headers: ['Indonesia', 'English', 'Deutsch'],
                rows: [
                  ['Air', 'Water', 'das Wasser'],
                  ['Apel', 'Apple', 'der Apfel'],
                  ['Sekolah', 'School', 'die Schule'],
                ],
              },
            },
          ],
        }),
      })
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      ok: boolean;
      source: string;
      questions: Array<{ type: string; prompt: string; correctAnswer: string }>;
    };
    expect(data.ok).toBe(true);
    expect(data.source).toBe('board-analyzer');
    expect(data.questions).toHaveLength(4);
    expect(data.questions.some((q) => q.type === 'speaking')).toBe(true);
  });
});
