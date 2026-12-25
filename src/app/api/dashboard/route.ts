import { NextResponse } from 'next/server';
import { getTeacherSession } from '@/lib/auth';
import { DEFAULT_POINT_WEIGHTS, getDb } from '@/lib/db';
import { listFirebaseTable, readFirebaseRecord } from '@/lib/db/firebase-store';
import {
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeChallenge,
  normalizeClass,
  normalizeSpeakingAttempt,
  normalizeStudent,
  normalizeStudentAccount,
  normalizeSubmission,
} from '@/lib/db/firebase-utils';
import { calculateStudentLevel } from '@/lib/logic/scoring';
import { aggregateFrequentMissedWords } from '@/lib/logic/speaking';
import { jsonError, safeJsonParse } from '@/app/api/_lib/helpers';
import type { LanguageCode, PointWeights, WordComparisonResult } from '@/types';

export async function GET(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk membuka dasbor progres kelas.', 401);
  }

  const url = new URL(request.url);
  const classIdParam = url.searchParams.get('classId')?.trim();
  const useFirebase = isFirebaseDataStore();

  try {
    let cls:
      | {
          id: string;
          teacher_id: string;
          name: string;
          class_code: string;
          language: LanguageCode;
          leaderboard_enabled: number;
          point_weights_json: string;
        }
      | undefined;

    let studentRows: Array<{
      id: string;
      nickname: string;
      created_at: string;
      account_id: string | null;
      account_nama?: string | null;
      account_nis?: string | null;
      account_kelas?: string | null;
      account_email?: string | null;
    }>;
    let challengeCount: number;
    let submissionRows: Array<{
      student_id: string;
      challenge_id: string;
      score: number;
      points_awarded: number;
    }>;
    let speakingRows: Array<{
      student_id: string | null;
      language: LanguageCode;
      wrong_words_json: string;
      accuracy: number;
    }>;

    if (useFirebase) {
      if (classIdParam) {
        const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [classIdParam]);
        cls = rawCls ? normalizeClass(rawCls) : undefined;
        if (!cls) return jsonError('Kelas tidak ditemukan.', 404);
        if (cls.teacher_id !== teacher.id) {
          return jsonError('Anda tidak memiliki izin mengakses dasbor kelas ini.', 403);
        }
      } else {
        cls = (await listFirebaseTable<Record<string, unknown>>('classes'))
          .map(normalizeClass)
          .filter((c) => c.teacher_id === teacher.id)
          .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];

        if (!cls) {
          return NextResponse.json(
            {
              classInfo: null,
              summary: {
                avgScore: 0,
                activeStudentsCount: 0,
                totalStudents: 0,
                totalSubmissions: 0,
                totalSpeakingAttempts: 0,
                challengeCount: 0,
              },
              students: [],
              topMissedWords: [],
            },
            { status: 200 }
          );
        }
      }

      const [rawStudents, rawAccounts, rawChallenges, rawSubmissions, rawSpeaking] = await Promise.all([
        listFirebaseTable<Record<string, unknown>>('students'),
        listFirebaseTable<Record<string, unknown>>('student_accounts'),
        listFirebaseTable<Record<string, unknown>>('challenges'),
        listFirebaseTable<Record<string, unknown>>('submissions'),
        listFirebaseTable<Record<string, unknown>>('speaking_attempts'),
      ]);

      const accountById = new Map(
        rawAccounts.map(normalizeStudentAccount).map((a) => [a.id, a])
      );

      studentRows = rawStudents
        .map(normalizeStudent)
        .filter((s) => s.class_id === cls!.id)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((s) => {
          const acc = s.account_id ? accountById.get(s.account_id) : undefined;
          return {
            id: s.id,
            nickname: s.nickname,
            created_at: s.created_at,
            account_id: s.account_id,
            account_nama: acc?.nama ?? null,
            account_nis: acc?.nis ?? null,
            account_kelas: acc?.kelas ?? null,
            account_email: acc?.email ?? null,
          };
        });

      challengeCount = rawChallenges
        .map(normalizeChallenge)
        .filter((ch) => ch.class_id === cls!.id).length;

      submissionRows = rawSubmissions
        .map(normalizeSubmission)
        .filter((s) => s.class_id === cls!.id)
        .map((s) => ({
          student_id: s.student_id,
          challenge_id: s.challenge_id,
          score: s.score,
          points_awarded: s.points_awarded,
        }));

      speakingRows = rawSpeaking
        .map(normalizeSpeakingAttempt)
        .filter((r) => r.class_id === cls!.id)
        .map((r) => ({
          student_id: r.student_id,
          language: r.language,
          wrong_words_json: r.wrong_words_json,
          accuracy: r.accuracy,
        }));
    } else {
      const db = getDb();

      if (classIdParam) {
        cls = db
          .prepare(
            `SELECT id, teacher_id, name, class_code, language, leaderboard_enabled, point_weights_json
             FROM classes
             WHERE id = ?`
          )
          .get(classIdParam) as typeof cls;

        if (!cls) {
          return jsonError('Kelas tidak ditemukan.', 404);
        }
        if (cls.teacher_id !== teacher.id) {
          return jsonError('Anda tidak memiliki izin mengakses dasbor kelas ini.', 403);
        }
      } else {
        cls = db
          .prepare(
            `SELECT id, teacher_id, name, class_code, language, leaderboard_enabled, point_weights_json
             FROM classes
             WHERE teacher_id = ?
             ORDER BY created_at DESC
             LIMIT 1`
          )
          .get(teacher.id) as typeof cls;

        if (!cls) {
          return NextResponse.json(
            {
              classInfo: null,
              summary: {
                avgScore: 0,
                activeStudentsCount: 0,
                totalStudents: 0,
                totalSubmissions: 0,
                totalSpeakingAttempts: 0,
                challengeCount: 0,
              },
              students: [],
              topMissedWords: [],
            },
            { status: 200 }
          );
        }
      }

      studentRows = db
        .prepare(
          `SELECT s.id, s.nickname, s.created_at, s.account_id,
                  a.nama AS account_nama, a.nis AS account_nis,
                  a.kelas AS account_kelas, a.email AS account_email
           FROM students s
           LEFT JOIN student_accounts a ON a.id = s.account_id
           WHERE s.class_id = ?
           ORDER BY s.created_at ASC`
        )
        .all(cls.id) as typeof studentRows;

      const challengeCountRow = db
        .prepare('SELECT COUNT(*) AS cnt FROM challenges WHERE class_id = ?')
        .get(cls.id) as { cnt: number };
      challengeCount = Number(challengeCountRow?.cnt ?? 0);

      submissionRows = db
        .prepare(
          `SELECT student_id, challenge_id, score, points_awarded
           FROM submissions
           WHERE class_id = ?`
        )
        .all(cls.id) as Array<{
        student_id: string;
        challenge_id: string;
        score: number;
        points_awarded: number;
      }>;

      speakingRows = db
        .prepare(
          `SELECT student_id, language, wrong_words_json, accuracy
           FROM speaking_attempts
           WHERE class_id = ?`
        )
        .all(cls.id) as Array<{
        student_id: string | null;
        language: LanguageCode;
        wrong_words_json: string;
        accuracy: number;
      }>;
    }

  const pointWeights = safeJsonParse<PointWeights>(
    cls.point_weights_json,
    DEFAULT_POINT_WEIGHTS
  );

  // Group submissions per student
  const subsByStudent = new Map<
    string,
    Array<{ challengeId: string; score: number; pointsAwarded: number }>
  >();
  for (const s of submissionRows) {
    const list = subsByStudent.get(s.student_id) ?? [];
    list.push({
      challengeId: s.challenge_id,
      score: Number(s.score),
      pointsAwarded: Number(s.points_awarded),
    });
    subsByStudent.set(s.student_id, list);
  }

  // Group speaking attempts per student & globally for aggregateFrequentMissedWords
  const speakingByStudent = new Map<
    string,
    Array<{ words: WordComparisonResult[]; language: LanguageCode }>
  >();
  const allSpeakingForAggregation: Array<{
    words: WordComparisonResult[];
    language: LanguageCode;
  }> = [];

  for (const spk of speakingRows) {
    const wrongWords = safeJsonParse<string[]>(spk.wrong_words_json, []);
    const words: WordComparisonResult[] = wrongWords.map((w) => ({
      targetWord: w,
      status: 'wrong',
    }));
    const item = { words, language: spk.language };
    allSpeakingForAggregation.push(item);

    if (spk.student_id) {
      const list = speakingByStudent.get(spk.student_id) ?? [];
      list.push(item);
      speakingByStudent.set(spk.student_id, list);
    }
  }

  let activeStudentsCount = 0;

  const students = studentRows.map((st) => {
    const subs = subsByStudent.get(st.id) ?? [];
    const spkAttempts = speakingByStudent.get(st.id) ?? [];

    // Best points & best score per distinct challenge
    const bestPtsByChallenge = new Map<string, number>();
    const bestScoreByChallenge = new Map<string, number>();
    for (const s of subs) {
      bestPtsByChallenge.set(
        s.challengeId,
        Math.max(bestPtsByChallenge.get(s.challengeId) ?? 0, s.pointsAwarded)
      );
      bestScoreByChallenge.set(
        s.challengeId,
        Math.max(bestScoreByChallenge.get(s.challengeId) ?? 0, s.score)
      );
    }

    let totalPoints = 0;
    for (const pts of bestPtsByChallenge.values()) {
      totalPoints += pts;
    }

    const challengesCompleted = bestScoreByChallenge.size;
    let avgScore = 0;
    if (challengesCompleted > 0) {
      let sumBest = 0;
      for (const sc of bestScoreByChallenge.values()) sumBest += sc;
      avgScore = Math.round(sumBest / challengesCompleted);
    }

    const levelInfo = calculateStudentLevel(totalPoints);
    const frequentMissedWords = aggregateFrequentMissedWords(spkAttempts, 5);

    if (subs.length > 0 || spkAttempts.length > 0) {
      activeStudentsCount += 1;
    }

    return {
      studentId: st.id,
      nickname: st.nickname,
      account: st.account_id
        ? {
            linked: true,
            fullName: st.account_nama ?? st.nickname,
            nis: st.account_nis ?? '',
            kelas: st.account_kelas ?? '',
            email: st.account_email ?? null,
          }
        : { linked: false, fullName: st.nickname, nis: '', kelas: '', email: null },
      level: levelInfo.level,
      totalPoints,
      challengesCompleted,
      avgScore,
      totalAttempts: subs.length,
      speakingAttemptsCount: spkAttempts.length,
      frequentMissedWords,
    };
  });

  // Overall class average score across all challenge submissions
  const overallAvgScore =
    submissionRows.length > 0
      ? Math.round(
          submissionRows.reduce((acc, s) => acc + Number(s.score), 0) /
            submissionRows.length
        )
      : 0;

  const topMissedWords = aggregateFrequentMissedWords(allSpeakingForAggregation, 10);

  return NextResponse.json(
    {
      classInfo: {
        id: cls.id,
        name: cls.name,
        code: cls.class_code,
        language: cls.language,
        leaderboardEnabled: cls.leaderboard_enabled === 1,
        pointWeights,
      },
      summary: {
        avgScore: overallAvgScore,
        activeStudentsCount,
        totalStudents: students.length,
        totalSubmissions: submissionRows.length,
        totalSpeakingAttempts: speakingRows.length,
        challengeCount,
      },
      students,
      topMissedWords,
    },
    { status: 200 }
  );
  } catch (err) {
    const fbErr = handleFirebaseRouteError(err);
    if (fbErr) return fbErr;
    throw err;
  }
}
