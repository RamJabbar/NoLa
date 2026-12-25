import { createHash } from 'crypto';
import { NextResponse } from 'next/server';
import { getBothSessions } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { readFirebaseRecord } from '@/lib/db/firebase-store';
import {
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeClass,
  normalizeSession,
  normalizeStudent,
} from '@/lib/db/firebase-utils';
import {
  aggregateClassroomDiagnostics,
  classroomPronunciationEventSchema,
  type StoredDiagnosticEntry,
} from '@/lib/pronunciation/classroom';
import { publishSessionEventToFirebase } from '@/lib/realtime/firebase-rtdb';
import { jsonError, parseJsonBody, getIo } from '@/app/api/_lib/helpers';
import type { LanguageCode } from '@/types';

/**
 * Bounded per-session ring buffer for minimal pronunciation diagnostic metadata.
 * Raw audio, video frames, transcripts, and facial landmarks are NEVER accepted or stored.
 * (Also mirrored as aggregated snapshots to Firebase RTDB `'pronunciation'` channel.)
 */
const MAX_EVENTS_PER_SESSION = 2000;
const MAX_SESSIONS_IN_MEMORY = 120;
const sessionEventStore = new Map<string, StoredDiagnosticEntry[]>();
const participantRateBuckets = new Map<string, { count: number; resetAt: number }>();

function hashParticipantKey(sessionId: string, actorId: string): string {
  return createHash('sha256').update(`${sessionId}:${actorId}`).digest('hex').slice(0, 16);
}

function checkDiagnosticRateLimit(key: string): boolean {
  const now = Date.now();
  const bucket = participantRateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    participantRateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (bucket.count >= 120) return false;
  bucket.count += 1;
  return true;
}

function pushSessionEvent(sessionId: string, entry: StoredDiagnosticEntry): StoredDiagnosticEntry[] {
  if (!sessionEventStore.has(sessionId) && sessionEventStore.size >= MAX_SESSIONS_IN_MEMORY) {
    const oldestKey = sessionEventStore.keys().next().value;
    if (oldestKey) sessionEventStore.delete(oldestKey);
  }
  const list = sessionEventStore.get(sessionId) ?? [];
  // Deduplicate repeated submissions for the same student/exercise/phoneme/phase
  const existingIdx = list.findIndex(
    (item) =>
      item.participantKey === entry.participantKey &&
      item.exerciseId === entry.exerciseId &&
      item.targetPhoneme === entry.targetPhoneme &&
      item.phase === entry.phase
  );
  if (existingIdx >= 0) {
    list[existingIdx] = entry;
  } else {
    list.push(entry);
    if (list.length > MAX_EVENTS_PER_SESSION) {
      list.splice(0, list.length - MAX_EVENTS_PER_SESSION);
    }
  }
  sessionEventStore.set(sessionId, list);
  return list;
}

async function resolveSessionAccess(
  request: Request,
  sessionId: string
): Promise<
  | { ok: true; role: 'teacher' | 'student'; actorId: string; language: LanguageCode }
  | { ok: false; response: NextResponse }
> {
  const { teacher, student } = await getBothSessions(request);
  if (!teacher && !student) {
    return { ok: false, response: jsonError('Autentikasi diperlukan.', 401) };
  }

  if (isFirebaseDataStore()) {
    try {
      const rawSess = await readFirebaseRecord<Record<string, unknown>>('sessions', [sessionId]);
      if (!rawSess) return { ok: false, response: jsonError('Sesi tidak ditemukan.', 404) };
      const sess = normalizeSession(rawSess);
      const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [sess.class_id]);
      if (!rawCls) return { ok: false, response: jsonError('Kelas tidak ditemukan.', 404) };
      const cls = normalizeClass(rawCls);

      if (teacher && cls.teacher_id === teacher.id) {
        return { ok: true, role: 'teacher', actorId: teacher.id, language: cls.language };
      }
      if (student) {
        const rawSt = await readFirebaseRecord<Record<string, unknown>>('students', [student.id]);
        if (rawSt && normalizeStudent(rawSt).class_id === sess.class_id) {
          return { ok: true, role: 'student', actorId: student.id, language: cls.language };
        }
      }
      return { ok: false, response: jsonError('Akses ke sesi ini ditolak.', 403) };
    } catch (err) {
      const fbErr = handleFirebaseRouteError(err);
      if (fbErr) return { ok: false, response: fbErr };
      throw err;
    }
  }

  const row = getDb()
    .prepare(
      `SELECT c.teacher_id, c.language, s.class_id
       FROM sessions s JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`
    )
    .get(sessionId) as { teacher_id: string; language: LanguageCode; class_id: string } | undefined;

  if (!row) return { ok: false, response: jsonError('Sesi tidak ditemukan.', 404) };
  if (teacher && row.teacher_id === teacher.id) {
    return { ok: true, role: 'teacher', actorId: teacher.id, language: row.language };
  }
  if (student) {
    const enrolled = getDb()
      .prepare('SELECT 1 FROM students WHERE id = ? AND class_id = ?')
      .get(student.id, row.class_id);
    if (enrolled) {
      return { ok: true, role: 'student', actorId: student.id, language: row.language };
    }
  }
  return { ok: false, response: jsonError('Akses ke sesi ini ditolak.', 403) };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const access = await resolveSessionAccess(request, id);
  if (!access.ok) return access.response;

  // Teachers see full aggregate diagnostics; students only confirm their connection status
  const url = new URL(request.url);
  const langParam = url.searchParams.get('language');
  const language: LanguageCode =
    langParam === 'id' || langParam === 'en' || langParam === 'de' ? langParam : access.language;

  const entries = sessionEventStore.get(id) ?? [];
  const snapshot = aggregateClassroomDiagnostics(id, language, entries);

  if (access.role !== 'teacher') {
    return NextResponse.json(
      {
        sessionId: id,
        language,
        joinedParticipants: snapshot.joinedParticipants,
        completedEvents: snapshot.completedEvents,
        topWeakPhonemes: snapshot.topWeakPhonemes,
        updatedAt: snapshot.updatedAt,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  return NextResponse.json(snapshot, {
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const access = await resolveSessionAccess(request, id);
  if (!access.ok) return access.response;

  const rateKey = `${id}:${access.actorId}`;
  if (!checkDiagnosticRateLimit(rateKey)) {
    return jsonError('Terlalu banyak kiriman diagnostik dalam 1 menit.', 429);
  }

  const parsed = await parseJsonBody(request, classroomPronunciationEventSchema);
  if (!parsed.ok) return parsed.response;

  if (parsed.data.sessionId !== id) {
    return jsonError('sessionId tidak cocok dengan endpoint.', 400);
  }

  const entry: StoredDiagnosticEntry = {
    ...parsed.data,
    participantKey: hashParticipantKey(id, access.actorId),
  };

  const allEntries = pushSessionEvent(id, entry);
  const snapshot = aggregateClassroomDiagnostics(id, entry.language, allEntries);

  // Publish compact aggregated snapshot (no PII, no raw audio) to Firebase RTDB + Socket.IO
  void publishSessionEventToFirebase(id, 'pronunciation', snapshot);
  const io = getIo();
  if (io) {
    (io.to(`session:${id}:teacher`) as unknown as { emit: (ev: string, p: unknown) => void }).emit(
      'pronunciation_diagnostics',
      snapshot
    );
  }

  return NextResponse.json(
    { ok: true, snapshot },
    { status: 201, headers: { 'Cache-Control': 'private, no-store' } }
  );
}
