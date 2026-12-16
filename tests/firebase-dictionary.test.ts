import { afterEach, expect, it, vi } from 'vitest';
import { insertCustomDictionaryRow, listCustomDictionaryRows, type CustomDictRow } from '@/lib/db/dictionary';

vi.mock('@/lib/db', () => ({
  getDb: () => ({
    prepare: (sql: string) => ({
      get: (id: string) => sql.includes('teachers') ? id === 'teacher-1' : false,
    }),
  }),
}));

const row: CustomDictRow = {
  id: 'cdict-1', teacher_id: 'teacher-1', class_id: 'removed-class',
  word: 'Haus', language: 'de', article: 'das', part_of_speech: 'noun',
  translations_json: '{"id":"rumah","en":"house","de":"Haus"}',
  definition_json: '{}', example_sentence: '', example_translations_json: '{}',
  created_at: '2026-12-16T00:00:00.000Z', updated_at: '2026-12-16T00:00:00.000Z',
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function configureFirebase() {
  vi.stubEnv('NOLA_DICTIONARY_STORE', 'firebase');
  vi.stubEnv('FIREBASE_DATABASE_URL', 'https://nola-test.firebaseio.com');
  vi.stubEnv('FIREBASE_DATABASE_SECRET', 'fixture-only');
}

it('reads imported dictionary rows and applies the current class and teacher constraints', async () => {
  configureFirebase();
  const firebase = vi.fn(async () => Response.json({
    primaryKey: ['id'], rowCount: 2, rows: {
      'k_one': row,
      'k_two': { ...row, id: 'cdict-2', teacher_id: 'removed-teacher' },
    },
  }));
  vi.stubGlobal('fetch', firebase);

  expect(await listCustomDictionaryRows({ language: 'de', classId: 'class-1', includeGlobal: true }))
    .toEqual([{ ...row, class_id: null }]);
  expect(await listCustomDictionaryRows({ classId: 'class-1' })).toEqual([]);
});

it('writes by the snapshot key and surfaces a failed Firebase write', async () => {
  configureFirebase();
  const firebase = vi.fn(async (url: URL, options: RequestInit) => {
    if (url.pathname.endsWith('/rowCount.json')) return Response.json(0);
    expect(url.pathname).toBe('/nola_private_data/v1/tables/custom_dictionary_entries/rows/k_WyJjZGljdC0xIl0.json');
    expect(options.method).toBe('PUT');
    expect(JSON.parse(String(options.body))).toEqual(row);
    return new Response(null, { status: 503 });
  });
  vi.stubGlobal('fetch', firebase);

  await expect(insertCustomDictionaryRow(row)).rejects.toThrow('HTTP 503');
  expect(firebase).toHaveBeenCalledTimes(2);
});

it('retries a conflicting transaction with the new Firebase snapshot', async () => {
  configureFirebase();
  const { firebaseRowKey, firebaseTables, transactFirebase } = await import('@/lib/db/firebase-store');
  const existingKey = firebaseRowKey(['another-writer']);
  let writes = 0;
  vi.stubGlobal('fetch', vi.fn(async (_url: URL, options: RequestInit) => {
    const headers = new Headers(options.headers);
    if (options.method === 'PUT') {
      expect(headers.get('If-Match')).toBe('"revision-' + writes + '"');
      if (writes++ === 0) return new Response(null, { status: 412 });
      const snapshot = JSON.parse(String(options.body));
      expect(Object.keys(snapshot.tables.custom_dictionary_entries.rows)).toHaveLength(2);
      expect(snapshot.tables.custom_dictionary_entries.rows[existingKey]).toEqual({ id: 'another-writer' });
      return Response.json(null);
    }
    const entries = writes ? { [existingKey]: { id: 'another-writer' } } : {};
    const tables = Object.fromEntries(firebaseTables.map(table => [table, {
      columns: ['id'], primaryKey: ['id'], rowCount: 0,
      ...(table === 'custom_dictionary_entries' ? { rows: entries } : {}),
    }]));
    return Response.json({ schemaVersion: 1, tables }, { headers: { ETag: '"revision-' + writes + '"' } });
  }));

  const result = await transactFirebase(data => {
    data.tables.custom_dictionary_entries.rows[firebaseRowKey([row.id])] = row;
    return row.id;
  });
  expect(result).toBe(row.id);
  expect(writes).toBe(2);
});
