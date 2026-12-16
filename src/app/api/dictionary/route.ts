import { NextResponse } from 'next/server';
import { z } from 'zod';
import bundledDictionaryData from '@/data/dictionary.json';
import { getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { insertCustomDictionaryRow, listCustomDictionaryRows, type CustomDictRow } from '@/lib/db/dictionary';
import { FirebaseStoreError, readFirebaseRecord, usesFirebaseDataStore } from '@/lib/db/firebase-store';
import { generateId, sanitizeText } from '@/lib/security';
import { jsonError, parseJsonBody, safeJsonParse } from '@/app/api/_lib/helpers';
import type { DictionaryEntry, LanguageCode } from '@/types';

const BUNDLED_DICTIONARY = bundledDictionaryData as DictionaryEntry[];

const createCustomWordSchema = z.object({
  classId: z.string().trim().max(80).nullable().optional(),
  word: z.string().trim().min(1, 'Kata wajib diisi').max(120),
  language: z.enum(['id', 'en', 'de']),
  article: z
    .enum(['der', 'die', 'das'])
    .nullable()
    .optional()
    .transform((v) => v ?? undefined),
  partOfSpeech: z.string().trim().max(40).optional().default('noun'),
  meaningId: z.string().trim().min(1, 'Arti bahasa Indonesia wajib diisi').max(250),
  meaningEn: z.string().trim().min(1, 'Arti bahasa Inggris wajib diisi').max(250),
  meaningDe: z.string().trim().min(1, 'Arti bahasa Jerman wajib diisi').max(250),
  definitionId: z.string().trim().max(400).optional(),
  definitionEn: z.string().trim().max(400).optional(),
  definitionDe: z.string().trim().max(400).optional(),
  example: z.string().trim().max(400).optional().default(''),
  exampleId: z.string().trim().max(400).optional(),
  exampleEn: z.string().trim().max(400).optional(),
  exampleDe: z.string().trim().max(400).optional(),
});

function mapCustomRow(row: CustomDictRow): DictionaryEntry & {
  isCustom: true;
  classId: string | null;
  createdAt: string;
} {
  const translations = safeJsonParse<Record<LanguageCode, string>>(row.translations_json, {
    id: row.word,
    en: row.word,
    de: row.word,
  });
  const definition = safeJsonParse<Record<LanguageCode, string>>(row.definition_json, {
    id: translations.id || row.word,
    en: translations.en || row.word,
    de: translations.de || row.word,
  });
  const exampleTranslations = safeJsonParse<Record<LanguageCode, string>>(
    row.example_translations_json,
    { id: '', en: '', de: '' }
  );

  return {
    id: row.id,
    word: row.word,
    language: row.language,
    ...(row.article ? { article: row.article } : {}),
    partOfSpeech: row.part_of_speech,
    translations,
    definition,
    example: {
      sentence: row.example_sentence,
      translations: exampleTranslations,
    },
    source: 'Kamus Kelas Guru (NoLa)',
    isCustom: true,
    classId: row.class_id,
    createdAt: row.created_at,
  };
}

function matchesQuery(entry: DictionaryEntry, qLower: string): boolean {
  if (!qLower) return true;
  const hay = [
    entry.word,
    entry.article ?? '',
    entry.translations.id,
    entry.translations.en,
    entry.translations.de,
    entry.definition.id,
    entry.definition.en,
    entry.definition.de,
    entry.example.sentence,
  ]
    .join(' ')
    .normalize('NFC')
    .toLowerCase();
  return hay.includes(qLower);
}

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const langParam = url.searchParams.get('language')?.trim();
  const classIdParam = url.searchParams.get('classId')?.trim();
  const qLower = (url.searchParams.get('q')?.trim() ?? '').normalize('NFC').toLowerCase();
  const includeBundled = url.searchParams.get('includeBundled') === 'true';

  const langFilter: LanguageCode | null =
    langParam === 'id' || langParam === 'en' || langParam === 'de' ? langParam : null;

  let rows: CustomDictRow[];
  try {
    rows = await listCustomDictionaryRows({ language: langFilter, classId: classIdParam, includeGlobal: true });
  } catch (error) {
    if (error instanceof FirebaseStoreError) return jsonError('Kamus kustom sedang tidak tersedia.', 503);
    throw error;
  }

  const customEntries = rows
    .map(mapCustomRow)
    .filter((entry) => matchesQuery(entry, qLower));

  if (includeBundled) {
    const bundledEntries = BUNDLED_DICTIONARY.filter(
      (entry) => (!langFilter || entry.language === langFilter) && matchesQuery(entry, qLower)
    );
    return NextResponse.json(
      {
        customEntries,
        bundledEntries,
        totalBundled: BUNDLED_DICTIONARY.length,
      },
      { status: 200 }
    );
  }

  return NextResponse.json(
    {
      customEntries,
      totalBundled: BUNDLED_DICTIONARY.length,
    },
    { status: 200 }
  );
}

