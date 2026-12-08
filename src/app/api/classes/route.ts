import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getTeacherSession } from '@/lib/auth';
import { DEFAULT_POINT_WEIGHTS, getDb } from '@/lib/db';
import { generateClassCode, generateId, sanitizeText } from '@/lib/security';
import {
  type ClassDbRow,
  generateJoinQr,
  getRequestOrigin,
  jsonError,
  mapClassRow,
  mapSessionRow,
  parseJsonBody,
  type SessionDbRow,
} from '@/app/api/_lib/helpers';

const createClassSchema = z.object({
  name: z.string().trim().min(2, 'Nama kelas minimal 2 karakter').max(100),
  description: z.string().trim().max(400).optional().default(''),
  language: z.enum(['id', 'en', 'de']).optional().default('de'),
  initialSessionTitle: z.string().trim().max(120).optional(),
});

export async function GET(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk melihat daftar kelas.', 401);
  }

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.*,
              (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id) AS student_count,
              (SELECT COUNT(*) FROM materials m WHERE m.class_id = c.id) AS material_count,
              (SELECT COUNT(*) FROM challenges ch WHERE ch.class_id = c.id) AS challenge_count,
              (SELECT sess.id FROM sessions sess WHERE sess.class_id = c.id AND sess.is_active = 1 ORDER BY sess.started_at DESC LIMIT 1) AS active_session_id,
              (SELECT sess.title FROM sessions sess WHERE sess.class_id = c.id AND sess.is_active = 1 ORDER BY sess.started_at DESC LIMIT 1) AS active_session_title
       FROM classes c
       WHERE c.teacher_id = ?
       ORDER BY c.created_at DESC`
    )
    .all(teacher.id) as Array<
    ClassDbRow & {
      student_count: number;
      material_count: number;
      challenge_count: number;
      active_session_id: string | null;
      active_session_title: string | null;
    }
  >;

  const classes = rows.map((row) => ({
    ...mapClassRow(row),
    studentCount: Number(row.student_count ?? 0),
    materialCount: Number(row.material_count ?? 0),
    challengeCount: Number(row.challenge_count ?? 0),
    activeSessionId: row.active_session_id ?? null,
    activeSessionTitle: row.active_session_title ?? null,
  }));

  return NextResponse.json({ classes }, { status: 200 });
}

export async function POST(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk membuat kelas baru.', 401);
  }

  const parsed = await parseJsonBody(request, createClassSchema);
  if (!parsed.ok) return parsed.response;

  const cleanName = sanitizeText(parsed.data.name, 100);
  const cleanDesc = sanitizeText(parsed.data.description, 400);
  const sessionTitle = sanitizeText(
    parsed.data.initialSessionTitle || `Pertemuan 1 — ${cleanName}`,
    120
  );

  if (cleanName.length < 2) {
    return jsonError('Nama kelas minimal 2 karakter.', 400);
  }

  const db = getDb();
  let classCode = '';
  for (let attempt = 0; attempt < 12; attempt++) {
    const candidate = generateClassCode(6);
    const exists = db
      .prepare('SELECT id FROM classes WHERE class_code = ? COLLATE NOCASE')
      .get(candidate);
    if (!exists) {
      classCode = candidate;
      break;
    }
  }
  if (!classCode) {
    return jsonError('Gagal menghasilkan kode kelas unik. Silakan coba lagi.', 500);
  }

  const classId = generateId('class');
  const sessionId = generateId('session');
  const now = new Date().toISOString();

  const createTx = db.transaction(() => {
    db.prepare(
      `INSERT INTO classes (
         id, teacher_id, name, description, language, class_code,
         leaderboard_enabled, point_weights_json, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
    ).run(
      classId,
      teacher.id,
      cleanName,
      cleanDesc,
      parsed.data.language,
      classCode,
      JSON.stringify(DEFAULT_POINT_WEIGHTS),
      now,
      now
    );

    db.prepare(
      `INSERT INTO sessions (
         id, class_id, title, board_state_json, active_quiz_json,
         edit_lock_student_id, edit_requests_json, is_active,
         started_at, ended_at, updated_at
       ) VALUES (?, ?, ?, '[]', NULL, NULL, '[]', 1, ?, NULL, ?)`
    ).run(sessionId, classId, sessionTitle, now, now);
  });

  createTx();

  const classRow = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId) as ClassDbRow;
  const sessionRow = db
    .prepare('SELECT * FROM sessions WHERE id = ?')
    .get(sessionId) as SessionDbRow;

  const origin = getRequestOrigin(request);
  const qr = await generateJoinQr(origin, classCode);

  return NextResponse.json(
    {
      classRoom: mapClassRow(classRow),
      session: mapSessionRow(sessionRow),
      ...qr,
    },
    { status: 201 }
  );
}
