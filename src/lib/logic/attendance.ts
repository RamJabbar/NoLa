import type { AttendanceRecord } from '@/types';

export interface StudentGroupMember {
  studentId: string;
  nickname: string;
}

export interface StudentGroup {
  groupNumber: number;
  name: string;
  members: StudentGroupMember[];
}

/**
 * Returns only students whose attendance status is explicitly 'present'.
 */
export function getPresentStudents(
  records: AttendanceRecord[]
): AttendanceRecord[] {
  return records.filter((record) => record.status === 'present');
}

/**
 * Picks one random student from the present students pool.
 * - NEVER selects absent students.
 * - Excludes student IDs in `excludeStudentIds` while unpicked present students remain.
 * - Falls back to the full present pool if all present students were excluded.
 * - Returns null if zero students are present.
 */
export function pickRandomPresentStudent(
  records: AttendanceRecord[],
  excludeStudentIds: string[] = [],
  rng: () => number = Math.random
): AttendanceRecord | null {
  const present = getPresentStudents(records);
  if (present.length === 0) return null;

  const excluded = new Set(excludeStudentIds);
  const remaining = present.filter((student) => !excluded.has(student.studentId));
  const pool = remaining.length > 0 ? remaining : present;

  const rawRand = rng();
  const clampedRand = Number.isFinite(rawRand)
    ? Math.min(0.999999999, Math.max(0, rawRand))
    : 0;
  const index = Math.floor(clampedRand * pool.length);

  return pool[index] ?? pool[0] ?? null;
}

/**
 * Randomly splits present students into balanced groups using Fisher-Yates shuffle.
 * - NEVER includes absent students.
 * - Group sizes differ by at most 1.
 * - Clamps `groupCount` to >= 1 and <= present.length so no empty groups are produced.
 * - Returns [] if zero students are present.
 */
export function splitPresentIntoGroups(
  records: AttendanceRecord[],
  groupCount: number,
  rng: () => number = Math.random,
  groupNamePrefix = 'Kelompok'
): StudentGroup[] {
  const present = getPresentStudents(records);
  if (present.length === 0) return [];

  const requestedCount = Number.isFinite(groupCount)
    ? Math.floor(groupCount)
    : 1;
  const safeCount = Math.max(1, requestedCount);
  const effectiveGroupCount = Math.min(safeCount, present.length);

  // Fisher-Yates shuffle on a shallow copy
  const shuffled = [...present];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const rawRand = rng();
    const clampedRand = Number.isFinite(rawRand)
      ? Math.min(0.999999999, Math.max(0, rawRand))
      : 0;
    const j = Math.floor(clampedRand * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }

  const groups: StudentGroup[] = Array.from(
    { length: effectiveGroupCount },
    (_, idx) => ({
      groupNumber: idx + 1,
      name: `${groupNamePrefix} ${idx + 1}`,
      members: [],
    })
  );

  // Round-robin distribution guarantees max group size difference <= 1
  for (let i = 0; i < shuffled.length; i++) {
    const student = shuffled[i];
    groups[i % effectiveGroupCount].members.push({
      studentId: student.studentId,
      nickname: student.nickname,
    });
  }

  return groups;
}