export async function POST(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Hanya guru yang dapat menambahkan kata kustom ke kamus.', 401);
  }

  const parsed = await parseJsonBody(request, createCustomWordSchema);
  if (!parsed.ok) return parsed.response;

  let validClassId: string | null = null;
  if (parsed.data.classId) {
    try {
      const cls = usesFirebaseDataStore()
        ? await readFirebaseRecord<{ id: string; teacher_id: string }>('classes', [parsed.data.classId])
        : getDb().prepare('SELECT id, teacher_id FROM classes WHERE id = ?').get(parsed.data.classId) as
          { id: string; teacher_id: string } | undefined;
      if (!cls || cls.teacher_id !== teacher.id) {
        return jsonError('Kelas tidak ditemukan atau bukan milik Anda.', 404);
      }
      validClassId = cls.id;
    } catch (error) {
      if (error instanceof FirebaseStoreError) return jsonError('Penyimpanan kelas sedang tidak tersedia.', 503);
      throw error;
    }
  }

  const word = sanitizeText(parsed.data.word, 120).normalize('NFC');
  const meaningId = sanitizeText(parsed.data.meaningId, 250).normalize('NFC');
  const meaningEn = sanitizeText(parsed.data.meaningEn, 250).normalize('NFC');
  const meaningDe = sanitizeText(parsed.data.meaningDe, 250).normalize('NFC');
  const exampleSentence = sanitizeText(parsed.data.example, 400).normalize('NFC');
  const partOfSpeech = sanitizeText(parsed.data.partOfSpeech, 40) || 'noun';

  const translations: Record<LanguageCode, string> = {
    id: meaningId,
    en: meaningEn,
    de: meaningDe,
  };

  const definition: Record<LanguageCode, string> = {
    id: sanitizeText(parsed.data.definitionId || meaningId, 400).normalize('NFC'),
    en: sanitizeText(parsed.data.definitionEn || meaningEn, 400).normalize('NFC'),
    de: sanitizeText(parsed.data.definitionDe || meaningDe, 400).normalize('NFC'),
  };

  const exampleTranslations: Record<LanguageCode, string> = {
    id: sanitizeText(parsed.data.exampleId || '', 400).normalize('NFC'),
    en: sanitizeText(parsed.data.exampleEn || '', 400).normalize('NFC'),
    de: sanitizeText(parsed.data.exampleDe || '', 400).normalize('NFC'),
  };

  const article = parsed.data.language === 'de' ? (parsed.data.article ?? null) : null;
  const id = generateId('cdict');
  const now = new Date().toISOString();

  const row: CustomDictRow = {
    id,
    teacher_id: teacher.id,
    class_id: validClassId,
    word,
    language: parsed.data.language,
    article,
    part_of_speech: partOfSpeech,
    translations_json: JSON.stringify(translations),
    definition_json: JSON.stringify(definition),
    example_sentence: exampleSentence,
    example_translations_json: JSON.stringify(exampleTranslations),
    created_at: now,
    updated_at: now,
  };

  try {
    await insertCustomDictionaryRow(row);
  } catch (error) {
    if (error instanceof FirebaseStoreError) return jsonError('Kamus kustom sedang tidak tersedia.', 503);
    throw error;
  }
  return NextResponse.json({ entry: mapCustomRow(row) }, { status: 201 });
}
