import type { z } from 'zod';

export const firebaseTables = [
  'admin_users', 'teachers', 'student_accounts', 'classes', 'students', 'sessions',
  'attendance', 'materials', 'quizzes', 'quiz_responses', 'challenges', 'challenge_shares',
  'submissions', 'speaking_attempts', 'mading_entries', 'custom_dictionary_entries',
  'password_reset_codes',
] as const;
export type FirebaseTable = typeof firebaseTables[number];
export type FirebaseRow = Record<string, string | number | boolean | null>;
type TableSnapshot = { columns: string[]; primaryKey: string[]; rowCount: number; rows: Record<string, FirebaseRow> };
export type FirebaseSnapshot = { schemaVersion: 1; tables: Record<FirebaseTable, TableSnapshot> };

export function usesFirebaseDataStore() {
  const mode = process.env.NOLA_DATA_STORE?.trim().toLowerCase();
  if (mode === 'firebase') return true;
  if (mode === 'sqlite') return false;
  if (process.env.NODE_ENV === 'test') return false;
  return Boolean(
    process.env.FIREBASE_DATABASE_URL?.trim() &&
    (process.env.FIREBASE_DATABASE_SECRET?.trim() || process.env.FIREBASE_DATABASE_ACCESS_TOKEN?.trim())
  );
}

export function firebaseRowKey(primaryKey: readonly (string | number)[]) {
  if (!primaryKey.length || primaryKey.some(value => typeof value !== 'string' && !Number.isSafeInteger(value))) {
    throw new FirebaseStoreError('Invalid Firebase primary key.');
  }
  const key = 'k_' + Buffer.from(JSON.stringify(primaryKey)).toString('base64url');
  if (key.length > 768) throw new FirebaseStoreError('Firebase primary key is too long.');
  return key;
}

export class FirebaseStoreError extends Error {}

function endpoint(path: string) {
  const database = process.env.FIREBASE_DATABASE_URL?.trim();
  const secret = process.env.FIREBASE_DATABASE_SECRET?.trim();
  const token = process.env.FIREBASE_DATABASE_ACCESS_TOKEN?.trim();
  if (!database || (!secret && !token) || !URL.canParse(database)) {
    throw new FirebaseStoreError('Firebase URL or server credential missing.');
  }
  const url = new URL(database);
  if (url.protocol !== 'https:' || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)?\.(?:firebaseio\.com|firebasedatabase\.app)$/.test(url.hostname)
      || url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) {
    throw new FirebaseStoreError('Invalid Firebase RTDB URL.');
  }
  url.pathname = '/nola_private_data/v1' + path + '.json';
  if (!token && secret) url.searchParams.set('auth', secret);
  return url;
}

async function send(url: URL, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const token = process.env.FIREBASE_DATABASE_ACCESS_TOKEN?.trim();
  if (token) headers.set('Authorization', 'Bearer ' + token);
  const isRead = (init.method ?? 'GET') === 'GET';
  const attempts = isRead ? 3 : 1;
  const timeoutMs = isRead ? 12000 : 15000;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, {
        ...init,
        headers,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (attempt === attempts || ![429, 502, 503, 504].includes(response.status)) return response;
      await response.body?.cancel();
    } catch (err) {
      if (attempt === attempts) {
        const reason = err instanceof Error ? err.name : 'NetworkError';
        console.warn(`[NoLa Firebase] ${init.method ?? 'GET'} ${url.pathname} failed after ${attempts} attempts (${reason}).`);
        throw new FirebaseStoreError('Firebase data store unavailable.');
      }
    }
    await new Promise((resolve) => setTimeout(resolve, attempt === 1 ? 250 : 600));
  }
}

async function request(url: URL, init: RequestInit = {}) {
  try {
    const response = await send(url, init);
    if (!response.ok) {
      await response.body?.cancel();
      throw new FirebaseStoreError('Firebase request failed with HTTP ' + response.status);
    }
    return await response.json();
  } catch (error) {
    if (error instanceof FirebaseStoreError) throw error;
    throw new FirebaseStoreError('Firebase data store unavailable.');
  }
}

async function readTable(table: FirebaseTable) {
  const value: unknown = await request(endpoint('/tables/' + table));
  if (value === null || typeof value !== 'object' || Array.isArray(value) ||
      !('primaryKey' in value) || !('rowCount' in value)) {
    throw new FirebaseStoreError('Import the SQLite snapshot before using this Firebase table.');
  }
  if (!('rows' in value)) return {};
  if (value.rows === null || typeof value.rows !== 'object' || Array.isArray(value.rows)) {
    throw new FirebaseStoreError('Invalid Firebase table data.');
  }
  return value.rows;
}

export async function readFirebaseRows<S extends z.ZodTypeAny>(table: FirebaseTable, schema: S): Promise<z.infer<S>[]> {
  const value = await readTable(table);
  return Object.values(value).map(row => {
    const result = schema.safeParse(row);
    if (!result.success) throw new FirebaseStoreError('Invalid Firebase row data.');
    return result.data;
  });
}

export async function createFirebaseRow(table: FirebaseTable, row: { id: string }) {
  const metadata = endpoint('/tables/' + table + '/rowCount');
  if (typeof await request(metadata) !== 'number') {
    throw new FirebaseStoreError('Import the SQLite snapshot before using this Firebase table.');
  }
  await request(endpoint('/tables/' + table + '/rows/' + firebaseRowKey([row.id])), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'If-Match': 'null_etag' },
    body: JSON.stringify(row),
  });
}

export async function listFirebaseTable<T extends object>(table: FirebaseTable): Promise<T[]> {
  return Object.values(await readTable(table)) as T[];
}

export async function readFirebaseRecord<T extends object>(
  table: FirebaseTable,
  primaryKey: readonly (string | number)[]
): Promise<T | null> {
  return request(endpoint('/tables/' + table + '/rows/' + firebaseRowKey(primaryKey)));
}

/**
 * Use for writes that must enforce constraints across tables.
 * The callback must be synchronous and free of external side effects.
 */
export async function transactFirebase<T>(mutate: (data: FirebaseSnapshot) => T): Promise<T> {
  const url = endpoint('');
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await send(url, { headers: { 'X-Firebase-ETag': 'true' } });
    const etag = current.headers.get('etag');
    if (!current.ok || !etag) {
      await current.body?.cancel();
      throw new FirebaseStoreError('Cannot read Firebase snapshot for transaction.');
    }
    const data = await current.json() as FirebaseSnapshot | null;
    if (data?.schemaVersion !== 1 || !data.tables) {
      throw new FirebaseStoreError('Import the SQLite snapshot before starting transactions.');
    }
    for (const table of firebaseTables) {
      if (!data.tables[table]) throw new FirebaseStoreError('Snapshot is missing table ' + table);
      data.tables[table].rows ??= {};
    }

    const result = mutate(data);
    for (const table of firebaseTables) {
      data.tables[table].rowCount = Object.keys(data.tables[table].rows).length;
    }
    const write = await send(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'If-Match': etag },
      body: JSON.stringify(data),
    });
    await write.body?.cancel();
    if (write.ok) return result;
    if (write.status !== 412) throw new FirebaseStoreError('Firebase transaction failed with HTTP ' + write.status);
  }
  throw new FirebaseStoreError('Firebase transaction conflicted. Try again.');
}
