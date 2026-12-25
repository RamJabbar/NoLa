/**
 * Explainable Adaptive Learning Engine (local-first, privacy-first).
 * Separates responsibilities cleanly:
 * - Acoustic engine provides evidence (scores, confidence, phoneme outcomes).
 * - This engine updates the learner profile using transparent EMA knowledge tracing.
 * - Exercise selection prioritizes weak / overdue phonemes and auto-adjusts difficulty.
 * - LLM is NEVER allowed to invent pronunciation scores.
 */

import type { Difficulty, LanguageCode } from '@/types';
import type {
  LearnerProfile,
  LivePronunciationResult,
  PhonemeMasteryEntry,
  PracticeExercise,
} from './types';

const STORAGE_KEY_PREFIX = 'nola_pronunciation_profile_v1:';

export function createInitialLearnerProfile(language: LanguageCode): LearnerProfile {
  return {
    language,
    abilityEstimate: 0.48,
    calibrated: false,
    speakerProfile: {
      f0MedianHz: null,
      f1MeanHz: null,
      f1StdHz: null,
      f2MeanHz: null,
      f2StdHz: null,
      sampleCount: 0,
    },
    totalExercises: 0,
    totalUncertain: 0,
    avgFluencyWpm: 0,
    minimalPairAccuracy: 0,
    minimalPairAttempts: 0,
    phonemes: {},
    recentExerciseIds: [],
    updatedAt: new Date().toISOString(),
  };
}

export function loadLearnerProfile(language: LanguageCode): LearnerProfile {
  if (typeof window === 'undefined') return createInitialLearnerProfile(language);
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${language}`);
    if (!raw) return createInitialLearnerProfile(language);
    const parsed = JSON.parse(raw) as Partial<LearnerProfile>;
    if (!parsed || parsed.language !== language) return createInitialLearnerProfile(language);
    return {
      ...createInitialLearnerProfile(language),
      ...parsed,
      speakerProfile: {
        ...createInitialLearnerProfile(language).speakerProfile,
        ...(parsed.speakerProfile ?? {}),
      },
      phonemes: parsed.phonemes ?? {},
      recentExerciseIds: Array.isArray(parsed.recentExerciseIds) ? parsed.recentExerciseIds : [],
    };
  } catch {
    return createInitialLearnerProfile(language);
  }
}

export function saveLearnerProfile(profile: LearnerProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${STORAGE_KEY_PREFIX}${profile.language}`,
      JSON.stringify(profile)
    );
  } catch {
    // Ignore storage quota errors
  }
}

/** Updates speaker-relative vowel stats using Welford-style incremental mean & std. */
export function updateSpeakerVowelStats(
  profile: LearnerProfile,
  vowelSample: { f0Hz: number | null; f1Hz: number; f2Hz: number; confidence: number }
): LearnerProfile['speakerProfile'] {
  if (vowelSample.confidence < 0.5) return profile.speakerProfile;
  const sp = { ...profile.speakerProfile };
  const n = sp.sampleCount;
  const nextN = Math.min(40, n + 1);
  const alpha = n < 5 ? 1 / (n + 1) : 0.18;

  const prevF1Mean = sp.f1MeanHz ?? vowelSample.f1Hz;
  const prevF2Mean = sp.f2MeanHz ?? vowelSample.f2Hz;
  const nextF1Mean = prevF1Mean + alpha * (vowelSample.f1Hz - prevF1Mean);
  const nextF2Mean = prevF2Mean + alpha * (vowelSample.f2Hz - prevF2Mean);

  const prevF1Var = (sp.f1StdHz ?? 110) ** 2;
  const prevF2Var = (sp.f2StdHz ?? 260) ** 2;
  const nextF1Var = prevF1Var + alpha * ((vowelSample.f1Hz - nextF1Mean) ** 2 - prevF1Var);
  const nextF2Var = prevF2Var + alpha * ((vowelSample.f2Hz - nextF2Mean) ** 2 - prevF2Var);

  const nextF0 = vowelSample.f0Hz
    ? sp.f0MedianHz === null
      ? vowelSample.f0Hz
      : Number((sp.f0MedianHz * 0.75 + vowelSample.f0Hz * 0.25).toFixed(1))
    : sp.f0MedianHz;

  return {
    f0MedianHz: nextF0,
    f1MeanHz: Math.round(nextF1Mean),
    f1StdHz: Math.round(Math.max(45, Math.sqrt(Math.max(1, nextF1Var)))),
    f2MeanHz: Math.round(nextF2Mean),
    f2StdHz: Math.round(Math.max(90, Math.sqrt(Math.max(1, nextF2Var)))),
    sampleCount: nextN,
  };
}

