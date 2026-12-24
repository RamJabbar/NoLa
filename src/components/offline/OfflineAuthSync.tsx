'use client';

import { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, CheckCircle2 } from 'lucide-react';
import { clearOfflineSession, saveOfflineSession, type OfflineSessionRecord } from '@/lib/offline/db';
import { getDeviceFingerprint } from '@/lib/offline/fingerprint';
import { flushOfflineSyncQueue, getPendingSyncCount } from '@/lib/offline/sync-queue';

/**
 * Mounted inside AppShell.
 * 1. When online & logged in as Teacher or Student, silently calls POST /api/auth/offline-session
 *    to extend the 7-day sliding cookie AND store the device-bound offline session in IndexedDB.
 *    (Admin/Superadmin receive 403 and are strictly kept online-only.)
 * 2. Automatically flushes IndexedDB sync_queue whenever internet reconnects, deleting synced items.
 * 3. Shows a subtle floating pill only when offline or when queued items are syncing/pending.
 */
export function OfflineAuthSync() {
  const [online, setOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  useEffect(() => {
    setOnline(navigator.onLine);

    const refreshPending = () => {
      void getPendingSyncCount().then(setPendingCount);
    };

    const syncAuthAndQueue = async () => {
      if (!navigator.onLine) {
        setOnline(false);
        refreshPending();
        return;
      }
      setOnline(true);

      // 1. Refresh sliding 7-day offline session for Teacher & Student only
      try {
        const fp = await getDeviceFingerprint();
        const res = await fetch('/api/auth/offline-session', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fpHash: fp.fpHash, deviceName: fp.deviceName }),
        });

        if (res.ok) {
          const data = (await res.json()) as {
            ok: boolean;
            role: 'teacher' | 'student';
            user: OfflineSessionRecord['user'];
            classes: OfflineSessionRecord['classes'];
            deviceName: string;
            fpHash: string;
            lastLoginAt: string;
            lastOnlineAt: string;
            offlineExpiresAt: string;
          };
          if (data.ok && (data.role === 'teacher' || data.role === 'student')) {
            await saveOfflineSession({
              key: 'active',
              role: data.role,
              user: data.user,
              classes: data.classes ?? [],
              deviceName: data.deviceName,
              fpHash: data.fpHash,
              lastLoginAt: data.lastLoginAt,
              lastOnlineAt: data.lastOnlineAt,
              offlineExpiresAt: data.offlineExpiresAt,
            });
          }
        } else if (res.status === 401 || res.status === 403) {
          // 403 = admin (online-only), 401 = expired/logged out/device mismatch
          await clearOfflineSession();
        }
      } catch {
        // Network flap — keep existing offline session intact
      }

      // 2. Auto-flush any offline attendance/quiz/board changes and purge synced records
      const result = await flushOfflineSyncQueue();
      setPendingCount(result.remaining);
      if (result.synced > 0) {
        setSyncMessage(`${result.synced} data offline tersinkron & dibersihkan.`);
        window.setTimeout(() => setSyncMessage(null), 4000);
      }
    };

    void syncAuthAndQueue();

    const onOnline = () => {
      void syncAuthAndQueue();
    };
    const onOffline = () => {
      setOnline(false);
      refreshPending();
    };
    const onQueueEvent = () => refreshPending();

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('nola:sync-queue-updated', onQueueEvent);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('nola:sync-queue-updated', onQueueEvent);
    };
  }, []);

  if (online && pendingCount === 0 && !syncMessage) return null;

  return (
    <div className="no-print pointer-events-none fixed bottom-20 right-3 z-40 flex flex-col items-end gap-1.5 md:bottom-4 md:right-4">
      {syncMessage && (
        <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 shadow-md">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{syncMessage}</span>
        </div>
      )}
      {!online && (
        <a
          href="/app/offline/board"
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-amber-400 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 shadow-md hover:bg-amber-100"
        >
          <WifiOff className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
          <span>Offline · Buka Papan WebRTC</span>
        </a>
      )}
      {online && pendingCount > 0 && (
        <button
          type="button"
          onClick={() => void flushOfflineSyncQueue().then((r) => setPendingCount(r.remaining))}
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-900 shadow-md hover:bg-blue-100"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{pendingCount} data menunggu sinkron</span>
        </button>
      )}
    </div>
  );
}
