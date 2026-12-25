import { describe, expect, test } from 'vitest';
import {
  createInitialLearnerProfile,
  getWeakestPhonemes,
  selectAutoDifficulty,
  selectNextAdaptiveExercise,
  updateLearnerProfileWithResult,
  updateMinimalPairOutcome,
} from '@/lib/pronunciation/adaptive-engine';
import { getVerifiedExercisesForLanguage } from '@/lib/pronunciation/exercise-bank';
import { validateExerciseCandidate } from '@/lib/pronunciation/material-generator';
import { getMinimalPairsForLanguage } from '@/lib/pronunciation/minimal-pairs';
import { PracticeSessionFsm } from '@/lib/pronunciation/state-machine';
import type { LivePronunciationResult } from '@/lib/pronunciation/types';

function makeResult(overrides: Partial<LivePronunciationResult>): LivePronunciationResult {
  return {
    id: 'r-1',
    exerciseId: 'spk-de-01',
    language: 'de',
    targetText: 'Tür',
    method: 'ctc_phoneme_local',
    isPhonemeLevel: true,
    sentenceScore: 0.55,
    confidence: 0.85,
    status: 'scored',
    audioQuality: {
      flag: 'good',
      rmsDb: -18,
      noiseFloorDb: -54,
      snrDb: 36,
      clippingRatio: 0,
      durationSec: 1.5,
      speechRatio: 0.7,
      sampleRate: 16000,
      usableForScoring: true,
    },
    words: [],
    phonemes: [
      { target: 'yː', observed: 'iː', status: 'substitution', gopScore: 0.2, confidence: 0.86, startSec: 0.1, endSec: 0.4 },
      { target: 't', observed: 't', status: 'correct', gopScore: 0.92, confidence: 0.9, startSec: 0, endSec: 0.1 },
    ],
    weakPhonemes: ['yː'],
    insertions: [],
    omissions: [],
    fluency: { speechRatePhonemesPerSec: 8, wordsPerMinute: 95, pauseCount: 0, longestPauseSec: 0, totalDurationSec: 1.5, voicedDurationSec: 1.1 },
    inferenceMs: 180,
    createdAt: new Date().toISOString(),
    summaryKey: 'needs_practice',
    ...overrides,
  };
}

describe('Live Pronunciation — FSM, Adaptive Engine & Minimal Pairs', () => {
  test('FSM enforces valid continuous loop transitions and rejects illegal jumps', () => {
    const fsm = new PracticeSessionFsm();
    expect(fsm.getState()).toBe('IDLE');
    expect(() => fsm.transition('ANALYZING')).toThrow();

    fsm.transition('INITIALIZING');
    fsm.transition('CALIBRATING');
    fsm.transition('PREPARING');
    fsm.transition('LISTENING');
    fsm.transition('PAUSED');
    expect(fsm.resume()).toBe('LISTENING');
    fsm.transition('ANALYZING');
    fsm.transition('FEEDBACK');
    fsm.transition('NEXT_EXERCISE');
    fsm.transition('PREPARING');
    fsm.stop();
    expect(fsm.getState()).toBe('STOPPED');
  });

  test('uncertain attempts do NOT penalize learner mastery or ability estimate', () => {
    const initial = createInitialLearnerProfile('de');
    const afterUncertain = updateLearnerProfileWithResult(
      initial,
      makeResult({ status: 'uncertain', sentenceScore: null })
    );
    expect(afterUncertain.abilityEstimate).toBe(initial.abilityEstimate);
    expect(afterUncertain.totalExercises).toBe(0);
    expect(afterUncertain.totalUncertain).toBe(1);
  });

  test('adaptive engine identifies weak phonemes, auto-scales difficulty, and targets practice', () => {
    let profile = createInitialLearnerProfile('de');
    expect(selectAutoDifficulty(profile)).toBe('easy');

    profile = updateLearnerProfileWithResult(profile, makeResult({ sentenceScore: 0.5 }));
    const weak = getWeakestPhonemes(profile);
    expect(weak.some((w) => w.phoneme === 'yː')).toBe(true);

    const pool = getVerifiedExercisesForLanguage('de');
    const next = selectNextAdaptiveExercise(profile, pool, ['spk-de-01']);
    expect(next).not.toBeNull();
    expect(next!.targetPhonemes).toContain('yː');

    profile = updateMinimalPairOutcome(profile, true);
    profile = updateMinimalPairOutcome(profile, false);
    expect(profile.minimalPairAttempts).toBe(2);
    expect(profile.minimalPairAccuracy).toBe(0.5);
  });

  test('exercise validator guarantees target phoneme presence and blocks unsafe text', () => {
    const valid = validateExerciseCandidate(
      {
        text: 'Please keep the sheep near the green tree.',
        difficulty: 'easy',
        topic: 'Test',
        translationId: 'Tolong jaga domba di dekat pohon hijau.',
        translationEn: 'Please keep the sheep near the green tree.',
        translationDe: 'Bitte halte das Schaf beim grünen Baum.',
        targetPhonemes: ['iː'],
      },
      'en',
      'iː'
    );
    expect(valid.valid).toBe(true);

    const missing = validateExerciseCandidate(
      {
        text: 'A calm cat sat on a mat.',
        difficulty: 'easy',
        topic: 'Test',
        translationId: 'Kucing tenang duduk.',
        translationEn: 'A calm cat sat on a mat.',
        translationDe: 'Eine ruhige Katze sitzt.',
        targetPhonemes: ['iː'],
      },
      'en',
      'iː'
    );
    expect(missing.valid).toBe(false);
    if (!missing.valid) expect(missing.reason).toBe('missing_target_phoneme');
  });

  test('verified minimal pairs exist for all three languages', () => {
    expect(getMinimalPairsForLanguage('en').length).toBeGreaterThanOrEqual(3);
    expect(getMinimalPairsForLanguage('de').length).toBeGreaterThanOrEqual(3);
    expect(getMinimalPairsForLanguage('id').length).toBeGreaterThanOrEqual(3);
  });
});
