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
  normalizeStudentAccount,
  normalizeSubmission,
} from '@/lib/db/firebase-utils';
import { calculateStudentLevel } from '@/lib/logic/scoring';
import {
  findLatestStudentEnrollment,
  findLatestStudentEnrollmentAsync,
} from '@/app/api/_lib/auth-service';
import {
  getStudentPointsAndLevel,
  getStudentPointsAndLevelFromSubmissions,
  jsonError,
  safeJsonParse,
} from '@/app/api/_lib/helpers';
import type { Difficulty, LanguageCode } from '@/types';

const toPct = (v: number): number =>
  Math.min(100, Math.max(0, v <= 1 ? Math.round(v * 100) : Math.round(v)));

function buildTopMissedWords(
  attempts: Array<{ wrong_words_json: string }>
): Array<{ word: string; count: number }> {
  const counts = new Map<string, { word: string; count: number }>();
  for (const att of attempts) {
    const words = safeJsonParse<string[]>(att.wrong_words_json, []);
    if (!Array.isArray(words)) continue;
    for (const raw of words) {
      if (typeof raw !== 'string') continue;
      const cleaned = raw.trim().normalize('NFC');
      if (!cleaned) continue;
      const key = cleaned.toLowerCase();
      const prev = counts.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        counts.set(key, { word: cleaned, count: 1 });
      }
    }
  }
  return Array.from(counts.values())
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
    .slice(0, 8);
}

function buildUnenrolledAccountResponse(account: {
  id: string;
  nama: string;
  kelas: string;
  nis: string;
  email: string | null;
}) {
  const baseLevel = calculateStudentLevel(0);
  return NextResponse.json(
    {
      student: {
        id: account.id,
        nickname: account.nama,
        classId: '',
        className: account.kelas || '',
        classCode: '',
        hasEnrolledClass: false,
        nis: account.nis,
        email: account.email,
        totalPoints: 0,
        level: baseLevel.level,
        currentLevelMin: baseLevel.currentLevelMin,
        nextLevelMin: baseLevel.nextLevelMin,
        progressPercent: baseLevel.progressPercent,
      },
      submissions: [],
      speakingSummary: {
        totalAttempts: 0,
        avgAccuracy: 0,
        recentAttempts: [],
      },
      summary: {
        completedChallenges: 0,
        totalSubmissions: 0,
        avgChallengeScore: 0,
        bestChallengeScore: 0,
        speakingAttempts: 0,
        avgSpeakingAccuracy: 0,
        topMissedWords: [],
      },
      leaderboardEnabled: false,
      leaderboard: null,
    },
    { status: 200 }
  );
}

function buildProfileSummary(params: {
  completedChallenges: number;
  allSubmissions: Array<{ score: number }>;
  speakingAttempts: Array<{ accuracy: number; wrong_words_json: string }>;
}) {
  const totalSubmissions = params.allSubmissions.length;
  const avgChallengeScore =
    totalSubmissions > 0
      ? Math.round(
          params.allSubmissions.reduce((acc, s) => acc + Math.round(Number(s.score)), 0) /
            totalSubmissions
        )
      : 0;
  const bestChallengeScore =
    totalSubmissions > 0
      ? Math.max(...params.allSubmissions.map((s) => Math.round(Number(s.score))))
      : 0;

  const speakingCount = params.speakingAttempts.length;
  const avgSpeakingAccuracy =
    speakingCount > 0
      ? Math.round(
          params.speakingAttempts.reduce((acc, r) => acc + toPct(Number(r.accuracy)), 0) /
            speakingCount
        )
      : 0;

  return {
    completedChallenges: params.completedChallenges,
    totalSubmissions,
    avgChallengeScore,
    bestChallengeScore,
    speakingAttempts: speakingCount,
    avgSpeakingAccuracy,
    topMissedWords: buildTopMissedWords(params.speakingAttempts),
  };
}

