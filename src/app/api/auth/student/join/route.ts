import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getStudentSession, hashPin, setSessionCookie, verifyPin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { generateId, normalizeClassCode, sanitizeNickname } from '@/lib/security';
import {
  emitToSession,
  jsonError,
  listSessionAttendance,
  parseJsonBody,
} from '@/app/api/_lib/helpers';
import type { StudentSessionUser } from '@/types';

const studentJoinSchema = z.object({
  classCode: z.string().trim().min(4, 'Kode kelas minimal 4 karakter').max(12),
  nickname: z.string().trim().min(1, 'Nama panggilan wajib diisi').max(40),
  pin: z
    .string()
    .trim()
    .optional()
    .transform((val) => (val === '' ? undefined : val))
    .refine((val) => val === undefined || /^\d{4}$/.test(val), {
      message: 'PIN opsional harus berupa 4 digit angka.',
    }),
});

export async function POST(request: Request): Promise<NextResponse> {
  const parsed = await parseJsonBody(request, studentJoinSchema);
  if (!parsed.ok) return parsed.response;

  const classCode = normalizeClassCode(parsed.data.classCode);
  const nickname = sanitizeNickname(parsed.data.nickname);
  const pin = parsed.data.pin;

  if (!classCode) {
    return jsonError('Kode kelas tidak valid.', 400);
  }
  if (!nickname) {
    return jsonError('Nama panggilan siswa tidak valid.', 400);
  }

  const db = getDb();
  const cls = db
    .prepare('SELECT id, name, class_code, language FROM classes WHERE class_code = ? COLLATE NOCASE')
    .get(classCode) as
    | { id: string; name: string; class_code: string; language: string }
    | undefined;

  if (!cls) {
    return jsonError('Kode kelas tidak ditemukan. Periksa kembali kode dari gurumu.', 404);
  }

  const now = new Date().toISOString();

  // Privacy-first student lookup/creation: nickname + optional PIN only, NEVER email.
  let studentRow = db
    .prepare(
      `SELECT id, class_id, nickname, pin_hash
       FROM students
       WHERE class_id = ? AND nickname = ? COLLATE NOCASE`
    )
    .get(cls.id, nickname) as
    | { id: string; class_id: string; nickname: string; pin_hash: string | null }
    | undefined;

  let isNewStudent = false;

  if (studentRow) {
    if (studentRow.pin_hash) {
      if (!pin || !verifyPin(pin, studentRow.pin_hash)) {
        return jsonError(
          'Nama panggilan ini dilindungi PIN 4 digit. Masukkan PIN yang benar atau gunakan nama panggilan lain.',
          401,
          { requiresPin: true }
        );
      }
    } else if (pin) {
      const existingSession = await getStudentSession(request);
      if (existingSession?.id !== studentRow.id) {
        return jsonError(
          'Nama panggilan ini sudah terdaftar tanpa PIN. Masuk tanpa PIN jika ini akun Anda, atau gunakan nama panggilan lain.',
          409
        );
      }
      const nextPinHash = hashPin(pin);
      db.prepare('UPDATE students SET pin_hash = ?, updated_at = ? WHERE id = ?').run(
        nextPinHash,
        now,
        studentRow.id
      );
      studentRow = { ...studentRow, pin_hash: nextPinHash };
    }
  } else {
    const studentId = generateId('student');
    const pinHash = pin ? hashPin(pin) : null;
    db.prepare(
      `INSERT INTO students (id, class_id, nickname, pin_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(studentId, cls.id, nickname, pinHash, now, now);

    studentRow = {
      id: studentId,
      class_id: cls.id,
      nickname,
      pin_hash: pinHash,
    };
    isNewStudent = true;
  }

  // Auto-mark present in active session if one exists and broadcast live attendance
  const activeSession = db
    .prepare(
      `SELECT id, title FROM sessions
       WHERE class_id = ? AND is_active = 1
       ORDER BY started_at DESC
       LIMIT 1`
    )
    .get(cls.id) as { id: string; title: string } | undefined;

  if (activeSession) {
    db.prepare(
      `INSERT INTO attendance (id, session_id, student_id, status, joined_at, updated_at)
       VALUES (?, ?, ?, 'present', ?, ?)
       ON CONFLICT(session_id, student_id)
       DO UPDATE SET status = 'present', updated_at = excluded.updated_at`
    ).run(generateId('att'), activeSession.id, studentRow.id, now, now);

    const attendance = listSessionAttendance(activeSession.id);
    emitToSession(activeSession.id, 'attendance_state', {
      sessionId: activeSession.id,
      attendance,
    });
  }

  const studentUser: StudentSessionUser = {
    role: 'student',
    id: studentRow.id,
    classId: cls.id,
    classCode: cls.class_code,
    nickname: studentRow.nickname,
  };

  const response = NextResponse.json(
    {
      student: studentUser,
      isNewStudent,
      classId: cls.id,
      className: cls.name,
      classCode: cls.class_code,
      activeSessionId: activeSession?.id ?? null,
      activeSessionTitle: activeSession?.title ?? null,
    },
    { status: isNewStudent ? 201 : 200 }
  );
  setSessionCookie(response, studentUser, { request });
  return response;
}
