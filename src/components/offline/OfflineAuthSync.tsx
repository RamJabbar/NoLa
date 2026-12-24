'use client';

import { useEffect, useState } from 'react';
import { WifiOff, RefreshCw, CheckCircle2 } from 'lucide-react';
import { ensureOfflineSession } from '@/lib/offline/session-sync';
import { flushOfflineSyncQueue, getPendingSyncCount } from '@/lib/offline/sync-queue';

/**
 * Mounted once in AppShell.
 * - Online: refreshes the sliding 7-day offline grant (Teacher & Student) and flushes the sync queue.
 * - Offline: shows a small pill linking to the offline whiteboard.
 * It NEVER logs the user out of the online session.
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
      await ensureOfflineSession();
      const result = await flushOfflineSyncQueue();
      setPendingCount(result.remaining);
      if (result.synced > 0) {
        setSyncMessage(`${result.synced} data offline tersinkron & dibersihkan.`);
        window.setTimeout(() => setSyncMessage(null), 4000);
      }
    };

    void syncAuthAndQueue();

    const onOnline = () => void syncAuthAndQueue();
    const onOffline = () => {
      setOnline(false);
      refreshPending();
    };
    const onAuthChanged = () => void syncAuthAndQueue();

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('nola:sync-queue-updated', refreshPending);
    window.addEventListener('nola-auth-changed', onAuthChanged);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('nola:sync-queue-updated', refreshPending);
      window.removeEventListener('nola-auth-changed', onAuthChanged);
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
          <span>Offline · Buka Papan Offline</span>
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
