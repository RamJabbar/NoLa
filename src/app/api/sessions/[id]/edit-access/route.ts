import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBothSessions } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { transactFirebase } from '@/lib/db/firebase-store';
import {
  FirebaseDomainError,
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeClass,
  normalizeSession,
  normalizeStudent,
  snapGet,
  snapPut,
} from '@/lib/db/firebase-utils';
import {
  emitToSession,
  jsonError,
  parseJsonBody,
  safeJsonParse,
} from '@/app/api/_lib/helpers';
import type { EditAccessRequest } from '@/types';

const editAccessSchema = z.object({
  action: z.enum(['request', 'grant', 'revoke']),
  studentId: z.string().trim().min(1).max(80).optional(),
});

interface SessionEditAccessRow {
  id: string;
  class_id: string;
  teacher_id: string;
  edit_lock_student_id: string | null;
  edit_requests_json: string;
}

const MAX_EDIT_REQUESTS = 50;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const { teacher, student } = await getBothSessions(request);

  const parsed = await parseJsonBody(request, editAccessSchema);
  if (!parsed.ok) return parsed.response;

  if (isFirebaseDataStore()) {
    try {
      const now = new Date().toISOString();
      const result = await transactFirebase((snap) => {
        const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [id]);
        if (!rawSess) {
          throw new FirebaseDomainError(404, 'SESSION_NOT_FOUND', 'Sesi kelas tidak ditemukan.');
        }
        const row = normalizeSession(rawSess);
        const rawCls = snapGet<Record<string, unknown>>(snap, 'classes', [row.class_id]);
        if (!rawCls) {
          throw new FirebaseDomainError(404, 'SESSION_NOT_FOUND', 'Sesi kelas tidak ditemukan.');
        }
        const cls = normalizeClass(rawCls);

        const existingRequests = safeJsonParse<EditAccessRequest[]>(row.edit_requests_json, []);
        let nextLock = row.edit_lock_student_id;
        let nextRequests = existingRequests;

        if (parsed.data.action === 'request') {
          if (!student) {
            throw new FirebaseDomainError(
              401,
              'UNAUTHORIZED',
              'Masuk sebagai siswa untuk meminta izin edit papan.'
            );
          }
          if (student.classId !== row.class_id) {
            throw new FirebaseDomainError(
              403,
              'FORBIDDEN',
              'Anda tidak terdaftar di kelas untuk sesi ini.'
            );
          }
          if (row.edit_lock_student_id !== student.id) {
            const filtered = existingRequests.filter((r) => r.studentId !== student.id);
            filtered.push({
              studentId: student.id,
              nickname: student.nickname,
              requestedAt: now,
            });
            nextRequests = filtered.slice(-MAX_EDIT_REQUESTS);
            snapPut(snap, 'sessions', [row.id], {
              ...row,
              edit_requests_json: JSON.stringify(nextRequests),
              updated_at: now,
            });
          }
        } else if (parsed.data.action === 'grant') {
          if (!teacher) {
            throw new FirebaseDomainError(
              401,
              'UNAUTHORIZED',
              'Masuk sebagai guru untuk memberikan izin edit papan.'
            );
          }
          if (teacher.id !== cls.teacher_id) {
            throw new FirebaseDomainError(
              403,
              'FORBIDDEN',
              'Hanya guru pemilik kelas yang dapat memberikan izin edit.'
            );
          }
          if (!parsed.data.studentId) {
            throw new FirebaseDomainError(
              400,
              'MISSING_STUDENT_ID',
              'studentId wajib diisi untuk memberikan izin edit.'
            );
          }
          const rawSt = snapGet<Record<string, unknown>>(snap, 'students', [parsed.data.studentId]);
          const st = rawSt ? normalizeStudent(rawSt) : null;
          if (!st || st.class_id !== row.class_id) {
            throw new FirebaseDomainError(
              404,
              'STUDENT_NOT_FOUND',
              'Siswa penerima izin edit tidak ditemukan di kelas ini.'
            );
          }
          nextLock = parsed.data.studentId;
          nextRequests = existingRequests.filter((r) => r.studentId !== parsed.data.studentId);
          snapPut(snap, 'sessions', [row.id], {
            ...row,
            edit_lock_student_id: nextLock,
            edit_requests_json: JSON.stringify(nextRequests),
            updated_at: now,
          });
        } else {
          if (!teacher) {
            throw new FirebaseDomainError(
              401,
              'UNAUTHORIZED',
              'Masuk sebagai guru untuk mencabut izin edit papan.'
            );
          }
          if (teacher.id !== cls.teacher_id) {
            throw new FirebaseDomainError(
              403,
              'FORBIDDEN',
              'Hanya guru pemilik kelas yang dapat mencabut izin edit.'
            );
          }
          const targetId = parsed.data.studentId;
          nextLock =
            !targetId || row.edit_lock_student_id === targetId
              ? null
              : row.edit_lock_student_id;
          nextRequests = targetId
            ? existingRequests.filter((r) => r.studentId !== targetId)
            : existingRequests;
          snapPut(snap, 'sessions', [row.id], {
            ...row,
            edit_lock_student_id: nextLock,
            edit_requests_json: JSON.stringify(nextRequests),
            updated_at: now,
          });
        }

        return {
          sessionId: row.id,
          editLockStudentId: nextLock,
          editRequests: nextRequests,
        };
      });

      emitToSession(result.sessionId, 'edit_access_state', {
        sessionId: result.sessionId,
        editLockStudentId: result.editLockStudentId,
        editRequests: result.editRequests,
      });

      return NextResponse.json(
        {
          editLockStudentId: result.editLockStudentId,
          editRequests: result.editRequests,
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
  const row = db
    .prepare(
      `SELECT s.id, s.class_id, s.edit_lock_student_id, s.edit_requests_json, c.teacher_id
       FROM sessions s
       JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`
    )
    .get(id) as SessionEditAccessRow | undefined;

  if (!row) {
    return jsonError('Sesi kelas tidak ditemukan.', 404);
  }

  const now = new Date().toISOString();
  const existingRequests = safeJsonParse<EditAccessRequest[]>(
    row.edit_requests_json,
    []
  );

  let nextLock = row.edit_lock_student_id;
  let nextRequests = existingRequests;

  if (parsed.data.action === 'request') {
    if (!student) {
      return jsonError('Masuk sebagai siswa untuk meminta izin edit papan.', 401);
    }
    if (student.classId !== row.class_id) {
      return jsonError('Anda tidak terdaftar di kelas untuk sesi ini.', 403);
    }

    if (row.edit_lock_student_id !== student.id) {
      const filtered = existingRequests.filter((r) => r.studentId !== student.id);
      filtered.push({
        studentId: student.id,
        nickname: student.nickname,
        requestedAt: now,
      });
      nextRequests = filtered.slice(-MAX_EDIT_REQUESTS);

      db.prepare(
        'UPDATE sessions SET edit_requests_json = ?, updated_at = ? WHERE id = ?'
      ).run(JSON.stringify(nextRequests), now, row.id);
    }
  } else if (parsed.data.action === 'grant') {
    if (!teacher) {
      return jsonError('Masuk sebagai guru untuk memberikan izin edit papan.', 401);
    }
    if (teacher.id !== row.teacher_id) {
      return jsonError('Hanya guru pemilik kelas yang dapat memberikan izin edit.', 403);
    }
    if (!parsed.data.studentId) {
      return jsonError('studentId wajib diisi untuk memberikan izin edit.', 400);
    }

    const studentExists = db
      .prepare('SELECT id FROM students WHERE id = ? AND class_id = ?')
      .get(parsed.data.studentId, row.class_id);
    if (!studentExists) {
      return jsonError('Siswa penerima izin edit tidak ditemukan di kelas ini.', 404);
    }

    nextLock = parsed.data.studentId;
    nextRequests = existingRequests.filter(
      (r) => r.studentId !== parsed.data.studentId
    );

    db.prepare(
      'UPDATE sessions SET edit_lock_student_id = ?, edit_requests_json = ?, updated_at = ? WHERE id = ?'
    ).run(nextLock, JSON.stringify(nextRequests), now, row.id);
  } else {
    // action === 'revoke'
    if (!teacher) {
      return jsonError('Masuk sebagai guru untuk mencabut izin edit papan.', 401);
    }
    if (teacher.id !== row.teacher_id) {
      return jsonError('Hanya guru pemilik kelas yang dapat mencabut izin edit.', 403);
    }

    const targetId = parsed.data.studentId;
    nextLock =
      !targetId || row.edit_lock_student_id === targetId
        ? null
        : row.edit_lock_student_id;
    nextRequests = targetId
      ? existingRequests.filter((r) => r.studentId !== targetId)
      : existingRequests;

    db.prepare(
      'UPDATE sessions SET edit_lock_student_id = ?, edit_requests_json = ?, updated_at = ? WHERE id = ?'
    ).run(nextLock, JSON.stringify(nextRequests), now, row.id);
  }

  emitToSession(row.id, 'edit_access_state', {
    sessionId: row.id,
    editLockStudentId: nextLock,
    editRequests: nextRequests,
  });

  return NextResponse.json(
    {
      editLockStudentId: nextLock,
      editRequests: nextRequests,
    },
    { status: 200 }
  );
}
