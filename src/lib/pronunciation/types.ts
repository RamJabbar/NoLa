/**
 * NoLa Live Pronunciation — Shared Contracts
 * Privacy invariant: NO raw audio, video frames, or raw facial landmarks
 * may ever be included in server/classroom transport payloads.
 */

import type { Difficulty, LanguageCode } from '@/types';
export type { Difficulty, LanguageCode };

export type AssessmentMethod =
  | 'ctc_phoneme_local'
  | 'ctc_phoneme_prana_e2ee'
  | 'dsp_vowel_local'
  | 'stt_baseline_fallback';

export type PhonemeStatus =
  | 'correct'
  | 'substitution'
  | 'omission'
  | 'insertion'
  | 'uncertain';

export type AudioQualityFlag =
  | 'good'
  | 'too_quiet'
  | 'noisy'
  | 'clipped'
  | 'too_short'
  | 'empty';

export interface AudioQualityReport {
  flag: AudioQualityFlag;
  rmsDb: number;
  noiseFloorDb: number;
  snrDb: number;
  clippingRatio: number;
  durationSec: number;
  speechRatio: number;
  sampleRate: number;
  usableForScoring: boolean;
}

export interface PhonemeAssessment {
  target: string;
  observed: string | null;
  status: PhonemeStatus;
  /** Calibrated posterior / GOP-like confidence in [0, 1]. Null when uncertain/no acoustic model. */
  gopScore: number | null;
  /** Frame-level confidence in [0, 1]. */
  confidence: number;
  startSec: number;
  endSec: number;
  /** Human-friendly hint when mispronounced. */
  hint?: string;
}

export interface WordPhonemeAssessment {
  word: string;
  targetPhonemes: string[];
  phonemes: PhonemeAssessment[];
  score: number | null;
  status: 'correct' | 'needs_practice' | 'omitted' | 'uncertain';
}

export interface FluencyMetrics {
  speechRatePhonemesPerSec: number;
  wordsPerMinute: number;
  pauseCount: number;
  longestPauseSec: number;
  totalDurationSec: number;
  voicedDurationSec: number;
}

export interface LivePronunciationResult {
  id: string;
  exerciseId: string;
  language: LanguageCode;
  targetText: string;
  method: AssessmentMethod;
  /** True only when real acoustic phoneme model produced posteriors. */
  isPhonemeLevel: boolean;
  /** Null when abstained/uncertain or audio unusable. */
  sentenceScore: number | null;
  confidence: number;
  status: 'scored' | 'uncertain' | 'retry';
  audioQuality: AudioQualityReport;
  words: WordPhonemeAssessment[];
  phonemes: PhonemeAssessment[];
  weakPhonemes: string[];
  insertions: string[];
  omissions: string[];
  fluency: FluencyMetrics;
  /** Measured speaker-relative vowel snapshot if voiced vowels were detected. */
  vowelSample?: {
    f0Hz: number | null;
    f1Hz: number;
    f2Hz: number;
    confidence: number;
  };
  /** Estimated latency of local inference in milliseconds. */
  inferenceMs: number;
  /** Optional model identifier actually executed. */
  modelId?: string;
  backend?: 'webgpu' | 'wasm' | 'js_fallback' | 'prana_e2ee_cpu_int8';
  createdAt: string;
  /** Optional plain-language explanation shown to student. */
  summaryKey:
    | 'excellent'
    | 'good'
    | 'needs_practice'
    | 'uncertain_noise'
    | 'uncertain_low_conf'
    | 'model_not_loaded'
    | 'prana_unavailable'
    | 'retry_quiet'
    | 'retry_clipped'
    | 'retry_short'
    | 'stt_baseline_note';
}

/** Explicit FSM states for Continuous Adaptive Speaking Practice. */
export type PracticeSessionState =
  | 'IDLE'
  | 'INITIALIZING'
  | 'CALIBRATING'
  | 'PREPARING'
  | 'LISTENING'
  | 'ANALYZING'
  | 'FEEDBACK'
  | 'NEXT_EXERCISE'
  | 'PAUSED'
  | 'STOPPED'
  | 'ERROR'
  | 'RECOVERING';

export interface PracticeExercise {
  id: string;
  language: LanguageCode;
  text: string;
  difficulty: Difficulty;
  topic: string;
  translationId: string;
  translationEn: string;
  translationDe: string;
  targetPhonemes: string[];
  /** Group ID for transfer testing (different sentence, same target phoneme). */
  transferGroup?: string;
  /** Optional contrast ID if this exercise belongs to a minimal pair. */
  contrastId?: string;
  /** Optional built-in Supertonic 3 INT8 MP3 ID (e.g. `spk-de-01`). */
  audioSentenceId?: string;
  source: 'builtin_verified' | 'teacher_material' | 'ai_generated' | 'remediation';
  /** True when used as a post-remediation transfer check. */
  isTransferTest?: boolean;
}

