import { NextResponse } from 'next/server';
import speakingSentencesData from '@/data/speaking-sentences.json';
import { getBothSessions } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, readFirebaseRecord, usesFirebaseDataStore } from '@/lib/db/firebase-store';
import { normalizeMaterial } from '@/lib/db/firebase-utils';
import { firebasePublicationResponse } from '@/lib/db/publications';
import { safeJsonParse } from '@/app/api/_lib/helpers';
import type { BoardElement, Difficulty, LanguageCode, SpeakingSentence } from '@/types';

type SourcedSpeakingSentence = SpeakingSentence & {
  source: 'teacher_material' | 'builtin';
  materialTitle?: string;
};

const BUILTIN_SENTENCES = speakingSentencesData as SpeakingSentence[];

function inferDifficultyFromLength(sentence: string): Difficulty {
  const words = sentence.trim().split(/\s+/).filter(Boolean).length;
  if (words <= 5) return 'easy';
  if (words <= 9) return 'medium';
  return 'hard';
}

function cleanSpokenCandidate(raw: string): string | null {
  let s = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!s) return null;

  // Reject markdown headings or fragments containing heading markers
  if (/(^|\s)#{1,6}(\s|$)/.test(s)) return null;

  // Reject lines ending in dangling list numbering like "2." or "3)"
  if (/\b\d+[.)]$/.test(s)) return null;

  // Reject instructional / bilingual-meta headers (e.g. "Simple Sentences (Kalimat Sederhana...) – ...")
  if (/^(catatan|penjelasan|contoh|tips|materi|ringkasan|rumus|catatan guru)\s*:/i.test(s)) return null;
  if (/\([^)]{12,}\)\s*[–—-]/.test(s)) return null;

  // Strip inline markdown formatting (*bold*, **bold**, _italic_, `code`, bullets)
  s = s
    .replace(/^[-*•+]+\s+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[*_`#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Reject pure parenthetical translations like "(I'm fine, thank you)"
  if (/^\([^)]*\)$/.test(s)) return null;

  // Reject anything that still looks like a noisy label/mixed annotation
  if (!/[a-zA-ZäöüÄÖÜß]{2,}/.test(s)) return null;
  if (s.includes('—') || s.includes('–') || s.includes('|')) return null;

  return s;
}

function extractSentencesFromBoard(
  materialId: string,
  materialTitle: string,
  materialLang: LanguageCode,
  elements: BoardElement[]
): SourcedSpeakingSentence[] {
  const results: SourcedSpeakingSentence[] = [];
  const seen = new Set<string>();

  const pushSentence = (
    text: string,
    lang: LanguageCode,
    hintId = '',
    hintEn = '',
    hintDe = ''
  ) => {
    const cleaned = cleanSpokenCandidate(text);
    if (!cleaned) return;
    const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
    if (cleaned.length < 8 || cleaned.length > 160 || wordCount < 3 || wordCount > 20) {
      return;
    }
    const key = `${lang}::${cleaned.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);

    results.push({
      id: `mat-spk-${materialId}-${results.length + 1}`,
      language: lang,
      text: cleaned,
      difficulty: inferDifficultyFromLength(cleaned),
      topic: materialTitle,
      translationId: hintId || (lang === 'id' ? cleaned : materialTitle),
      translationEn: hintEn || (lang === 'en' ? cleaned : materialTitle),
      translationDe: hintDe || (lang === 'de' ? cleaned : materialTitle),
      source: 'teacher_material',
      materialTitle,
    });
  };

  for (const el of elements) {
    const elLang: LanguageCode = el.language ?? materialLang;
    const c = el.content ?? {};

    if (el.type === 'translation') {
      const translated = String(c.translatedText ?? '').trim();
      const sourceText = String(c.sourceText ?? '').trim();
      const targetLang =
        c.targetLanguage === 'id' || c.targetLanguage === 'en' || c.targetLanguage === 'de'
          ? (c.targetLanguage as LanguageCode)
          : elLang;
      const sourceLang =
        c.sourceLanguage === 'id' || c.sourceLanguage === 'en' || c.sourceLanguage === 'de'
          ? (c.sourceLanguage as LanguageCode)
          : materialLang;
      const englishText = typeof c.englishText === 'string' ? c.englishText : '';

      if (translated) {
        pushSentence(
          translated,
          targetLang,
          sourceLang === 'id' ? sourceText : '',
          sourceLang === 'en' ? sourceText : englishText,
          targetLang === 'de' ? translated : sourceLang === 'de' ? sourceText : ''
        );
      }
      if (sourceText) {
        pushSentence(
          sourceText,
          sourceLang,
          sourceLang === 'id' ? sourceText : targetLang === 'id' ? translated : '',
          sourceLang === 'en' ? sourceText : englishText || (targetLang === 'en' ? translated : ''),
          sourceLang === 'de' ? sourceText : targetLang === 'de' ? translated : ''
        );
      }
    } else if (el.type === 'list' && Array.isArray(c.items)) {
      for (const item of c.items) {
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          if (typeof obj.example === 'string' && obj.example.trim()) {
            const tr = typeof obj.translation === 'string' ? obj.translation : '';
            pushSentence(obj.example, elLang, tr, tr, elLang === 'de' ? obj.example : '');
          }
        }
      }
    } else if (el.type === 'vocab_card' && Array.isArray(c.items)) {
      for (const item of c.items) {
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const example = typeof obj.example === 'string' ? obj.example.trim() : '';
          const meaning = typeof obj.meaningId === 'string' ? obj.meaningId.trim() : '';
          if (example) {
            pushSentence(example, elLang, meaning, meaning, elLang === 'de' ? example : '');
          }
        }
      }
    } else if (el.type === 'sentence_analysis') {
      const sentence = typeof c.sentence === 'string' ? c.sentence.trim() : '';
      const note = typeof c.grammarNote === 'string' ? c.grammarNote.trim() : '';
      if (sentence) {
        pushSentence(sentence, elLang, note, note, elLang === 'de' ? sentence : '');
      }
    } else if (el.type === 'language_compare') {
      const leftLang: LanguageCode =
        c.leftLanguage === 'id' || c.leftLanguage === 'en' || c.leftLanguage === 'de'
          ? (c.leftLanguage as LanguageCode)
          : elLang;
      const rightLang: LanguageCode =
        c.rightLanguage === 'id' || c.rightLanguage === 'en' || c.rightLanguage === 'de'
          ? (c.rightLanguage as LanguageCode)
          : 'de';
      const leftSentence = typeof c.leftSentence === 'string' ? c.leftSentence.trim() : '';
      const rightSentence = typeof c.rightSentence === 'string' ? c.rightSentence.trim() : '';
      if (rightSentence) {
        pushSentence(
          rightSentence,
          rightLang,
          leftLang === 'id' ? leftSentence : '',
          leftLang === 'en' ? leftSentence : '',
          rightLang === 'de' ? rightSentence : ''
        );
      }
      if (leftSentence) {
        pushSentence(
          leftSentence,
          leftLang,
          leftLang === 'id' ? leftSentence : rightLang === 'id' ? rightSentence : '',
          leftLang === 'en' ? leftSentence : rightLang === 'en' ? rightSentence : '',
          leftLang === 'de' ? leftSentence : rightLang === 'de' ? rightSentence : ''
        );
      }
    } else if (el.type === 'text') {
      const body = String(c.text ?? c.body ?? '');
      // Split by line FIRST so markdown headings (e.g. "### 2.") never fuse with prior lines
      const lines = body
        .split(/\r?\n+/)
        .map((line) => line.trim())
        .filter((line) => line && !/^#{1,6}\s/.test(line) && !/^\s*[-*•]\s*\*\*/.test(line));
      let added = 0;
      for (const line of lines) {
        if (added >= 3) break;
        const sentences = line
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter(Boolean);
        for (const s of sentences) {
          if (added >= 3) break;
          const before = results.length;
          pushSentence(s, elLang);
          if (results.length > before) added += 1;
        }
      }
    }
  }

  return results;
}

