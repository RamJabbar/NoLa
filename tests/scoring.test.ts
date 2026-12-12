import { describe, expect, it } from 'vitest';
import type { QuizQuestion } from '@/types';
import {
  DEFAULT_POINT_WEIGHTS,
  calculateChallengePoints,
  calculateStudentLevel,
  getRetryMultiplier,
  gradeChallengeSubmission,
  normalizeAnswer,
} from '@/lib/logic/scoring';
import { computeLevelFromPoints } from '@/app/api/_lib/helpers';

describe('scoring logic', () => {
  describe('normalizeAnswer', () => {
    it('normalizes case, trims whitespace, strips trailing punctuation, and preserves German umlauts & ß', () => {
      expect(normalizeAnswer('  Der   Käse!  ')).toBe('der käse');
      expect(normalizeAnswer('  Die Straße. ')).toBe('die straße');
      expect(normalizeAnswer(' "Das Wörterbuch?" ')).toBe('das wörterbuch');
      expect(normalizeAnswer('   Evaporasi,  ')).toBe('evaporasi');
    });
  });

  describe('getRetryMultiplier', () => {
    it('decays across attempts: 1.0 -> 0.75 -> 0.5 -> 0.25', () => {
      expect(getRetryMultiplier(1)).toBe(1.0);
      expect(getRetryMultiplier(2)).toBe(0.75);
      expect(getRetryMultiplier(3)).toBe(0.5);
      expect(getRetryMultiplier(4)).toBe(0.25);
      expect(getRetryMultiplier(7)).toBe(0.25);
    });
  });

  describe('calculateChallengePoints', () => {
    it('uses default difficulty weights (easy=100, medium=200, hard=300)', () => {
      expect(DEFAULT_POINT_WEIGHTS).toEqual({
        easy: 100,
        medium: 200,
        hard: 300,
      });

      expect(
        calculateChallengePoints({
          difficulty: 'easy',
          accuracy: 1,
          attemptNumber: 1,
          maxAttempts: 3,
        })
      ).toEqual({ allowed: true, points: 100, multiplier: 1, basePoints: 100 });

      expect(
        calculateChallengePoints({
          difficulty: 'medium',
          accuracy: 0.8,
          attemptNumber: 1,
          maxAttempts: 3,
        })
      ).toEqual({ allowed: true, points: 160, multiplier: 1, basePoints: 200 });

      expect(
        calculateChallengePoints({
          difficulty: 'hard',
          accuracy: 1,
          attemptNumber: 1,
          maxAttempts: 3,
        })
      ).toEqual({ allowed: true, points: 300, multiplier: 1, basePoints: 300 });
    });

    it('supports custom teacher-configured point weights', () => {
      const result = calculateChallengePoints({
        difficulty: 'hard',
        accuracy: 0.75,
        attemptNumber: 2,
        maxAttempts: 3,
        pointWeights: { easy: 50, medium: 150, hard: 400 },
      });

      // 400 * 0.75 * 0.75 = 225
      expect(result).toEqual({
        allowed: true,
        points: 225,
        multiplier: 0.75,
        basePoints: 400,
      });
    });

    it('applies retry decay on attempts 2, 3, and 4+', () => {
      const attempt2 = calculateChallengePoints({
        difficulty: 'medium',
        accuracy: 1,
        attemptNumber: 2,
        maxAttempts: 5,
      });
      const attempt3 = calculateChallengePoints({
        difficulty: 'medium',
        accuracy: 1,
        attemptNumber: 3,
        maxAttempts: 5,
      });
      const attempt4 = calculateChallengePoints({
        difficulty: 'medium',
        accuracy: 1,
        attemptNumber: 4,
        maxAttempts: 5,
      });

      expect(attempt2.points).toBe(150);
      expect(attempt3.points).toBe(100);
      expect(attempt4.points).toBe(50);
    });

    it('enforces maxAttempts and rejects attempts beyond limit', () => {
      const overLimit = calculateChallengePoints({
        difficulty: 'hard',
        accuracy: 1,
        attemptNumber: 4,
        maxAttempts: 3,
      });

      expect(overLimit).toEqual({
        allowed: false,
        points: 0,
        multiplier: 0,
        basePoints: 300,
      });
    });
  });

  describe('gradeChallengeSubmission', () => {
    const sampleQuestions: QuizQuestion[] = [
      {
        id: 'q1',
        type: 'mcq',
        prompt: 'Artikel bahasa Jerman untuk "Wasser" adalah...',
        options: ['der', 'die', 'das', 'den'],
        correctAnswer: 'das',
        language: 'de',
      },
      {
        id: 'q2',
        type: 'fill_blank',
        prompt: 'Tulis kata bahasa Jerman untuk apel: ___',
        correctAnswer: 'der Apfel',
        language: 'de',
      },
      {
        id: 'q3',
        type: 'fill_blank',
        prompt: 'Lengkapi artikel: "___ Schule"',
        correctAnswer: 'die',
        language: 'de',
      },
      {
        id: 'q4',
        type: 'speaking',
        prompt: 'Ucapkan kalimat berikut:',
        targetSentence: 'Die Straße ist heute sehr groß und schön.',
        correctAnswer: 'Die Straße ist heute sehr groß und schön.',
        language: 'de',
      },
    ];

    it('grades MCQ, fill_blank (exact + stripped article), and speaking accurately', () => {
      const result = gradeChallengeSubmission(sampleQuestions, {
        q1: 'DAS',
        q2: 'Apfel', // stripped article matches "der Apfel"
        q3: 'die',
        q4: { spokenText: 'Die Straße ist heute sehr groß und schön' },
      });

      expect(result.correctCount).toBe(4);
      expect(result.totalCount).toBe(4);
      expect(result.accuracy).toBe(1);
      expect(result.details.every((d) => d.isCorrect)).toBe(true);
    });

    it('rejects explicitly wrong German article on fill_blank and speaking below 75%', () => {
      const result = gradeChallengeSubmission(sampleQuestions, {
        q1: 'der', // wrong MCQ
        q2: 'die Apfel', // conflicting wrong article must NOT pass
        q3: 'der', // wrong pure article
        q4: { spokenText: 'Die Straße ist' }, // 3/8 = 37.5% < 75%
      });

      expect(result.correctCount).toBe(0);
      expect(result.accuracy).toBe(0);
      expect(result.details.every((d) => !d.isCorrect)).toBe(true);
    });

    it('passes speaking questions when accuracy is at or above 75%', () => {
      const result = gradeChallengeSubmission([sampleQuestions[3]], {
        q4: { accuracy: 0.75 },
      });
      expect(result.correctCount).toBe(1);
      expect(result.details[0].isCorrect).toBe(true);
    });

    it('ignores forged accuracy: 1.0 when spokenText does not match targetSentence', () => {
      const result = gradeChallengeSubmission([sampleQuestions[3]], {
        q4: { spokenText: 'hallo welt', accuracy: 1.0 },
      });
      expect(result.correctCount).toBe(0);
      expect(result.details[0].isCorrect).toBe(false);
      expect(result.details[0].accuracy).toBeLessThan(0.75);
    });
  });

  describe('calculateStudentLevel', () => {
    it('follows progressive thresholds L1=0, L2=200, L3=500, L4=900, L5=1400, L6=2000, +700 after', () => {
      expect(calculateStudentLevel(0)).toEqual({
        level: 1,
        currentLevelMin: 0,
        nextLevelMin: 200,
        progressPercent: 0,
      });

      expect(calculateStudentLevel(100)).toEqual({
        level: 1,
        currentLevelMin: 0,
        nextLevelMin: 200,
        progressPercent: 50,
      });

      expect(calculateStudentLevel(200)).toEqual({
        level: 2,
        currentLevelMin: 200,
        nextLevelMin: 500,
        progressPercent: 0,
      });

      expect(calculateStudentLevel(350)).toEqual({
        level: 2,
        currentLevelMin: 200,
        nextLevelMin: 500,
        progressPercent: 50,
      });

      expect(calculateStudentLevel(500).level).toBe(3);
      expect(calculateStudentLevel(900).level).toBe(4);
      expect(calculateStudentLevel(1400).level).toBe(5);

      expect(calculateStudentLevel(2000)).toEqual({
        level: 6,
        currentLevelMin: 2000,
        nextLevelMin: 2700,
        progressPercent: 0,
      });

      expect(calculateStudentLevel(2700)).toEqual({
        level: 7,
        currentLevelMin: 2700,
        nextLevelMin: 3400,
        progressPercent: 0,
      });

      expect(calculateStudentLevel(3750)).toEqual({
        level: 8,
        currentLevelMin: 3400,
        nextLevelMin: 4100,
        progressPercent: 50,
      });
    });

    it('clamps negative points safely to Level 1', () => {
      expect(calculateStudentLevel(-50)).toEqual({
        level: 1,
        currentLevelMin: 0,
        nextLevelMin: 200,
        progressPercent: 0,
      });
    });

    it('keeps computeLevelFromPoints(499) synchronized with calculateStudentLevel(499)', () => {
      const fromHelper = computeLevelFromPoints(499);
      const fromScoring = calculateStudentLevel(499);
      expect(fromHelper).toEqual(fromScoring);
      expect(fromHelper.level).toBe(2);
      expect(fromHelper.progressPercent).toBe(99);
      expect(fromHelper.nextLevelMin).toBe(500);
    });
  });
});
