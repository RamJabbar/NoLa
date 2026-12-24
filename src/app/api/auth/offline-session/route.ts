import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getActiveJwtClaims,
  OFFLINE_ROLE_TTL_SECONDS,
  setSessionCookie,
} from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, readFirebaseRecord } from '@/lib/db/firebase-store';
import {
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeClass,
  normalizeSession,
  normalizeStudent,
  normalizeStudentAccount,
  normalizeTeacher,
} from '@/lib/db/firebase-utils';
import {
  findLatestStudentEnrollment,
  findLatestStudentEnrollmentAsync,
  toStudentSessionUser,
  toTeacherSessionUser,
  type StudentAccountDbRow,
  type TeacherDbRow,
} from '@/app/api/_lib/auth-service';
import type { OfflineClassSummary } from '@/lib/offline/db';

const bodySchema = z.object({
  fpHash: z.string().trim().min(8).max(64).optional(),
  deviceName: z.string().trim().min(1).max(80).optional(),
});

/**
 * Sliding 7-day offline session refresh (Teacher & Student ONLY).
 * Admin & Superadmin are strictly online-only and rejected with 403.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const claims = await getActiveJwtClaims(request);
  if (!claims) {
    return NextResponse.json({ ok: false, error: 'UNAUTHENTICATED' }, { status: 401 });
  }

  // Strictly block offline sessions for Admin & Superadmin
  if (claims.user.role === 'admin' || claims.user.role === 'superadmin') {
    return NextResponse.json(
      { ok: false, error: 'ADMIN_ONLINE_ONLY', message: 'Akun Admin/Superadmin wajib online.' },
      { status: 403 }
    );
  }

  let parsedBody: z.infer<typeof bodySchema> = {};
  try {
    const raw = await request.text();
    if (raw.trim()) {
      const check = bodySchema.safeParse(JSON.parse(raw));
      if (check.success) parsedBody = check.data;
    }
  } catch {
    // ignore malformed optional body
  }

  const fpHash = parsedBody.fpHash || '';
  const deviceName = parsedBody.deviceName || claims.devName || 'Browser';

  // Soft device binding: a mismatch only refuses the OFFLINE grant.
  // The online session cookie is never cleared here, so users are not randomly logged out.
  if (claims.fpHash && fpHash && claims.fpHash !== fpHash) {
    return NextResponse.json(
      {
        ok: false,
        error: 'DEVICE_MISMATCH',
        message: 'Akses offline terikat ke browser lain. Logout lalu login ulang di perangkat ini untuk memindahkan akses offline.',
      },
      { status: 409 }
    );
  }

  const nowIso = new Date().toISOString();
  const lastLoginAt = claims.lastLoginAt || new Date(claims.iat * 1000).toISOString();
  const useFirebase = isFirebaseDataStore();
  const db = useFirebase ? null : getDb();

  try {
    if (claims.user.role === 'teacher') {
      const row = useFirebase
        ? await readFirebaseRecord<Record<string, unknown>>('teachers', [claims.user.id])
        : (db!
            .prepare('SELECT id, name, email, mapel, preferred_language FROM teachers WHERE id = ?')
            .get(claims.user.id) as
            | Pick<TeacherDbRow, 'id' | 'name' | 'email' | 'mapel' | 'preferred_language'>
            | undefined);

      if (!row) {
        return NextResponse.json({ ok: false, error: 'USER_NOT_FOUND' }, { status: 401 });
      }
      const user = toTeacherSessionUser(normalizeTeacher(row as Record<string, unknown>));

      let classes: OfflineClassSummary[] = [];
      if (useFirebase) {
        const [allClasses, allSessions] = await Promise.all([
          listFirebaseTable<Record<string, unknown>>('classes'),
          listFirebaseTable<Record<string, unknown>>('sessions'),
        ]);
        const sessions = allSessions.map(normalizeSession);
        classes = allClasses
          .map(normalizeClass)
          .filter((c) => c.teacher_id === user.id)
          .map((c) => {
            const active = sessions
              .filter((s) => s.class_id === c.id && s.is_active === 1)
              .sort((a, b) => b.started_at.localeCompare(a.started_at))[0];
            return {
              id: c.id,
              name: c.name,
              classCode: c.class_code,
              activeSessionId: active?.id ?? null,
            };
          });
      } else {
        const rows = db!
          .prepare('SELECT id, name, class_code FROM classes WHERE teacher_id = ? ORDER BY created_at DESC')
          .all(user.id) as Array<{ id: string; name: string; class_code: string }>;
        classes = rows.map((c) => {
          const active = db!
            .prepare(
              'SELECT id FROM sessions WHERE class_id = ? AND is_active = 1 ORDER BY started_at DESC LIMIT 1'
            )
            .get(c.id) as { id: string } | undefined;
          return {
            id: c.id,
            name: c.name,
            classCode: c.class_code,
            activeSessionId: active?.id ?? null,
          };
        });
      }

      const offlineExpiresAt = new Date(Date.now() + OFFLINE_ROLE_TTL_SECONDS * 1000).toISOString();
      const response = NextResponse.json(
        {
          ok: true,
          role: 'teacher',
          user,
          classes,
          deviceName,
          fpHash: claims.fpHash || fpHash,
          lastLoginAt,
          lastOnlineAt: nowIso,
          offlineExpiresAt,
        },
        { status: 200 }
      );
      setSessionCookie(response, user, {
        request,
        ttlSeconds: OFFLINE_ROLE_TTL_SECONDS,
        deviceMeta: {
          fpHash: claims.fpHash || fpHash || undefined,
          devName: deviceName,
          lastLoginAt,
        },
      });
      return response;
    }

    // Student
    if (claims.user.role !== 'student') {
      return NextResponse.json({ ok: false, error: 'INVALID_ROLE' }, { status: 403 });
    }
    const cookieStudent = claims.user;
    let studentUser:
      | (ReturnType<typeof toStudentSessionUser> & {
          className?: string;
          nis?: string | null;
          nisn?: string | null;
          email?: string | null;
          activeSessionId?: string | null;
        })
      | null = null;
    let classes: OfflineClassSummary[] = [];

    if (cookieStudent.accountId) {
      const rawAcct = useFirebase
        ? await readFirebaseRecord<Record<string, unknown>>('student_accounts', [cookieStudent.accountId])
        : (db!
            .prepare('SELECT id, nama, kelas, email, nis FROM student_accounts WHERE id = ?')
            .get(cookieStudent.accountId) as
            | Pick<StudentAccountDbRow, 'id' | 'nama' | 'kelas' | 'email' | 'nis'>
            | undefined);
      if (rawAcct) {
        const acct = normalizeStudentAccount(rawAcct as Record<string, unknown>);
        const enrollment = useFirebase
          ? await findLatestStudentEnrollmentAsync(acct.id, cookieStudent.classId || undefined)
          : findLatestStudentEnrollment(db!, acct.id, cookieStudent.classId || undefined);
        const base = toStudentSessionUser(acct, enrollment);
        studentUser = {
          ...base,
          className: enrollment?.className ?? acct.kelas,
          nis: acct.nis ?? null,
          nisn: acct.nis ?? null,
          email: acct.email ?? null,
          activeSessionId: enrollment?.activeSessionId ?? null,
        };
        if (useFirebase) {
          const [allStudents, allClasses] = await Promise.all([
            listFirebaseTable<Record<string, unknown>>('students'),
            listFirebaseTable<Record<string, unknown>>('classes'),
          ]);
          const clsMap = new Map(allClasses.map(normalizeClass).map((c) => [c.id, c]));
          classes = allStudents
            .map(normalizeStudent)
            .filter((s) => s.account_id === acct.id)
            .map((s) => clsMap.get(s.class_id))
            .filter((c): c is NonNullable<typeof c> => Boolean(c))
            .map((c) => ({ id: c.id, name: c.name, classCode: c.class_code }));
        } else {
          const rows = db!
            .prepare(
              `SELECT c.id, c.name, c.class_code
               FROM students s JOIN classes c ON c.id = s.class_id
               WHERE s.account_id = ?`
            )
            .all(acct.id) as Array<{ id: string; name: string; class_code: string }>;
          classes = rows.map((c) => ({ id: c.id, name: c.name, classCode: c.class_code }));
        }
      }
    }

    if (!studentUser) {
      if (useFirebase) {
        const rawSt = await readFirebaseRecord<Record<string, unknown>>('students', [cookieStudent.id]);
        if (rawSt) {
          const st = normalizeStudent(rawSt);
          const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [st.class_id]);
          if (rawCls) {
            const cls = normalizeClass(rawCls);
            studentUser = {
              ...cookieStudent,
              nickname: st.nickname,
              classId: cls.id,
              classCode: cls.class_code,
              className: cls.name,
            };
            classes = [{ id: cls.id, name: cls.name, classCode: cls.class_code }];
          }
        }
      } else {
        const row = db!
          .prepare(
            `SELECT s.id, s.class_id, s.nickname, c.class_code, c.name AS class_name
             FROM students s JOIN classes c ON c.id = s.class_id WHERE s.id = ?`
          )
          .get(cookieStudent.id) as
          | { id: string; class_id: string; nickname: string; class_code: string; class_name: string }
          | undefined;
        if (row) {
          studentUser = {
            ...cookieStudent,
            nickname: row.nickname,
            classId: row.class_id,
            classCode: row.class_code,
            className: row.class_name,
          };
          classes = [{ id: row.class_id, name: row.class_name, classCode: row.class_code }];
        }
      }
    }

    if (!studentUser) {
      return NextResponse.json({ ok: false, error: 'USER_NOT_FOUND' }, { status: 401 });
    }

    const offlineExpiresAt = new Date(Date.now() + OFFLINE_ROLE_TTL_SECONDS * 1000).toISOString();
    const response = NextResponse.json(
      {
        ok: true,
        role: 'student',
        user: studentUser,
        classes,
        deviceName,
        fpHash: claims.fpHash || fpHash,
        lastLoginAt,
        lastOnlineAt: nowIso,
        offlineExpiresAt,
      },
      { status: 200 }
    );
    setSessionCookie(response, studentUser, {
      request,
      ttlSeconds: OFFLINE_ROLE_TTL_SECONDS,
      deviceMeta: {
        fpHash: claims.fpHash || fpHash || undefined,
        devName: deviceName,
        lastLoginAt,
      },
    });
    return response;
  } catch (err) {
    const fbErr = handleFirebaseRouteError(err);
    if (fbErr) return fbErr;
    throw err;
  }
}
