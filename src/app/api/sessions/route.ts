import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getTeacherSession } from '@/lib/auth';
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

  if (isFirebaseDataStore()) {
    try {
      let sessionRows: SessionDbRow[] = [];
      if (classId) {
        const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [classId]);
        if (!rawCls) {
          return jsonError('Kelas tidak ditemukan.', 404);
        }
        const cls = normalizeClass(rawCls);
        if (cls.teacher_id !== teacher.id) {
          return jsonError('Anda tidak memiliki akses ke sesi kelas ini.', 403);
        }
        sessionRows = (await listFirebaseTable<Record<string, unknown>>('sessions'))
          .map(normalizeSession)
          .filter((s) => s.class_id === classId)
          .sort((a, b) => b.started_at.localeCompare(a.started_at)) as SessionDbRow[];
      } else {
        const [rawClasses, rawSessions] = await Promise.all([
          listFirebaseTable<Record<string, unknown>>('classes'),
          listFirebaseTable<Record<string, unknown>>('sessions'),
        ]);
        const ownedClassIds = new Set(
          rawClasses
            .map(normalizeClass)
            .filter((c) => c.teacher_id === teacher.id)
            .map((c) => c.id)
        );
        sessionRows = rawSessions
          .map(normalizeSession)
          .filter((s) => ownedClassIds.has(s.class_id))
          .sort((a, b) => b.started_at.localeCompare(a.started_at)) as SessionDbRow[];
      }

      const [rawAtt, rawStudents] = await Promise.all([
        listFirebaseTable<Record<string, unknown>>('attendance'),
        listFirebaseTable<Record<string, unknown>>('students'),
      ]);
      const studentMap = new Map(
        rawStudents.map((r) => {
          const st = normalizeStudent(r);
          return [st.id, st];
        })
      );
      const attBySession = new Map<string, ReturnType<typeof listSessionAttendance>>();
      for (const a of rawAtt
        .map(normalizeAttendance)
        .filter((r) => studentMap.has(r.student_id))
        .sort((x, y) => x.joined_at.localeCompare(y.joined_at))) {
        const list = attBySession.get(a.session_id) ?? [];
        list.push({
          id: a.id,
          sessionId: a.session_id,
          studentId: a.student_id,
          nickname: studentMap.get(a.student_id)!.nickname,
          status: a.status,
          joinedAt: a.joined_at,
          updatedAt: a.updated_at,
        });
        attBySession.set(a.session_id, list);
      }

      const sessions = sessionRows.map((row) => {
        const attendance = attBySession.get(row.id) ?? [];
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
    } catch (err) {
      const fbErr = handleFirebaseRouteError(err);
      if (fbErr) return fbErr;
      throw err;
    }
  }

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

  if (isFirebaseDataStore()) {
    try {
      const sessionId = generateId('session');
      const now = new Date().toISOString();
      const created = await transactFirebase((snap) => {
        const rawCls = snapGet<Record<string, unknown>>(snap, 'classes', [parsed.data.classId]);
        if (!rawCls) {
          throw new FirebaseDomainError(404, 'CLASS_NOT_FOUND', 'Kelas tidak ditemukan.');
        }
        const cls = normalizeClass(rawCls);
        if (cls.teacher_id !== teacher.id) {
          throw new FirebaseDomainError(
            403,
            'FORBIDDEN',
            'Anda tidak memiliki izin memulai sesi di kelas ini.'
          );
        }

        const classSessions = snapRows<Record<string, unknown>>(snap, 'sessions')
          .map(normalizeSession)
          .filter((s) => s.class_id === cls.id)
          .sort((a, b) => b.started_at.localeCompare(a.started_at));

        const nextNumber = classSessions.length + 1;
        const title = sanitizeText(
          parsed.data.title || `Pertemuan ${nextNumber} — ${cls.name}`,
          150
        );
        const initialBoardJson =
          parsed.data.carryOverBoard && classSessions[0]?.board_state_json
            ? classSessions[0].board_state_json
            : '[]';

        for (const s of classSessions) {
          if (s.is_active === 1) {
            snapPut(snap, 'sessions', [s.id], {
              ...s,
              is_active: 0,
              ended_at: s.ended_at ?? now,
              edit_lock_student_id: null,
              updated_at: now,
            });
          }
        }

        const newRow = normalizeSession({
          id: sessionId,
          class_id: cls.id,
          title,
          board_state_json: initialBoardJson,
          active_quiz_json: null,
          edit_lock_student_id: null,
          edit_requests_json: '[]',
          is_active: 1,
          started_at: now,
          ended_at: null,
          updated_at: now,
        });
        snapPut(snap, 'sessions', [sessionId], newRow as unknown as Record<string, unknown>);
        return newRow;
      });
      return NextResponse.json({ session: mapSessionRow(created as SessionDbRow) }, { status: 201 });
    } catch (err) {
      const fbErr = handleFirebaseRouteError(err);
      if (fbErr) return fbErr;
      throw err;
    }
  }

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
