'use client';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || 'AIzaSyBy3bAFTEft7LAkvifiO7b_zjTPr5UlmkQ',
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'nola-274dd.firebaseapp.com',
  databaseURL:
    process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL ||
    'https://nola-274dd-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'nola-274dd',
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'nola-274dd.firebasestorage.app',
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '823974376505',
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || '1:823974376505:web:3887eb23ab3c96559709e8',
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID || 'G-7KBSFZKQGL',
};

export interface FirebaseSessionStreamHandlers {
  onConnected?: () => void;
  onDisconnected?: (isOffline: boolean) => void;
  onChannelUpdate: (channel: string, rawEnvelope: unknown) => void;
  onPermissionDeniedOrClosed: (reason: string) => void;
}

/**
 * Returns the normalized Firebase Realtime Database root URL without trailing slashes.
 */
export function getFirebaseDatabaseUrl(): string {
  return (firebaseConfig.databaseURL || '').replace(/\/+$/, '');
}

/**
 * Returns whether Firebase Realtime Database should be used as the primary
 * live transport in the browser.
 */
export function isFirebaseRealtimeEnabled(): boolean {
  if (process.env.NEXT_PUBLIC_NOLA_REALTIME_TRANSPORT === 'socketio') {
    return false;
  }
  return Boolean(getFirebaseDatabaseUrl());
}

/**
 * Subscribes to a session node in Firebase Realtime Database using the
 * official REST Streaming (EventSource SSE) API with zero external SDK dependencies.
 */
export function subscribeToFirebaseSessionStream(
  sessionId: string,
  handlers: FirebaseSessionStreamHandlers
): () => void {
  if (
    typeof window === 'undefined' ||
    typeof EventSource === 'undefined' ||
    !isFirebaseRealtimeEnabled()
  ) {
    handlers.onPermissionDeniedOrClosed('Firebase RTDB SSE stream unavailable.');
    return () => {};
  }

  const baseUrl = getFirebaseDatabaseUrl();
  if (!baseUrl) {
    handlers.onPermissionDeniedOrClosed('Firebase RTDB database URL missing.');
    return () => {};
  }

  const url = `${baseUrl}/nola_sessions/${encodeURIComponent(sessionId)}.json`;
  const es = new EventSource(url);

  let closed = false;
  let hasOpened = false;
  let errorCount = 0;

  const applyStreamData = (rawJson: string): void => {
    let parsed: { path?: string; data?: unknown };
    try {
      parsed = JSON.parse(rawJson) as { path?: string; data?: unknown };
    } catch {
      return;
    }

    if (parsed.path === '/') {
      if (parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)) {
        for (const [channel, envelope] of Object.entries(
          parsed.data as Record<string, unknown>
        )) {
          handlers.onChannelUpdate(channel, envelope);
        }
      }
      return;
    }

    if (typeof parsed.path === 'string') {
      const channel = parsed.path.replace(/^\/+/, '').split('/')[0];
      if (channel && parsed.path === `/${channel}`) {
        handlers.onChannelUpdate(channel, parsed.data);
      }
    }
  };

  es.addEventListener('open', () => {
    if (closed) return;
    hasOpened = true;
    errorCount = 0;
    handlers.onConnected?.();
  });

  es.addEventListener('put', (ev) => {
    if (closed) return;
    hasOpened = true;
    errorCount = 0;
    handlers.onConnected?.();
    applyStreamData((ev as MessageEvent).data);
  });

  es.addEventListener('patch', (ev) => {
    if (closed) return;
    hasOpened = true;
    errorCount = 0;
    handlers.onConnected?.();
    applyStreamData((ev as MessageEvent).data);
  });

  es.addEventListener('keep-alive', () => {
    if (closed) return;
    hasOpened = true;
    errorCount = 0;
    handlers.onConnected?.();
  });

  es.addEventListener('cancel', () => {
    if (closed) return;
    closed = true;
    es.close();
    handlers.onPermissionDeniedOrClosed('Firebase RTDB stream cancelled (permission denied).');
  });

  es.addEventListener('auth_revoked', () => {
    if (closed) return;
    closed = true;
    es.close();
    handlers.onPermissionDeniedOrClosed('Firebase RTDB auth revoked.');
  });

  es.addEventListener('error', () => {
    if (closed) return;
    errorCount += 1;
    if (!hasOpened && (es.readyState === EventSource.CLOSED || errorCount >= 2)) {
      closed = true;
      es.close();
      handlers.onPermissionDeniedOrClosed('Firebase RTDB permission denied or unreachable.');
      return;
    }
    handlers.onDisconnected?.(typeof navigator !== 'undefined' && !navigator.onLine);
  });

  return () => {
    if (!closed) {
      closed = true;
      es.close();
    }
  };
}
