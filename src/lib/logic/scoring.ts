import type {
  Difficulty,
  PointWeights,
  QuizQuestion,
  SpeakingEvaluation,
} from '@/types';
import { compareSpokenSentence } from '@/lib/logic/speaking';

export const DEFAULT_POINT_WEIGHTS: PointWeights = {
  easy: 100,
  medium: 200,
  hard: 300,
};

export type ChallengeAnswerValue =
  | string
  | {
      spokenText?: string;
      accuracy?: number;
    };

export interface QuestionGradeDetail {
  questionId: string;
  type: QuizQuestion['type'];
  isCorrect: boolean;
  expected: string;
  received: string;
  accuracy: number;
  speakingEvaluation?: SpeakingEvaluation;
}

export interface ChallengeGradeResult {
  correctCount: number;
  totalCount: number;
  accuracy: number;
  details: QuestionGradeDetail[];
}

export interface CalculateChallengePointsInput {
  difficulty: Difficulty;
  accuracy: number;
  attemptNumber: number;
  maxAttempts: number;
  pointWeights?: Partial<PointWeights>;
}

export interface CalculateChallengePointsResult {
  allowed: boolean;
  points: number;
  multiplier: number;
  basePoints: number;
}

export interface StudentLevelProgress {
  level: number;
  currentLevelMin: number;
  nextLevelMin: number;
  progressPercent: number;
}

const LEADING_ARTICLE_REGEX = /^(der|die|das|ein|eine|the|a|an)\s+/i;
const PURE_ARTICLE_SET = new Set(['der', 'die', 'das', 'ein', 'eine', 'the', 'a', 'an']);
const SPEAKING_PASS_THRESHOLD = 0.75;

/**
 * Normalizes a student answer string for deterministic comparison:
 * - Unicode NFC
 * - lowercase (strictly preserves German ä, ö, ü, ß)
 * - trims outer whitespace and surrounding quotes
 * - strips trailing punctuation
 * - collapses repeated whitespace
 */
