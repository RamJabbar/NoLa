import type { ServerToClientEvents } from '@/types';

export type FirebaseSessionChannel =
  | 'board'
  | 'attendance'
  | 'activeQuiz'
  | 'wheelResult'
  | 'editAccess'
  | 'pronunciation';

export interface FirebaseChannelEnvelope {
  sessionId: string;
  updatedAt: string;
  payloadJson: string;
}

const SESSION_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

let hasLoggedPublishWarning = false;

export function getFirebaseRealtimeHeaders(): Record<string, string> {
  const token = process.env.FIREBASE_DATABASE_ACCESS_TOKEN?.trim();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function getFirebaseSessionUrl(sessionId: string, channel?: FirebaseSessionChannel): URL | null {
  const database = process.env.FIREBASE_DATABASE_URL?.trim();
  const secret = process.env.FIREBASE_DATABASE_SECRET?.trim();
  const token = process.env.FIREBASE_DATABASE_ACCESS_TOKEN?.trim();
  if (
    !database || (!secret && !token) || !SESSION_ID_RE.test(sessionId) ||
    process.env.NOLA_DISABLE_FIREBASE === '1' ||
    process.env.NOLA_REALTIME_TRANSPORT === 'socketio' ||
    process.env.NEXT_PUBLIC_NOLA_REALTIME_TRANSPORT === 'socketio'
  ) {
    return null;
  }

  if (!URL.canParse(database)) return null;
  const url = new URL(database);
  if (url.protocol !== 'https:') return null;
  url.pathname = `/nola_private_sessions/${sessionId}${channel ? `/${channel}` : ''}.json`;
  url.search = '';
  url.hash = '';
  if (!token && secret) {
    url.searchParams.set('auth', secret);
  }
  return url;
}

/**
 * Returns a student-safe board_state payload with teacher draft elements stripped
 * so unpublished drafts never leak into Firebase RTDB.
 */
export function buildSafeBoardBroadcastPayload(
  payload: Parameters<ServerToClientEvents['board_state']>[0]
): Parameters<ServerToClientEvents['board_state']>[0] {
  return {
    ...payload,
    elements: payload.elements.filter((el) => !el.isDraft),
  };
}

/**
 * Publishes a session channel update to Firebase Realtime Database via REST PUT.
 * Never throws so API routes and Socket.IO handlers stay resilient if RTDB is
 * unreachable or rules reject unauthenticated writes.
 */
export async function deleteSessionFromFirebase(sessionId: string): Promise<void> {
  if (process.env.NODE_ENV === 'test') return;
  const url = getFirebaseSessionUrl(sessionId);
  if (!url) return;
  try {
    const res = await fetch(url, {
      method: 'DELETE',
      headers: getFirebaseRealtimeHeaders(),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      await res.body?.cancel();
    }
  } catch {
    // Non-fatal: primary database row is already deleted.
  }
}

export async function publishSessionEventToFirebase(
  sessionId: string,
  channel: FirebaseSessionChannel,
  payload: unknown
): Promise<void> {
  if (process.env.NODE_ENV === 'test') return;
  const url = getFirebaseSessionUrl(sessionId, channel);
  if (!url) return;
  url.searchParams.set('print', 'silent');

  const envelope: FirebaseChannelEnvelope = {
    sessionId,
    updatedAt: new Date().toISOString(),
    payloadJson: JSON.stringify(payload),
  };

  try {
    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...getFirebaseRealtimeHeaders(),
      },
      body: JSON.stringify(envelope),
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`HTTP ${res.status}`);
    }
  } catch {
    if (!hasLoggedPublishWarning) {
      hasLoggedPublishWarning = true;
      console.warn('[NoLa Firebase] RTDB publish failed. Check the database configuration.');
    }
  }
}