/**
 * Applies a single local assessment result to the learner profile using transparent,
 * confidence-weighted EMA updates. Uncertain attempts NEVER penalize mastery!
 */
export function updateLearnerProfileWithResult(
  profile: LearnerProfile,
  result: LivePronunciationResult
): LearnerProfile {
  const nowIso = new Date().toISOString();
  const next: LearnerProfile = {
    ...profile,
    phonemes: { ...profile.phonemes },
    recentExerciseIds: [...profile.recentExerciseIds.filter((id) => id !== result.exerciseId), result.exerciseId].slice(-18),
    updatedAt: nowIso,
  };

  if (result.vowelSample) {
    next.speakerProfile = updateSpeakerVowelStats(next, result.vowelSample);
  }

  if (result.status !== 'scored' || result.sentenceScore === null) {
    next.totalUncertain += 1;
    for (const p of result.phonemes) {
      if (p.status === 'uncertain') {
        const cur = next.phonemes[p.target];
        if (cur) {
          next.phonemes[p.target] = { ...cur, uncertainCount: cur.uncertainCount + 1 };
        }
      }
    }
    return next;
  }

  next.totalExercises += 1;
  next.calibrated = next.totalExercises >= 1;

  // Confidence-weighted EMA update for overall ability
  const abilityAlpha = Math.min(0.32, Math.max(0.1, 0.28 * result.confidence));
  next.abilityEstimate = Number(
    Math.max(0, Math.min(1, next.abilityEstimate * (1 - abilityAlpha) + result.sentenceScore * abilityAlpha)).toFixed(3)
  );

  // Fluency EMA
  if (result.fluency.wordsPerMinute > 15 && result.fluency.wordsPerMinute < 260) {
    next.avgFluencyWpm =
      next.avgFluencyWpm === 0
        ? result.fluency.wordsPerMinute
        : Number((next.avgFluencyWpm * 0.7 + result.fluency.wordsPerMinute * 0.3).toFixed(1));
  }

  // Per-phoneme mastery update with spaced review scheduling
  const nowMs = Date.now();
  for (const ph of result.phonemes) {
    if (ph.status === 'uncertain' || ph.status === 'insertion') continue;
    const obsScore =
      ph.status === 'correct'
        ? Math.max(0.72, ph.gopScore ?? 0.85)
        : ph.status === 'substitution'
          ? Math.min(0.35, ph.gopScore ?? 0.2)
          : 0.05;

    const existing: PhonemeMasteryEntry = next.phonemes[ph.target] ?? {
      phoneme: ph.target,
      attempts: 0,
      mastery: 0.5,
      confidence: 0.4,
      errorCount: 0,
      uncertainCount: 0,
      lastPracticedAt: nowIso,
      nextReviewAt: nowIso,
    };

    const pAlpha = Math.min(0.38, Math.max(0.12, 0.35 * Math.max(0.4, ph.confidence)));
    const nextMastery = Number(
      Math.max(0, Math.min(1, existing.mastery * (1 - pAlpha) + obsScore * pAlpha)).toFixed(3)
    );
    const nextConf = Number(Math.min(1, existing.confidence * 0.75 + ph.confidence * 0.25).toFixed(3));
    const reviewDelayMs =
      nextMastery < 0.5
        ? 45_000          // review weak sound within ~45s
        : nextMastery < 0.75
          ? 5 * 60_000    // review medium sound in 5m
          : 30 * 60_000;  // strong sound in 30m

    next.phonemes[ph.target] = {
      ...existing,
      attempts: existing.attempts + 1,
      mastery: nextMastery,
      confidence: nextConf,
      errorCount: existing.errorCount + (ph.status === 'correct' ? 0 : 1),
      lastPracticedAt: nowIso,
      nextReviewAt: new Date(nowMs + reviewDelayMs).toISOString(),
    };
  }

  return next;
}

