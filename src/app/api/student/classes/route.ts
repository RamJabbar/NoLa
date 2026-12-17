import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getStudentSession, setSessionCookie } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, readFirebaseRecord, transactFirebase } from '@/lib/db/firebase-store';
import {
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeClass,
  normalizeSession,
  normalizeStudent,
  normalizeStudentAccount,
  snapPut,
} from '@/lib/db/firebase-utils';
import { jsonError, parseJsonBody } from '@/app/api/_lib/helpers';
import { toStudentSessionUser, type StudentAccountDbRow } from '@/app/api/_lib/auth-service';
import type { LanguageCode, StudentSessionUser } from '@/types';

export interface StudentEnrolledClassItem {
  studentRecordId: string;
  classId: string;
  className: string;
  classCode: string;
  description: string;
  language: LanguageCode;
  nickname: string;
  activeSessionId: string | null;
  activeSessionTitle: string | null;
  isCurrent: boolean;
  updatedAt: string;
}

const switchClassSchema = z.object({
  classId: z.string().trim().min(1, 'ID kelas wajib diisi.').max(120),
});

export async function GET(request: Request): Promise<NextResponse> {
  const studentSession = await getStudentSession(request);
  if (!studentSession) {
    return jsonError('Masuk sebagai siswa untuk melihat daftar kelas.', 401);
  }

  const useFirebase = isFirebaseDataStore();

  try {
    if (useFirebase) {
      const [rawStudents, rawClasses, rawSessions] = await Promise.all([
        listFirebaseTable<Record<string, unknown>>('students'),
        listFirebaseTable<Record<string, unknown>>('classes'),
        listFirebaseTable<Record<string, unknown>>('sessions'),
      ]);

      const classMap = new Map(
        rawClasses.map((c) => {
          const cls = normalizeClass(c);
          return [cls.id, cls];
        })
      );

      const activeSessionsByClass = new Map<string, { id: string; title: string }>();
      for (const s of rawSessions
        .map(normalizeSession)
        .filter((sess) => sess.is_active === 1)
        .sort((a, b) => b.started_at.localeCompare(a.started_at))) {
        if (!activeSessionsByClass.has(s.class_id)) {
          activeSessionsByClass.set(s.class_id, { id: s.id, title: s.title });
        }
      }

      const matchingStudents = rawStudents
        .map(normalizeStudent)
        .filter((st) =>
          studentSession.accountId
            ? st.account_id === studentSession.accountId || st.id === studentSession.id
            : st.id === studentSession.id
        )
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

      const seenClasses = new Set<string>();
      const classes: StudentEnrolledClassItem[] = [];

      for (const st of matchingStudents) {
        if (seenClasses.has(st.class_id)) continue;
        const cls = classMap.get(st.class_id);
        if (!cls) continue;
        seenClasses.add(st.class_id);
        const activeSess = activeSessionsByClass.get(cls.id) ?? null;
        classes.push({
          studentRecordId: st.id,
          classId: cls.id,
          className: cls.name,
          classCode: cls.class_code,
          description: cls.description,
          language: cls.language,
          nickname: st.nickname,
          activeSessionId: activeSess?.id ?? null,
          activeSessionTitle: activeSess?.title ?? null,
          isCurrent: cls.id === studentSession.classId,
          updatedAt: st.updated_at,
        });
      }

      return NextResponse.json(
        {
          hasAccount: Boolean(studentSession.accountId),
          activeClassId: studentSession.classId || null,
          classes,
        },
        { status: 200 }
      );
    }

    const db = getDb();
    const rows = (
      studentSession.accountId
        ? db
            .prepare(
              `SELECT s.id AS student_record_id, s.nickname, s.updated_at,
                      c.id AS class_id, c.name AS class_name, c.class_code, c.description, c.language,
                      (SELECT sess.id FROM sessions sess WHERE sess.class_id = c.id AND sess.is_active = 1 ORDER BY sess.started_at DESC LIMIT 1) AS active_session_id,
                      (SELECT sess.title FROM sessions sess WHERE sess.class_id = c.id AND sess.is_active = 1 ORDER BY sess.started_at DESC LIMIT 1) AS active_session_title
               FROM students s
               JOIN classes c ON c.id = s.class_id
               WHERE s.account_id = ? OR s.id = ?
               ORDER BY s.updated_at DESC`
            )
            .all(studentSession.accountId, studentSession.id)
        : db
            .prepare(
              `SELECT s.id AS student_record_id, s.nickname, s.updated_at,
                      c.id AS class_id, c.name AS class_name, c.class_code, c.description, c.language,
                      (SELECT sess.id FROM sessions sess WHERE sess.class_id = c.id AND sess.is_active = 1 ORDER BY sess.started_at DESC LIMIT 1) AS active_session_id,
                      (SELECT sess.title FROM sessions sess WHERE sess.class_id = c.id AND sess.is_active = 1 ORDER BY sess.started_at DESC LIMIT 1) AS active_session_title
               FROM students s
               JOIN classes c ON c.id = s.class_id
               WHERE s.id = ?
               ORDER BY s.updated_at DESC`
            )
            .all(studentSession.id)
    ) as Array<{
      student_record_id: string;
      nickname: string;
      updated_at: string;
      class_id: string;
      class_name: string;
      class_code: string;
      description: string;
      language: LanguageCode;
      active_session_id: string | null;
      active_session_title: string | null;
    }>;

    const seenClasses = new Set<string>();
    const classes: StudentEnrolledClassItem[] = [];
    for (const r of rows) {
      if (seenClasses.has(r.class_id)) continue;
      seenClasses.add(r.class_id);
      classes.push({
        studentRecordId: r.student_record_id,
        classId: r.class_id,
        className: r.class_name,
        classCode: r.class_code,
        description: r.description ?? '',
        language: r.language,
        nickname: r.nickname,
        activeSessionId: r.active_session_id ?? null,
        activeSessionTitle: r.active_session_title ?? null,
        isCurrent: r.class_id === studentSession.classId,
        updatedAt: r.updated_at,
      });
    }

    return NextResponse.json(
      {
        hasAccount: Boolean(studentSession.accountId),
        activeClassId: studentSession.classId || null,
        classes,
      },
      { status: 200 }
    );
  } catch (err) {
    const fbErr = handleFirebaseRouteError(err);
    if (fbErr) return fbErr;
    throw err;
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  const studentSession = await getStudentSession(request);
  if (!studentSession) {
    return jsonError('Masuk sebagai siswa untuk berpindah kelas.', 401);
  }

  const parsed = await parseJsonBody(request, switchClassSchema);
  if (!parsed.ok) return parsed.response;

  const targetClassId = parsed.data.classId;
  const useFirebase = isFirebaseDataStore();

  try {
    let targetStudentRecordId = '';
    let targetNickname = studentSession.nickname;
    let targetClassName = '';
    let targetClassCode = '';
    let accountRow: Pick<StudentAccountDbRow, 'id' | 'nama' | 'kelas' | 'email' | 'nis'> | null =
      null;

    if (useFirebase) {
      const [rawStudents, rawClass, rawAccount] = await Promise.all([
        listFirebaseTable<Record<string, unknown>>('students'),
        readFirebaseRecord<Record<string, unknown>>('classes', [targetClassId]),
        studentSession.accountId
          ? readFirebaseRecord<Record<string, unknown>>('student_accounts', [
              studentSession.accountId,
            ])
          : Promise.resolve(null),
      ]);

      if (!rawClass) {
        return jsonError('Kelas tidak ditemukan.', 404);
      }
      const cls = normalizeClass(rawClass);
      const matched = rawStudents
        .map(normalizeStudent)
        .find(
          (st) =>
            st.class_id === cls.id &&
            (studentSession.accountId
              ? st.account_id === studentSession.accountId || st.id === studentSession.id
              : st.id === studentSession.id)
        );

      if (!matched) {
        return jsonError('Anda belum terdaftar di kelas ini.', 403);
      }

      targetStudentRecordId = matched.id;
      targetNickname = matched.nickname;
      targetClassName = cls.name;
      targetClassCode = cls.class_code;
      const now = new Date().toISOString();
      await transactFirebase((snap) => {
        snapPut(snap, 'students', [matched.id], {
          ...matched,
          updated_at: now,
        } as unknown as Record<string, unknown>);
      });
      if (rawAccount) {
        accountRow = normalizeStudentAccount(rawAccount);
      }
    } else {
      const db = getDb();
      const row = (
        studentSession.accountId
          ? db
              .prepare(
                `SELECT s.id AS student_record_id, s.nickname, c.id AS class_id, c.name AS class_name, c.class_code
                 FROM students s
                 JOIN classes c ON c.id = s.class_id
                 WHERE c.id = ? AND (s.account_id = ? OR s.id = ?)
                 LIMIT 1`
              )
              .get(targetClassId, studentSession.accountId, studentSession.id)
          : db
              .prepare(
                `SELECT s.id AS student_record_id, s.nickname, c.id AS class_id, c.name AS class_name, c.class_code
                 FROM students s
                 JOIN classes c ON c.id = s.class_id
                 WHERE c.id = ? AND s.id = ?
                 LIMIT 1`
              )
              .get(targetClassId, studentSession.id)
      ) as
        | {
            student_record_id: string;
            nickname: string;
            class_id: string;
            class_name: string;
            class_code: string;
          }
        | undefined;

      if (!row) {
        return jsonError('Anda belum terdaftar di kelas ini.', 403);
      }

      targetStudentRecordId = row.student_record_id;
      targetNickname = row.nickname;
      targetClassName = row.class_name;
      targetClassCode = row.class_code;
      db.prepare('UPDATE students SET updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        row.student_record_id
      );

      if (studentSession.accountId) {
        const acct = db
          .prepare('SELECT id, nama, kelas, email, nis FROM student_accounts WHERE id = ?')
          .get(studentSession.accountId) as
          | Pick<StudentAccountDbRow, 'id' | 'nama' | 'kelas' | 'email' | 'nis'>
          | undefined;
        if (acct) accountRow = acct;
      }
    }

    const updatedUser: StudentSessionUser = accountRow
      ? toStudentSessionUser(accountRow, {
          studentRecordId: targetStudentRecordId,
          classId: targetClassId,
          classCode: targetClassCode,
          className: targetClassName,
          nickname: targetNickname,
          activeSessionId: null,
        })
      : {
          role: 'student',
          id: targetStudentRecordId,
          nickname: targetNickname,
          classId: targetClassId,
          classCode: targetClassCode,
          isGuru: false,
        };

    const scratch = NextResponse.json({}, { status: 200 });
    const issued = setSessionCookie(scratch, updatedUser, { request });

    const response = NextResponse.json(
      {
        ok: true,
        classId: targetClassId,
        className: targetClassName,
        classCode: targetClassCode,
        redirectTo: `/app/class/${encodeURIComponent(targetClassId)}`,
        student: updatedUser,
      },
      { status: 200 }
    );
    setSessionCookie(response, updatedUser, {
      request,
      token: issued.token,
      ttlSeconds: issued.expiresIn,
    });
    return response;
  } catch (err) {
    const fbErr = handleFirebaseRouteError(err);
    if (fbErr) return fbErr;
    throw err;
  }
}
