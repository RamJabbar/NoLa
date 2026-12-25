/**
 * Linguistically verified offline exercise bank for Indonesian (id), English (en), and German (de).
 * Every item is tagged with target IPA phonemes, difficulty, topic, translations, and transfer groups
 * so adaptive practice and post-remediation transfer checks work 100% offline.
 * Where available, links directly to pre-generated Supertonic 3 INT8 MP3 `audioSentenceId`.
 */

import builtinSentencesRaw from '@/data/speaking-sentences.json';
import type { LanguageCode, SpeakingSentence } from '@/types';
import { sentenceToPhonemes } from './g2p';
import type { PracticeExercise } from './types';

function inferTargetPhonemes(text: string, language: LanguageCode): string[] {
  const words = sentenceToPhonemes(text, language);
  const all = words.flatMap((w) => w.phonemes);
  const priorityOrder =
    language === 'de'
      ? ['yː', 'y', 'øː', 'ø', 'œ', 'ç', 'x', 'ʃ', 'iː', 'uː', 'aɪ', 'ɔɪ', 'ŋ']
      : language === 'en'
        ? ['iː', 'ɪ', 'uː', 'ʊ', 'θ', 'ð', 'ʃ', 'æ', 'ŋ', 'dʒ', 'tʃ', 'ɜː']
        : ['ŋ', 'ɲ', 'ʃ', 'ə', 'tʃ', 'dʒ', 'x', 'ɾ', 'aɪ', 'aʊ'];

  const found: string[] = [];
  for (const p of priorityOrder) {
    if (all.includes(p) && !found.includes(p)) found.push(p);
    if (found.length >= 3) break;
  }
  if (found.length === 0 && all.length > 0) {
    return Array.from(new Set(all)).slice(0, 3);
  }
  return found;
}

const BUILTIN_EXERCISES: PracticeExercise[] = (builtinSentencesRaw as SpeakingSentence[]).map(
  (s) => ({
    id: s.id,
    language: s.language,
    text: s.text,
    difficulty: s.difficulty,
    topic: s.topic,
    translationId: s.translationId,
    translationEn: s.translationEn,
    translationDe: s.translationDe,
    targetPhonemes: inferTargetPhonemes(s.text, s.language),
    audioSentenceId: s.id,
    source: 'builtin_verified',
  })
);

