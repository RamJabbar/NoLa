import {
  clearOfflineSession,
  getOfflineSession,
  isOfflineSessionValid,
  saveOfflineSession,
  type OfflineSessionRecord,
} from './db';
import { getDeviceFingerprint } from './fingerprint';

export type EnsureOfflineResult =
  | { status: 'ready'; session: OfflineSessionRecord; source: 'server' | 'cache' }
  | { status: 'not_logged_in' }
  | { status: 'admin_online_only' }
  | { status: 'device_mismatch'; message: string }
  | { status: 'expired' }
  | { status: 'offline_no_session' };

let inflight: Promise<EnsureOfflineResult> | null = null;

/**
 * Single source of truth for the 7-day offline session (Teacher & Student).
 * - Online: asks the server to refresh the sliding 7-day grant and stores it in IndexedDB.
 * - Offline / network error: falls back to the IndexedDB copy if still valid.
 * Concurrent callers share one in-flight request.
 */
export function ensureOfflineSession(): Promise<EnsureOfflineResult> {
  if (inflight) return inflight;
  inflight = (async (): Promise<EnsureOfflineResult> => {
    const fp = await getDeviceFingerprint();

    const fromCache = async (): Promise<EnsureOfflineResult> => {
      const saved = await getOfflineSession();
      const check = isOfflineSessionValid(saved, fp.fpHash);
      if (check.valid && saved) return { status: 'ready', session: saved, source: 'cache' };
      if (check.reason === 'expired') return { status: 'expired' };
      if (check.reason === 'device_mismatch') {
        return {
          status: 'device_mismatch',
          message: 'Data offline di perangkat ini milik browser lain. Login ulang saat online.',
        };
      }
      return { status: 'offline_no_session' };
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return fromCache();
    }

    let res: Response;
    try {
      res = await fetch('/api/auth/offline-session', {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fpHash: fp.fpHash, deviceName: fp.deviceName }),
      });
    } catch {
      // Network actually down even though navigator.onLine said otherwise
      return fromCache();
    }

    if (res.ok) {
      const data = (await res.json()) as Omit<OfflineSessionRecord, 'key'> & { ok: boolean };
      const record: OfflineSessionRecord = {
        key: 'active',
        role: data.role,
        user: data.user,
        classes: data.classes ?? [],
        deviceName: data.deviceName,
        fpHash: data.fpHash || fp.fpHash,
        lastLoginAt: data.lastLoginAt,
        lastOnlineAt: data.lastOnlineAt,
        offlineExpiresAt: data.offlineExpiresAt,
      };
      await saveOfflineSession(record);
      return { status: 'ready', session: record, source: 'server' };
    }

    if (res.status === 401) {
      await clearOfflineSession();
      return { status: 'not_logged_in' };
    }
    if (res.status === 403) {
      await clearOfflineSession();
      return { status: 'admin_online_only' };
    }
    if (res.status === 409) {
      await clearOfflineSession();
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      return {
        status: 'device_mismatch',
        message: body.message || 'Akses offline terikat ke browser lain.',
      };
    }

    // 5xx / Firebase hiccup: keep existing local grant if still valid
    return fromCache();
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}