/** Updates minimal-pair accuracy metric separately for balanced learner modeling. */
export function updateMinimalPairOutcome(
  profile: LearnerProfile,
  correct: boolean
): LearnerProfile {
  const attempts = profile.minimalPairAttempts + 1;
  const prevHits = profile.minimalPairAccuracy * profile.minimalPairAttempts;
  return {
    ...profile,
    minimalPairAttempts: attempts,
    minimalPairAccuracy: Number(((prevHits + (correct ? 1 : 0)) / attempts).toFixed(3)),
    updatedAt: new Date().toISOString(),
  };
}

/** Automatically derives target difficulty from current learner ability estimate. */
export function selectAutoDifficulty(profile: LearnerProfile): Difficulty {
  if (!profile.calibrated) return 'easy';
  if (profile.abilityEstimate < 0.58) return 'easy';
  if (profile.abilityEstimate < 0.8) return 'medium';
  return 'hard';
}

/** Returns top weak phonemes sorted by lowest mastery + repeated error count. */
export function getWeakestPhonemes(profile: LearnerProfile, limit = 4): PhonemeMasteryEntry[] {
  return Object.values(profile.phonemes)
    .filter((p) => p.attempts >= 1 && p.mastery < 0.76)
    .sort((a, b) => {
      if (a.mastery !== b.mastery) return a.mastery - b.mastery;
      return b.errorCount - a.errorCount;
    })
    .slice(0, limit);
}

/**
 * Selects the next optimal exercise deterministically from a candidate pool:
 * 1. Avoids recently practiced exercises (anti-repetition).
 * 2. Prefers exercises targeting the learner's weakest / overdue phonemes.
 * 3. Matches automatically selected difficulty tier.
 */
export function selectNextAdaptiveExercise(
  profile: LearnerProfile,
  pool: PracticeExercise[],
  excludeIds: string[] = []
): PracticeExercise | null {
  if (pool.length === 0) return null;

  const targetDifficulty = selectAutoDifficulty(profile);
  const weakSet = new Set(getWeakestPhonemes(profile, 5).map((p) => p.phoneme));
  const recentSet = new Set([...profile.recentExerciseIds.slice(-6), ...excludeIds]);
  const nowMs = Date.now();

  let best: PracticeExercise = pool[0];
  let bestScore = -Infinity;

  for (const ex of pool) {
    let score = 0;

    // Anti-repetition penalty
    if (excludeIds.includes(ex.id)) score -= 50;
    else if (recentSet.has(ex.id)) score -= 18;

    // Difficulty alignment
    if (ex.difficulty === targetDifficulty) score += 12;
    else if (
      (targetDifficulty === 'easy' && ex.difficulty === 'medium') ||
      (targetDifficulty === 'medium' && ex.difficulty === 'hard') ||
      (targetDifficulty === 'hard' && ex.difficulty === 'medium')
    ) {
      score += 4;
    }

    // Weak phoneme targeting & spaced repetition boost
    for (const tp of ex.targetPhonemes) {
      if (weakSet.has(tp)) score += 15;
      const entry = profile.phonemes[tp];
      if (entry && new Date(entry.nextReviewAt).getTime() <= nowMs && entry.mastery < 0.8) {
        score += 8;
      }
    }

    // Slightly favor diagnostic/easy sentences on first turn
    if (!profile.calibrated && ex.difficulty === 'easy') score += 6;

    // Deterministic tie-break using ID hash rotation based on totalExercises
    const tie = ((ex.id.charCodeAt(ex.id.length - 1) + profile.totalExercises) % 7) * 0.1;
    score += tie;

    if (score > bestScore) {
      bestScore = score;
      best = ex;
    }
  }

  return best;
}
