import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBothSessions, getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, readFirebaseRecord, transactFirebase } from '@/lib/db/firebase-store';
import {
  FirebaseDomainError,
  cascadeDeleteClass,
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
import { deleteSessionFromFirebase } from '@/lib/realtime/firebase-rtdb';
import { sanitizeText } from '@/lib/security';
import {
  type ClassDbRow,
  generateJoinQr,
  getRequestOrigin,
  jsonError,
  mapClassRow,
  mapSessionRow,
  parseJsonBody,
  type SessionDbRow,
  stripQuizAnswers,
} from '@/app/api/_lib/helpers';

const updateClassSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(400).optional(),
  language: z.enum(['id', 'en', 'de']).optional(),
  leaderboardEnabled: z.boolean().optional(),
  pointWeights: z
    .object({
      easy: z.number().int().min(1).max(10000),
      medium: z.number().int().min(1).max(10000),
      hard: z.number().int().min(1).max(10000),
    })
    .optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const { teacher, student } = await getBothSessions(request);

  if (!teacher && !student) {
    return jsonError('Autentikasi diperlukan.', 401);
  }

  if (isFirebaseDataStore()) {
    try {
      const rawClass = await readFirebaseRecord<Record<string, unknown>>('classes', [id]);
      if (!rawClass) {
        return jsonError('Kelas tidak ditemukan.', 404);
      }
      const classRow = normalizeClass(rawClass);
      const isOwner = Boolean(teacher && teacher.id === classRow.teacher_id);
      const isClassStudent = Boolean(student && student.classId === classRow.id);

      if (!isOwner && !isClassStudent) {
        return jsonError('Anda tidak memiliki akses ke kelas ini.', 403);
      }

      const [rawSessions, rawAttendance, rawStudents] = await Promise.all([
        listFirebaseTable<Record<string, unknown>>('sessions'),
        listFirebaseTable<Record<string, unknown>>('attendance'),
        listFirebaseTable<Record<string, unknown>>('students'),
      ]);

      const classSessions = rawSessions
        .map(normalizeSession)
        .filter((s) => s.class_id === classRow.id)
        .sort((a, b) => b.is_active - a.is_active || b.started_at.localeCompare(a.started_at));

      const attCounts = new Map<string, { present: number; absent: number }>();
      for (const a of rawAttendance.map(normalizeAttendance)) {
        const cur = attCounts.get(a.session_id) ?? { present: 0, absent: 0 };
        if (a.status === 'present') cur.present += 1;
        else cur.absent += 1;
        attCounts.set(a.session_id, cur);
      }

      const sessions = classSessions.map((row) => {
        const mapped = mapSessionRow(row as SessionDbRow);
        if (!isOwner) {
          mapped.boardState = mapped.boardState.filter((el) => !el.isDraft);
          if (mapped.activeQuiz && mapped.activeQuiz.isOpen) {
            mapped.activeQuiz = {
              ...mapped.activeQuiz,
              questions: stripQuizAnswers(
                mapped.activeQuiz.questions
              ) as typeof mapped.activeQuiz.questions,
            };
          }
        }
        const counts = attCounts.get(row.id) ?? { present: 0, absent: 0 };
        return {
          ...mapped,
          presentCount: counts.present,
          absentCount: counts.absent,
          totalAttendance: counts.present + counts.absent,
        };
      });

      const activeSession = sessions.find((s) => s.isActive) ?? sessions[0] ?? null;

      const students = rawStudents
        .map(normalizeStudent)
        .filter((s) => s.class_id === classRow.id)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((s) => ({
          id: s.id,
          classId: s.class_id,
          nickname: s.nickname,
          hasPin: Boolean(s.pin_hash),
          createdAt: s.created_at,
          updatedAt: s.updated_at,
        }));

      const origin = getRequestOrigin(request);
      const qr = await generateJoinQr(origin, classRow.class_code);

      return NextResponse.json(
        {
          classRoom: mapClassRow(classRow as ClassDbRow),
          activeSession,
          sessions,
          students,
          ...qr,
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
  const classRow = db.prepare('SELECT * FROM classes WHERE id = ?').get(id) as
    | ClassDbRow
    | undefined;

  if (!classRow) {
    return jsonError('Kelas tidak ditemukan.', 404);
  }

  const isOwner = Boolean(teacher && teacher.id === classRow.teacher_id);
  const isClassStudent = Boolean(student && student.classId === classRow.id);

  if (!isOwner && !isClassStudent) {
    return jsonError('Anda tidak memiliki akses ke kelas ini.', 403);
  }

  const sessionRows = db
    .prepare(
      `SELECT s.*,
              (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.id AND a.status = 'present') AS present_count,
              (SELECT COUNT(*) FROM attendance a WHERE a.session_id = s.id AND a.status = 'absent') AS absent_count
       FROM sessions s
       WHERE s.class_id = ?
       ORDER BY s.is_active DESC, s.started_at DESC`
    )
    .all(classRow.id) as Array<
    SessionDbRow & { present_count: number; absent_count: number }
  >;

  const sessions = sessionRows.map((row) => {
    const mapped = mapSessionRow(row);
    if (!isOwner) {
      mapped.boardState = mapped.boardState.filter((el) => !el.isDraft);
      if (mapped.activeQuiz && mapped.activeQuiz.isOpen) {
        mapped.activeQuiz = {
          ...mapped.activeQuiz,
          questions: stripQuizAnswers(
            mapped.activeQuiz.questions
          ) as typeof mapped.activeQuiz.questions,
        };
      }
    }
    return {
      ...mapped,
      presentCount: Number(row.present_count ?? 0),
      absentCount: Number(row.absent_count ?? 0),
      totalAttendance: Number(row.present_count ?? 0) + Number(row.absent_count ?? 0),
    };
  });

  const activeSession = sessions.find((s) => s.isActive) ?? sessions[0] ?? null;

  const studentRows = db
    .prepare(
      `SELECT id, class_id, nickname, (pin_hash IS NOT NULL) AS has_pin, created_at, updated_at
       FROM students
       WHERE class_id = ?
       ORDER BY created_at ASC`
    )
    .all(classRow.id) as Array<{
    id: string;
    class_id: string;
    nickname: string;
    has_pin: number;
    created_at: string;
    updated_at: string;
  }>;

  const students = studentRows.map((s) => ({
    id: s.id,
    classId: s.class_id,
    nickname: s.nickname,
    hasPin: s.has_pin === 1,
    createdAt: s.created_at,
    updatedAt: s.updated_at,
  }));

  const origin = getRequestOrigin(request);
  const qr = await generateJoinQr(origin, classRow.class_code);

  return NextResponse.json(
    {
      classRoom: mapClassRow(classRow),
      activeSession,
      sessions,
      students,
      ...qr,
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
    return jsonError('Masuk sebagai guru untuk mengubah pengaturan kelas.', 401);
  }

  if (isFirebaseDataStore()) {
    const parsed = await parseJsonBody(request, updateClassSchema);
    if (!parsed.ok) return parsed.response;

    try {
      const now = new Date().toISOString();
      const updated = await transactFirebase((snap) => {
        const rawClass = snapGet<Record<string, unknown>>(snap, 'classes', [id]);
        if (!rawClass) {
          throw new FirebaseDomainError(404, 'CLASS_NOT_FOUND', 'Kelas tidak ditemukan.');
        }
        const classRow = normalizeClass(rawClass);
        if (classRow.teacher_id !== teacher.id) {
          throw new FirebaseDomainError(
            403,
            'FORBIDDEN',
            'Anda tidak memiliki izin mengubah kelas ini.'
          );
        }

        const nextName =
          parsed.data.name !== undefined
            ? sanitizeText(parsed.data.name, 100)
            : classRow.name;
        if (nextName.length < 2) {
          throw new FirebaseDomainError(400, 'INVALID_NAME', 'Nama kelas minimal 2 karakter.');
        }

        const nextRow = normalizeClass({
          ...classRow,
          name: nextName,
          description:
            parsed.data.description !== undefined
              ? sanitizeText(parsed.data.description, 400)
              : classRow.description,
          language: parsed.data.language ?? classRow.language,
          leaderboard_enabled:
            parsed.data.leaderboardEnabled !== undefined
              ? parsed.data.leaderboardEnabled
                ? 1
                : 0
              : classRow.leaderboard_enabled,
          point_weights_json:
            parsed.data.pointWeights !== undefined
              ? JSON.stringify(parsed.data.pointWeights)
              : classRow.point_weights_json,
          updated_at: now,
        });
        snapPut(snap, 'classes', [classRow.id], nextRow as unknown as Record<string, unknown>);
        return nextRow;
      });
      return NextResponse.json({ classRoom: mapClassRow(updated as ClassDbRow) }, { status: 200 });
    } catch (err) {
      const fbErr = handleFirebaseRouteError(err);
      if (fbErr) return fbErr;
      throw err;
    }
  }

  const db = getDb();
  const classRow = db.prepare('SELECT * FROM classes WHERE id = ?').get(id) as
    | ClassDbRow
    | undefined;

  if (!classRow) {
    return jsonError('Kelas tidak ditemukan.', 404);
  }
  if (classRow.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin mengubah kelas ini.', 403);
  }

  const parsed = await parseJsonBody(request, updateClassSchema);
  if (!parsed.ok) return parsed.response;

  const nextName =
    parsed.data.name !== undefined
      ? sanitizeText(parsed.data.name, 100)
      : classRow.name;
  if (nextName.length < 2) {
    return jsonError('Nama kelas minimal 2 karakter.', 400);
  }

  const nextDescription =
    parsed.data.description !== undefined
      ? sanitizeText(parsed.data.description, 400)
      : classRow.description;
  const nextLanguage = parsed.data.language ?? classRow.language;
  const nextLeaderboard =
    parsed.data.leaderboardEnabled !== undefined
      ? parsed.data.leaderboardEnabled
        ? 1
        : 0
      : classRow.leaderboard_enabled;
  const nextWeightsJson =
    parsed.data.pointWeights !== undefined
      ? JSON.stringify(parsed.data.pointWeights)
      : classRow.point_weights_json;

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE classes
     SET name = ?, description = ?, language = ?, leaderboard_enabled = ?,
         point_weights_json = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextName,
    nextDescription,
    nextLanguage,
    nextLeaderboard,
    nextWeightsJson,
    now,
    classRow.id
  );

  const updated = db.prepare('SELECT * FROM classes WHERE id = ?').get(classRow.id) as ClassDbRow;
  return NextResponse.json({ classRoom: mapClassRow(updated) }, { status: 200 });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk menghapus kelas.', 401);
  }

  const url = new URL(request.url);
  const confirmCodeParam = url.searchParams.get('confirmCode')?.trim().toUpperCase();

  try {
    let deletedSessionIds: string[] = [];

    if (isFirebaseDataStore()) {
      deletedSessionIds = await transactFirebase((snap) => {
        const rawClass = snapGet<Record<string, unknown>>(snap, 'classes', [id]);
        if (!rawClass) {
          throw new FirebaseDomainError(404, 'CLASS_NOT_FOUND', 'Kelas tidak ditemukan.');
        }
        const classRow = normalizeClass(rawClass);
        if (classRow.teacher_id !== teacher.id) {
          throw new FirebaseDomainError(
            403,
            'FORBIDDEN',
            'Anda tidak memiliki izin menghapus kelas ini.'
          );
        }
        if (confirmCodeParam && confirmCodeParam !== classRow.class_code.toUpperCase()) {
          throw new FirebaseDomainError(
            400,
            'CONFIRM_CODE_MISMATCH',
            'Kode konfirmasi kelas tidak cocok.'
          );
        }
        const sids = snapRows(snap, 'sessions')
          .map(normalizeSession)
          .filter((s) => s.class_id === classRow.id)
          .map((s) => s.id);
        cascadeDeleteClass(snap, classRow.id);
        return sids;
      });
    } else {
      const db = getDb();
      const classRow = db.prepare('SELECT * FROM classes WHERE id = ?').get(id) as
        | ClassDbRow
        | undefined;
      if (!classRow) {
        return jsonError('Kelas tidak ditemukan.', 404);
      }
      if (classRow.teacher_id !== teacher.id) {
        return jsonError('Anda tidak memiliki izin menghapus kelas ini.', 403);
      }
      if (confirmCodeParam && confirmCodeParam !== classRow.class_code.toUpperCase()) {
        return jsonError('Kode konfirmasi kelas tidak cocok.', 400);
      }
      const rows = db
        .prepare('SELECT id FROM sessions WHERE class_id = ?')
        .all(classRow.id) as Array<{ id: string }>;
      deletedSessionIds = rows.map((r) => r.id);
      db.prepare('DELETE FROM classes WHERE id = ?').run(classRow.id);
    }

    if (deletedSessionIds.length > 0) {
      await Promise.allSettled(deletedSessionIds.map((sid) => deleteSessionFromFirebase(sid)));
    }

    return NextResponse.json(
      { ok: true, deletedClassId: id, deletedSessionsCount: deletedSessionIds.length },
      { status: 200 }
    );
  } catch (err) {
    const fbErr = handleFirebaseRouteError(err);
    if (fbErr) return fbErr;
    return jsonError('Gagal menghapus kelas.', 500);
  }
}
