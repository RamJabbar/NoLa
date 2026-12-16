import { NextResponse } from 'next/server';
import { z } from 'zod';
import dictionaryData from '@/data/dictionary.json';
import { getBothSessions } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listCustomDictionaryRows } from '@/lib/db/dictionary';
import { listFirebaseTable, usesFirebaseDataStore } from '@/lib/db/firebase-store';
import { translateText, type TranslateOptions } from '@/lib/ai/translator';
import {
  checkAiRateLimit,
  getClientIdentifier,
  sanitizeText,
} from '@/lib/security';
import { jsonError, parseJsonBody, safeJsonParse } from '@/app/api/_lib/helpers';
import type { DictionaryEntry, LanguageCode } from '@/types';

const TranslateRequestSchema = z.object({
  text: z.string().min(1, 'Teks yang diterjemahkan tidak boleh kosong.').max(4000),
  targetLang: z.enum(['id', 'en', 'de']),
  sourceLang: z.enum(['id', 'en', 'de', 'auto']).optional(),
  simulateFailure: z.boolean().optional(),
});

type ExtraGlossaryEntry = NonNullable<TranslateOptions['extraGlossary']>[number];

let cachedBundledGlossary: ExtraGlossaryEntry[] | null = null;

function getBundledDictionaryGlossary(): ExtraGlossaryEntry[] {
  if (cachedBundledGlossary) return cachedBundledGlossary;

  const entries = dictionaryData as DictionaryEntry[];
  const expanded: ExtraGlossaryEntry[] = [];

  for (const item of entries) {
    if (!item?.translations) continue;
    const idVariants = item.translations.id
      .split(';')
      .map((s) => s.normalize('NFC').trim())
      .filter(Boolean);
    const enVariants = item.translations.en
      .split(';')
      .map((s) => s.normalize('NFC').trim())
      .filter(Boolean);
    const deVariants = item.translations.de
      .split(';')
      .map((s) => s.normalize('NFC').trim())
      .filter(Boolean);

    const primaryId = idVariants[0] ?? item.translations.id.normalize('NFC').trim();
    const primaryEn = enVariants[0] ?? item.translations.en.normalize('NFC').trim();
    const primaryDe = deVariants[0] ?? item.translations.de.normalize('NFC').trim();

    if (!primaryId || !primaryEn || !primaryDe) continue;

    // Primary entry
    expanded.push({
      article: item.article,
      translations: { id: primaryId, en: primaryEn, de: primaryDe },
    });

    // Secondary semicolon variants (e.g. "penguapan" alongside "evaporasi")
    for (const altId of idVariants.slice(1)) {
      expanded.push({
        article: item.article,
        translations: { id: altId, en: primaryEn, de: primaryDe },
      });
    }
    for (const altEn of enVariants.slice(1)) {
      expanded.push({
        article: item.article,
        translations: { id: primaryId, en: altEn, de: primaryDe },
      });
    }
    for (const altDe of deVariants.slice(1)) {
      expanded.push({
        article: item.article,
        translations: { id: primaryId, en: primaryEn, de: altDe },
      });
    }
  }

  cachedBundledGlossary = expanded;
  return expanded;
}

async function getCustomDictionaryGlossary(
  teacherId?: string,
  classId?: string
): Promise<ExtraGlossaryEntry[]> {
  if (!teacherId && !classId) return [];
  try {
    const rows = await listCustomDictionaryRows({ teacherId, classId: teacherId ? undefined : classId, limit: 300 });

    const customEntries: ExtraGlossaryEntry[] = [];
    for (const row of rows) {
      const tr = safeJsonParse<Partial<Record<LanguageCode, string>>>(
        row.translations_json,
        {}
      );
      const id = tr.id?.normalize('NFC').trim();
      const en = tr.en?.normalize('NFC').trim();
      const de = tr.de?.normalize('NFC').trim();
      if (id && en && de) {
        customEntries.push({
          article: row.article ?? undefined,
          translations: { id, en, de },
        });
      }
    }
    return customEntries;
  } catch {
    return [];
  }
}

async function hasActiveEditLock(studentId: string): Promise<boolean> {
  try {
    if (usesFirebaseDataStore()) {
      const sessions = await listFirebaseTable<{ edit_lock_student_id?: string; is_active: number }>('sessions');
      return sessions.some(session => session.is_active === 1 && session.edit_lock_student_id === studentId);
    }
    const db = getDb();
    const row = db
      .prepare(
        'SELECT id FROM sessions WHERE edit_lock_student_id = ? AND is_active = 1 LIMIT 1'
      )
      .get(studentId) as { id: string } | undefined;
    return Boolean(row);
  } catch {
    return false;
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const { teacher, student } = await getBothSessions(request);

    if (!teacher && !student) {
      return jsonError('Autentikasi diperlukan untuk menerjemahkan konten papan.', 401, {
        ok: false,
      });
    }

    if (!teacher && student && !(await hasActiveEditLock(student.id))) {
      return jsonError(
        'Hanya guru atau siswa dengan izin edit aktif yang dapat menerjemahkan elemen papan.',
        403,
        { ok: false }
      );
    }

    const actorId = teacher ? `teacher:${teacher.id}` : `student:${student!.id}`;
    const rate = checkAiRateLimit(getClientIdentifier(request, actorId));
    if (!rate.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: `Terlalu banyak permintaan terjemahan. Coba lagi dalam ${rate.retryAfterSeconds} detik.`,
          retryAfterSeconds: rate.retryAfterSeconds,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rate.retryAfterSeconds) },
        }
      );
    }

    const parsed = await parseJsonBody(request, TranslateRequestSchema);
    if (!parsed.ok) {
      return parsed.response;
    }

    // Sanitize while strictly preserving UTF-8 German umlauts (ä, ö, ü, Ä, Ö, Ü) and ß
    const cleanText = sanitizeText(parsed.data.text, 4000).normalize('NFC');
    if (!cleanText) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Teks kosong setelah sanitasi. Konten asli tidak diubah.',
        },
        { status: 400 }
      );
    }

    const customGlossary = await getCustomDictionaryGlossary(
      teacher?.id,
      student?.classId
    );
    const bundledGlossary = getBundledDictionaryGlossary();
    const extraGlossary = [...customGlossary, ...bundledGlossary];

    const result = await translateText(cleanText, parsed.data.targetLang, {
      sourceLang: parsed.data.sourceLang ?? 'auto',
      simulateFailure: parsed.data.simulateFailure,
      extraGlossary,
    });

    if (!result.ok || !result.translatedText) {
      return NextResponse.json(
        {
          ok: false,
          error:
            result.error ??
            'Terjemahan gagal. Konten asli pada papan tetap dipertahankan.',
        },
        { status: parsed.data.simulateFailure ? 502 : 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      translatedText: result.translatedText.normalize('NFC'),
      detectedSourceLang: result.detectedSourceLang,
      source: result.source,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error:
          'Layanan terjemahan sedang mengalami gangguan. Konten asli tidak diubah.',
      },
      { status: 502 }
    );
  }
}
