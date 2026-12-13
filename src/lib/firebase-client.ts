'use client';

export interface FirebaseSessionStreamHandlers {
  onConnected?: () => void;
  onDisconnected?: (isOffline: boolean) => void;
  onChannelUpdate: (channel: string, rawEnvelope: unknown) => void;
  onPermissionDeniedOrClosed: (reason: string) => void;
}

export function isFirebaseRealtimeEnabled(): boolean {
  return process.env.NEXT_PUBLIC_NOLA_REALTIME_TRANSPORT !== 'socketio';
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

  const es = new EventSource(`/api/sessions/${encodeURIComponent(sessionId)}/stream`);

  let closed = false;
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
    errorCount = 0;
    handlers.onConnected?.();
  });

  es.addEventListener('put', (ev) => {
    if (closed) return;
    errorCount = 0;
    handlers.onConnected?.();
    applyStreamData((ev as MessageEvent).data);
  });

  es.addEventListener('patch', (ev) => {
    if (closed) return;
    errorCount = 0;
    handlers.onConnected?.();
    applyStreamData((ev as MessageEvent).data);
  });

  es.addEventListener('keep-alive', () => {
    if (closed) return;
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
    const isOffline = !navigator.onLine;
    if (!isOffline) errorCount += 1;
    if (!isOffline && (es.readyState === EventSource.CLOSED || errorCount >= 2)) {
      closed = true;
      es.close();
      handlers.onPermissionDeniedOrClosed('Firebase RTDB permission denied or unreachable.');
      return;
    }
    handlers.onDisconnected?.(isOffline);
  });

  return () => {
    if (!closed) {
      closed = true;
      es.close();
    }
  };
}
