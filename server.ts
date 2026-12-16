import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import next from 'next';

// Auto-load primary .env (and .env.local fallback) for tsx/node/bun without requiring --env-file flags
for (const envFile of ['.env', '.env.local']) {
  const envPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(envPath)) {
    if (typeof process.loadEnvFile === 'function') {
      try {
        process.loadEnvFile(envPath);
      } catch {
        // Ignore parse errors; Next.js will also load env files
      }
    }
  }
}
import { Server as SocketIOServer, type Socket } from 'socket.io';
import {
  AUTH_COOKIE_NAME,
  parseCookieHeader,
  verifySessionToken,
} from './src/lib/auth';
import { closeDb, getDb } from './src/lib/db';
import {
  listFirebaseTable,
  readFirebaseRecord,
  transactFirebase,
} from './src/lib/db/firebase-store';
import {
  eqNoCase,
  FirebaseDomainError,
  isFirebaseDataStore,
  normalizeAttendance,
  normalizeClass,
  normalizeSession,
  normalizeStudent,
  snapGet,
  snapPut,
  snapRows,
} from './src/lib/db/firebase-utils';
import {
  buildSafeBoardBroadcastPayload,
  publishSessionEventToFirebase,
} from './src/lib/realtime/firebase-rtdb';
import { generateId, normalizeClassCode, sanitizeBoardElements } from './src/lib/security';
import type {
  ActiveQuizState,
  AttendanceRecord,
  BoardElement,
  ClientToServerEvents,
  EditAccessRequest,
  QuizQuestion,
  ServerToClientEvents,
  StudentSessionUser,
  TeacherSessionUser,
} from './src/types';

interface SocketData {
  teacher: TeacherSessionUser | null;
  student: StudentSessionUser | null;
  joinedSessions: Set<string>;
}

type NoLaIO = SocketIOServer<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type NoLaSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const globalForIo = globalThis as unknown as {
  __nolaIo?: NoLaIO;
};

interface SessionRow {
  id: string;
  class_id: string;
  title: string;
  board_state_json: string;
  active_quiz_json: string | null;
  edit_lock_student_id: string | null;
  edit_requests_json: string;
  is_active: number;
  updated_at: string;
  teacher_id: string;
  class_code: string;
}

function sessionRoom(sessionId: string): string {
  return `session:${sessionId}`;
}

function teacherSessionRoom(sessionId: string): string {
  return `session:${sessionId}:teacher`;
}

function studentSessionRoom(sessionId: string): string {
  return `session:${sessionId}:student`;
}

function classRoom(classId: string): string {
  return `class:${classId}`;
}

function emitBoardStateToSession(
  io: NoLaIO,
  sessionId: string,
  elements: BoardElement[],
  updatedAt: string,
  actorRole?: 'teacher' | 'student',
  actorId?: string
): void {
  const safePayload = buildSafeBoardBroadcastPayload({
    sessionId,
    elements,
    updatedAt,
    actorRole,
    actorId,
  });
  io.to(teacherSessionRoom(sessionId)).emit('board_state', {
    sessionId,
    elements,
    updatedAt,
    actorRole,
    actorId,
  });
  io.to(studentSessionRoom(sessionId)).emit('board_state', safePayload);
  void publishSessionEventToFirebase(sessionId, 'board', safePayload);
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function getSessionWithClass(
  sessionId?: string,
  classCode?: string
): Promise<SessionRow | null> {
  if (isFirebaseDataStore()) {
    if (sessionId) {
      const rawSess = await readFirebaseRecord<Record<string, unknown>>('sessions', [sessionId]);
      if (rawSess) {
        const s = normalizeSession(rawSess);
        const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [s.class_id]);
        if (rawCls) {
          const c = normalizeClass(rawCls);
          return {
            id: s.id,
            class_id: s.class_id,
            title: s.title,
            board_state_json: s.board_state_json,
            active_quiz_json: s.active_quiz_json,
            edit_lock_student_id: s.edit_lock_student_id,
            edit_requests_json: s.edit_requests_json,
            is_active: s.is_active,
            updated_at: s.updated_at,
            teacher_id: c.teacher_id,
            class_code: c.class_code,
          };
        }
      }
    }

    if (classCode) {
      const code = normalizeClassCode(classCode);
      if (code) {
        const [rawClasses, rawSessions] = await Promise.all([
          listFirebaseTable<Record<string, unknown>>('classes'),
          listFirebaseTable<Record<string, unknown>>('sessions'),
        ]);
        const cls = rawClasses.map(normalizeClass).find((c) => eqNoCase(c.class_code, code));
        if (cls) {
          const sess = rawSessions
            .map(normalizeSession)
            .filter((s) => s.class_id === cls.id)
            .sort((a, b) => b.is_active - a.is_active || b.started_at.localeCompare(a.started_at))[0];
          if (sess) {
            return {
              id: sess.id,
              class_id: sess.class_id,
              title: sess.title,
              board_state_json: sess.board_state_json,
              active_quiz_json: sess.active_quiz_json,
              edit_lock_student_id: sess.edit_lock_student_id,
              edit_requests_json: sess.edit_requests_json,
              is_active: sess.is_active,
              updated_at: sess.updated_at,
              teacher_id: cls.teacher_id,
              class_code: cls.class_code,
            };
          }
        }
      }
    }
    return null;
  }

  const db = getDb();
  if (sessionId) {
    const row = db
      .prepare(
        `SELECT s.id, s.class_id, s.title, s.board_state_json, s.active_quiz_json,
                s.edit_lock_student_id, s.edit_requests_json, s.is_active, s.updated_at,
                c.teacher_id, c.class_code
         FROM sessions s
         JOIN classes c ON c.id = s.class_id
         WHERE s.id = ?`
      )
      .get(sessionId) as SessionRow | undefined;
    if (row) return row;
  }

  if (classCode) {
    const code = normalizeClassCode(classCode);
    if (code) {
      const row = db
        .prepare(
          `SELECT s.id, s.class_id, s.title, s.board_state_json, s.active_quiz_json,
                  s.edit_lock_student_id, s.edit_requests_json, s.is_active, s.updated_at,
                  c.teacher_id, c.class_code
           FROM sessions s
           JOIN classes c ON c.id = s.class_id
           WHERE c.class_code = ? COLLATE NOCASE
           ORDER BY s.is_active DESC, s.started_at DESC
           LIMIT 1`
        )
        .get(code) as SessionRow | undefined;
      if (row) return row;
    }
  }

  return null;
}