export async function GET(request: Request): Promise<NextResponse> {
  const studentSession = await getStudentSession(request);
  if (!studentSession) {
    return jsonError('Masuk sebagai siswa untuk melihat profil progres.', 401);
  }

  if (isFirebaseDataStore()) {
    try {
      let st = null as ReturnType<typeof normalizeStudent> | null;
      let cls = null as ReturnType<typeof normalizeClass> | null;
      let accountInfo = null as { nis: string; email: string | null } | null;

      const rawDirectSt = await readFirebaseRecord<Record<string, unknown>>(
        'students',
        [studentSession.id]
      );
      if (rawDirectSt) {
        const directSt = normalizeStudent(rawDirectSt);
        const rawDirectCls = await readFirebaseRecord<Record<string, unknown>>(
          'classes',
          [directSt.class_id]
        );
        if (rawDirectCls) {
          st = directSt;
          cls = normalizeClass(rawDirectCls);
        }
      }

      if ((!st || !cls) && studentSession.accountId) {
        const rawAcct = await readFirebaseRecord<Record<string, unknown>>(
          'student_accounts',
          [studentSession.accountId]
        );
        if (!rawAcct) {
          return jsonError('Profil siswa tidak ditemukan.', 404);
        }
        const account = normalizeStudentAccount(rawAcct);
        accountInfo = { nis: account.nis, email: account.email };

        const enrollment = await findLatestStudentEnrollmentAsync(
          account.id,
          studentSession.classId || undefined
        );
        if (!enrollment) {
          return buildUnenrolledAccountResponse(account);
        }

        const [rawEnrolledSt, rawEnrolledCls] = await Promise.all([
          readFirebaseRecord<Record<string, unknown>>('students', [
            enrollment.studentRecordId,
          ]),
          readFirebaseRecord<Record<string, unknown>>('classes', [enrollment.classId]),
        ]);
        if (!rawEnrolledSt || !rawEnrolledCls) {
          return buildUnenrolledAccountResponse(account);
        }
        st = normalizeStudent(rawEnrolledSt);
        cls = normalizeClass(rawEnrolledCls);
      }

      if (!st || !cls) {
        return jsonError('Profil siswa tidak ditemukan.', 404);
      }

      const linkedAccountId = st.account_id ?? studentSession.accountId;
      if (!accountInfo && linkedAccountId) {
        const rawAcct = await readFirebaseRecord<Record<string, unknown>>(
          'student_accounts',
          [linkedAccountId]
        );
        if (rawAcct) {
          const acct = normalizeStudentAccount(rawAcct);
          accountInfo = { nis: acct.nis, email: acct.email };
        }
      }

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

      const myAllSubs = allSubmissions
        .filter((s) => s.student_id === st!.id && challengeMap.has(s.challenge_id))
        .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));

      const submissions = myAllSubs.slice(0, 50).map((s) => {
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
        .filter((r) => r.student_id === st!.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      const summary = buildProfileSummary({
        completedChallenges: stats.completedChallenges,
        allSubmissions: myAllSubs,
        speakingAttempts: mySpeaking,
      });

      const recentAttempts = mySpeaking.slice(0, 20).map((r) => ({
        id: r.id,
        targetSentence: r.target_sentence,
        spokenText: r.spoken_text,
        language: r.language,
        accuracy: toPct(Number(r.accuracy)),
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

      // PRD 5.11: Leaderboard MUST remain null/hidden unless teacher explicitly enabled it for this class
      if (leaderboardEnabled) {
        leaderboard = rawClassStudents
          .map(normalizeStudent)
          .filter((cs) => cs.class_id === st!.class_id)
          .map((cs) => {
            const pts = getStudentPointsAndLevelFromSubmissions(cs.id, allSubmissions).totalPoints;
            const lv = calculateStudentLevel(pts);
            return {
              id: cs.id,
              nickname: cs.nickname,
              level: lv.level,
              totalPoints: pts,
              isMe: cs.id === st!.id,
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
            hasEnrolledClass: true,
            ...(accountInfo ? { nis: accountInfo.nis, email: accountInfo.email } : {}),
            totalPoints: stats.totalPoints,
            level: levelInfo.level,
            currentLevelMin: levelInfo.currentLevelMin,
            nextLevelMin: levelInfo.nextLevelMin,
            progressPercent: levelInfo.progressPercent,
          },
          submissions,
          speakingSummary: {
            totalAttempts: summary.speakingAttempts,
            avgAccuracy: summary.avgSpeakingAccuracy,
            recentAttempts,
          },
          summary,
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
  const queryStudentById = (studentId: string) =>
    db
      .prepare(
        `SELECT st.id, st.nickname, st.class_id, st.account_id,
                c.name AS class_name, c.class_code, c.leaderboard_enabled
         FROM students st
         JOIN classes c ON c.id = st.class_id
         WHERE st.id = ?`
      )
      .get(studentId) as
      | {
          id: string;
          nickname: string;
          class_id: string;
          account_id: string | null;
          class_name: string;
          class_code: string;
          leaderboard_enabled: number;
        }
      | undefined;

  let studentRow = queryStudentById(studentSession.id);
  let accountInfo = null as { nis: string; email: string | null } | null;

  if (!studentRow && studentSession.accountId) {
    const account = db
      .prepare('SELECT id, nama, kelas, email, nis FROM student_accounts WHERE id = ?')
      .get(studentSession.accountId) as
      | {
          id: string;
          nama: string;
          kelas: string;
          email: string | null;
          nis: string;
        }
      | undefined;

    if (!account) {
      return jsonError('Profil siswa tidak ditemukan.', 404);
    }

    accountInfo = { nis: account.nis, email: account.email };
    const enrollment = findLatestStudentEnrollment(
      db,
      account.id,
      studentSession.classId || undefined
    );
    if (!enrollment) {
      return buildUnenrolledAccountResponse(account);
    }

    studentRow = queryStudentById(enrollment.studentRecordId);
    if (!studentRow) {
      return buildUnenrolledAccountResponse(account);
    }
  }

  if (!studentRow) {
    return jsonError('Profil siswa tidak ditemukan.', 404);
  }

  const linkedAccountId = studentRow.account_id ?? studentSession.accountId;
  if (!accountInfo && linkedAccountId) {
    const acct = db
      .prepare('SELECT nis, email FROM student_accounts WHERE id = ?')
      .get(linkedAccountId) as { nis: string; email: string | null } | undefined;
    if (acct) {
      accountInfo = { nis: acct.nis, email: acct.email };
    }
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
       ORDER BY sub.submitted_at DESC`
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

  const submissions = submissionRows.slice(0, 50).map((s) => ({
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
       ORDER BY created_at DESC`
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

  const summary = buildProfileSummary({
    completedChallenges: stats.completedChallenges,
    allSubmissions: submissionRows,
    speakingAttempts: speakingRows,
  });

  const recentAttempts = speakingRows.slice(0, 20).map((r) => ({
    id: r.id,
    targetSentence: r.target_sentence,
    spokenText: r.spoken_text,
    language: r.language,
    accuracy: toPct(Number(r.accuracy)),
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
          isMe: st.id === studentRow!.id,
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
        hasEnrolledClass: true,
        ...(accountInfo ? { nis: accountInfo.nis, email: accountInfo.email } : {}),
        totalPoints: stats.totalPoints,
        level: levelInfo.level,
        currentLevelMin: levelInfo.currentLevelMin,
        nextLevelMin: levelInfo.nextLevelMin,
        progressPercent: levelInfo.progressPercent,
      },
      submissions,
      speakingSummary: {
        totalAttempts: summary.speakingAttempts,
        avgAccuracy: summary.avgSpeakingAccuracy,
        recentAttempts,
      },
      summary,
      leaderboardEnabled,
      leaderboard,
    },
    { status: 200 }
  );
}
