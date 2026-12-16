import { NextResponse } from 'next/server';
import { getStudentSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, readFirebaseRecord } from '@/lib/db/firebase-store';
import {
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeChallenge,
  normalizeClass,
  normalizeSpeakingAttempt,
  normalizeStudent,
  normalizeSubmission,
} from '@/lib/db/firebase-utils';
import { calculateStudentLevel } from '@/lib/logic/scoring';
import {
  getStudentPointsAndLevel,
  getStudentPointsAndLevelFromSubmissions,
  jsonError,
  safeJsonParse,
} from '@/app/api/_lib/helpers';
import type { Difficulty, LanguageCode } from '@/types';

export async function GET(request: Request): Promise<NextResponse> {
  const studentSession = await getStudentSession(request);
  if (!studentSession) {
    return jsonError('Masuk sebagai siswa untuk melihat profil progres.', 401);
  }

  if (isFirebaseDataStore()) {
    try {
      const rawSt = await readFirebaseRecord<Record<string, unknown>>('students', [studentSession.id]);
      if (!rawSt) return jsonError('Profil siswa tidak ditemukan.', 404);
      const st = normalizeStudent(rawSt);
      const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [st.class_id]);
      if (!rawCls) return jsonError('Profil siswa tidak ditemukan.', 404);
      const cls = normalizeClass(rawCls);

      const [rawSubs, rawChallenges, rawSpeaking, rawClassStudents] = await Promise.all([
        listFirebaseTable<Record<string, unknown>>('submissions'),
        listFirebaseTable<Record<string, unknown>>('challenges'),
        listFirebaseTable<Record<string, unknown>>('speaking_attempts'),
        cls.leaderboard_enabled === 1
          ? listFirebaseTable<Record<string, unknown>>('students')
          : Promise.resolve([]),
      ]);

      const allSubmissions = rawSubs.map(normalizeSubmission);
      const challengeMap = new Map(
        rawChallenges.map((c) => {
          const ch = normalizeChallenge(c);
          return [ch.id, ch];
        })
      );

      const stats = getStudentPointsAndLevelFromSubmissions(st.id, allSubmissions);
      const levelInfo = calculateStudentLevel(stats.totalPoints);

      const submissions = allSubmissions
        .filter((s) => s.student_id === st.id && challengeMap.has(s.challenge_id))
        .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))
        .slice(0, 50)
        .map((s) => {
          const ch = challengeMap.get(s.challenge_id)!;
          return {
            id: s.id,
            challengeId: s.challenge_id,
            challengeTitle: ch.title,
            difficulty: ch.difficulty,
            language: ch.language,
            attemptNumber: s.attempt_number,
            score: Math.round(Number(s.score)),
            maxScore: Math.round(Number(s.max_score)),
            pointsAwarded: s.points_awarded,
            submittedAt: s.submitted_at,
          };
        });

      const mySpeaking = rawSpeaking
        .map(normalizeSpeakingAttempt)
        .filter((r) => r.student_id === st.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      const totalSpeaking = mySpeaking.length;
      const avgAccuracy =
        totalSpeaking > 0
          ? Math.round(
              (mySpeaking.reduce((acc, r) => acc + Number(r.accuracy), 0) / totalSpeaking) * 100
            )
          : 0;
      const recentAttempts = mySpeaking.slice(0, 20).map((r) => ({
        id: r.id,
        targetSentence: r.target_sentence,
        spokenText: r.spoken_text,
        language: r.language,
        accuracy: Math.round(Number(r.accuracy) * 100),
        wrongWords: safeJsonParse<string[]>(r.wrong_words_json, []),
        feedbackKey: r.feedback_key,
        createdAt: r.created_at,
      }));

      const leaderboardEnabled = cls.leaderboard_enabled === 1;
      let leaderboard: Array<{
        rank: number;
        nickname: string;
        level: number;
        totalPoints: number;
        isMe: boolean;
      }> | null = null;

      if (leaderboardEnabled) {
        leaderboard = rawClassStudents
          .map(normalizeStudent)
          .filter((cs) => cs.class_id === st.class_id)
          .map((cs) => {
            const pts = getStudentPointsAndLevelFromSubmissions(cs.id, allSubmissions).totalPoints;
            const lv = calculateStudentLevel(pts);
            return {
              id: cs.id,
              nickname: cs.nickname,
              level: lv.level,
              totalPoints: pts,
              isMe: cs.id === st.id,
            };
          })
          .sort((a, b) => b.totalPoints - a.totalPoints || a.nickname.localeCompare(b.nickname))
          .map((entry, idx) => ({
            rank: idx + 1,
            nickname: entry.nickname,
            level: entry.level,
            totalPoints: entry.totalPoints,
            isMe: entry.isMe,
          }));
      }

      return NextResponse.json(
        {
          student: {
            id: st.id,
            nickname: st.nickname,
            classId: st.class_id,
            className: cls.name,
            classCode: cls.class_code,
            totalPoints: stats.totalPoints,
            level: levelInfo.level,
            currentLevelMin: levelInfo.currentLevelMin,
            nextLevelMin: levelInfo.nextLevelMin,
            progressPercent: levelInfo.progressPercent,
          },
          submissions,
          speakingSummary: {
            totalAttempts: totalSpeaking,
            avgAccuracy,
            recentAttempts,
          },
          leaderboardEnabled,
          leaderboard,
        },
        { status: 200 }
      );
    } catch (err) {
      const fbErr = handleFirebaseRouteError(err);
      if (fbErr) return fbErr;
      throw err;
    }
  }

  const db = getDb();
  const studentRow = db
    .prepare(
      `SELECT st.id, st.nickname, st.class_id,
              c.name AS class_name, c.class_code, c.leaderboard_enabled
       FROM students st
       JOIN classes c ON c.id = st.class_id
       WHERE st.id = ?`
    )
    .get(studentSession.id) as
    | {
        id: string;
        nickname: string;
        class_id: string;
        class_name: string;
        class_code: string;
        leaderboard_enabled: number;
      }
    | undefined;

  if (!studentRow) {
    return jsonError('Profil siswa tidak ditemukan.', 404);
  }

  const stats = getStudentPointsAndLevel(studentRow.id);
  const levelInfo = calculateStudentLevel(stats.totalPoints);

  const submissionRows = db
    .prepare(
      `SELECT sub.id, sub.challenge_id, ch.title AS challenge_title,
              ch.difficulty, ch.language, sub.attempt_number,
              sub.score, sub.max_score, sub.points_awarded, sub.submitted_at
       FROM submissions sub
       JOIN challenges ch ON ch.id = sub.challenge_id
       WHERE sub.student_id = ?
       ORDER BY sub.submitted_at DESC
       LIMIT 50`
    )
    .all(studentRow.id) as Array<{
    id: string;
    challenge_id: string;
    challenge_title: string;
    difficulty: Difficulty;
    language: LanguageCode;
    attempt_number: number;
    score: number;
    max_score: number;
    points_awarded: number;
    submitted_at: string;
  }>;

  const submissions = submissionRows.map((s) => ({
    id: s.id,
    challengeId: s.challenge_id,
    challengeTitle: s.challenge_title,
    difficulty: s.difficulty,
    language: s.language,
    attemptNumber: s.attempt_number,
    score: Math.round(Number(s.score)),
    maxScore: Math.round(Number(s.max_score)),
    pointsAwarded: s.points_awarded,
    submittedAt: s.submitted_at,
  }));

  const speakingRows = db
    .prepare(
      `SELECT id, target_sentence, spoken_text, language, accuracy,
              wrong_words_json, feedback_key, created_at
       FROM speaking_attempts
       WHERE student_id = ?
       ORDER BY created_at DESC
       LIMIT 20`
    )
    .all(studentRow.id) as Array<{
    id: string;
    target_sentence: string;
    spoken_text: string;
    language: LanguageCode;
    accuracy: number;
    wrong_words_json: string;
    feedback_key: string;
    created_at: string;
  }>;

  const speakingAgg = db
    .prepare(
      `SELECT COUNT(*) AS cnt, COALESCE(AVG(accuracy), 0) AS avg_acc
       FROM speaking_attempts
       WHERE student_id = ?`
    )
    .get(studentRow.id) as { cnt: number; avg_acc: number } | undefined;

  const totalSpeaking = Number(speakingAgg?.cnt ?? 0);
  const avgAccuracy =
    totalSpeaking > 0 ? Math.round(Number(speakingAgg?.avg_acc ?? 0) * 100) : 0;

  const recentAttempts = speakingRows.map((r) => ({
    id: r.id,
    targetSentence: r.target_sentence,
    spokenText: r.spoken_text,
    language: r.language,
    accuracy: Math.round(Number(r.accuracy) * 100),
    wrongWords: safeJsonParse<string[]>(r.wrong_words_json, []),
    feedbackKey: r.feedback_key,
    createdAt: r.created_at,
  }));

  const leaderboardEnabled = studentRow.leaderboard_enabled === 1;
  let leaderboard: Array<{
    rank: number;
    nickname: string;
    level: number;
    totalPoints: number;
    isMe: boolean;
  }> | null = null;

  // PRD 5.11: Leaderboard MUST remain null/hidden unless teacher explicitly enabled it for this class
  if (leaderboardEnabled) {
    const classStudents = db
      .prepare(
        `SELECT st.id, st.nickname,
                COALESCE((
                  SELECT SUM(best_pts) FROM (
                    SELECT MAX(points_awarded) AS best_pts
                    FROM submissions sub
                    WHERE sub.student_id = st.id
                    GROUP BY sub.challenge_id
                  )
                ), 0) AS total_points
         FROM students st
         WHERE st.class_id = ?`
      )
      .all(studentRow.class_id) as Array<{
      id: string;
      nickname: string;
      total_points: number;
    }>;

    leaderboard = classStudents
      .map((st) => {
        const pts = Number(st.total_points ?? 0);
        const lv = calculateStudentLevel(pts);
        return {
          id: st.id,
          nickname: st.nickname,
          level: lv.level,
          totalPoints: pts,
          isMe: st.id === studentRow.id,
        };
      })
      .sort((a, b) => b.totalPoints - a.totalPoints || a.nickname.localeCompare(b.nickname))
      .map((entry, idx) => ({
        rank: idx + 1,
        nickname: entry.nickname,
        level: entry.level,
        totalPoints: entry.totalPoints,
        isMe: entry.isMe,
      }));
  }

  return NextResponse.json(
    {
      student: {
        id: studentRow.id,
        nickname: studentRow.nickname,
        classId: studentRow.class_id,
        className: studentRow.class_name,
        classCode: studentRow.class_code,
        totalPoints: stats.totalPoints,
        level: levelInfo.level,
        currentLevelMin: levelInfo.currentLevelMin,
        nextLevelMin: levelInfo.nextLevelMin,
        progressPercent: levelInfo.progressPercent,
      },
      submissions,
      speakingSummary: {
        totalAttempts: totalSpeaking,
        avgAccuracy,
        recentAttempts,
      },
      leaderboardEnabled,
      leaderboard,
    },
    { status: 200 }
  );
}
