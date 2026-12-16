import { z } from 'zod';
import { getDb } from '@/lib/db';
import { createFirebaseRow, listFirebaseTable, readFirebaseRows, usesFirebaseDataStore, transactFirebase, firebaseRowKey, FirebaseStoreError } from './firebase-store';

const table = 'custom_dictionary_entries';
const rowSchema = z.object({
  id: z.string(),
  teacher_id: z.string(),
  class_id: z.string().nullable().default(null),
  word: z.string(),
  language: z.enum(['id', 'en', 'de']),
  article: z.enum(['der', 'die', 'das']).nullable().default(null),
  part_of_speech: z.string(),
  translations_json: z.string(),
  definition_json: z.string(),
  example_sentence: z.string(),
  example_translations_json: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

export type CustomDictRow = z.infer<typeof rowSchema>;

function usesFirebase() {
  return usesFirebaseDataStore() || process.env.NOLA_DICTIONARY_STORE === 'firebase';
}

type DictionaryFilters = {
  language?: CustomDictRow['language'] | null;
  classId?: string | null;
  teacherId?: string;
  includeGlobal?: boolean;
  limit?: number;
};

export async function listCustomDictionaryRows(filters: DictionaryFilters = {}): Promise<CustomDictRow[]> {
  const { language, classId, teacherId, includeGlobal, limit } = filters;
  if (!usesFirebase()) {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (language) { clauses.push('language = ?'); params.push(language); }
    if (teacherId) { clauses.push('teacher_id = ?'); params.push(teacherId); }
    if (classId) {
      clauses.push(includeGlobal ? '(class_id = ? OR class_id IS NULL)' : 'class_id = ?');
      params.push(classId);
    }
    const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
    if (limit !== undefined) params.push(limit);
    return getDb().prepare(
      'SELECT * FROM custom_dictionary_entries ' + where + ' ORDER BY created_at DESC' +
      (limit !== undefined ? ' LIMIT ?' : '')
    ).all(...params) as CustomDictRow[];
  }

  const rows = await readFirebaseRows(table, rowSchema);
  let teacherExists: (id: string) => unknown;
  let classExists: (id: string) => unknown;
  if (usesFirebaseDataStore()) {
    const [teachers, classes] = await Promise.all([
      listFirebaseTable<{ id: string }>('teachers'),
      listFirebaseTable<{ id: string }>('classes'),
    ]);
    const teacherIds = new Set(teachers.map(teacher => teacher.id));
    const classIds = new Set(classes.map(cls => cls.id));
    teacherExists = id => teacherIds.has(id);
    classExists = id => classIds.has(id);
  } else {
    // During the dictionary-only rollout, SQLite still owns the parent records.
    const db = getDb();
    const teacher = db.prepare('SELECT 1 FROM teachers WHERE id = ?');
    const cls = db.prepare('SELECT 1 FROM classes WHERE id = ?');
    teacherExists = id => teacher.get(id);
    classExists = id => cls.get(id);
  }
  return rows.filter(row => teacherExists(row.teacher_id)).map(row => ({
    ...row,
    class_id: row.class_id && classExists(row.class_id) ? row.class_id : null,
  })).filter(row =>
    (!language || row.language === language) &&
    (!teacherId || row.teacher_id === teacherId) &&
    (!classId || row.class_id === classId || (includeGlobal && row.class_id === null))
  ).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
}

export async function insertCustomDictionaryRow(row: CustomDictRow) {
  if (usesFirebaseDataStore()) {
    await transactFirebase(data => {
      const teacher = data.tables.teachers.rows[firebaseRowKey([row.teacher_id])];
      const cls = row.class_id && data.tables.classes.rows[firebaseRowKey([row.class_id])];
      if (!teacher || (row.class_id && (!cls || cls.teacher_id !== row.teacher_id))) {
        throw new FirebaseStoreError('Dictionary owner or class no longer exists.');
      }
      const rows = data.tables.custom_dictionary_entries.rows;
      const key = firebaseRowKey([row.id]);
      if (rows[key]) throw new FirebaseStoreError('Dictionary entry already exists.');
      rows[key] = row;
    });
    return;
  }
  if (usesFirebase()) {
    await createFirebaseRow(table, row);
    return;
  }
  getDb().prepare(
    `INSERT INTO custom_dictionary_entries (
       id, teacher_id, class_id, word, language, article, part_of_speech,
       translations_json, definition_json, example_sentence, example_translations_json,
       created_at, updated_at
     ) VALUES (
       @id, @teacher_id, @class_id, @word, @language, @article, @part_of_speech,
       @translations_json, @definition_json, @example_sentence, @example_translations_json,
       @created_at, @updated_at
     )`
  ).run(row);
}
