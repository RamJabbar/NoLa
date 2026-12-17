import { NextResponse } from 'next/server';
import { getActiveJwtClaims } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, readFirebaseRecord } from '@/lib/db/firebase-store';
import {
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeAdminUser,
  normalizeClass,
  normalizeSession,
  normalizeStudent,
  normalizeStudentAccount,
  normalizeTeacher,
} from '@/lib/db/firebase-utils';
import { getStudentPointsAndLevel, getStudentPointsAndLevelAsync } from '@/app/api/_lib/helpers';
import {
  findLatestStudentEnrollment,
  findLatestStudentEnrollmentAsync,
  toAdminSessionUser,
  toStudentSessionUser,
  toTeacherSessionUser,
  type AdminUserDbRow,
  type StudentAccountDbRow,
  type TeacherDbRow,
} from '@/app/api/_lib/auth-service';
import type { AdminSessionUser, StudentSessionUser, TeacherSessionUser } from '@/types';

export async function GET(request: Request): Promise<NextResponse> {
  const claims = await getActiveJwtClaims(request);
  const useFirebase = isFirebaseDataStore();
  const db = useFirebase ? null : getDb();

  let teacher: TeacherSessionUser | null = null;
  let admin: AdminSessionUser | null = null;
  let student:
    | (StudentSessionUser & {
        className: string;
        activeSessionId: string | null;
        totalPoints: number;
        completedChallenges: number;
        level: number;
        currentLevelMin: number;
        nextLevelMin: number;
        progressPercent: number;
      })
    | null = null;

  try {
    if (claims?.user.role === 'admin' || claims?.user.role === 'superadmin') {
      const row = useFirebase
        ? await readFirebaseRecord<Record<string, unknown>>('admin_users', [claims.user.id])
        : (db!
            .prepare('SELECT id, name, email, role FROM admin_users WHERE id = ?')
            .get(claims.user.id) as
            | Pick<AdminUserDbRow, 'id' | 'name' | 'email' | 'role'>
            | undefined);
      if (row) {
        admin = toAdminSessionUser(normalizeAdminUser(row as Record<string, unknown>));
      }
    } else if (claims?.user.role === 'teacher') {
      const row = useFirebase
        ? await readFirebaseRecord<Record<string, unknown>>('teachers', [claims.user.id])
        : (db!
            .prepare('SELECT id, name, email, mapel, preferred_language FROM teachers WHERE id = ?')
            .get(claims.user.id) as
            | Pick<TeacherDbRow, 'id' | 'name' | 'email' | 'mapel' | 'preferred_language'>
            | undefined);
      if (row) {
        teacher = toTeacherSessionUser(normalizeTeacher(row as Record<string, unknown>));
      }
    } else if (claims?.user.role === 'student') {
      const cookieStudent = claims.user;

      if (cookieStudent.accountId) {
        const rawAcct = useFirebase
          ? await readFirebaseRecord<Record<string, unknown>>('student_accounts', [cookieStudent.accountId])
          : (db!
              .prepare('SELECT id, nama, kelas, email, nis FROM student_accounts WHERE id = ?')
              .get(cookieStudent.accountId) as
              | Pick<StudentAccountDbRow, 'id' | 'nama' | 'kelas' | 'email' | 'nis'>
              | undefined);

        if (rawAcct) {
          const accountRow = normalizeStudentAccount(rawAcct as Record<string, unknown>);
          const enrollment = useFirebase
            ? await findLatestStudentEnrollmentAsync(accountRow.id, cookieStudent.classId || undefined)
            : findLatestStudentEnrollment(db!, accountRow.id, cookieStudent.classId || undefined);
          const baseStudent = toStudentSessionUser(accountRow, enrollment);
          const stats = enrollment
            ? useFirebase
              ? await getStudentPointsAndLevelAsync(enrollment.studentRecordId)
              : getStudentPointsAndLevel(enrollment.studentRecordId)
            : {
                totalPoints: 0,
                completedChallenges: 0,
                level: 1,
                currentLevelMin: 0,
                nextLevelMin: 500,
                progressPercent: 0,
              };

          student = {
            ...baseStudent,
            className: enrollment?.className ?? accountRow.kelas,
            activeSessionId: enrollment?.activeSessionId ?? null,
            ...stats,
          };
        }
      }

      if (!student) {
        if (useFirebase) {
          const rawSt = await readFirebaseRecord<Record<string, unknown>>('students', [cookieStudent.id]);
          if (rawSt) {
            const st = normalizeStudent(rawSt);
            const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [st.class_id]);
            if (rawCls) {
              const cls = normalizeClass(rawCls);
              const sessions = (await listFirebaseTable<Record<string, unknown>>('sessions'))
                .map(normalizeSession)
                .filter((s) => s.class_id === cls.id && s.is_active === 1)
                .sort((a, b) => b.started_at.localeCompare(a.started_at));
              const stats = await getStudentPointsAndLevelAsync(st.id);
              student = {
                role: 'student',
                id: st.id,
                classId: st.class_id,
                classCode: cls.class_code,
                nickname: st.nickname,
                className: cls.name,
                activeSessionId: sessions[0]?.id ?? null,
                ...stats,
                isGuru: false,
              };
            }
          }
        } else {
          const row = db!
            .prepare(
              `SELECT s.id, s.class_id, s.nickname, c.class_code, c.name AS class_name
               FROM students s
               JOIN classes c ON c.id = s.class_id
               WHERE s.id = ?`
            )
            .get(cookieStudent.id) as
            | {
                id: string;
                class_id: string;
                nickname: string;
                class_code: string;
                class_name: string;
              }
            | undefined;

          if (row) {
            const activeSession = db!
              .prepare(
                `SELECT id FROM sessions
                 WHERE class_id = ? AND is_active = 1
                 ORDER BY started_at DESC
                 LIMIT 1`
              )
              .get(row.class_id) as { id: string } | undefined;

            const stats = getStudentPointsAndLevel(row.id);

            student = {
              role: 'student',
              id: row.id,
              classId: row.class_id,
              classCode: row.class_code,
              nickname: row.nickname,
              className: row.class_name,
              activeSessionId: activeSession?.id ?? null,
              ...stats,
              isGuru: false,
            };
          }
        }
      }
    }
  } catch (err) {
    const fbErr = handleFirebaseRouteError(err);
    if (fbErr) return fbErr;
    throw err;
  }

  return NextResponse.json(
    {
      teacher,
      student,
      admin,
      isGuru: Boolean(teacher),
      isAdmin: Boolean(admin),
      isSuperAdmin: Boolean(admin?.isSuperAdmin),
      role: admin ? admin.role : teacher ? 'teacher' : student ? 'student' : null,
      expiresAt: claims ? new Date(claims.exp * 1000).toISOString() : null,
    },
    { status: 200 }
  );
}
