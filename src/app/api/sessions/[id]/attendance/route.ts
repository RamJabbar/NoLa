import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBothSessions, getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, readFirebaseRecord, transactFirebase } from '@/lib/db/firebase-store';
import {
  FirebaseDomainError,
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeAttendance,
  normalizeClass,
  normalizeSession,
  normalizeStudent,
  snapGet,
  snapPut,
  snapRows,
} from '@/lib/db/firebase-utils';
import { generateId } from '@/lib/security';
import {
  emitToSession,
  jsonError,
  listSessionAttendance,
  listSessionAttendanceAsync,
  parseJsonBody,
} from '@/app/api/_lib/helpers';
import type { AttendanceRecord } from '@/types';

const toggleAttendanceSchema = z.object({
  studentId: z.string().trim().min(1, 'studentId wajib diisi'),
  status: z.enum(['present', 'absent']),
});

interface SessionOwnerRow {
  id: string;
  class_id: string;
  teacher_id: string;
}

function getSessionOwner(sessionId: string): SessionOwnerRow | undefined {
  const db = getDb();
  return db
    .prepare(
      `SELECT s.id, s.class_id, c.teacher_id
       FROM sessions s
       JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`
    )
    .get(sessionId) as SessionOwnerRow | undefined;
}

async function getSessionOwnerAsync(sessionId: string): Promise<SessionOwnerRow | undefined> {
  if (!isFirebaseDataStore()) {
    return getSessionOwner(sessionId);
  }
  const rawSess = await readFirebaseRecord<Record<string, unknown>>('sessions', [sessionId]);
  if (!rawSess) return undefined;
  const sess = normalizeSession(rawSess);
  const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [sess.class_id]);
  if (!rawCls) return undefined;
  const cls = normalizeClass(rawCls);
  return { id: sess.id, class_id: sess.class_id, teacher_id: cls.teacher_id };
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const { teacher, student } = await getBothSessions(request);

  if (!teacher && !student) {
    return jsonError('Autentikasi diperlukan.', 401);
  }

  try {
    const session = await getSessionOwnerAsync(id);
    if (!session) {
      return jsonError('Sesi kelas tidak ditemukan.', 404);
    }

    const isOwner = Boolean(teacher && teacher.id === session.teacher_id);
    const isClassStudent = Boolean(student && student.classId === session.class_id);

    if (!isOwner && !isClassStudent) {
      return jsonError('Anda tidak memiliki akses ke absensi sesi ini.', 403);
    }

    const attendance = await listSessionAttendanceAsync(session.id);
    const rosterRows = isFirebaseDataStore()
      ? (await listFirebaseTable<Record<string, unknown>>('students'))
          .map(normalizeStudent)
          .filter((s) => s.class_id === session.class_id)
          .sort((a, b) => a.created_at.localeCompare(b.created_at))
          .map((s) => ({ id: s.id, nickname: s.nickname }))
      : (getDb()
          .prepare(
            `SELECT id, nickname FROM students WHERE class_id = ? ORDER BY created_at ASC`
          )
          .all(session.class_id) as Array<{ id: string; nickname: string }>);

    const statusByStudentId = new Map(attendance.map((a) => [a.studentId, a.status]));
    const roster = rosterRows.map((st) => ({
      studentId: st.id,
      nickname: st.nickname,
      status: statusByStudentId.get(st.id) ?? ('absent' as const),
    }));

    return NextResponse.json(
      {
        sessionId: session.id,
        attendance,
        roster,
        presentCount: attendance.filter((a) => a.status === 'present').length,
        absentCount: attendance.filter((a) => a.status === 'absent').length,
      },
      { status: 200 }
    );
  } catch (err) {
    const fbErr = handleFirebaseRouteError(err);
    if (fbErr) return fbErr;
    throw err;
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk mengubah status absensi.', 401);
  }

  if (isFirebaseDataStore()) {
    const parsed = await parseJsonBody(request, toggleAttendanceSchema);
    if (!parsed.ok) return parsed.response;

    try {
      const now = new Date().toISOString();
      const attendance = await transactFirebase<AttendanceRecord[]>((snap) => {
        const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [id]);
        if (!rawSess) {
          throw new FirebaseDomainError(404, 'SESSION_NOT_FOUND', 'Sesi kelas tidak ditemukan.');
        }
        const sess = normalizeSession(rawSess);
        const rawCls = snapGet<Record<string, unknown>>(snap, 'classes', [sess.class_id]);
        if (!rawCls) {
          throw new FirebaseDomainError(404, 'SESSION_NOT_FOUND', 'Sesi kelas tidak ditemukan.');
        }
        const cls = normalizeClass(rawCls);
        if (cls.teacher_id !== teacher.id) {
          throw new FirebaseDomainError(
            403,
            'FORBIDDEN',
            'Hanya guru pemilik kelas yang dapat mengubah absensi.'
          );
        }

        const rawSt = snapGet<Record<string, unknown>>(snap, 'students', [parsed.data.studentId]);
        const st = rawSt ? normalizeStudent(rawSt) : null;
        if (!st || st.class_id !== sess.class_id) {
          throw new FirebaseDomainError(
            404,
            'STUDENT_NOT_FOUND',
            'Siswa tidak terdaftar di kelas ini.'
          );
        }

        const allAtt = snapRows<Record<string, unknown>>(snap, 'attendance').map(normalizeAttendance);
        const existing = allAtt.find(
          (a) => a.session_id === sess.id && a.student_id === st.id
        );
        const nextRow = existing
          ? { ...existing, status: parsed.data.status, updated_at: now }
          : {
              id: generateId('att'),
              session_id: sess.id,
              student_id: st.id,
              status: parsed.data.status,
              joined_at: now,
              updated_at: now,
            };
        snapPut(snap, 'attendance', [nextRow.id], nextRow as unknown as Record<string, unknown>);

        const studentMap = new Map(
          snapRows<Record<string, unknown>>(snap, 'students')
            .map(normalizeStudent)
            .map((r) => [r.id, r])
        );
        return snapRows<Record<string, unknown>>(snap, 'attendance')
          .map(normalizeAttendance)
          .filter((a) => a.session_id === sess.id && studentMap.has(a.student_id))
          .sort((a, b) => a.joined_at.localeCompare(b.joined_at))
          .map((a) => ({
            id: a.id,
            sessionId: a.session_id,
            studentId: a.student_id,
            nickname: studentMap.get(a.student_id)!.nickname,
            status: a.status,
            joinedAt: a.joined_at,
            updatedAt: a.updated_at,
          }));
      });

      emitToSession(id, 'attendance_state', {
        sessionId: id,
        attendance,
      });

      return NextResponse.json(
        {
          sessionId: id,
          attendance,
          presentCount: attendance.filter((a) => a.status === 'present').length,
          absentCount: attendance.filter((a) => a.status === 'absent').length,
        },
        { status: 200 }
      );
    } catch (err) {
      const fbErr = handleFirebaseRouteError(err);
      if (fbErr) return fbErr;
      throw err;
    }
  }

  const session = getSessionOwner(id);
  if (!session) {
    return jsonError('Sesi kelas tidak ditemukan.', 404);
  }
  if (session.teacher_id !== teacher.id) {
    return jsonError('Hanya guru pemilik kelas yang dapat mengubah absensi.', 403);
  }

  const parsed = await parseJsonBody(request, toggleAttendanceSchema);
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const studentExists = db
    .prepare('SELECT id FROM students WHERE id = ? AND class_id = ?')
    .get(parsed.data.studentId, session.class_id);
  if (!studentExists) {
    return jsonError('Siswa tidak terdaftar di kelas ini.', 404);
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO attendance (id, session_id, student_id, status, joined_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(session_id, student_id)
     DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`
  ).run(generateId('att'), session.id, parsed.data.studentId, parsed.data.status, now, now);

  const attendance = listSessionAttendance(session.id);

  emitToSession(session.id, 'attendance_state', {
    sessionId: session.id,
    attendance,
  });

  return NextResponse.json(
    {
      sessionId: session.id,
      attendance,
      presentCount: attendance.filter((a) => a.status === 'present').length,
      absentCount: attendance.filter((a) => a.status === 'absent').length,
    },
    { status: 200 }
  );
}
