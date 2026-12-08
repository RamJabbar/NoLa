import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBothSessions } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { sanitizeBoardElements, sanitizeText } from '@/lib/security';
import {
  computeQuizStats,
  emitToSession,
  jsonError,
  listSessionAttendance,
  mapSessionRow,
  parseJsonBody,
  type SessionDbRow,
  stripQuizAnswers,
} from '@/app/api/_lib/helpers';
import type { LanguageCode } from '@/types';

const patchSessionSchema = z.object({
  boardElements: z.array(z.record(z.unknown())).optional(),
  title: z.string().trim().min(1).max(150).optional(),
  isActive: z.boolean().optional(),
  editLockStudentId: z.string().nullable().optional(),
});

interface SessionWithClassRow extends SessionDbRow {
  teacher_id: string;
  class_code: string;
  class_name: string;
  class_language: LanguageCode;
}

function loadSessionWithClass(sessionId: string): SessionWithClassRow | undefined {
  const db = getDb();
  return db
    .prepare(
      `SELECT s.*, c.teacher_id, c.class_code, c.name AS class_name, c.language AS class_language
       FROM sessions s
       JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`
    )
    .get(sessionId) as SessionWithClassRow | undefined;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const { teacher, student } = await getBothSessions(request);

  if (!teacher && !student) {
    return jsonError('Autentikasi diperlukan untuk membuka sesi.', 401);
  }

  const row = loadSessionWithClass(id);
  if (!row) {
    return jsonError('Sesi kelas tidak ditemukan.', 404);
  }

  const isOwner = Boolean(teacher && teacher.id === row.teacher_id);
  const isClassStudent = Boolean(student && student.classId === row.class_id);

  if (!isOwner && !isClassStudent) {
    return jsonError('Anda tidak memiliki akses ke sesi kelas ini.', 403);
  }

  const session = mapSessionRow(row);
  const attendance = listSessionAttendance(row.id);

  let activeQuizStats = null;
  let activeQuizForClient = session.activeQuiz;

  if (session.activeQuiz) {
    activeQuizStats = computeQuizStats(
      session.activeQuiz.quizId,
      session.activeQuiz.questions
    );
    if (!isOwner && session.activeQuiz.isOpen) {
      activeQuizForClient = {
        ...session.activeQuiz,
        questions: stripQuizAnswers(session.activeQuiz.questions) as typeof session.activeQuiz.questions,
      };
    }
  }

  return NextResponse.json(
    {
      session: {
        ...session,
        activeQuiz: activeQuizForClient,
      },
      boardElements: session.boardState,
      attendance,
      activeQuiz: activeQuizForClient,
      activeQuizStats,
      editLockStudentId: session.editLockStudentId,
      editRequests: session.editRequests,
      classId: row.class_id,
      classCode: row.class_code,
      className: row.class_name,
      classLanguage: row.class_language,
    },
    { status: 200 }
  );
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const { teacher, student } = await getBothSessions(request);

  if (!teacher && !student) {
    return jsonError('Autentikasi diperlukan.', 401);
  }

  const row = loadSessionWithClass(id);
  if (!row) {
    return jsonError('Sesi kelas tidak ditemukan.', 404);
  }

  const isOwner = Boolean(teacher && teacher.id === row.teacher_id);
  const isEditLockHolder = Boolean(
    student &&
      student.classId === row.class_id &&
      row.edit_lock_student_id &&
      row.edit_lock_student_id === student.id
  );

  if (!isOwner && !isEditLockHolder) {
    return jsonError('Anda tidak memiliki izin mengedit papan tulis sesi ini.', 403);
  }

  const parsed = await parseJsonBody(request, patchSessionSchema);
  if (!parsed.ok) return parsed.response;

  // P2 edit-lock students may ONLY update boardElements
  if (!isOwner) {
    if (
      parsed.data.title !== undefined ||
      parsed.data.isActive !== undefined ||
      parsed.data.editLockStudentId !== undefined
    ) {
      return jsonError('Siswa dengan izin edit hanya dapat memperbarui isi papan tulis.', 403);
    }
  }

  const db = getDb();
  const now = new Date().toISOString();

  let nextBoardJson = row.board_state_json;
  let sanitizedBoard = null;

  if (parsed.data.boardElements !== undefined) {
    sanitizedBoard = sanitizeBoardElements(parsed.data.boardElements);
    nextBoardJson = JSON.stringify(sanitizedBoard);
  }

  const nextTitle =
    parsed.data.title !== undefined ? sanitizeText(parsed.data.title, 150) : row.title;

  let nextIsActive = row.is_active;
  let nextEndedAt = row.ended_at;
  if (parsed.data.isActive !== undefined) {
    nextIsActive = parsed.data.isActive ? 1 : 0;
    nextEndedAt = parsed.data.isActive ? null : now;
  }

  let nextEditLock = row.edit_lock_student_id;
  let editLockChanged = false;
  if (parsed.data.editLockStudentId !== undefined) {
    if (parsed.data.editLockStudentId === null) {
      nextEditLock = null;
      editLockChanged = true;
    } else {
      const studentExists = db
        .prepare('SELECT id FROM students WHERE id = ? AND class_id = ?')
        .get(parsed.data.editLockStudentId, row.class_id);
      if (!studentExists) {
        return jsonError('Siswa penerima izin edit tidak ditemukan di kelas ini.', 404);
      }
      nextEditLock = parsed.data.editLockStudentId;
      editLockChanged = true;
    }
  }

  db.prepare(
    `UPDATE sessions
     SET title = ?, board_state_json = ?, is_active = ?, ended_at = ?,
         edit_lock_student_id = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextTitle,
    nextBoardJson,
    nextIsActive,
    nextEndedAt,
    nextEditLock,
    now,
    row.id
  );

  const updatedRow = db.prepare('SELECT * FROM sessions WHERE id = ?').get(row.id) as SessionDbRow;
  const updatedSession = mapSessionRow(updatedRow);

  if (sanitizedBoard !== null) {
    emitToSession(row.id, 'board_state', {
      sessionId: row.id,
      elements: sanitizedBoard,
      updatedAt: now,
      actorRole: isOwner ? 'teacher' : 'student',
      actorId: isOwner ? teacher!.id : student!.id,
    });
  }

  if (editLockChanged) {
    emitToSession(row.id, 'edit_access_state', {
      sessionId: row.id,
      editLockStudentId: updatedSession.editLockStudentId,
      editRequests: updatedSession.editRequests,
    });
  }

  return NextResponse.json(
    {
      session: updatedSession,
      boardElements: updatedSession.boardState,
    },
    { status: 200 }
  );
}
