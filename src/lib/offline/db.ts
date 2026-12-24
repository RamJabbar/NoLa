import type {
  BoardElement,
  LanguageCode,
  StudentSessionUser,
  TeacherSessionUser,
} from '@/types';

export interface OfflineAttendanceEntry {
  id: string;
  sessionId: string;
  studentId: string;
  studentNickname: string;
  status: 'present' | 'absent';
  joinedAt: string;
}

export interface OfflineQuizItem {
  id: string;
  question: string;
  options: string[];
  correctAnswer: string;
  status: 'active' | 'closed';
  createdAt: string;
}

export interface OfflineQuizAnswer {
  id: string;
  quizId: string;
  studentId: string;
  studentNickname: string;
  answer: string;
  isCorrect: boolean;
  submittedAt: string;
}

const DB_NAME = 'nola_offline_db';
const DB_VERSION = 1;

export const OFFLINE_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface OfflineClassSummary {
  id: string;
  name: string;
  classCode: string;
  language?: LanguageCode;
  activeSessionId?: string | null;
}

export interface OfflineSessionRecord {
  key: 'active';
  role: 'teacher' | 'student';
  user:
    | TeacherSessionUser
    | (StudentSessionUser & {
        className?: string;
        nis?: string | null;
        nisn?: string | null;
        email?: string | null;
        activeSessionId?: string | null;
      });
  classes: OfflineClassSummary[];
  deviceName: string;
  fpHash: string;
  lastLoginAt: string;
  lastOnlineAt: string;
  offlineExpiresAt: string;
}

export interface OfflineBoardSnapshot {
  key: string; // e.g. `class:<classId>` or `offline:default`
  classId: string;
  classCode: string;
  className: string;
  sessionId?: string | null;
  title: string;
  language: LanguageCode;
  elements: BoardElement[];
  components: unknown[];
  attendance: OfflineAttendanceEntry[];
  quizzes: OfflineQuizItem[];
  quizResponses: Record<string, OfflineQuizAnswer[]>;
  updatedAt: string;
}

export type SyncQueueType =
  | 'board_save'
  | 'attendance_upsert'
  | 'quiz_create'
  | 'quiz_respond';

export interface SyncQueueItem {
  id?: number;
  type: SyncQueueType;
  label: string;
  classId?: string;
  sessionId?: string | null;
  endpoint: string;
  method: 'POST' | 'PUT' | 'PATCH';
  body: Record<string, unknown>;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface AiModelRecord {
  id: 'functiongemma-270m' | 'gemma-4-e2b';
  installed: boolean;
  sizeBytes: number;
  storageType: 'opfs' | 'cache';
  installedAt: string;
  active: boolean;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openOfflineDb(): Promise<IDBDatabase> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.reject(new Error('IndexedDB tidak tersedia di lingkungan ini.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('session')) {
        db.createObjectStore('session', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('boards')) {
        db.createObjectStore('boards', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('sync_queue')) {
        db.createObjectStore('sync_queue', { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains('ai_models')) {
        db.createObjectStore('ai_models', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Gagal membuka IndexedDB.'));
    };
  });

  return dbPromise;
}

async function idbGet<T>(storeName: string, key: IDBValidKey): Promise<T | null> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<IDBValidKey> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).put(value);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbDelete(storeName: string, key: IDBValidKey): Promise<void> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openOfflineDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

// ---------- Session (Teacher & Student ONLY) ----------

export async function saveOfflineSession(record: OfflineSessionRecord): Promise<void> {
  await idbPut('session', record);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nola:offline-session-updated', { detail: record }));
  }
}

export async function getOfflineSession(): Promise<OfflineSessionRecord | null> {
  try {
    return await idbGet<OfflineSessionRecord>('session', 'active');
  } catch {
    return null;
  }
}

export async function clearOfflineSession(): Promise<void> {
  try {
    await idbDelete('session', 'active');
  } catch {
    // ignore when IDB unavailable
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nola:offline-session-updated', { detail: null }));
  }
}

export function isOfflineSessionValid(
  session: OfflineSessionRecord | null,
  currentFpHash?: string
): { valid: boolean; reason?: 'missing' | 'expired' | 'device_mismatch' } {
  if (!session) return { valid: false, reason: 'missing' };
  const expMs = Date.parse(session.offlineExpiresAt);
  if (!Number.isFinite(expMs) || expMs <= Date.now()) {
    return { valid: false, reason: 'expired' };
  }
  if (currentFpHash && session.fpHash && session.fpHash !== currentFpHash) {
    return { valid: false, reason: 'device_mismatch' };
  }
  return { valid: true };
}

// ---------- Boards ----------

export async function saveOfflineBoard(snapshot: OfflineBoardSnapshot): Promise<void> {
  await idbPut('boards', snapshot);
}

export async function getOfflineBoard(key: string): Promise<OfflineBoardSnapshot | null> {
  try {
    return await idbGet<OfflineBoardSnapshot>('boards', key);
  } catch {
    return null;
  }
}

export async function listOfflineBoards(): Promise<OfflineBoardSnapshot[]> {
  try {
    return await idbGetAll<OfflineBoardSnapshot>('boards');
  } catch {
    return [];
  }
}

// ---------- Sync Queue (auto-deleted after server confirms 2xx) ----------

export async function addSyncQueueItem(item: Omit<SyncQueueItem, 'id' | 'attempts'>): Promise<number> {
  const id = await idbPut<SyncQueueItem>('sync_queue', {
    ...item,
    attempts: 0,
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nola:sync-queue-updated'));
  }
  return Number(id);
}

export async function listSyncQueueItems(): Promise<SyncQueueItem[]> {
  try {
    const items = await idbGetAll<SyncQueueItem>('sync_queue');
    return items.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  } catch {
    return [];
  }
}

export async function updateSyncQueueItem(item: SyncQueueItem): Promise<void> {
  await idbPut('sync_queue', item);
}

export async function deleteSyncQueueItem(id: number): Promise<void> {
  await idbDelete('sync_queue', id);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nola:sync-queue-updated'));
  }
}

// ---------- On-Device AI Models ----------

export async function saveAiModelRecord(record: AiModelRecord): Promise<void> {
  await idbPut('ai_models', record);
}

export async function listAiModelRecords(): Promise<AiModelRecord[]> {
  try {
    return await idbGetAll<AiModelRecord>('ai_models');
  } catch {
    return [];
  }
}

export async function deleteAiModelRecord(id: AiModelRecord['id']): Promise<void> {
  await idbDelete('ai_models', id);
}
