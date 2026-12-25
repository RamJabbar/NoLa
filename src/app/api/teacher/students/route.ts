import { NextResponse } from 'next/server';
import { getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable } from '@/lib/db/firebase-store';
import {
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeClass,
  normalizeSpeakingAttempt,
  normalizeStudent,
  normalizeStudentAccount,
  normalizeSubmission,
} from '@/lib/db/firebase-utils';
import { calculateStudentLevel } from '@/lib/logic/scoring';
import { jsonError } from '@/app/api/_lib/helpers';
import type { LanguageCode } from '@/types';

const toPct = (v: number): number =>
  Math.min(100, Math.max(0, v <= 1 ? Math.round(v * 100) : Math.round(v)));

export async function GET(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk melihat daftar siswa.', 401);
  }

  const url = new URL(request.url);
  const classIdFilter = url.searchParams.get('classId')?.trim() || '';
  const query = url.searchParams.get('q')?.trim().toLowerCase() || '';

  try {
    let classes: Array<{
      id: string;
      name: string;
      classCode: string;
      language: LanguageCode;
    }> = [];

    let rawStudents: Array<{
      id: string;
      class_id: string;
      nickname: string;
      created_at: string;
      account_id: string | null;
      account_nama: string | null;
      account_nis: string | null;
      account_kelas: string | null;
      account_email: string | null;
    }> = [];

    let submissions: Array<{
      student_id: string;
      challenge_id: string;
      score: number;
      points_awarded: number;
    }> = [];

    let speaking: Array<{
      student_id: string | null;
      accuracy: number;
    }> = [];

    if (isFirebaseDataStore()) {
      const [fbClasses, fbStudents, fbAccounts, fbSubs, fbSpeaking] = await Promise.all([
        listFirebaseTable<Record<string, unknown>>('classes'),
        listFirebaseTable<Record<string, unknown>>('students'),
        listFirebaseTable<Record<string, unknown>>('student_accounts'),
        listFirebaseTable<Record<string, unknown>>('submissions'),
        listFirebaseTable<Record<string, unknown>>('speaking_attempts'),
      ]);

      const teacherClasses = fbClasses
        .map(normalizeClass)
        .filter((c) => c.teacher_id === teacher.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));

      classes = teacherClasses.map((c) => ({
        id: c.id,
        name: c.name,
        classCode: c.class_code,
        language: c.language,
      }));

      const allowedClassIds = new Set(teacherClasses.map((c) => c.id));
      const accountById = new Map(
        fbAccounts.map(normalizeStudentAccount).map((a) => [a.id, a])
      );

      rawStudents = fbStudents
        .map(normalizeStudent)
        .filter((s) => allowedClassIds.has(s.class_id))
        .filter((s) => !classIdFilter || s.class_id === classIdFilter)
        .map((s) => {
          const acct = s.account_id ? accountById.get(s.account_id) : undefined;
          return {
            id: s.id,
            class_id: s.class_id,
            nickname: s.nickname,
            created_at: s.created_at,
            account_id: s.account_id,
            account_nama: acct?.nama ?? null,
            account_nis: acct?.nis ?? null,
            account_kelas: acct?.kelas ?? null,
            account_email: acct?.email ?? null,
          };
        });

      const studentIds = new Set(rawStudents.map((s) => s.id));
      submissions = fbSubs
        .map(normalizeSubmission)
        .filter((s) => studentIds.has(s.student_id))
        .map((s) => ({
          student_id: s.student_id,
          challenge_id: s.challenge_id,
          score: Number(s.score),
          points_awarded: Number(s.points_awarded),
        }));

      speaking = fbSpeaking
        .map(normalizeSpeakingAttempt)
        .filter((r) => r.student_id && studentIds.has(r.student_id))
        .map((r) => ({
          student_id: r.student_id,
          accuracy: Number(r.accuracy),
        }));
    } else {
      const db = getDb();
      const sqlClasses = db
        .prepare(
          `SELECT id, name, class_code, language
           FROM classes
           WHERE teacher_id = ?
           ORDER BY created_at DESC`
        )
        .all(teacher.id) as Array<{
        id: string;
        name: string;
        class_code: string;
        language: LanguageCode;
      }>;

      classes = sqlClasses.map((c) => ({
        id: c.id,
        name: c.name,
        classCode: c.class_code,
        language: c.language,
      }));

      if (sqlClasses.length > 0) {
        const params: string[] = [teacher.id];
        let extraWhere = '';
        if (classIdFilter) {
          extraWhere = ' AND c.id = ?';
          params.push(classIdFilter);
        }

        rawStudents = db
          .prepare(
            `SELECT s.id, s.class_id, s.nickname, s.created_at, s.account_id,
                    a.nama AS account_nama, a.nis AS account_nis,
                    a.kelas AS account_kelas, a.email AS account_email
             FROM students s
             INNER JOIN classes c ON c.id = s.class_id
             LEFT JOIN student_accounts a ON a.id = s.account_id
             WHERE c.teacher_id = ?${extraWhere}
             ORDER BY s.created_at DESC`
          )
          .all(...params) as typeof rawStudents;

        submissions = db
          .prepare(
            `SELECT sub.student_id, sub.challenge_id, sub.score, sub.points_awarded
             FROM submissions sub
             INNER JOIN classes c ON c.id = sub.class_id
             WHERE c.teacher_id = ?`
          )
          .all(teacher.id) as typeof submissions;

        speaking = db
          .prepare(
            `SELECT sp.student_id, sp.accuracy
             FROM speaking_attempts sp
             INNER JOIN classes c ON c.id = sp.class_id
             WHERE c.teacher_id = ? AND sp.student_id IS NOT NULL`
          )
          .all(teacher.id) as typeof speaking;
      }
    }

    const classById = new Map(classes.map((c) => [c.id, c]));

    const subsByStudent = new Map<string, typeof submissions>();
    for (const sub of submissions) {
      const arr = subsByStudent.get(sub.student_id) ?? [];
      arr.push(sub);
      subsByStudent.set(sub.student_id, arr);
    }

    const speakingByStudent = new Map<string, number[]>();
    for (const sp of speaking) {
      if (!sp.student_id) continue;
      const arr = speakingByStudent.get(sp.student_id) ?? [];
      arr.push(toPct(sp.accuracy));
      speakingByStudent.set(sp.student_id, arr);
    }

    let items = rawStudents.map((s) => {
      const cls = classById.get(s.class_id);
      const mySubs = subsByStudent.get(s.id) ?? [];
      const bestByChallenge = new Map<string, number>();
      for (const sub of mySubs) {
        const prev = bestByChallenge.get(sub.challenge_id) ?? -1;
        if (sub.points_awarded > prev) {
          bestByChallenge.set(sub.challenge_id, sub.points_awarded);
        }
      }
      const totalPoints = Array.from(bestByChallenge.values()).reduce((sum, p) => sum + p, 0);
      const lv = calculateStudentLevel(totalPoints);
      const avgScore =
        mySubs.length > 0
          ? Math.round(mySubs.reduce((sum, sub) => sum + Number(sub.score), 0) / mySubs.length)
          : 0;

      const mySp = speakingByStudent.get(s.id) ?? [];
      const avgSpeakingAccuracy =
        mySp.length > 0
          ? Math.round(mySp.reduce((sum, a) => sum + a, 0) / mySp.length)
          : 0;

      const linked = Boolean(s.account_id && s.account_nama);
      return {
        studentId: s.id,
        nickname: s.nickname,
        classId: s.class_id,
        className: cls?.name ?? '',
        classCode: cls?.classCode ?? '',
        language: cls?.language ?? 'id',
        joinedAt: s.created_at,
        level: lv.level,
        totalPoints,
        completedChallenges: bestByChallenge.size,
        totalSubmissions: mySubs.length,
        avgScore,
        speakingAttempts: mySp.length,
        avgSpeakingAccuracy,
        account: {
          linked,
          accountId: linked ? s.account_id : null,
          fullName: linked ? s.account_nama : null,
          nis: linked ? s.account_nis : null,
          kelas: linked ? s.account_kelas : null,
          email: linked ? s.account_email : null,
        },
      };
    });

    if (query) {
      items = items.filter((it) => {
        const hay = [
          it.nickname,
          it.className,
          it.classCode,
          it.account.fullName ?? '',
          it.account.nis ?? '',
          it.account.kelas ?? '',
          it.account.email ?? '',
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(query);
      });
    }

    items.sort(
      (a, b) =>
        b.totalPoints - a.totalPoints ||
        a.nickname.localeCompare(b.nickname)
    );

    const registeredCount = items.filter((i) => i.account.linked).length;
    return NextResponse.json(
      {
        classes,
        summary: {
          totalStudents: items.length,
          registeredCount,
          guestCount: items.length - registeredCount,
        },
        students: items,
      },
      { status: 200 }
    );
  } catch (err) {
    if (isFirebaseDataStore()) {
      const fbErr = handleFirebaseRouteError(err);
      if (fbErr) return fbErr;
    }
    return jsonError('Gagal memuat daftar siswa.', 500);
  }
}
