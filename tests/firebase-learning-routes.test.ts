import { afterEach, expect, it, vi } from 'vitest';
import { GET as listMaterials, POST as saveMaterial } from '@/app/api/materials/route';
import { GET as openShare } from '@/app/api/materials/share/[token]/route';
import { PATCH as updateMaterial, DELETE as deleteMaterial } from '@/app/api/materials/[id]/route';
import { GET as listMading, POST as publishMading } from '@/app/api/mading/route';
import { PATCH as updateMading, DELETE as deleteMading } from '@/app/api/mading/[id]/route';
import { firebaseRowKey, firebaseTables, type FirebaseSnapshot } from '@/lib/db/firebase-store';

import { POST as createChallenge, GET as listChallenges } from '@/app/api/challenges/route';
import { POST as submitChallenge } from '@/app/api/challenges/[id]/submit/route';
import { POST as requestShare } from '@/app/api/challenges/shares/route';
import { PATCH as decideShare } from '@/app/api/challenges/shares/[id]/route';
import { POST as recordSpeaking } from '@/app/api/speaking/attempts/route';

const auth = vi.hoisted(() => ({ teacherId: 'teacher-1', student: false }));
vi.mock('@/lib/auth', () => {
  const student = () => auth.student ? { id: 'student-1', classId: 'class-1' } : null;
  const teacher = () => auth.student ? null : { id: auth.teacherId, name: 'Guru Demo' };
  return {
    getTeacherSession: async () => teacher(),
    getStudentSession: async () => student(),
    getBothSessions: async () => ({ teacher: teacher(), student: student() }),
  };
});
vi.mock('@/lib/db', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/db')>(),
  getDb: () => { throw new Error('Firebase mode touched SQLite'); },
}));

function mockFirebase() {
  vi.stubEnv('NOLA_DATA_STORE', 'firebase');
  vi.stubEnv('FIREBASE_DATABASE_URL', 'https://nola-test.firebaseio.com');
  vi.stubEnv('FIREBASE_DATABASE_SECRET', 'fixture-only');
  const snapshot = {
    schemaVersion: 1,
    tables: Object.fromEntries(firebaseTables.map(table => [table, { columns: ['id'], primaryKey: ['id'], rowCount: 0, rows: {} }])),
  } as FirebaseSnapshot;
  snapshot.tables.teachers.rows[firebaseRowKey(['teacher-1'])] = { id: 'teacher-1', name: 'Guru Demo' };
  snapshot.tables.classes.rows[firebaseRowKey(['class-1'])] = { id: 'class-1', teacher_id: 'teacher-1', name: 'Bahasa', class_code: 'KELAS1', point_weights_json: '{"easy":100,"medium":200,"hard":300}' };
  snapshot.tables.teachers.rows[firebaseRowKey(['teacher-2'])] = { id: 'teacher-2', name: 'Guru Tujuan' };
  snapshot.tables.classes.rows[firebaseRowKey(['class-2'])] = { id: 'class-2', teacher_id: 'teacher-2', name: 'Tujuan', class_code: 'KELAS2' };
  snapshot.tables.students.rows[firebaseRowKey(['student-1'])] = { id: 'student-1', class_id: 'class-1', nickname: 'Murid' };
  snapshot.tables.sessions.rows[firebaseRowKey(['session-1'])] = {
    id: 'session-1', class_id: 'class-1', board_state_json: JSON.stringify([
      { id: 'visible', type: 'text', content: { text: 'Hallo' } },
      { id: 'draft', type: 'text', isDraft: true, content: { text: 'Draft' } },
    ]),
  };

  let data = snapshot;
  let version = 1;
  const root = '/nola_private_data/v1';
  vi.stubGlobal('fetch', vi.fn(async (url: URL, init: RequestInit) => {
    const etag = '"' + version + '"';
    const path = url.pathname.slice(root.length, -'.json'.length).split('/').filter(Boolean);
    if (init.method === 'PUT') {
      expect(path).toEqual([]);
      expect(new Headers(init.headers).get('If-Match')).toBe(etag);
      data = JSON.parse(String(init.body));
      version++;
      return Response.json(null);
    }
    let node: unknown = data;
    for (const segment of path) {
      node = node && typeof node === 'object' ? (node as Record<string, unknown>)[segment] : null;
    }
    return Response.json(node ?? null, { headers: { ETag: etag } });
  }));
}

