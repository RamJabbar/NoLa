import { describe, expect, it } from 'vitest';
import type { AttendanceRecord } from '@/types';
import {
  getPresentStudents,
  pickRandomPresentStudent,
  splitPresentIntoGroups,
} from '@/lib/logic/attendance';

function makeRecord(
  studentId: string,
  nickname: string,
  status: 'present' | 'absent'
): AttendanceRecord {
  const now = '2026-04-01T08:00:00.000Z';
  return {
    id: `att-${studentId}`,
    sessionId: 'session-1',
    studentId,
    nickname,
    status,
    joinedAt: now,
    updatedAt: now,
  };
}

/**
 * Simple deterministic PRNG (LCG) for repeatable shuffle/wheel tests.
 */
function createSeededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('attendance & spin wheel logic', () => {
  const mixedRecords: AttendanceRecord[] = [
    makeRecord('s1', 'Raka', 'present'),
    makeRecord('s2', 'Alya', 'present'),
    makeRecord('s3', 'Budi', 'absent'),
    makeRecord('s4', 'Citra', 'present'),
    makeRecord('s5', 'Dimas', 'absent'),
    makeRecord('s6', 'Eka', 'present'),
    makeRecord('s7', 'Fajar', 'present'),
  ];

  describe('getPresentStudents', () => {
    it('filters strictly to students with status === "present"', () => {
      const present = getPresentStudents(mixedRecords);
      expect(present.map((s) => s.studentId)).toEqual([
        's1',
        's2',
        's4',
        's6',
        's7',
      ]);
      expect(present.every((s) => s.status === 'present')).toBe(true);
    });
  });

  describe('pickRandomPresentStudent', () => {
    it('NEVER selects absent students across 200 draws', () => {
      const rng = createSeededRng(12345);
      const absentIds = new Set(['s3', 's5']);

      for (let i = 0; i < 200; i++) {
        const picked = pickRandomPresentStudent(mixedRecords, [], rng);
        expect(picked).not.toBeNull();
        expect(picked?.status).toBe('present');
        expect(absentIds.has(picked!.studentId)).toBe(false);
      }
    });

    it('respects excludeStudentIds and falls back to all present when all are excluded', () => {
      const rng = createSeededRng(99);
      const picked = pickRandomPresentStudent(
        mixedRecords,
        ['s1', 's2', 's4', 's6'],
        rng
      );
      expect(picked?.studentId).toBe('s7');

      // When every present student is excluded, fall back cleanly to present pool (never absent!)
      const fallback = pickRandomPresentStudent(
        mixedRecords,
        ['s1', 's2', 's4', 's6', 's7'],
        rng
      );
      expect(fallback).not.toBeNull();
      expect(fallback?.status).toBe('present');
    });

    it('returns null when zero students are present', () => {
      const allAbsent = [
        makeRecord('s3', 'Budi', 'absent'),
        makeRecord('s5', 'Dimas', 'absent'),
      ];
      expect(pickRandomPresentStudent(allAbsent)).toBeNull();
      expect(pickRandomPresentStudent([])).toBeNull();
    });
  });

  describe('splitPresentIntoGroups', () => {
    it('splits present students into balanced groups (size diff <= 1) and excludes all absent students', () => {
      const rng = createSeededRng(7);
      const groups = splitPresentIntoGroups(mixedRecords, 2, rng);

      expect(groups).toHaveLength(2);

      const sizes = groups.map((g) => g.members.length);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      expect(sizes.reduce((sum, n) => sum + n, 0)).toBe(5);

      const allMemberIds = groups.flatMap((g) =>
        g.members.map((m) => m.studentId)
      );
      expect(allMemberIds).not.toContain('s3');
      expect(allMemberIds).not.toContain('s5');
      expect(new Set(allMemberIds).size).toBe(5);
    });

    it('is deterministic when given the same seeded RNG', () => {
      const runA = splitPresentIntoGroups(mixedRecords, 3, createSeededRng(2026));
      const runB = splitPresentIntoGroups(mixedRecords, 3, createSeededRng(2026));
      expect(runA).toEqual(runB);
    });

    it('handles edge cases: 0 present, groupCount > present, and groupCount <= 0', () => {
      const allAbsent = [makeRecord('s3', 'Budi', 'absent')];
      expect(splitPresentIntoGroups(allAbsent, 3)).toEqual([]);
      expect(splitPresentIntoGroups([], 2)).toEqual([]);

      // 5 present students requested into 10 groups -> clamped to 5 single-member groups
      const clampedHigh = splitPresentIntoGroups(
        mixedRecords,
        10,
        createSeededRng(1)
      );
      expect(clampedHigh).toHaveLength(5);
      expect(clampedHigh.every((g) => g.members.length === 1)).toBe(true);

      // Invalid groupCount <= 0 -> clamped to 1 group containing all present students
      const clampedLow = splitPresentIntoGroups(
        mixedRecords,
        0,
        createSeededRng(1)
      );
      expect(clampedLow).toHaveLength(1);
      expect(clampedLow[0].members).toHaveLength(5);
    });
  });
});