async function listSessionAttendance(sessionId: string): Promise<AttendanceRecord[]> {
  if (isFirebaseDataStore()) {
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
    return rawAtt
      .map(normalizeAttendance)
      .filter((a) => a.session_id === sessionId && studentMap.has(a.student_id))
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
  }

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT a.id, a.session_id, a.student_id, st.nickname, a.status, a.joined_at, a.updated_at
       FROM attendance a
       JOIN students st ON st.id = a.student_id
       WHERE a.session_id = ?
       ORDER BY a.joined_at ASC`
    )
    .all(sessionId) as Array<{
    id: string;
    session_id: string;
    student_id: string;
    nickname: string;
    status: 'present' | 'absent';
    joined_at: string;
    updated_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    sessionId: r.session_id,
    studentId: r.student_id,
    nickname: r.nickname,
    status: r.status,
    joinedAt: r.joined_at,
    updatedAt: r.updated_at,
  }));
}

function isTeacherOwner(socket: NoLaSocket, session: SessionRow): boolean {
  return Boolean(socket.data.teacher && socket.data.teacher.id === session.teacher_id);
}

function sanitizeActiveQuizForSocket(
  quiz: ActiveQuizState | null,
  includeAnswers: boolean
): ActiveQuizState | null {
  if (!quiz) return null;
  if (includeAnswers || !quiz.isOpen) return quiz;
  return {
    ...quiz,
    questions: quiz.questions.map((q) => {
      const { correctAnswer: _hidden, explanation: _exp, ...rest } = q;
      return rest as unknown as QuizQuestion;
    }),
  };
}

function attachSocketHandlers(io: NoLaIO): void {
  io.use((socket, nextMiddleware) => {
    const cookies = parseCookieHeader(socket.handshake.headers.cookie);
    const authHeader = socket.handshake.headers.authorization;
    const bearerMatch = typeof authHeader === 'string' ? /^Bearer\s+(.+)$/i.exec(authHeader.trim()) : null;
    const handshakeToken =
      (typeof socket.handshake.auth?.token === 'string' && socket.handshake.auth.token) ||
      bearerMatch?.[1] ||
      cookies[AUTH_COOKIE_NAME];

    const sessionUser = verifySessionToken(handshakeToken);

    socket.data.teacher = sessionUser?.role === 'teacher' ? sessionUser : null;
    socket.data.student = sessionUser?.role === 'student' ? sessionUser : null;
    socket.data.joinedSessions = new Set<string>();
    nextMiddleware();
  });

  io.on('connection', (socket: NoLaSocket) => {
    socket.on('join_session', async (payload) => {
      try {
        const session = await getSessionWithClass(payload?.sessionId, payload?.classCode);
        if (!session) {
          socket.emit('error_message', {
            code: 'SESSION_NOT_FOUND',
            message: 'Sesi kelas tidak ditemukan.',
          });
          return;
        }

        const isOwner = isTeacherOwner(socket, session);
        const isClassStudent = Boolean(
          socket.data.student && socket.data.student.classId === session.class_id
        );
        if (!isOwner && !isClassStudent) {
          socket.emit('error_message', {
            code: 'UNAUTHORIZED',
            message: 'Autentikasi kelas diperlukan untuk bergabung ke sesi.',
          });
          return;
        }

        const viewAsTeacher = isOwner && payload.role !== 'student';
        const room = sessionRoom(session.id);
        void socket.join(room);
        void socket.join(classRoom(session.class_id));
        void socket.join(
          viewAsTeacher ? teacherSessionRoom(session.id) : studentSessionRoom(session.id)
        );
        void socket.leave(
          viewAsTeacher ? studentSessionRoom(session.id) : teacherSessionRoom(session.id)
        );
        socket.data.joinedSessions.add(session.id);

        const now = new Date().toISOString();

        if (isFirebaseDataStore()) {
          if (payload.role === 'student' && isClassStudent) {
            const studentId = socket.data.student!.id;
            await transactFirebase((snap) => {
              const rawSt = snapGet<Record<string, unknown>>(snap, 'students', [studentId]);
              const st = rawSt ? normalizeStudent(rawSt) : null;
              if (!st || st.class_id !== session.class_id) return;
              const prevAtt = snapRows<Record<string, unknown>>(snap, 'attendance')
                .map(normalizeAttendance)
                .find((a) => a.session_id === session.id && a.student_id === st.id);
              const attRow = prevAtt
                ? { ...prevAtt, status: 'present' as const, updated_at: now }
                : {
                    id: generateId('att'),
                    session_id: session.id,
                    student_id: st.id,
                    status: 'present' as const,
                    joined_at: now,
                    updated_at: now,
                  };
              snapPut(snap, 'attendance', [attRow.id], attRow as unknown as Record<string, unknown>);
            });
          }
        } else {
          const db = getDb();
          if (payload.role === 'student' && isClassStudent) {
            const studentId = socket.data.student!.id;
            const studentRow = db
              .prepare('SELECT id, class_id, nickname FROM students WHERE id = ? AND class_id = ?')
              .get(studentId, session.class_id) as
              | { id: string; class_id: string; nickname: string }
              | undefined;

            if (studentRow) {
              // Auto-mark student present on joining session
              db.prepare(
                `INSERT INTO attendance (id, session_id, student_id, status, joined_at, updated_at)
                 VALUES (?, ?, ?, 'present', ?, ?)
                 ON CONFLICT(session_id, student_id)
                 DO UPDATE SET status = 'present', updated_at = excluded.updated_at`
              ).run(generateId('att'), session.id, studentRow.id, now, now);
            }
          }
        }

        const attendance = await listSessionAttendance(session.id);
        const elements = safeJsonParse<BoardElement[]>(session.board_state_json, []);
        const rawActiveQuiz = safeJsonParse<ActiveQuizState | null>(session.active_quiz_json, null);
        const activeQuiz = sanitizeActiveQuizForSocket(rawActiveQuiz, viewAsTeacher);
        const editRequests = safeJsonParse<EditAccessRequest[]>(session.edit_requests_json, []);

        socket.emit('session_state', {
          sessionId: session.id,
          elements: viewAsTeacher ? elements : elements.filter((el) => !el.isDraft),
          attendance,
          activeQuiz,
          editLockStudentId: session.edit_lock_student_id,
          editRequests,
        });

        const attendancePayload = {
          sessionId: session.id,
          attendance,
        };
        io.to(room).emit('attendance_state', attendancePayload);
        void publishSessionEventToFirebase(session.id, 'attendance', attendancePayload);
      } catch (err) {
        console.error('[NoLa Socket] join_session error:', err);
        socket.emit('error_message', {
          code: 'JOIN_FAILED',
          message: 'Gagal bergabung ke sesi kelas.',
        });
      }
    });

    socket.on('leave_session', (payload) => {
      if (!payload?.sessionId) return;
      void socket.leave(sessionRoom(payload.sessionId));
      void socket.leave(teacherSessionRoom(payload.sessionId));
      void socket.leave(studentSessionRoom(payload.sessionId));
      socket.data.joinedSessions.delete(payload.sessionId);
    });

    socket.on('board_update', async (payload) => {
      try {
        if (!payload?.sessionId) return;

        let actorRole: 'teacher' | 'student' = payload.actorRole === 'student' ? 'student' : 'teacher';
        let actorId = payload.actorId ?? '';
        let finalElements: BoardElement[];
        const updatedAt = new Date().toISOString();

        if (isFirebaseDataStore()) {
          const sanitizedElements = sanitizeBoardElements(payload.elements);
          const res = await transactFirebase((snap) => {
            const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [payload.sessionId]);
            if (!rawSess) {
              throw new FirebaseDomainError(404, 'SESSION_NOT_FOUND', 'Sesi tidak ditemukan.');
            }
            const sess = normalizeSession(rawSess);
            const rawCls = snapGet<Record<string, unknown>>(snap, 'classes', [sess.class_id]);
            if (!rawCls) {
              throw new FirebaseDomainError(404, 'SESSION_NOT_FOUND', 'Sesi tidak ditemukan.');
            }
            const cls = normalizeClass(rawCls);

            let authorized = false;
            let resolvedActorId = actorId;
            if (actorRole === 'teacher') {
              if (socket.data.teacher && socket.data.teacher.id === cls.teacher_id) {
                authorized = true;
                resolvedActorId = socket.data.teacher.id;
              }
            } else {
              const verifiedStudentId = socket.data.student?.id;
              if (
                verifiedStudentId &&
                sess.edit_lock_student_id &&
                sess.edit_lock_student_id === verifiedStudentId
              ) {
                authorized = true;
                resolvedActorId = verifiedStudentId;
              }
            }

            if (!authorized) {
              throw new FirebaseDomainError(
                403,
                'EDIT_NOT_AUTHORIZED',
                'Anda tidak memiliki izin edit untuk papan tulis sesi ini.'
              );
            }

            let nextElements: BoardElement[];
            if (actorRole === 'student') {
              const existingElements = safeJsonParse<BoardElement[]>(sess.board_state_json, []);
              const preservedDrafts = existingElements.filter((el) => el.isDraft === true);
              const draftIds = new Set(preservedDrafts.map((el) => el.id));
              const studentSafeElements = sanitizedElements
                .filter((el) => !draftIds.has(el.id))
                .map((el) => {
                  const { isDraft: _ignored, ...rest } = el;
                  return rest;
                });
              nextElements = [...studentSafeElements, ...preservedDrafts];
            } else {
              nextElements = sanitizedElements;
            }

            snapPut(snap, 'sessions', [sess.id], {
              ...sess,
              board_state_json: JSON.stringify(nextElements),
              updated_at: updatedAt,
            });
            return { sessionId: sess.id, finalElements: nextElements, actorId: resolvedActorId };
          });

          finalElements = res.finalElements;
          actorId = res.actorId;
          emitBoardStateToSession(
            io,
            res.sessionId,
            finalElements,
            updatedAt,
            actorRole,
            actorId
          );
          return;
        }

        const session = await getSessionWithClass(payload.sessionId);
        if (!session) {
          socket.emit('error_message', {
            code: 'SESSION_NOT_FOUND',
            message: 'Sesi tidak ditemukan.',
          });
          return;
        }

        let authorized = false;
        if (actorRole === 'teacher') {
          if (isTeacherOwner(socket, session)) {
            authorized = true;
            actorId = socket.data.teacher!.id;
          }
        } else {
          const verifiedStudentId = socket.data.student?.id;
          if (
            verifiedStudentId &&
            session.edit_lock_student_id &&
            session.edit_lock_student_id === verifiedStudentId
          ) {
            authorized = true;
            actorId = verifiedStudentId;
          }
        }

        if (!authorized) {
          socket.emit('error_message', {
            code: 'EDIT_NOT_AUTHORIZED',
            message: 'Anda tidak memiliki izin edit untuk papan tulis sesi ini.',
          });
          return;
        }

        const sanitizedElements = sanitizeBoardElements(payload.elements);
        if (actorRole === 'student') {
          const existingElements = safeJsonParse<BoardElement[]>(session.board_state_json, []);
          const preservedDrafts = existingElements.filter((el) => el.isDraft === true);
          const draftIds = new Set(preservedDrafts.map((el) => el.id));
          const studentSafeElements = sanitizedElements
            .filter((el) => !draftIds.has(el.id))
            .map((el) => {
              const { isDraft: _ignored, ...rest } = el;
              return rest;
            });
          finalElements = [...studentSafeElements, ...preservedDrafts];
        } else {
          finalElements = sanitizedElements;
        }

        const db = getDb();
        db.prepare(
          'UPDATE sessions SET board_state_json = ?, updated_at = ? WHERE id = ?'
        ).run(JSON.stringify(finalElements), updatedAt, session.id);

        emitBoardStateToSession(
          io,
          session.id,
          finalElements,
          updatedAt,
          actorRole,
          actorId
        );
      } catch (err) {
        if (err instanceof FirebaseDomainError) {
          socket.emit('error_message', { code: err.code, message: err.message });
          return;
        }
        console.error('[NoLa Socket] board_update error:', err);
        socket.emit('error_message', {
          code: 'BOARD_UPDATE_FAILED',
          message: 'Gagal menyimpan pembaruan papan tulis.',
        });
      }
    });

    socket.on('attendance_update', async (payload) => {
      try {
        if (!payload?.sessionId || !payload?.studentId) return;
        if (payload.status !== 'present' && payload.status !== 'absent') return;

        if (isFirebaseDataStore()) {
          const now = new Date().toISOString();
          const attendance = await transactFirebase((snap) => {
            const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [payload.sessionId]);
            if (!rawSess) {
              throw new FirebaseDomainError(403, 'FORBIDDEN', 'Hanya guru kelas yang dapat mengubah absensi.');
            }
            const sess = normalizeSession(rawSess);
            const rawCls = snapGet<Record<string, unknown>>(snap, 'classes', [sess.class_id]);
            const cls = rawCls ? normalizeClass(rawCls) : null;
            if (!cls || !socket.data.teacher || socket.data.teacher.id !== cls.teacher_id) {
              throw new FirebaseDomainError(403, 'FORBIDDEN', 'Hanya guru kelas yang dapat mengubah absensi.');
            }
            const rawSt = snapGet<Record<string, unknown>>(snap, 'students', [payload.studentId]);
            const st = rawSt ? normalizeStudent(rawSt) : null;
            if (!st || st.class_id !== sess.class_id) {
              throw new FirebaseDomainError(404, 'STUDENT_NOT_FOUND', 'Siswa tidak terdaftar di kelas ini.');
            }

            const existing = snapRows<Record<string, unknown>>(snap, 'attendance')
              .map(normalizeAttendance)
              .find((a) => a.session_id === sess.id && a.student_id === payload.studentId);
            const attRow = existing
              ? { ...existing, status: payload.status, updated_at: now }
              : {
                  id: generateId('att'),
                  session_id: sess.id,
                  student_id: payload.studentId,
                  status: payload.status,
                  joined_at: now,
                  updated_at: now,
                };
            snapPut(snap, 'attendance', [attRow.id], attRow as unknown as Record<string, unknown>);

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
          const attendancePayload = { sessionId: payload.sessionId, attendance };
          io.to(sessionRoom(payload.sessionId)).emit('attendance_state', attendancePayload);
          void publishSessionEventToFirebase(payload.sessionId, 'attendance', attendancePayload);
          return;
        }

        const session = await getSessionWithClass(payload.sessionId);
        if (!session || !isTeacherOwner(socket, session)) {
          socket.emit('error_message', {
            code: 'FORBIDDEN',
            message: 'Hanya guru kelas yang dapat mengubah absensi.',
          });
          return;
        }

        const db = getDb();
        const studentExists = db
          .prepare('SELECT id FROM students WHERE id = ? AND class_id = ?')
          .get(payload.studentId, session.class_id);
        if (!studentExists) {
          socket.emit('error_message', {
            code: 'STUDENT_NOT_FOUND',
            message: 'Siswa tidak terdaftar di kelas ini.',
          });
          return;
        }

        const now = new Date().toISOString();
        db.prepare(
          `INSERT INTO attendance (id, session_id, student_id, status, joined_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(session_id, student_id)
           DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`
        ).run(generateId('att'), session.id, payload.studentId, payload.status, now, now);

        const attendance = await listSessionAttendance(session.id);
        const attendancePayload = {
          sessionId: session.id,
          attendance,
        };
        io.to(sessionRoom(session.id)).emit('attendance_state', attendancePayload);
        void publishSessionEventToFirebase(session.id, 'attendance', attendancePayload);
      } catch (err) {
        if (err instanceof FirebaseDomainError) {
          socket.emit('error_message', { code: err.code, message: err.message });
          return;
        }
        console.error('[NoLa Socket] attendance_update error:', err);
      }
    });

    socket.on('quiz_update', async (payload) => {
      try {
        if (!payload?.sessionId) return;
        const now = new Date().toISOString();
        const serializedQuiz = payload.quiz ? JSON.stringify(payload.quiz) : null;

        if (isFirebaseDataStore()) {
          await transactFirebase((snap) => {
            const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [payload.sessionId]);
            if (!rawSess) {
              throw new FirebaseDomainError(403, 'FORBIDDEN', 'Hanya guru kelas yang dapat mengontrol kuis langsung.');
            }
            const sess = normalizeSession(rawSess);
            const rawCls = snapGet<Record<string, unknown>>(snap, 'classes', [sess.class_id]);
            const cls = rawCls ? normalizeClass(rawCls) : null;
            if (!cls || !socket.data.teacher || socket.data.teacher.id !== cls.teacher_id) {
              throw new FirebaseDomainError(403, 'FORBIDDEN', 'Hanya guru kelas yang dapat mengontrol kuis langsung.');
            }
            snapPut(snap, 'sessions', [sess.id], {
              ...sess,
              active_quiz_json: serializedQuiz,
              updated_at: now,
            });
          });
        } else {
          const session = await getSessionWithClass(payload.sessionId);
          if (!session || !isTeacherOwner(socket, session)) {
            socket.emit('error_message', {
              code: 'FORBIDDEN',
              message: 'Hanya guru kelas yang dapat mengontrol kuis langsung.',
            });
            return;
          }

          const db = getDb();
          db.prepare(
            'UPDATE sessions SET active_quiz_json = ?, updated_at = ? WHERE id = ?'
          ).run(serializedQuiz, now, session.id);
        }

        const broadcastQuiz = sanitizeActiveQuizForSocket(payload.quiz ?? null, false);
        const quizPayload = {
          sessionId: payload.sessionId,
          quiz: broadcastQuiz,
          stats: payload.stats ?? null,
        };

        io.to(sessionRoom(payload.sessionId)).emit('quiz_state', quizPayload);
        void publishSessionEventToFirebase(payload.sessionId, 'activeQuiz', quizPayload);
      } catch (err) {
        if (err instanceof FirebaseDomainError) {
          socket.emit('error_message', { code: err.code, message: err.message });
          return;
        }
        console.error('[NoLa Socket] quiz_update error:', err);
      }
    });

    socket.on('wheel_result', async (payload) => {
      try {
        if (!payload?.sessionId || !payload?.result) return;
        const session = await getSessionWithClass(payload.sessionId);
        if (!session || !isTeacherOwner(socket, session)) {
          socket.emit('error_message', {
            code: 'FORBIDDEN',
            message: 'Hanya guru kelas yang dapat menyiarkan hasil roda undian.',
          });
          return;
        }

        const wheelPayload = {
          sessionId: session.id,
          result: payload.result,
        };
        io.to(sessionRoom(session.id)).emit('wheel_result', wheelPayload);
        void publishSessionEventToFirebase(session.id, 'wheelResult', wheelPayload);
      } catch (err) {
        console.error('[NoLa Socket] wheel_result error:', err);
      }
    });

    // P2: Student requests temporary edit access (at most 1 lock holder at a time)
    socket.on('edit_access_request', async (payload) => {
      try {
        if (!payload?.sessionId) return;
        const studentSession = socket.data.student;

        if (isFirebaseDataStore()) {
          const now = new Date().toISOString();
          const editAccessPayload = await transactFirebase((snap) => {
            const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [payload.sessionId]);
            if (!rawSess) return null;
            const sess = normalizeSession(rawSess);
            if (!studentSession || studentSession.classId !== sess.class_id) {
              throw new FirebaseDomainError(
                403,
                'FORBIDDEN',
                'Masuk sebagai siswa kelas ini untuk meminta izin edit.'
              );
            }
            const requests = safeJsonParse<EditAccessRequest[]>(sess.edit_requests_json, []);
            const alreadyHolder = sess.edit_lock_student_id === studentSession.id;
            const alreadyRequested = requests.some((r) => r.studentId === studentSession.id);
            if (!alreadyHolder && !alreadyRequested) {
              requests.push({
                studentId: studentSession.id,
                nickname: studentSession.nickname,
                requestedAt: now,
              });
              snapPut(snap, 'sessions', [sess.id], {
                ...sess,
                edit_requests_json: JSON.stringify(requests),
                updated_at: now,
              });
            }
            return {
              sessionId: sess.id,
              editLockStudentId: sess.edit_lock_student_id,
              editRequests: requests,
            };
          });
          if (!editAccessPayload) return;
          io.to(sessionRoom(payload.sessionId)).emit('edit_access_state', editAccessPayload);
          void publishSessionEventToFirebase(payload.sessionId, 'editAccess', editAccessPayload);
          return;
        }

        const session = await getSessionWithClass(payload.sessionId);
        if (!session) return;

        if (!studentSession || studentSession.classId !== session.class_id) {
          socket.emit('error_message', {
            code: 'FORBIDDEN',
            message: 'Masuk sebagai siswa kelas ini untuk meminta izin edit.',
          });
          return;
        }

        const requests = safeJsonParse<EditAccessRequest[]>(session.edit_requests_json, []);
        const alreadyHolder = session.edit_lock_student_id === studentSession.id;
        const alreadyRequested = requests.some((r) => r.studentId === studentSession.id);

        if (!alreadyHolder && !alreadyRequested) {
          requests.push({
            studentId: studentSession.id,
            nickname: studentSession.nickname,
            requestedAt: new Date().toISOString(),
          });

          const db = getDb();
          db.prepare(
            'UPDATE sessions SET edit_requests_json = ?, updated_at = ? WHERE id = ?'
          ).run(JSON.stringify(requests), new Date().toISOString(), session.id);
        }

        const editAccessPayload = {
          sessionId: session.id,
          editLockStudentId: session.edit_lock_student_id,
          editRequests: requests,
        };
        io.to(sessionRoom(session.id)).emit('edit_access_state', editAccessPayload);
        void publishSessionEventToFirebase(session.id, 'editAccess', editAccessPayload);
      } catch (err) {
        if (err instanceof FirebaseDomainError) {
          socket.emit('error_message', { code: err.code, message: err.message });
          return;
        }
        console.error('[NoLa Socket] edit_access_request error:', err);
      }
    });

    // P2: Teacher grants single exclusive edit lock to one student at a time
    socket.on('edit_access_grant', async (payload) => {
      try {
        if (!payload?.sessionId || !payload?.studentId) return;

        if (isFirebaseDataStore()) {
          const now = new Date().toISOString();
          const editAccessPayload = await transactFirebase((snap) => {
            const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [payload.sessionId]);
            if (!rawSess) {
              throw new FirebaseDomainError(403, 'FORBIDDEN', 'Hanya guru yang dapat memberikan izin edit papan.');
            }
            const sess = normalizeSession(rawSess);
            const rawCls = snapGet<Record<string, unknown>>(snap, 'classes', [sess.class_id]);
            const cls = rawCls ? normalizeClass(rawCls) : null;
            if (!cls || !socket.data.teacher || socket.data.teacher.id !== cls.teacher_id) {
              throw new FirebaseDomainError(403, 'FORBIDDEN', 'Hanya guru yang dapat memberikan izin edit papan.');
            }
            const rawSt = snapGet<Record<string, unknown>>(snap, 'students', [payload.studentId]);
            const st = rawSt ? normalizeStudent(rawSt) : null;
            if (!st || st.class_id !== sess.class_id) return null;

            const remainingRequests = safeJsonParse<EditAccessRequest[]>(
              sess.edit_requests_json,
              []
            ).filter((r) => r.studentId !== payload.studentId);

            snapPut(snap, 'sessions', [sess.id], {
              ...sess,
              edit_lock_student_id: payload.studentId,
              edit_requests_json: JSON.stringify(remainingRequests),
              updated_at: now,
            });
            return {
              sessionId: sess.id,
              editLockStudentId: payload.studentId,
              editRequests: remainingRequests,
            };
          });
          if (!editAccessPayload) return;
          io.to(sessionRoom(payload.sessionId)).emit('edit_access_state', editAccessPayload);
          void publishSessionEventToFirebase(payload.sessionId, 'editAccess', editAccessPayload);
          return;
        }

        const session = await getSessionWithClass(payload.sessionId);
        if (!session || !isTeacherOwner(socket, session)) {
          socket.emit('error_message', {
            code: 'FORBIDDEN',
            message: 'Hanya guru yang dapat memberikan izin edit papan.',
          });
          return;
        }

        const db = getDb();
        const studentExists = db
          .prepare('SELECT id FROM students WHERE id = ? AND class_id = ?')
          .get(payload.studentId, session.class_id);
        if (!studentExists) return;

        const remainingRequests = safeJsonParse<EditAccessRequest[]>(
          session.edit_requests_json,
          []
        ).filter((r) => r.studentId !== payload.studentId);

        db.prepare(
          'UPDATE sessions SET edit_lock_student_id = ?, edit_requests_json = ?, updated_at = ? WHERE id = ?'
        ).run(
          payload.studentId,
          JSON.stringify(remainingRequests),
          new Date().toISOString(),
          session.id
        );

        const editAccessPayload = {
          sessionId: session.id,
          editLockStudentId: payload.studentId,
          editRequests: remainingRequests,
        };
        io.to(sessionRoom(session.id)).emit('edit_access_state', editAccessPayload);
        void publishSessionEventToFirebase(session.id, 'editAccess', editAccessPayload);
      } catch (err) {
        if (err instanceof FirebaseDomainError) {
          socket.emit('error_message', { code: err.code, message: err.message });
          return;
        }
        console.error('[NoLa Socket] edit_access_grant error:', err);
      }
    });

    // P2: Teacher revokes edit lock (or denies request), or lock-holding student releases lock
    socket.on('edit_access_revoke', async (payload) => {
      try {
        if (!payload?.sessionId) return;

        if (isFirebaseDataStore()) {
          const now = new Date().toISOString();
          const editAccessPayload = await transactFirebase((snap) => {
            const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [payload.sessionId]);
            if (!rawSess) return null;
            const sess = normalizeSession(rawSess);
            const rawCls = snapGet<Record<string, unknown>>(snap, 'classes', [sess.class_id]);
            const cls = rawCls ? normalizeClass(rawCls) : null;
            const isOwner = Boolean(cls && socket.data.teacher && socket.data.teacher.id === cls.teacher_id);
            const isSelfRelease =
              Boolean(socket.data.student?.id) &&
              socket.data.student?.id === sess.edit_lock_student_id &&
              (!payload.studentId || payload.studentId === socket.data.student?.id);
            if (!isOwner && !isSelfRelease) {
              throw new FirebaseDomainError(403, 'FORBIDDEN', 'Tidak diizinkan mencabut izin edit.');
            }
            const requests = safeJsonParse<EditAccessRequest[]>(sess.edit_requests_json, []);
            const nextRequests = payload.studentId
              ? requests.filter((r) => r.studentId !== payload.studentId)
              : requests;
            const nextLock =
              !payload.studentId || sess.edit_lock_student_id === payload.studentId
                ? null
                : sess.edit_lock_student_id;
            snapPut(snap, 'sessions', [sess.id], {
              ...sess,
              edit_lock_student_id: nextLock,
              edit_requests_json: JSON.stringify(nextRequests),
              updated_at: now,
            });
            return {
              sessionId: sess.id,
              editLockStudentId: nextLock,
              editRequests: nextRequests,
            };
          });
          if (!editAccessPayload) return;
          io.to(sessionRoom(payload.sessionId)).emit('edit_access_state', editAccessPayload);
          void publishSessionEventToFirebase(payload.sessionId, 'editAccess', editAccessPayload);
          return;
        }

        const session = await getSessionWithClass(payload.sessionId);
        if (!session) return;

        const isOwner = isTeacherOwner(socket, session);
        const isSelfRelease =
          Boolean(socket.data.student?.id) &&
          socket.data.student?.id === session.edit_lock_student_id &&
          (!payload.studentId || payload.studentId === socket.data.student?.id);

        if (!isOwner && !isSelfRelease) {
          socket.emit('error_message', {
            code: 'FORBIDDEN',
            message: 'Tidak diizinkan mencabut izin edit.',
          });
          return;
        }

        const requests = safeJsonParse<EditAccessRequest[]>(session.edit_requests_json, []);
        const nextRequests = payload.studentId
          ? requests.filter((r) => r.studentId !== payload.studentId)
          : requests;

        const nextLock =
          !payload.studentId || session.edit_lock_student_id === payload.studentId
            ? null
            : session.edit_lock_student_id;

        const db = getDb();
        db.prepare(
          'UPDATE sessions SET edit_lock_student_id = ?, edit_requests_json = ?, updated_at = ? WHERE id = ?'
        ).run(nextLock, JSON.stringify(nextRequests), new Date().toISOString(), session.id);

        const editAccessPayload = {
          sessionId: session.id,
          editLockStudentId: nextLock,
          editRequests: nextRequests,
        };
        io.to(sessionRoom(session.id)).emit('edit_access_state', editAccessPayload);
        void publishSessionEventToFirebase(session.id, 'editAccess', editAccessPayload);
      } catch (err) {
        if (err instanceof FirebaseDomainError) {
          socket.emit('error_message', { code: err.code, message: err.message });
          return;
        }
        console.error('[NoLa Socket] edit_access_revoke error:', err);
      }
    });
  });
}

async function startServer(): Promise<void> {
  const dev = process.env.NODE_ENV !== 'production';
  const hostname = process.env.HOSTNAME || '0.0.0.0';
  const port = Number.parseInt(process.env.PORT || '3000', 10);

  // Initialize SQLite schema & idempotent demo seed on startup when SQLite is active
  if (!isFirebaseDataStore()) {
    getDb();
  }

  const nextApp = next({ dev, hostname, port });
  const handle = nextApp.getRequestHandler();

  await nextApp.prepare();

  const httpServer = http.createServer((req, res) => {
    void handle(req, res);
  });

  const io: NoLaIO = new SocketIOServer(httpServer, {
    path: '/socket.io',
    addTrailingSlash: false,
    transports: ['websocket', 'polling'],
    // Keep Next.js dev HMR WebSocket upgrades working alongside Socket.IO
    destroyUpgrade: false,
  });

  globalForIo.__nolaIo = io;
  attachSocketHandlers(io);

  httpServer.listen(port, hostname, () => {
    console.log(`[NoLa] Server ready on http://localhost:${port} (env: ${dev ? 'development' : 'production'})`);
  });

  const shutdown = (signal: string) => {
    console.log(`[NoLa] Received ${signal}, shutting down cleanly...`);
    const forceTimer = setTimeout(() => {
      closeDb();
      process.exit(0);
    }, 1500);
    forceTimer.unref();

    io.close(() => {
      httpServer.close(() => {
        clearTimeout(forceTimer);
        closeDb();
        process.exit(0);
      });
      httpServer.closeAllConnections?.();
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void startServer();
