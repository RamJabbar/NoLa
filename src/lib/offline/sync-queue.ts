import {
  addSyncQueueItem,
  deleteSyncQueueItem,
  listSyncQueueItems,
  updateSyncQueueItem,
  type SyncQueueItem,
  type SyncQueueType,
} from './db';

export interface FlushResult {
  synced: number;
  failed: number;
  remaining: number;
  authRequired: boolean;
}

let flushingPromise: Promise<FlushResult> | null = null;

export async function enqueueOfflineAction(params: {
  type: SyncQueueType;
  label: string;
  classId?: string;
  sessionId?: string | null;
  endpoint: string;
  method: 'POST' | 'PUT' | 'PATCH';
  body: Record<string, unknown>;
}): Promise<number> {
  return addSyncQueueItem({
    ...params,
    createdAt: new Date().toISOString(),
  });
}

export async function getPendingSyncCount(): Promise<number> {
  const items = await listSyncQueueItems();
  return items.length;
}

/**
 * Flushes queued offline mutations sequentially to the server when online.
 * Any item that succeeds (HTTP 2xx) is IMMEDIATELY deleted from IndexedDB so
 * temporary offline storage clears itself automatically.
 */
export async function flushOfflineSyncQueue(): Promise<FlushResult> {
  if (typeof window === 'undefined' || !navigator.onLine) {
    const items = await listSyncQueueItems();
    return { synced: 0, failed: 0, remaining: items.length, authRequired: false };
  }

  if (flushingPromise) return flushingPromise;

  flushingPromise = (async (): Promise<FlushResult> => {
    const items = await listSyncQueueItems();
    let synced = 0;
    let failed = 0;
    let authRequired = false;

    for (const item of items) {
      if (item.id === undefined) continue;
      if (!navigator.onLine) break;

      try {
        const res = await fetch(item.endpoint, {
          method: item.method,
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.body),
        });

        if (res.ok) {
          await deleteSyncQueueItem(item.id);
          synced += 1;
          continue;
        }

        if (res.status === 401 || res.status === 403) {
          authRequired = true;
          const updated: SyncQueueItem = {
            ...item,
            attempts: item.attempts + 1,
            lastError: `Perlu login online (HTTP ${res.status})`,
          };
          await updateSyncQueueItem(updated);
          failed += 1;
          break;
        }

        // Non-retryable 4xx (e.g., validation/not found) — keep visible or drop after 5 tries
        const errText = await res.text().catch(() => '');
        if (res.status >= 400 && res.status < 500 && item.attempts >= 3) {
          await deleteSyncQueueItem(item.id);
          failed += 1;
          continue;
        }

        await updateSyncQueueItem({
          ...item,
          attempts: item.attempts + 1,
          lastError: errText.slice(0, 120) || `HTTP ${res.status}`,
        });
        failed += 1;
      } catch (err) {
        await updateSyncQueueItem({
          ...item,
          attempts: item.attempts + 1,
          lastError: err instanceof Error ? err.message : 'Koneksi gagal',
        });
        failed += 1;
        break;
      }
    }

    const remaining = (await listSyncQueueItems()).length;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('nola:sync-queue-updated', {
          detail: { synced, failed, remaining, authRequired },
        })
      );
    }

    return { synced, failed, remaining, authRequired };
  })().finally(() => {
    flushingPromise = null;
  });

  return flushingPromise;
}
