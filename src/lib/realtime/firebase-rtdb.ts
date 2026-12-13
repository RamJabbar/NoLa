import type { ServerToClientEvents } from '@/types';

const DEFAULT_DATABASE_URL = 'https://nola-274dd-default-rtdb.asia-southeast1.firebasedatabase.app';

export type FirebaseSessionChannel =
  | 'board'
  | 'attendance'
  | 'activeQuiz'
  | 'wheelResult'
  | 'editAccess';

export interface FirebaseChannelEnvelope {
  sessionId: string;
  updatedAt: string;
  payloadJson: string;
}

const SESSION_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

let hasLoggedAuthWarning = false;
let hasLoggedPublishWarning = false;

function getFirebaseDatabaseUrl(): string {
  return (
    process.env.FIREBASE_DATABASE_URL ||
    process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL ||
    DEFAULT_DATABASE_URL
  ).replace(/\/+$/, '');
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
export async function publishSessionEventToFirebase(
  sessionId: string,
  channel: FirebaseSessionChannel,
  payload: unknown
): Promise<void> {
  if (
    process.env.NODE_ENV === 'test' ||
    process.env.NOLA_DISABLE_FIREBASE === '1' ||
    process.env.NOLA_REALTIME_TRANSPORT === 'socketio'
  ) {
    return;
  }

  if (!SESSION_ID_RE.test(sessionId)) {
    return;
  }

  const baseUrl = getFirebaseDatabaseUrl();
  if (!baseUrl) {
    return;
  }

  const secret = process.env.FIREBASE_DATABASE_SECRET?.trim();
  const authQuery = secret ? `?auth=${encodeURIComponent(secret)}` : '';
  const url = `${baseUrl}/nola_sessions/${encodeURIComponent(sessionId)}/${channel}.json${authQuery}`;

  const envelope: FirebaseChannelEnvelope = {
    sessionId,
    updatedAt: new Date().toISOString(),
    payloadJson: JSON.stringify(payload),
  };

  try {
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(envelope),
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      if ((res.status === 401 || res.status === 403) && !hasLoggedAuthWarning) {
        hasLoggedAuthWarning = true;
        console.warn(
          `[NoLa Firebase] RTDB publish rejected (${res.status}) for channel "${channel}". Set FIREBASE_DATABASE_SECRET or update database.rules.json.`
        );
      } else if (!hasLoggedPublishWarning) {
        hasLoggedPublishWarning = true;
        console.warn(
          `[NoLa Firebase] RTDB publish failed (${res.status}) for channel "${channel}".`
        );
      }
    }
  } catch (err) {
    if (!hasLoggedPublishWarning) {
      hasLoggedPublishWarning = true;
      console.warn('[NoLa Firebase] RTDB publish error:', err);
    }
  }
}
