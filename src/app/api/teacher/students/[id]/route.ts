import { NextResponse } from 'next/server';
import { getTeacherSession } from '@/lib/auth';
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
      if (prev) prev.count += 1;
      else counts.set(key, { word: cleaned, count: 1 });
    }
  }
  return Array.from(counts.values())
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
    .slice(0, 10);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk melihat profil siswa.', 401);
  }

  const { id } = await context.params;
  const studentId = decodeURIComponent(id || '').trim();
  if (!studentId) {
    return jsonError('ID siswa tidak valid.', 400);
  }

  try {
    let st: {
      id: string;
      class_id: string;
      nickname: string;
      account_id: string | null;
      created_at: string;
    } | null = null;

    let cls: {
      id: string;
      teacher_id: string;
      name: string;
      class_code: string;
      language: LanguageCode;
    } | null = null;

    let account: {
      linked: boolean;
      fullName: string | null;
      nis: string | null;
      kelas: string | null;
      email: string | null;
      createdAt: string | null;
    } = {
      linked: false,
      fullName: null,
      nis: null,
      kelas: null,
      email: null,
      createdAt: null,
    };

    let otherEnrollments: Array<{
      studentId: string;
      classId: string;
      className: string;
      classCode: string;
    }> = [];

    let classSubmissions: Array<{
      id: string;
      student_id: string;
      challenge_id: string;
      attempt_number: number;
      score: number;
      max_score: number;
      points_awarded: number;
      submitted_at: string;
    }> = [];

    let challengeMap = new Map<
      string,
      { id: string; title: string; difficulty: Difficulty; language: LanguageCode }
    >();

    let mySpeaking: Array<{
      id: string;
      language: LanguageCode;
      target_sentence: string;
      spoken_text: string;
      accuracy: number;
      wrong_words_json: string;
      feedback_key: string;
      created_at: string;
    }> = [];

    let classStudentList: Array<{ id: string; nickname: string }> = [];

    if (isFirebaseDataStore()) {
      const rawSt = await readFirebaseRecord<Record<string, unknown>>('students', [studentId]);
      if (!rawSt) return jsonError('Siswa tidak ditemukan.', 404);
      const normSt = normalizeStudent(rawSt);

      const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [normSt.class_id]);
      if (!rawCls) return jsonError('Kelas siswa tidak ditemukan.', 404);
      const normCls = normalizeClass(rawCls);

      if (normCls.teacher_id !== teacher.id) {
        return jsonError('Anda tidak memiliki izin melihat profil siswa dari kelas guru lain.', 403);
      }

      st = normSt;
      cls = normCls;

      const [rawAcct, fbClasses, fbStudents, fbSubs, fbChallenges, fbSpeaking] = await Promise.all([
        st.account_id
          ? readFirebaseRecord<Record<string, unknown>>('student_accounts', [st.account_id])
          : Promise.resolve(null),
        listFirebaseTable<Record<string, unknown>>('classes'),
        listFirebaseTable<Record<string, unknown>>('students'),
        listFirebaseTable<Record<string, unknown>>('submissions'),
        listFirebaseTable<Record<string, unknown>>('challenges'),
        listFirebaseTable<Record<string, unknown>>('speaking_attempts'),
      ]);

      if (rawAcct) {
        const na = normalizeStudentAccount(rawAcct);
        account = {
          linked: true,
          fullName: na.nama,
          nis: na.nis,
          kelas: na.kelas,
          email: na.email,
          createdAt: na.created_at,
        };
      }

      const teacherClassMap = new Map(
        fbClasses
          .map(normalizeClass)
          .filter((c) => c.teacher_id === teacher.id)
          .map((c) => [c.id, c])
      );

      if (st.account_id) {
        otherEnrollments = fbStudents
          .map(normalizeStudent)
          .filter(
            (other) =>
              other.account_id === st!.account_id &&
              other.id !== st!.id &&
              teacherClassMap.has(other.class_id)
          )
          .map((other) => {
            const c = teacherClassMap.get(other.class_id)!;
            return {
              studentId: other.id,
              classId: c.id,
              className: c.name,
              classCode: c.class_code,
            };
          });
      }

      classStudentList = fbStudents
        .map(normalizeStudent)
        .filter((cs) => cs.class_id === cls!.id)
        .map((cs) => ({ id: cs.id, nickname: cs.nickname }));

      classSubmissions = fbSubs
        .map(normalizeSubmission)
        .filter((s) => s.class_id === cls!.id);

      challengeMap = new Map(
        fbChallenges
          .map(normalizeChallenge)
          .filter((ch) => ch.class_id === cls!.id)
          .map((ch) => [
            ch.id,
            {
              id: ch.id,
              title: ch.title,
              difficulty: ch.difficulty,
              language: ch.language,
            },
          ])
      );

      mySpeaking = fbSpeaking
        .map(normalizeSpeakingAttempt)
        .filter((r) => r.student_id === st!.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    } else {
      const db = getDb();
      const row = db
        .prepare(
          `SELECT s.id, s.class_id, s.nickname, s.account_id, s.created_at,
                  c.teacher_id, c.name AS class_name, c.class_code, c.language AS class_language
           FROM students s
           INNER JOIN classes c ON c.id = s.class_id
           WHERE s.id = ?`
        )
        .get(studentId) as
        | {
            id: string;
            class_id: string;
            nickname: string;
            account_id: string | null;
            created_at: string;
            teacher_id: string;
            class_name: string;
            class_code: string;
            class_language: LanguageCode;
          }
        | undefined;

      if (!row) return jsonError('Siswa tidak ditemukan.', 404);
      if (row.teacher_id !== teacher.id) {
        return jsonError('Anda tidak memiliki izin melihat profil siswa dari kelas guru lain.', 403);
      }

      st = {
        id: row.id,
        class_id: row.class_id,
        nickname: row.nickname,
        account_id: row.account_id,
        created_at: row.created_at,
      };
      cls = {
        id: row.class_id,
        teacher_id: row.teacher_id,
        name: row.class_name,
        class_code: row.class_code,
        language: row.class_language,
      };

      if (st.account_id) {
        const acctRow = db
          .prepare(
            `SELECT nama, nis, kelas, email, created_at
             FROM student_accounts
             WHERE id = ?`
          )
          .get(st.account_id) as
          | { nama: string; nis: string; kelas: string; email: string | null; created_at: string }
          | undefined;

        if (acctRow) {
          account = {
            linked: true,
            fullName: acctRow.nama,
            nis: acctRow.nis,
            kelas: acctRow.kelas,
            email: acctRow.email,
            createdAt: acctRow.created_at,
          };
        }

        const otherRows = db
          .prepare(
            `SELECT s.id AS studentId, c.id AS classId, c.name AS className, c.class_code AS classCode
             FROM students s
             INNER JOIN classes c ON c.id = s.class_id
             WHERE s.account_id = ? AND s.id != ? AND c.teacher_id = ?`
          )
          .all(st.account_id, st.id, teacher.id) as typeof otherEnrollments;
        otherEnrollments = otherRows;
      }

      classStudentList = db
        .prepare('SELECT id, nickname FROM students WHERE class_id = ?')
        .all(cls.id) as typeof classStudentList;

      classSubmissions = db
        .prepare(
          `SELECT id, student_id, challenge_id, attempt_number, score, max_score, points_awarded, submitted_at
           FROM submissions
           WHERE class_id = ?`
        )
        .all(cls.id) as typeof classSubmissions;

      const chRows = db
        .prepare('SELECT id, title, difficulty, language FROM challenges WHERE class_id = ?')
        .all(cls.id) as Array<{
        id: string;
        title: string;
        difficulty: Difficulty;
        language: LanguageCode;
      }>;
      challengeMap = new Map(chRows.map((ch) => [ch.id, ch]));

      mySpeaking = db
        .prepare(
          `SELECT id, language, target_sentence, spoken_text, accuracy, wrong_words_json, feedback_key, created_at
           FROM speaking_attempts
           WHERE student_id = ?
           ORDER BY created_at DESC`
        )
        .all(st.id) as typeof mySpeaking;
    }

    const stats = getStudentPointsAndLevelFromSubmissions(st.id, classSubmissions);
    const levelInfo = calculateStudentLevel(stats.totalPoints);

    const ranked = classStudentList
      .map((cs) => ({
        id: cs.id,
        nickname: cs.nickname,
        points: getStudentPointsAndLevelFromSubmissions(cs.id, classSubmissions).totalPoints,
      }))
      .sort((a, b) => b.points - a.points || a.nickname.localeCompare(b.nickname));
    const rankIndex = ranked.findIndex((r) => r.id === st!.id);
    const classRank = rankIndex >= 0 ? rankIndex + 1 : null;

    const myAllSubs = classSubmissions
      .filter((s) => s.student_id === st!.id)
      .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));

    const submissions = myAllSubs.slice(0, 50).map((s) => {
      const ch = challengeMap.get(s.challenge_id);
      return {
        id: s.id,
        challengeId: s.challenge_id,
        challengeTitle: ch?.title ?? 'Tantangan',
        difficulty: ch?.difficulty ?? 'easy',
        language: ch?.language ?? cls!.language,
        attemptNumber: s.attempt_number,
        score: Math.round(Number(s.score)),
        maxScore: Math.round(Number(s.max_score)),
        pointsAwarded: Number(s.points_awarded),
        submittedAt: s.submitted_at,
      };
    });

    const totalSubmissions = myAllSubs.length;
    const avgChallengeScore =
      totalSubmissions > 0
        ? Math.round(myAllSubs.reduce((acc, s) => acc + Math.round(Number(s.score)), 0) / totalSubmissions)
        : 0;
    const bestChallengeScore =
      totalSubmissions > 0
        ? Math.max(...myAllSubs.map((s) => Math.round(Number(s.score))))
        : 0;

    const speakingAttemptsCount = mySpeaking.length;
    const avgSpeakingAccuracy =
      speakingAttemptsCount > 0
        ? Math.round(mySpeaking.reduce((acc, r) => acc + toPct(Number(r.accuracy)), 0) / speakingAttemptsCount)
        : 0;

    const recentAttempts = mySpeaking.slice(0, 30).map((r) => ({
      id: r.id,
      language: r.language,
      targetSentence: r.target_sentence,
      spokenText: r.spoken_text,
      accuracy: toPct(Number(r.accuracy)),
      wrongWords: safeJsonParse<string[]>(r.wrong_words_json, []),
      feedbackKey: r.feedback_key,
      createdAt: r.created_at,
    }));

    return NextResponse.json(
      {
        student: {
          id: st.id,
          nickname: st.nickname,
          classId: cls.id,
          className: cls.name,
          classCode: cls.class_code,
          language: cls.language,
          joinedAt: st.created_at,
          totalPoints: stats.totalPoints,
          level: levelInfo.level,
          currentLevelMin: levelInfo.currentLevelMin,
          nextLevelMin: levelInfo.nextLevelMin,
          progressPercent: levelInfo.progressPercent,
          classRank,
          classSize: classStudentList.length,
          account,
        },
        otherEnrollments,
        summary: {
          completedChallenges: stats.completedChallenges,
          totalSubmissions,
          avgChallengeScore,
          bestChallengeScore,
          speakingAttempts: speakingAttemptsCount,
          avgSpeakingAccuracy,
          topMissedWords: buildTopMissedWords(mySpeaking),
        },
        submissions,
        speakingSummary: {
          totalAttempts: speakingAttemptsCount,
          avgAccuracy: avgSpeakingAccuracy,
          recentAttempts,
        },
      },
      { status: 200 }
    );
  } catch (err) {
    if (isFirebaseDataStore()) {
      const fbErr = handleFirebaseRouteError(err);
      if (fbErr) return fbErr;
    }
    return jsonError('Gagal memuat profil siswa.', 500);
  }
}