export interface PhonemeMasteryEntry {
  phoneme: string;
  attempts: number;
  /** EMA mastery estimate in [0, 1]. */
  mastery: number;
  /** Weighted confidence across observed attempts. */
  confidence: number;
  errorCount: number;
  uncertainCount: number;
  lastPracticedAt: string;
  /** Next recommended review timestamp (ISO string). */
  nextReviewAt: string;
}

export interface LearnerProfile {
  language: LanguageCode;
  /** Estimated learner ability score in [0, 1]. */
  abilityEstimate: number;
  /** Diagnostic calibration completed for this language? */
  calibrated: boolean;
  /** Estimated speaker-relative vowel centroid for normalization. */
  speakerProfile: {
    f0MedianHz: number | null;
    f1MeanHz: number | null;
    f1StdHz: number | null;
    f2MeanHz: number | null;
    f2StdHz: number | null;
    sampleCount: number;
  };
  totalExercises: number;
  totalUncertain: number;
  avgFluencyWpm: number;
  minimalPairAccuracy: number;
  minimalPairAttempts: number;
  phonemes: Record<string, PhonemeMasteryEntry>;
  recentExerciseIds: string[];
  updatedAt: string;
}

export interface MinimalPairWord {
  word: string;
  ipa: string;
  targetVowelOrConsonant: string;
  meaningId: string;
  meaningEn: string;
  meaningDe: string;
  /** Semantic icon key rendered as reactive visual object. */
  visualKey: string;
  example: string;
}

export interface MinimalPair {
  id: string;
  language: LanguageCode;
  difficulty: Difficulty;
  contrastLabel: string;
  contrastPhonemes: [string, string];
  tipId: string;
  tipEn: string;
  tipDe: string;
  pair: [MinimalPairWord, MinimalPairWord];
}

export interface LipMetrics {
  mouthOpenness: number; // [0, 1]
  lipRounding: number;   // [0, 1]
  lipSpreading: number;  // [0, 1]
  mouthAspectRatio: number;
  motionEnergy: number;
  timestampMs: number;
}

/**
 * STRICT PRIVACY-FIRST classroom diagnostic event.
 * No audio buffers, no video frames, no raw facial landmarks, no transcripts.
 */
export interface ClassroomPronunciationEvent {
  sessionId: string;
  exerciseId: string;
  language: LanguageCode;
  targetPhoneme: string;
  contrastId?: string | null;
  status: 'correct' | 'error' | 'uncertain';
  /** Normalized score in [0, 1], null when uncertain. */
  score: number | null;
  confidence: number;
  audioQuality: AudioQualityFlag;
  phase: 'pre' | 'post';
  clientTimestamp: string;
}

export interface PhonemeDiagnosticBucket {
  phoneme: string;
  total: number;
  errors: number;
  correct: number;
  uncertain: number;
  errorRate: number;
  avgConfidence: number;
  preErrorRate: number | null;
  postErrorRate: number | null;
  deltaImprovement: number | null;
  needsRemediation: boolean;
}

export interface ClassroomDiagnosticsSnapshot {
  sessionId: string;
  language: LanguageCode;
  joinedParticipants: number;
  completedEvents: number;
  uncertainEvents: number;
  abilityDistribution: {
    developing: number; // < 0.5
    steady: number;     // 0.5 - 0.79
    proficient: number; // >= 0.8
  };
  phonemes: PhonemeDiagnosticBucket[];
  topWeakPhonemes: string[];
  updatedAt: string;
}

/** Human-in-the-loop ADK remediation cycle status. */
export type RemediationStage =
  | 'OBSERVE'
  | 'DIAGNOSE'
  | 'PLAN'
  | 'APPROVAL'
  | 'EXECUTE'
  | 'VERIFY'
  | 'REPLAN';

export interface RemediationProposal {
  id: string;
  sessionId: string;
  language: LanguageCode;
  stage: RemediationStage;
  targetPhonemes: string[];
  diagnosisSummary: string;
  evidenceLevel: 'sufficient' | 'insufficient';
  supportingSampleCount: number;
  rationale: string;
  /** New transfer sentences targeting the same phoneme (never just repeating memorized text). */
  transferExercises: PracticeExercise[];
  /** Articulation tip to add to teacher whiteboard upon approval. */
  whiteboardTitle: string;
  whiteboardBody: string;
  contrastPairId?: string;
  source: 'adk' | 'local_rule';
  model?: string;
  approvedAt?: string;
  rejectedAt?: string;
  createdAt: string;
}
