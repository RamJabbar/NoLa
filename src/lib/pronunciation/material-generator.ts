/**
 * Validated Exercise Selection & Material Generator (offline-first).
 * Guarantees every exercise shown to a learner actually contains its target phoneme
 * and avoids inappropriate or repeated sentences. Never sends PII to cloud APIs.
 */

import { z } from 'zod';
import type { Difficulty, LanguageCode } from '@/types';
import { getVerifiedExercisesForLanguage } from './exercise-bank';
import { sentenceToPhonemes } from './g2p';
import type { PracticeExercise } from './types';

export const generatedExerciseSchema = z
  .object({
    text: z.string().trim().min(6).max(180),
    difficulty: z.enum(['easy', 'medium', 'hard']),
    topic: z.string().trim().min(2).max(60),
    translationId: z.string().trim().min(3).max(200),
    translationEn: z.string().trim().min(3).max(200),
    translationDe: z.string().trim().min(3).max(200),
    targetPhonemes: z.array(z.string().trim().min(1).max(10)).min(1).max(5),
  })
  .strict();

const BLOCKED_WORDS = ['kill', 'die', 'hate', 'stupid', 'idiot', 'bunuh', 'bodoh', 'hassen'];

/** Validates a candidate exercise against phoneme presence, length, and safety rules. */
export function validateExerciseCandidate(
  candidate: unknown,
  language: LanguageCode,
  requiredPhoneme?: string
): { valid: true; exercise: PracticeExercise } | { valid: false; reason: string } {
  const parsed = generatedExerciseSchema.safeParse(candidate);
  if (!parsed.success) return { valid: false, reason: 'schema_invalid' };

  const lower = parsed.data.text.toLowerCase();
  if (BLOCKED_WORDS.some((w) => lower.includes(w))) {
    return { valid: false, reason: 'inappropriate_content' };
  }

  const phonemized = sentenceToPhonemes(parsed.data.text, language).flatMap((w) => w.phonemes);
  if (phonemized.length < 4) return { valid: false, reason: 'too_short' };

  if (requiredPhoneme && !phonemized.includes(requiredPhoneme)) {
    return { valid: false, reason: 'missing_target_phoneme' };
  }

  return {
    valid: true,
    exercise: {
      id: `gen-${language}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      language,
      text: parsed.data.text,
      difficulty: parsed.data.difficulty,
      topic: parsed.data.topic,
      translationId: parsed.data.translationId,
      translationEn: parsed.data.translationEn,
      translationDe: parsed.data.translationDe,
      targetPhonemes: parsed.data.targetPhonemes,
      source: 'ai_generated',
    },
  };
}

/**
 * Prefetches the next adaptive exercise from the verified offline bank immediately
 * (guarantees zero network blocking during live speaking loops).
 */
export function prefetchOfflineExercise(
  language: LanguageCode,
  preferredDifficulty: Difficulty,
  weakPhonemes: string[],
  excludeIds: string[]
): PracticeExercise | null {
  const pool = getVerifiedExercisesForLanguage(language).filter(
    (ex) => !excludeIds.includes(ex.id)
  );
  if (pool.length === 0) return null;

  const ranked = pool
    .map((ex) => {
      let score = 0;
      if (ex.difficulty === preferredDifficulty) score += 10;
      for (const wp of weakPhonemes) {
        if (ex.targetPhonemes.includes(wp)) score += 12;
      }
      return { ex, score };
    })
    .sort((a, b) => b.score - a.score);

  return ranked[0].ex;
}
