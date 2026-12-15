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
import {
  enrollStudentAccountInClass,
  toStudentSessionUser,
  type StudentAccountDbRow,
} from '@/app/api/_lib/auth-service';
import type { StudentSessionUser } from '@/types';

const studentJoinSchema = z.object({
  classCode: z.string().trim().min(4, 'Kode kelas minimal 4 karakter').max(12),
  nickname: z.string().trim().max(40).optional().default(''),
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
  if (!classCode) {
    return jsonError('Kode kelas tidak valid.', 400);
  }

  const db = getDb();
  const existingSession = await getStudentSession(request);

  // If authenticated via registered student account, enroll directly without needing re-registration
  if (existingSession?.accountId) {
    const accountRow = db
      .prepare('SELECT id, nama, kelas, email, nis FROM student_accounts WHERE id = ?')
      .get(existingSession.accountId) as
      | Pick<StudentAccountDbRow, 'id' | 'nama' | 'kelas' | 'email' | 'nis'>
      | undefined;

    if (accountRow) {
      const enrollment = enrollStudentAccountInClass(db, accountRow, classCode);
      if (!enrollment) {
        return jsonError('Kode kelas tidak ditemukan. Periksa kembali kode dari gurumu.', 404);
      }
      const updatedUser = toStudentSessionUser(accountRow, enrollment);
      const scratch = NextResponse.json({}, { status: 200 });
      const issued = setSessionCookie(scratch, updatedUser, { request });

      const response = NextResponse.json(
        {
          student: updatedUser,
          isNewStudent: false,
          classId: enrollment.classId,
          className: enrollment.className,
          classCode: enrollment.classCode,
          activeSessionId: enrollment.activeSessionId,
          token: issued.token,
          tokenType: issued.tokenType,
          expiresIn: issued.expiresIn,
          expiresAt: issued.expiresAt,
        },
        { status: 200 }
      );
      setSessionCookie(response, updatedUser, {
        request,
        token: issued.token,
        ttlSeconds: issued.expiresIn,
      });
      return response;
    }
  }

  const nickname = sanitizeNickname(parsed.data.nickname);
  const pin = parsed.data.pin;
  if (!nickname) {
    return jsonError('Nama panggilan siswa tidak valid.', 400);
  }

  const cls = db
    .prepare('SELECT id, name, class_code, language FROM classes WHERE class_code = ? COLLATE NOCASE')
    .get(classCode) as
    | { id: string; name: string; class_code: string; language: string }
    | undefined;

  if (!cls) {
    return jsonError('Kode kelas tidak ditemukan. Periksa kembali kode dari gurumu.', 404);
  }

  const now = new Date().toISOString();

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

  const status = isNewStudent ? 201 : 200;
  const scratch = NextResponse.json({}, { status });
  const issued = setSessionCookie(scratch, studentUser, { request });

  const response = NextResponse.json(
    {
      student: studentUser,
      isNewStudent,
      classId: cls.id,
      className: cls.name,
      classCode: cls.class_code,
      activeSessionId: activeSession?.id ?? null,
      token: issued.token,
      tokenType: issued.tokenType,
      expiresIn: issued.expiresIn,
      expiresAt: issued.expiresAt,
    },
    { status }
  );
  setSessionCookie(response, studentUser, {
    request,
    token: issued.token,
    ttlSeconds: issued.expiresIn,
  });
  return response;
}