function req(method = 'GET', path = '/api/materials', data?: unknown) {
  return new Request('https://nola.example' + path, {
    method, ...(data ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}),
  });
}
const idContext = (id: string) => ({ params: Promise.resolve({ id }) });

afterEach(() => {
  auth.teacherId = 'teacher-1';
  auth.student = false;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('saves, shares, republishes and removes a material in RTDB without touching SQLite', async () => {
  mockFirebase();
  const created = await saveMaterial(req('POST', '/api/materials', {
    classId: 'class-1', sessionId: 'session-1', title: 'Salam bahasa Jerman', publishToMading: true,
  }));
  expect(created.status).toBe(201);
  const { material } = await created.json();
  expect(material.boardElements).toHaveLength(2);
  expect((await listMaterials(req())).status).toBe(200);

  const share = await openShare(req(), { params: Promise.resolve({ token: material.shareToken }) });
  expect(share.status).toBe(200);
  expect((await share.json()).material.boardElements.map((element: { id: string }) => element.id)).toEqual(['visible']);

  const publication = await publishMading(req('POST', '/api/mading', { materialId: material.id, pinned: true }));
  expect(publication.status).toBe(201);
  const { entry } = await publication.json();
  const feed = await listMading(req('GET', '/api/mading?q=salam'));
  expect((await feed.json()).entries.map((row: { id: string }) => row.id)).toEqual([entry.id]);

  auth.teacherId = 'other-teacher';
  expect((await updateMaterial(req('PATCH', '/api/materials', { title: 'Tidak diizinkan' }), idContext(material.id))).status).toBe(403);
  auth.teacherId = 'teacher-1';
  expect((await updateMading(req('PATCH', '/api/mading', { pinned: false }), idContext(entry.id))).status).toBe(200);
  expect((await deleteMading(req('DELETE'), idContext(entry.id))).status).toBe(200);
  const remaining = await listMaterials(req());
  expect((await remaining.json()).materials[0].isPublished).toBe(false);
  expect((await deleteMaterial(req('DELETE'), idContext(material.id))).status).toBe(200);
  expect((await openShare(req(), { params: Promise.resolve({ token: material.shareToken }) })).status).toBe(404);
});

it('keeps student answers private and enforces attempt limits and share ownership with RTDB', async () => {
  mockFirebase();
  const created = await createChallenge(req('POST', '/api/challenges', {
    classId: 'class-1', title: 'Kosakata', maxAttempts: 1,
    questions: [{ id: 'q1', type: 'fill_blank', prompt: 'Rumah dalam bahasa Jerman?', correctAnswer: 'Haus' }],
  }));
  expect(created.status).toBe(201);
  const { challenge } = await created.json();

  auth.student = true;
  const studentList = await listChallenges(req('GET', '/api/challenges'));
  expect((await studentList.json()).challenges[0].questions[0]).not.toHaveProperty('correctAnswer');
  const submission = () => submitChallenge(req('POST', '/api/challenges/submit', { answers: { q1: 'Haus' } }), idContext(challenge.id));
  expect((await submission()).status).toBe(201);
  expect((await submission()).status).toBe(403);
  const speaking = await recordSpeaking(req('POST', '/api/speaking/attempts', {
    targetSentence: 'Guten Tag', spokenText: 'Guten Tag', language: 'de', sessionId: 'session-1',
  }));
  expect(speaking.status).toBe(201);

  auth.student = false;
  const shared = await requestShare(req('POST', '/api/challenges/shares', { challengeId: challenge.id, targetClassCode: 'KELAS2' }));
  expect(shared.status).toBe(201);
  const { share } = await shared.json();
  const accept = () => decideShare(req('PATCH', '/api/challenges/shares', { action: 'accept' }), idContext(share.id));
  expect((await accept()).status).toBe(403);
  auth.teacherId = 'teacher-2';
  const accepted = await accept();
  expect(accepted.status).toBe(200);
  expect((await accepted.json()).clonedChallenge.classId).toBe('class-2');
  expect((await accept()).status).toBe(409);
});
