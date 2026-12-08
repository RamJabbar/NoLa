import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBothSessions, getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { generateId } from '@/lib/security';
import {
  emitToSession,
  jsonError,
  listSessionAttendance,
  parseJsonBody,
} from '@/app/api/_lib/helpers';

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

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const { teacher, student } = await getBothSessions(request);

  if (!teacher && !student) {
    return jsonError('Autentikasi diperlukan.', 401);
  }

  const session = getSessionOwner(id);
  if (!session) {
    return jsonError('Sesi kelas tidak ditemukan.', 404);
  }

  const isOwner = Boolean(teacher && teacher.id === session.teacher_id);
  const isClassStudent = Boolean(student && student.classId === session.class_id);

  if (!isOwner && !isClassStudent) {
    return jsonError('Anda tidak memiliki akses ke absensi sesi ini.', 403);
  }

  const attendance = listSessionAttendance(session.id);
  const db = getDb();
  const rosterRows = db
    .prepare(
      `SELECT id, nickname FROM students WHERE class_id = ? ORDER BY created_at ASC`
    )
    .all(session.class_id) as Array<{ id: string; nickname: string }>;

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
