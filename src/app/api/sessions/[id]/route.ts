import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBothSessions, getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { readFirebaseRecord, transactFirebase } from '@/lib/db/firebase-store';
import {
  FirebaseDomainError,
  cascadeDeleteSession,
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeClass,
  normalizeSession,
  normalizeStudent,
  snapGet,
  snapPut,
  snapRows,
} from '@/lib/db/firebase-utils';
import { deleteSessionFromFirebase } from '@/lib/realtime/firebase-rtdb';
import { sanitizeBoardElements, sanitizeText } from '@/lib/security';
import {
  computeQuizStats,
  computeQuizStatsAsync,
  emitBoardState,
  emitToSession,
  jsonError,
  listSessionAttendance,
  listSessionAttendanceAsync,
  mapSessionRow,
  parseJsonBody,
  safeJsonParse,
  type SessionDbRow,
  stripQuizAnswers,
} from '@/app/api/_lib/helpers';
import type { BoardElement, LanguageCode } from '@/types';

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

async function loadSessionWithClassAsync(
  sessionId: string
): Promise<SessionWithClassRow | undefined> {
  if (!isFirebaseDataStore()) {
    return loadSessionWithClass(sessionId);
  }
  const rawSess = await readFirebaseRecord<Record<string, unknown>>('sessions', [sessionId]);
  if (!rawSess) return undefined;
  const sess = normalizeSession(rawSess);
  const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [sess.class_id]);
  if (!rawCls) return undefined;
  const cls = normalizeClass(rawCls);
  return {
    ...(sess as SessionDbRow),
    teacher_id: cls.teacher_id,
    class_code: cls.class_code,
    class_name: cls.name,
    class_language: cls.language,
  };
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

  try {
    const row = await loadSessionWithClassAsync(id);
    if (!row) {
      return jsonError('Sesi kelas tidak ditemukan.', 404);
    }

    const isOwner = Boolean(teacher && teacher.id === row.teacher_id);
    const isClassStudent = Boolean(student && student.classId === row.class_id);

    if (!isOwner && !isClassStudent) {
      return jsonError('Anda tidak memiliki akses ke sesi kelas ini.', 403);
    }

    const session = mapSessionRow(row);
    const attendance = await listSessionAttendanceAsync(row.id);

    let activeQuizStats = null;
    let activeQuizForClient = session.activeQuiz;

    if (session.activeQuiz) {
      activeQuizStats = await computeQuizStatsAsync(
        session.activeQuiz.quizId,
        session.activeQuiz.questions
      );
      if (!isOwner && session.activeQuiz.isOpen) {
        activeQuizForClient = {
          ...session.activeQuiz,
          questions: stripQuizAnswers(
            session.activeQuiz.questions
          ) as typeof session.activeQuiz.questions,
        };
      }
    }

    const visibleBoardState = isOwner
      ? session.boardState
      : session.boardState.filter((el) => !el.isDraft);

    return NextResponse.json(
      {
        session: {
          ...session,
          boardState: visibleBoardState,
          activeQuiz: activeQuizForClient,
        },
        boardElements: visibleBoardState,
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
  const { teacher, student } = await getBothSessions(request);

  if (!teacher && !student) {
    return jsonError('Autentikasi diperlukan.', 401);
  }

  if (isFirebaseDataStore()) {
    const parsed = await parseJsonBody(request, patchSessionSchema);
    if (!parsed.ok) return parsed.response;

    try {
      const now = new Date().toISOString();
      const txResult = await transactFirebase((snap) => {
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

        const isOwner = Boolean(teacher && teacher.id === cls.teacher_id);
        const isEditLockHolder = Boolean(
          student &&
            student.classId === row.class_id &&
            row.edit_lock_student_id &&
            row.edit_lock_student_id === student.id
        );

        if (!isOwner && !isEditLockHolder) {
          throw new FirebaseDomainError(
            403,
            'FORBIDDEN',
            'Anda tidak memiliki izin mengedit papan tulis sesi ini.'
          );
        }

        if (
          !isOwner &&
          (parsed.data.title !== undefined ||
            parsed.data.isActive !== undefined ||
            parsed.data.editLockStudentId !== undefined)
        ) {
          throw new FirebaseDomainError(
            403,
            'FORBIDDEN',
            'Siswa dengan izin edit hanya dapat memperbarui isi papan tulis.'
          );
        }

        let nextBoardJson = row.board_state_json;
        let finalBoardElements: BoardElement[] | null = null;
        if (parsed.data.boardElements !== undefined) {
          const sanitizedBoard = sanitizeBoardElements(parsed.data.boardElements);
          if (!isOwner) {
            const existingElements = safeJsonParse<BoardElement[]>(row.board_state_json, []);
            const existingDrafts = existingElements.filter((el) => el.isDraft === true);
            const draftIds = new Set(existingDrafts.map((el) => el.id));
            const studentSafeElements = sanitizedBoard
              .filter((el) => !draftIds.has(el.id))
              .map((el) => {
                const { isDraft: _ignored, ...rest } = el;
                return rest;
              });
            finalBoardElements = [...studentSafeElements, ...existingDrafts];
          } else {
            finalBoardElements = sanitizedBoard;
          }
          nextBoardJson = JSON.stringify(finalBoardElements);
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
            const rawTarget = snapGet<Record<string, unknown>>(snap, 'students', [
              parsed.data.editLockStudentId,
            ]);
            const target = rawTarget ? normalizeStudent(rawTarget) : null;
            if (!target || target.class_id !== row.class_id) {
              throw new FirebaseDomainError(
                404,
                'STUDENT_NOT_FOUND',
                'Siswa penerima izin edit tidak ditemukan di kelas ini.'
              );
            }
            nextEditLock = parsed.data.editLockStudentId;
            editLockChanged = true;
          }
        }

        const updatedRow = normalizeSession({
          ...row,
          title: nextTitle,
          board_state_json: nextBoardJson,
          is_active: nextIsActive,
          ended_at: nextEndedAt,
          edit_lock_student_id: nextEditLock,
          updated_at: now,
        });
        snapPut(snap, 'sessions', [row.id], updatedRow as unknown as Record<string, unknown>);
        return {
          updatedRow,
          isOwner,
          finalBoardElements,
          editLockChanged,
        };
      });

      const updatedSession = mapSessionRow(txResult.updatedRow as SessionDbRow);

      if (txResult.finalBoardElements !== null) {
        emitBoardState(txResult.updatedRow.id, {
          sessionId: txResult.updatedRow.id,
          elements: txResult.finalBoardElements,
          updatedAt: now,
          actorRole: txResult.isOwner ? 'teacher' : 'student',
          actorId: txResult.isOwner ? teacher!.id : student!.id,
        });
      }

      if (txResult.editLockChanged) {
        emitToSession(txResult.updatedRow.id, 'edit_access_state', {
          sessionId: txResult.updatedRow.id,
          editLockStudentId: updatedSession.editLockStudentId,
          editRequests: updatedSession.editRequests,
        });
      }

      const responseBoardState = txResult.isOwner
        ? updatedSession.boardState
        : updatedSession.boardState.filter((el) => !el.isDraft);

      return NextResponse.json(
        {
          session: {
            ...updatedSession,
            boardState: responseBoardState,
          },
          boardElements: responseBoardState,
        },
        { status: 200 }
      );
    } catch (err) {
      const fbErr = handleFirebaseRouteError(err);
      if (fbErr) return fbErr;
      throw err;
    }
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
  let finalBoardElements: BoardElement[] | null = null;

  if (parsed.data.boardElements !== undefined) {
    const sanitizedBoard = sanitizeBoardElements(parsed.data.boardElements);
    if (!isOwner) {
      const existingElements = safeJsonParse<BoardElement[]>(row.board_state_json, []);
      const existingDrafts = existingElements.filter((el) => el.isDraft === true);
      const draftIds = new Set(existingDrafts.map((el) => el.id));
      const studentSafeElements = sanitizedBoard
        .filter((el) => !draftIds.has(el.id))
        .map((el) => {
          const { isDraft: _ignored, ...rest } = el;
          return rest;
        });
      finalBoardElements = [...studentSafeElements, ...existingDrafts];
    } else {
      finalBoardElements = sanitizedBoard;
    }
    nextBoardJson = JSON.stringify(finalBoardElements);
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

  if (finalBoardElements !== null) {
    emitBoardState(row.id, {
      sessionId: row.id,
      elements: finalBoardElements,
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

  const responseBoardState = isOwner
    ? updatedSession.boardState
    : updatedSession.boardState.filter((el) => !el.isDraft);

  return NextResponse.json(
    {
      session: {
        ...updatedSession,
        boardState: responseBoardState,
      },
      boardElements: responseBoardState,
    },
    { status: 200 }
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk menghapus papan tulis / sesi.', 401);
  }

  try {
    let classId = '';
    let nextActiveSessionId: string | null = null;

    if (isFirebaseDataStore()) {
      const result = await transactFirebase((snap) => {
        const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [id]);
        if (!rawSess) {
          throw new FirebaseDomainError(404, 'SESSION_NOT_FOUND', 'Sesi papan tulis tidak ditemukan.');
        }
        const sess = normalizeSession(rawSess);
        const rawCls = snapGet<Record<string, unknown>>(snap, 'classes', [sess.class_id]);
        if (!rawCls) {
          throw new FirebaseDomainError(404, 'CLASS_NOT_FOUND', 'Kelas tidak ditemukan.');
        }
        const cls = normalizeClass(rawCls);
        if (cls.teacher_id !== teacher.id) {
          throw new FirebaseDomainError(
            403,
            'FORBIDDEN',
            'Anda tidak memiliki izin menghapus sesi papan tulis ini.'
          );
        }
        cascadeDeleteSession(snap, sess.id);

        const remaining = snapRows(snap, 'sessions')
          .map(normalizeSession)
          .filter((s) => s.class_id === cls.id)
          .sort((a, b) => b.is_active - a.is_active || b.started_at.localeCompare(a.started_at));
        return { classId: cls.id, nextActiveSessionId: remaining[0]?.id ?? null };
      });
      classId = result.classId;
      nextActiveSessionId = result.nextActiveSessionId;
    } else {
      const row = loadSessionWithClass(id);
      if (!row) {
        return jsonError('Sesi papan tulis tidak ditemukan.', 404);
      }
      if (row.teacher_id !== teacher.id) {
        return jsonError('Anda tidak memiliki izin menghapus sesi papan tulis ini.', 403);
      }
      classId = row.class_id;
      const db = getDb();
      db.prepare('DELETE FROM sessions WHERE id = ?').run(row.id);
      const next = db
        .prepare(
          `SELECT id FROM sessions WHERE class_id = ? ORDER BY is_active DESC, started_at DESC LIMIT 1`
        )
        .get(classId) as { id: string } | undefined;
      nextActiveSessionId = next?.id ?? null;
    }

    await deleteSessionFromFirebase(id);

    return NextResponse.json(
      { ok: true, deletedSessionId: id, classId, nextActiveSessionId },
      { status: 200 }
    );
  } catch (err) {
    const fbErr = handleFirebaseRouteError(err);
    if (fbErr) return fbErr;
    return jsonError('Gagal menghapus sesi papan tulis.', 500);
  }
}
