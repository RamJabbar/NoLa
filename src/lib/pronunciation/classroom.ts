/**
 * Privacy-first Classroom Pronunciation Diagnostic Aggregator & Validator.
 * Strictly strips/rejects any raw audio, video, or biometric fields via Zod.
 */

import { z } from 'zod';
import type { LanguageCode } from '@/types';
import type {
  ClassroomDiagnosticsSnapshot,
  ClassroomPronunciationEvent,
  PhonemeDiagnosticBucket,
} from './types';

export const classroomPronunciationEventSchema = z
  .object({
    sessionId: z.string().trim().min(1).max(80),
    exerciseId: z.string().trim().min(1).max(100),
    language: z.enum(['id', 'en', 'de']),
    targetPhoneme: z.string().trim().min(1).max(12),
    contrastId: z.string().trim().max(80).nullable().optional(),
    status: z.enum(['correct', 'error', 'uncertain']),
    score: z.number().min(0).max(1).nullable(),
    confidence: z.number().min(0).max(1),
    audioQuality: z.enum(['good', 'too_quiet', 'noisy', 'clipped', 'too_short', 'empty']),
    phase: z.enum(['pre', 'post']).default('pre'),
    clientTimestamp: z.string().trim().min(4).max(40),
  })
  .strict()
  .transform((ev) => {
    // Server-side integrity guard: never let unusable audio or uncertain status carry a claimed score/correct label
    if (ev.audioQuality !== 'good' || ev.status === 'uncertain') {
      return { ...ev, status: 'uncertain' as const, score: null };
    }
    if (ev.status === 'correct' && ev.score !== null && ev.score < 0.5) {
      return { ...ev, status: 'error' as const };
    }
    return ev;
  });

export interface StoredDiagnosticEntry extends ClassroomPronunciationEvent {
  /** Anonymous per-session student bucket ID (hashed/opaque; no audio/biometrics). */
  participantKey: string;
}

/**
 * Aggregates classroom pronunciation events into an educator-ready diagnostic snapshot
 * with pre- vs post-remediation transfer improvement metrics.
 */
export function aggregateClassroomDiagnostics(
  sessionId: string,
  language: LanguageCode,
  entries: StoredDiagnosticEntry[]
): ClassroomDiagnosticsSnapshot {
  const participants = new Map<string, number[]>();
  const phonemeMap = new Map<
    string,
    {
      total: number;
      errors: number;
      correct: number;
      uncertain: number;
      confSum: number;
      preTotal: number;
      preErrors: number;
      postTotal: number;
      postErrors: number;
    }
  >();

  let uncertainEvents = 0;

  for (const e of entries) {
    if (e.language !== language) continue;

    if (!participants.has(e.participantKey)) {
      participants.set(e.participantKey, []);
    }
    if (e.score !== null && e.status !== 'uncertain') {
      participants.get(e.participantKey)!.push(e.score);
    }

    if (e.status === 'uncertain') uncertainEvents += 1;

    const bucket = phonemeMap.get(e.targetPhoneme) ?? {
      total: 0,
      errors: 0,
      correct: 0,
      uncertain: 0,
      confSum: 0,
      preTotal: 0,
      preErrors: 0,
      postTotal: 0,
      postErrors: 0,
    };

    bucket.total += 1;
    bucket.confSum += e.confidence;
    if (e.status === 'correct') bucket.correct += 1;
    else if (e.status === 'error') bucket.errors += 1;
    else bucket.uncertain += 1;

    if (e.status !== 'uncertain') {
      if (e.phase === 'pre') {
        bucket.preTotal += 1;
        if (e.status === 'error') bucket.preErrors += 1;
      } else {
        bucket.postTotal += 1;
        if (e.status === 'error') bucket.postErrors += 1;
      }
    }

    phonemeMap.set(e.targetPhoneme, bucket);
  }

  const abilityDistribution = { developing: 0, steady: 0, proficient: 0 };
  for (const scores of participants.values()) {
    if (scores.length === 0) continue;
    const mean = scores.reduce((s, v) => s + v, 0) / scores.length;
    if (mean < 0.5) abilityDistribution.developing += 1;
    else if (mean < 0.8) abilityDistribution.steady += 1;
    else abilityDistribution.proficient += 1;
  }

  const phonemes: PhonemeDiagnosticBucket[] = Array.from(phonemeMap.entries())
    .map(([phoneme, b]) => {
      const scoredCount = b.correct + b.errors;
      const errorRate = scoredCount > 0 ? Number((b.errors / scoredCount).toFixed(3)) : 0;
      const preErrorRate =
        b.preTotal > 0 ? Number((b.preErrors / b.preTotal).toFixed(3)) : null;
      const postErrorRate =
        b.postTotal > 0 ? Number((b.postErrors / b.postTotal).toFixed(3)) : null;
      const deltaImprovement =
        preErrorRate !== null && postErrorRate !== null
          ? Number((preErrorRate - postErrorRate).toFixed(3))
          : null;
      const needsRemediation = scoredCount >= 3 && errorRate >= 0.35;
      return {
        phoneme,
        total: b.total,
        errors: b.errors,
        correct: b.correct,
        uncertain: b.uncertain,
        errorRate,
        avgConfidence: Number((b.confSum / Math.max(1, b.total)).toFixed(3)),
        preErrorRate,
        postErrorRate,
        deltaImprovement,
        needsRemediation,
      };
    })
    .sort((a, b) => {
      if (b.errorRate !== a.errorRate) return b.errorRate - a.errorRate;
      return b.errors - a.errors;
    });

  const topWeakPhonemes = phonemes
    .filter((p) => p.needsRemediation)
    .slice(0, 4)
    .map((p) => p.phoneme);

  return {
    sessionId,
    language,
    joinedParticipants: participants.size,
    completedEvents: entries.filter((e) => e.language === language).length,
    uncertainEvents,
    abilityDistribution,
    phonemes,
    topWeakPhonemes,
    updatedAt: new Date().toISOString(),
  };
}