export function normalizeAnswer(s: string): string {
  if (!s) return '';
  return s
    .normalize('NFC')
    .toLowerCase()
    .trim()
    .replace(/^["'„“”«»]+|["'„“”«»]+$/g, '')
    .replace(/[.,!?;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strips a leading definite/indefinite article when the phrase contains both article and noun.
 */
function stripLeadingArticle(normalized: string): string {
  if (PURE_ARTICLE_SET.has(normalized)) return normalized;
  return normalized.replace(LEADING_ARTICLE_REGEX, '').trim();
}

/**
 * Checks whether a fill-in-the-blank answer matches the expected answer.
 * Allows exact normalized match, German ß <-> ss orthographic equivalence,
 * and omitting a leading article (e.g. "Apfel" matches "der Apfel"),
 * while rejecting an explicitly WRONG article (e.g. "die Apfel" does NOT match "der Apfel").
 */
function isFillBlankMatch(
  question: QuizQuestion,
  receivedRaw: string
): boolean {
  const expectedNorm = normalizeAnswer(question.correctAnswer);
  const receivedNorm = normalizeAnswer(receivedRaw);

  if (!expectedNorm || !receivedNorm) return false;
  if (receivedNorm === expectedNorm) return true;

  // German ß <-> ss tolerance (preserving umlauts ä/ö/ü strictly)
  if (question.language === 'de') {
    const expSs = expectedNorm.replace(/ß/g, 'ss');
    const recSs = receivedNorm.replace(/ß/g, 'ss');
    if (recSs === expSs) return true;
  }

  // Allow matching when student omits the leading article on an "article + noun" answer
  // (e.g. expected "der apfel", received "apfel"), but NEVER when expected is purely an article
  // ("der") or when student typed a conflicting leading article ("die apfel").
  if (!PURE_ARTICLE_SET.has(expectedNorm)) {
    const expectedWithoutArticle = stripLeadingArticle(expectedNorm);
    const receivedHasArticle = LEADING_ARTICLE_REGEX.test(receivedNorm);

    if (
      !receivedHasArticle &&
      expectedWithoutArticle !== expectedNorm &&
      receivedNorm === expectedWithoutArticle
    ) {
      return true;
    }

    if (
      question.language === 'de' &&
      !receivedHasArticle &&
      expectedWithoutArticle !== expectedNorm &&
      receivedNorm.replace(/ß/g, 'ss') === expectedWithoutArticle.replace(/ß/g, 'ss')
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Grades a full challenge or quiz submission across MCQ, fill-in-the-blank, and speaking questions.
 */
export function gradeChallengeSubmission(
  questions: QuizQuestion[],
  answers: Record<string, ChallengeAnswerValue>
): ChallengeGradeResult {
  const details: QuestionGradeDetail[] = [];
  let correctCount = 0;

  for (const question of questions) {
    const rawAnswer = answers[question.id];

    if (question.type === 'speaking') {
      const targetSentence = question.targetSentence || question.correctAnswer;
      const lang = question.language || 'id';

      let spokenText = '';
      let accuracy = 0;
      let speakingEvaluation: SpeakingEvaluation | undefined;

      if (typeof rawAnswer === 'string') {
        spokenText = rawAnswer;
        speakingEvaluation = compareSpokenSentence(targetSentence, spokenText, lang);
        accuracy = speakingEvaluation.accuracy;
      } else if (rawAnswer && typeof rawAnswer === 'object') {
        spokenText = rawAnswer.spokenText ?? '';
        if (spokenText.trim().length > 0) {
          speakingEvaluation = compareSpokenSentence(targetSentence, spokenText, lang);
          accuracy =
            typeof rawAnswer.accuracy === 'number' && Number.isFinite(rawAnswer.accuracy)
              ? Math.max(0, Math.min(1, rawAnswer.accuracy))
              : speakingEvaluation.accuracy;
        } else if (
          typeof rawAnswer.accuracy === 'number' &&
          Number.isFinite(rawAnswer.accuracy)
        ) {
          accuracy = Math.max(0, Math.min(1, rawAnswer.accuracy));
        }
      }

      const isCorrect = accuracy >= SPEAKING_PASS_THRESHOLD;
      if (isCorrect) correctCount += 1;

      details.push({
        questionId: question.id,
        type: 'speaking',
        isCorrect,
        expected: targetSentence,
        received: spokenText,
        accuracy,
        speakingEvaluation,
      });
      continue;
    }

    const receivedText =
      typeof rawAnswer === 'string'
        ? rawAnswer
        : rawAnswer && typeof rawAnswer === 'object'
          ? (rawAnswer.spokenText ?? '')
          : '';

    let isCorrect = false;
    if (question.type === 'mcq') {
      isCorrect =
        normalizeAnswer(receivedText) !== '' &&
        normalizeAnswer(receivedText) === normalizeAnswer(question.correctAnswer);
    } else {
      isCorrect = isFillBlankMatch(question, receivedText);
    }

    if (isCorrect) correctCount += 1;

    details.push({
      questionId: question.id,
      type: question.type,
      isCorrect,
      expected: question.correctAnswer,
      received: receivedText,
      accuracy: isCorrect ? 1 : 0,
    });
  }

  const totalCount = questions.length;
  const accuracy =
    totalCount > 0 ? Number((correctCount / totalCount).toFixed(4)) : 0;

  return {
    correctCount,
    totalCount,
    accuracy,
    details,
  };
}

/**
 * Returns the retry multiplier for challenge scoring:
 * - Attempt 1 => 1.0
 * - Attempt 2 => 0.75
 * - Attempt 3 => 0.5
 * - Attempt >= 4 => 0.25
 */
export function getRetryMultiplier(attemptNumber: number): number {
  const attempt = Math.floor(attemptNumber);
  if (attempt <= 1) return 1.0;
  if (attempt === 2) return 0.75;
  if (attempt === 3) return 0.5;
  return 0.25;
}

/**
 * Calculates points awarded for a challenge attempt, enforcing maxAttempts,
 * difficulty point weights, accuracy scaling, and retry multiplier decay.
 */
export function calculateChallengePoints({
  difficulty,
  accuracy,
  attemptNumber,
  maxAttempts,
  pointWeights,
}: CalculateChallengePointsInput): CalculateChallengePointsResult {
  const weights: PointWeights = {
    easy: pointWeights?.easy ?? DEFAULT_POINT_WEIGHTS.easy,
    medium: pointWeights?.medium ?? DEFAULT_POINT_WEIGHTS.medium,
    hard: pointWeights?.hard ?? DEFAULT_POINT_WEIGHTS.hard,
  };

  const basePoints = Math.max(0, weights[difficulty] ?? DEFAULT_POINT_WEIGHTS.medium);
  const safeMaxAttempts = Math.floor(maxAttempts);
  const safeAttempt = Math.floor(attemptNumber);

  if (safeMaxAttempts <= 0 || safeAttempt < 1 || safeAttempt > safeMaxAttempts) {
    return {
      allowed: false,
      points: 0,
      multiplier: 0,
      basePoints,
    };
  }

  const safeAccuracy = Number.isFinite(accuracy)
    ? Math.max(0, Math.min(1, accuracy))
    : 0;
  const multiplier = getRetryMultiplier(safeAttempt);
  const points = Math.round(basePoints * safeAccuracy * multiplier);

  return {
    allowed: true,
    points,
    multiplier,
    basePoints,
  };
}

const LEVEL_THRESHOLDS = [0, 200, 500, 900, 1400, 2000] as const;
const POST_L6_STEP = 700;

/**
 * Calculates a student's level and progress bar percentage from cumulative points.
 * Progressive thresholds:
 * L1=0, L2=200, L3=500, L4=900, L5=1400, L6=2000, +700 for every level thereafter.
 */
export function calculateStudentLevel(
  totalPoints: number
): StudentLevelProgress {
  const pts = Number.isFinite(totalPoints) ? Math.max(0, Math.floor(totalPoints)) : 0;

  if (pts < LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1]) {
    let idx = 0;
    for (let i = 0; i < LEVEL_THRESHOLDS.length - 1; i++) {
      if (pts >= LEVEL_THRESHOLDS[i]) {
        idx = i;
      }
    }
    const currentLevelMin = LEVEL_THRESHOLDS[idx];
    const nextLevelMin = LEVEL_THRESHOLDS[idx + 1];
    const span = nextLevelMin - currentLevelMin;
    const progressPercent = Math.min(
      99,
      Math.max(0, Math.floor(((pts - currentLevelMin) / span) * 100))
    );

    return {
      level: idx + 1,
      currentLevelMin,
      nextLevelMin,
      progressPercent,
    };
  }

  const l6Min = LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1];
  const extraLevels = Math.floor((pts - l6Min) / POST_L6_STEP);
  const level = LEVEL_THRESHOLDS.length + extraLevels;
  const currentLevelMin = l6Min + extraLevels * POST_L6_STEP;
  const nextLevelMin = currentLevelMin + POST_L6_STEP;
  const progressPercent = Math.min(
    99,
    Math.max(0, Math.floor(((pts - currentLevelMin) / POST_L6_STEP) * 100))
  );

  return {
    level,
    currentLevelMin,
    nextLevelMin,
    progressPercent,
  };
}