/** Additional verified transfer sentences targeting tricky phonemes for remediation checks. */
const TRANSFER_EXERCISES: PracticeExercise[] = [
  // English /iː/ vs /ɪ/
  {
    id: 'tr-en-ii-1',
    language: 'en',
    text: 'Please keep these clean sheets on the green seat.',
    difficulty: 'medium',
    topic: 'Transfer: /iː/ vs /ɪ/',
    translationId: 'Tolong simpan seprai bersih ini di kursi hijau.',
    translationEn: 'Please keep these clean sheets on the green seat.',
    translationDe: 'Bitte leg diese sauberen Laken auf den grünen Sitz.',
    targetPhonemes: ['iː', 'ɪ'],
    transferGroup: 'en_i_contrast',
    contrastId: 'en-ship-sheep',
    source: 'builtin_verified',
    isTransferTest: true,
  },
  // English /θ/ & /ð/
  {
    id: 'tr-en-th-1',
    language: 'en',
    text: 'Thank you for thinking carefully about this theory.',
    difficulty: 'medium',
    topic: 'Transfer: /θ/ & /ð/',
    translationId: 'Terima kasih telah memikirkan teori ini dengan cermat.',
    translationEn: 'Thank you for thinking carefully about this theory.',
    translationDe: 'Danke, dass du sorgfältig über diese Theorie nachdenkst.',
    targetPhonemes: ['θ', 'ð', 'ŋ'],
    transferGroup: 'en_th',
    source: 'builtin_verified',
    isTransferTest: true,
  },
  // English /uː/ vs /ʊ/
  {
    id: 'tr-en-uu-1',
    language: 'en',
    text: 'She put a good blue book near the cool pool.',
    difficulty: 'easy',
    topic: 'Transfer: /uː/ vs /ʊ/',
    translationId: 'Dia meletakkan buku biru yang bagus di dekat kolam sejuk.',
    translationEn: 'She put a good blue book near the cool pool.',
    translationDe: 'Sie legte ein gutes blaues Buch neben den kühlen Pool.',
    targetPhonemes: ['uː', 'ʊ'],
    transferGroup: 'en_u_contrast',
    contrastId: 'en-full-fool',
    source: 'builtin_verified',
    isTransferTest: true,
  },
  // German /yː/ vs /iː/
  {
    id: 'tr-de-ue-1',
    language: 'de',
    text: 'Die grüne Tür führt früh in die ruhige Küche.',
    difficulty: 'medium',
    topic: 'Transfer: Umlaut ü (/yː/)',
    translationId: 'Pintu hijau itu mengarah pagi-pagi ke dapur yang tenang.',
    translationEn: 'The green door leads early into the quiet kitchen.',
    translationDe: 'Die grüne Tür führt früh in die ruhige Küche.',
    targetPhonemes: ['yː', 'ç', 'iː'],
    transferGroup: 'de_y_contrast',
    contrastId: 'de-tuer-tier',
    source: 'builtin_verified',
    isTransferTest: true,
  },
  // German /øː/ vs /oː/
  {
    id: 'tr-de-oe-1',
    language: 'de',
    text: 'Die schönen Vögel hören schon das große Echo.',
    difficulty: 'medium',
    topic: 'Transfer: Umlaut ö (/øː/)',
    translationId: 'Burung-burung indah itu sudah mendengar gema besar.',
    translationEn: 'The lovely birds already hear the loud echo.',
    translationDe: 'Die schönen Vögel hören schon das große Echo.',
    targetPhonemes: ['øː', 'ʃ', 'o'],
    transferGroup: 'de_o_contrast',
    contrastId: 'de-schon-schoen',
    source: 'builtin_verified',
    isTransferTest: true,
  },
  // German /ç/ vs /x/
  {
    id: 'tr-de-ch-1',
    language: 'de',
    text: 'Ich suche das richtige Buch noch heute Nacht.',
    difficulty: 'medium',
    topic: 'Transfer: ich/ach-Laut',
    translationId: 'Saya mencari buku yang benar malam ini juga.',
    translationEn: 'I am looking for the right book tonight.',
    translationDe: 'Ich suche das richtige Buch noch heute Nacht.',
    targetPhonemes: ['ç', 'x'],
    transferGroup: 'de_ch',
    source: 'builtin_verified',
    isTransferTest: true,
  },
  // Indonesian /ŋ/ & /ɲ/
  {
    id: 'tr-id-ngny-1',
    language: 'id',
    text: 'Nyanyian burung di halaman tenang menyenangkan telinga.',
    difficulty: 'medium',
    topic: 'Transfer: /ŋ/ & /ɲ/',
    translationId: 'Nyanyian burung di halaman tenang menyenangkan telinga.',
    translationEn: 'The birdsong in the quiet yard pleases the ears.',
    translationDe: 'Der Vogelgesang im ruhigen Hof erfreut die Ohren.',
    targetPhonemes: ['ŋ', 'ɲ', 'ə'],
    transferGroup: 'id_nasals',
    source: 'builtin_verified',
    isTransferTest: true,
  },
  // Indonesian /ʃ/ & /x/ loanwords
  {
    id: 'tr-id-sykh-1',
    language: 'id',
    text: 'Syarat khusus dijelaskan secara tenang saat diskusi kelas.',
    difficulty: 'medium',
    topic: 'Transfer: /ʃ/ & /x/',
    translationId: 'Syarat khusus dijelaskan secara tenang saat diskusi kelas.',
    translationEn: 'Special requirements are explained calmly during class discussion.',
    translationDe: 'Besondere Anforderungen werden während der Klassendiskussion ruhig erklärt.',
    targetPhonemes: ['ʃ', 'x', 'tʃ'],
    transferGroup: 'id_fricatives',
    source: 'builtin_verified',
    isTransferTest: true,
  },
];

export const VERIFIED_EXERCISE_BANK: PracticeExercise[] = [
  ...BUILTIN_EXERCISES,
  ...TRANSFER_EXERCISES,
];

export function getVerifiedExercisesForLanguage(language: LanguageCode): PracticeExercise[] {
  return VERIFIED_EXERCISE_BANK.filter((ex) => ex.language === language);
}

/** Picks a new unseen transfer sentence targeting any of the given phonemes. */
export function getTransferExercisesForPhonemes(
  language: LanguageCode,
  targetPhonemes: string[],
  excludeTexts: string[] = []
): PracticeExercise[] {
  const excluded = new Set(excludeTexts.map((t) => t.toLowerCase().trim()));
  const pool = VERIFIED_EXERCISE_BANK.filter(
    (ex) =>
      ex.language === language &&
      !excluded.has(ex.text.toLowerCase().trim()) &&
      ex.targetPhonemes.some((tp) => targetPhonemes.includes(tp))
  );
  // Prefer dedicated transfer sentences first
  return pool.sort((a, b) => Number(Boolean(b.isTransferTest)) - Number(Boolean(a.isTransferTest))).slice(0, 3);
}
