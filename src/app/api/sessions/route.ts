import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { generateId, sanitizeText } from '@/lib/security';
import {
  jsonError,
  listSessionAttendance,
  mapSessionRow,
  parseJsonBody,
  type SessionDbRow,
} from '@/app/api/_lib/helpers';

const createSessionSchema = z.object({
  classId: z.string().trim().min(1, 'classId wajib diisi'),
  title: z.string().trim().max(150).optional(),
  carryOverBoard: z.boolean().optional().default(false),
});

export async function GET(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk melihat riwayat sesi kelas.', 401);
  }

  const url = new URL(request.url);
  const classId = url.searchParams.get('classId')?.trim();

  const db = getDb();

  let sessionRows: SessionDbRow[];
  if (classId) {
    const cls = db
      .prepare('SELECT id, teacher_id FROM classes WHERE id = ?')
      .get(classId) as { id: string; teacher_id: string } | undefined;

    if (!cls) {
      return jsonError('Kelas tidak ditemukan.', 404);
    }
    if (cls.teacher_id !== teacher.id) {
      return jsonError('Anda tidak memiliki akses ke sesi kelas ini.', 403);
    }

    sessionRows = db
      .prepare('SELECT * FROM sessions WHERE class_id = ? ORDER BY started_at DESC')
      .all(classId) as SessionDbRow[];
  } else {
    sessionRows = db
      .prepare(
        `SELECT s.*
         FROM sessions s
         JOIN classes c ON c.id = s.class_id
         WHERE c.teacher_id = ?
         ORDER BY s.started_at DESC`
      )
      .all(teacher.id) as SessionDbRow[];
  }

  const sessions = sessionRows.map((row) => {
    const attendance = listSessionAttendance(row.id);
    const presentCount = attendance.filter((a) => a.status === 'present').length;
    const absentCount = attendance.filter((a) => a.status === 'absent').length;
    return {
      ...mapSessionRow(row),
      attendance,
      presentCount,
      absentCount,
    };
  });

  return NextResponse.json({ sessions }, { status: 200 });
}

export async function POST(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk memulai sesi kelas baru.', 401);
  }

  const parsed = await parseJsonBody(request, createSessionSchema);
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const cls = db
    .prepare('SELECT id, teacher_id, name FROM classes WHERE id = ?')
    .get(parsed.data.classId) as { id: string; teacher_id: string; name: string } | undefined;

  if (!cls) {
    return jsonError('Kelas tidak ditemukan.', 404);
  }
  if (cls.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin memulai sesi di kelas ini.', 403);
  }

  const now = new Date().toISOString();
  const existingCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE class_id = ?')
    .get(cls.id) as { cnt: number };
  const nextNumber = Number(existingCountRow?.cnt ?? 0) + 1;

  const title = sanitizeText(
    parsed.data.title || `Pertemuan ${nextNumber} — ${cls.name}`,
    150
  );

  let initialBoardJson = '[]';
  if (parsed.data.carryOverBoard) {
    const prev = db
      .prepare(
        `SELECT board_state_json FROM sessions
         WHERE class_id = ?
         ORDER BY started_at DESC
         LIMIT 1`
      )
      .get(cls.id) as { board_state_json: string } | undefined;
    if (prev?.board_state_json) {
      initialBoardJson = prev.board_state_json;
    }
  }

  const sessionId = generateId('session');

  const startTx = db.transaction(() => {
    db.prepare(
      `UPDATE sessions
       SET is_active = 0, ended_at = COALESCE(ended_at, ?), edit_lock_student_id = NULL, updated_at = ?
       WHERE class_id = ? AND is_active = 1`
    ).run(now, now, cls.id);

    db.prepare(
      `INSERT INTO sessions (
         id, class_id, title, board_state_json, active_quiz_json,
         edit_lock_student_id, edit_requests_json, is_active,
         started_at, ended_at, updated_at
       ) VALUES (?, ?, ?, ?, NULL, NULL, '[]', 1, ?, NULL, ?)`
    ).run(sessionId, cls.id, title, initialBoardJson, now, now);
  });

  startTx();

  const row = db
    .prepare('SELECT * FROM sessions WHERE id = ?')
    .get(sessionId) as SessionDbRow;

  return NextResponse.json({ session: mapSessionRow(row) }, { status: 201 });
}
