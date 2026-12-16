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
  getFirebaseRealtimeHeaders,
  getFirebaseSessionUrl,
} from '@/lib/realtime/firebase-rtdb';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { teacher, student } = await getBothSessions(request);
  if (!teacher && !student) return new Response(null, { status: 401 });

  let hasAccess = false;
  if (isFirebaseDataStore()) {
    try {
      const rawSess = await readFirebaseRecord<Record<string, unknown>>('sessions', [id]);
      if (rawSess) {
        const sess = normalizeSession(rawSess);
        const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [sess.class_id]);
        if (rawCls) {
          const cls = normalizeClass(rawCls);
          if (teacher && cls.teacher_id === teacher.id) {
            hasAccess = true;
          } else if (student) {
            const rawSt = await readFirebaseRecord<Record<string, unknown>>('students', [student.id]);
            if (rawSt && normalizeStudent(rawSt).class_id === sess.class_id) {
              hasAccess = true;
            }
          }
        }
      }
    } catch (err) {
      const fbErr = handleFirebaseRouteError(err);
      if (fbErr) return fbErr;
      throw err;
    }
  } else {
    const access = getDb().prepare(
      `SELECT 1 FROM sessions s JOIN classes c ON c.id = s.class_id
       WHERE s.id = ? AND (c.teacher_id = ? OR EXISTS (
         SELECT 1 FROM students WHERE id = ? AND class_id = s.class_id
       ))`
    ).get(id, teacher?.id ?? null, student?.id ?? null);
    hasAccess = Boolean(access);
  }
  if (!hasAccess) return new Response(null, { status: 403 });

  const url = getFirebaseSessionUrl(id);
  const unavailable = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  if (!url) return unavailable();

  const connection = new AbortController();
  const timeout = setTimeout(() => connection.abort(), 4000);
  try {
    const upstream = await fetch(url, {
      cache: 'no-store',
      headers: {
        Accept: 'text/event-stream',
        ...getFirebaseRealtimeHeaders(),
      },
      signal: AbortSignal.any([request.signal, connection.signal, AbortSignal.timeout(300_000)]),
    });

    if (!upstream.ok || !upstream.body || !upstream.headers.get('content-type')?.startsWith('text/event-stream')) {
      await upstream.body?.cancel();
      return unavailable();
    }

    return new Response(upstream.body, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'private, no-store, no-transform',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch {
    return unavailable();
  } finally {
    clearTimeout(timeout);
  }
}