export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const langParam = url.searchParams.get('language')?.trim();
  const classIdParam = url.searchParams.get('classId')?.trim();

  const langFilter: LanguageCode | null =
    langParam === 'id' || langParam === 'en' || langParam === 'de' ? langParam : null;

  const { teacher, student } = await getBothSessions(request);
  const resolvedClassId = classIdParam || student?.classId || null;

  if (usesFirebaseDataStore()) return firebasePublicationResponse(async () => {
    const cls = resolvedClassId && teacher
      ? await readFirebaseRecord<{ teacher_id: string }>('classes', [resolvedClassId])
      : null;
    const classAccess = Boolean(resolvedClassId && (student?.classId === resolvedClassId ||
      (teacher && cls?.teacher_id === teacher.id)));
    const materials = (await listFirebaseTable<Record<string, unknown>>('materials')).map(normalizeMaterial)
      .filter(row => (!resolvedClassId || row.class_id === resolvedClassId) && (classAccess || row.is_published === 1))
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, resolvedClassId ? 12 : 8);
    return sentencesResponse(materials, langFilter, teacher?.id);
  });

  const db = getDb();

  let materialRows: Array<{
    id: string;
    title: string;
    language: LanguageCode;
    board_elements_json: string;
    teacher_id: string;
  }> = [];

  if (resolvedClassId) {
    // Only pull materials for that class if published OR requester is class student/teacher owner
    const hasClassAccess =
      Boolean(student && student.classId === resolvedClassId) ||
      Boolean(
        teacher &&
          db
            .prepare('SELECT id FROM classes WHERE id = ? AND teacher_id = ?')
            .get(resolvedClassId, teacher.id)
      );

    materialRows = db
      .prepare(
        hasClassAccess
          ? `SELECT id, title, language, board_elements_json, teacher_id
             FROM materials
             WHERE class_id = ?
             ORDER BY created_at DESC
             LIMIT 12`
          : `SELECT id, title, language, board_elements_json, teacher_id
             FROM materials
             WHERE class_id = ? AND is_published = 1
             ORDER BY created_at DESC
             LIMIT 12`
      )
      .all(resolvedClassId) as typeof materialRows;
  } else {
    // Public fallback: pull published class materials so speaking practice shows live examples
    materialRows = db
      .prepare(
        `SELECT id, title, language, board_elements_json, teacher_id
         FROM materials
         WHERE is_published = 1
         ORDER BY created_at DESC
         LIMIT 8`
      )
      .all() as typeof materialRows;
  }

  return sentencesResponse(materialRows, langFilter, teacher?.id);
}

function sentencesResponse(
  materialRows: Array<{ id: string; title: string; language: LanguageCode; board_elements_json: string; teacher_id?: string }>,
  langFilter: LanguageCode | null,
  teacherId?: string
) {
  const teacherSentences: SourcedSpeakingSentence[] = [];
  for (const mat of materialRows) {
    const elements = safeJsonParse<BoardElement[]>(mat.board_elements_json, [])
      .filter(element => !element.isDraft || (teacherId && mat.teacher_id === teacherId));
    const extracted = extractSentencesFromBoard(mat.id, mat.title, mat.language, elements);
    for (const s of extracted) {
      if (!langFilter || s.language === langFilter) {
        teacherSentences.push(s);
      }
    }
  }

  const builtinSentences: SourcedSpeakingSentence[] = BUILTIN_SENTENCES.filter(
    (s) => !langFilter || s.language === langFilter
  ).map((s) => ({
    ...s,
    source: 'builtin' as const,
  }));

  return NextResponse.json(
    {
      sentences: [...teacherSentences, ...builtinSentences],
    },
    { status: 200 }
  );
}
