import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getStudentSession, hashPin, setSessionCookie, verifyPin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, transactFirebase } from '@/lib/db/firebase-store';
import {
  FirebaseDomainError,
  eqNoCase,
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeAttendance,
  normalizeClass,
  normalizeSession,
  normalizeStudent,
  normalizeStudentAccount,
  snapPut,
  snapRows,
} from '@/lib/db/firebase-utils';
import { checkStudentPinRateLimit, generateId, getClientIdentifier, normalizeClassCode, sanitizeNickname } from '@/lib/security';
import {
  emitToSession,
  jsonError,
  listSessionAttendance,
  parseJsonBody,
} from '@/app/api/_lib/helpers';
import {
  enrollStudentAccountInClass,
  enrollStudentAccountInClassAsync,
  toStudentSessionUser,
  type StudentAccountDbRow,
} from '@/app/api/_lib/auth-service';
import type { AttendanceRecord, StudentSessionUser } from '@/types';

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

  const useFirebase = isFirebaseDataStore();
  const db = useFirebase ? null : getDb();
  const existingSession = await getStudentSession(request);

  try {
    // If authenticated via registered student account, enroll directly without needing re-registration
    if (existingSession?.accountId) {
      const accountRow = useFirebase
        ? (await listFirebaseTable<Record<string, unknown>>('student_accounts'))
            .map(normalizeStudentAccount)
            .find((a) => a.id === existingSession.accountId)
        : (db!
            .prepare('SELECT id, nama, kelas, email, nis FROM student_accounts WHERE id = ?')
            .get(existingSession.accountId) as
            | Pick<StudentAccountDbRow, 'id' | 'nama' | 'kelas' | 'email' | 'nis'>
            | undefined);

      if (accountRow) {
        const enrollment = useFirebase
          ? await enrollStudentAccountInClassAsync(accountRow, classCode)
          : enrollStudentAccountInClass(db!, accountRow, classCode);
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

    if (useFirebase) {
      const now = new Date().toISOString();
      const candidatePinHash = pin ? hashPin(pin) : null;
      const txResult = await transactFirebase<{
        studentRow: { id: string; class_id: string; nickname: string };
        cls: { id: string; name: string; class_code: string };
        isNewStudent: boolean;
        activeSessionId: string | null;
        attendance: AttendanceRecord[];
      }>((snap) => {
        const cls = snapRows<Record<string, unknown>>(snap, 'classes')
          .map(normalizeClass)
          .find((c) => eqNoCase(c.class_code, classCode));
        if (!cls) {
          throw new FirebaseDomainError(
            404,
            'CLASS_NOT_FOUND',
            'Kode kelas tidak ditemukan. Periksa kembali kode dari gurumu.'
          );
        }

        const students = snapRows<Record<string, unknown>>(snap, 'students').map(normalizeStudent);
        let studentRow = students.find(
          (s) => s.class_id === cls.id && eqNoCase(s.nickname, nickname)
        );
        let isNewStudent = false;

        if (studentRow) {
          if (studentRow.account_id) {
            throw new FirebaseDomainError(
              401,
              'ACCOUNT_PROTECTED',
              'Nama panggilan ini terhubung ke akun siswa ber-password. Silakan masuk melalui halaman Login Siswa menggunakan NIS/Email dan password.',
              { requiresPassword: true }
            );
          }
          if (studentRow.pin_hash) {
            const pinRate = checkStudentPinRateLimit(
              `${getClientIdentifier(request)}:${classCode}:${nickname.toLowerCase()}`
            );
            if (!pinRate.allowed) {
              throw new FirebaseDomainError(
                429,
                'RATE_LIMITED',
                `Terlalu banyak percobaan PIN. Coba lagi dalam ${pinRate.retryAfterSeconds} detik.`
              );
            }
            if (!pin || !verifyPin(pin, studentRow.pin_hash)) {
              throw new FirebaseDomainError(
                401,
                'PIN_REQUIRED',
                'Nama panggilan ini dilindungi PIN 4 digit. Masukkan PIN yang benar atau gunakan nama panggilan lain.',
                { requiresPin: true }
              );
            }
          } else if (pin) {
            if (existingSession?.id !== studentRow.id) {
              throw new FirebaseDomainError(
                409,
                'NICKNAME_TAKEN',
                'Nama panggilan ini sudah terdaftar tanpa PIN. Masuk tanpa PIN jika ini akun Anda, atau gunakan nama panggilan lain.'
              );
            }
            studentRow = { ...studentRow, pin_hash: candidatePinHash, updated_at: now };
            snapPut(snap, 'students', [studentRow.id], studentRow as unknown as Record<string, unknown>);
          }
        } else {
          const studentId = generateId('student');
          studentRow = {
            id: studentId,
            class_id: cls.id,
            account_id: null,
            nickname,
            pin_hash: candidatePinHash,
            created_at: now,
            updated_at: now,
          };
          snapPut(snap, 'students', [studentId], studentRow as unknown as Record<string, unknown>);
          isNewStudent = true;
        }

        const activeSession = snapRows<Record<string, unknown>>(snap, 'sessions')
          .map(normalizeSession)
          .filter((s) => s.class_id === cls.id && s.is_active === 1)
          .sort((a, b) => b.started_at.localeCompare(a.started_at))[0];

        let attendance: AttendanceRecord[] = [];
        if (activeSession) {
          const allAtt = snapRows<Record<string, unknown>>(snap, 'attendance').map(
            normalizeAttendance
          );
          const prevAtt = allAtt.find(
            (a) => a.session_id === activeSession.id && a.student_id === studentRow!.id
          );
          const attRow = prevAtt
            ? { ...prevAtt, status: 'present' as const, updated_at: now }
            : {
                id: generateId('att'),
                session_id: activeSession.id,
                student_id: studentRow.id,
                status: 'present' as const,
                joined_at: now,
                updated_at: now,
              };
          snapPut(snap, 'attendance', [attRow.id], attRow as unknown as Record<string, unknown>);

          const studentMap = new Map(
            snapRows<Record<string, unknown>>(snap, 'students')
              .map(normalizeStudent)
              .map((st) => [st.id, st])
          );
          attendance = snapRows<Record<string, unknown>>(snap, 'attendance')
            .map(normalizeAttendance)
            .filter((a) => a.session_id === activeSession.id && studentMap.has(a.student_id))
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

        return {
          studentRow: { id: studentRow.id, class_id: studentRow.class_id, nickname: studentRow.nickname },
          cls: { id: cls.id, name: cls.name, class_code: cls.class_code },
          isNewStudent,
          activeSessionId: activeSession?.id ?? null,
          attendance,
        };
      });

      if (txResult.activeSessionId) {
        emitToSession(txResult.activeSessionId, 'attendance_state', {
          sessionId: txResult.activeSessionId,
          attendance: txResult.attendance,
        });
      }

      const studentUser: StudentSessionUser = {
        role: 'student',
        id: txResult.studentRow.id,
        classId: txResult.cls.id,
        classCode: txResult.cls.class_code,
        nickname: txResult.studentRow.nickname,
      };

      const status = txResult.isNewStudent ? 201 : 200;
      const scratch = NextResponse.json({}, { status });
      const issued = setSessionCookie(scratch, studentUser, { request });

      const response = NextResponse.json(
        {
          student: studentUser,
          isNewStudent: txResult.isNewStudent,
          classId: txResult.cls.id,
          className: txResult.cls.name,
          classCode: txResult.cls.class_code,
          activeSessionId: txResult.activeSessionId,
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

  const cls = db!
    .prepare('SELECT id, name, class_code, language FROM classes WHERE class_code = ? COLLATE NOCASE')
    .get(classCode) as
    | { id: string; name: string; class_code: string; language: string }
    | undefined;

  if (!cls) {
    return jsonError('Kode kelas tidak ditemukan. Periksa kembali kode dari gurumu.', 404);
  }

  const now = new Date().toISOString();

  let studentRow = db!
    .prepare(
      `SELECT id, class_id, account_id, nickname, pin_hash
       FROM students
       WHERE class_id = ? AND nickname = ? COLLATE NOCASE`
    )
    .get(cls.id, nickname) as
    | { id: string; class_id: string; account_id: string | null; nickname: string; pin_hash: string | null }
    | undefined;

  let isNewStudent = false;

  if (studentRow) {
    if (studentRow.account_id) {
      return jsonError(
        'Nama panggilan ini terhubung ke akun siswa ber-password. Silakan masuk melalui halaman Login Siswa menggunakan NIS/Email dan password.',
        401,
        { requiresPassword: true }
      );
    }
    if (studentRow.pin_hash) {
      const pinRate = checkStudentPinRateLimit(
        `${getClientIdentifier(request)}:${classCode}:${nickname.toLowerCase()}`
      );
      if (!pinRate.allowed) {
        return jsonError(
          `Terlalu banyak percobaan PIN. Coba lagi dalam ${pinRate.retryAfterSeconds} detik.`,
          429
        );
      }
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
      db!.prepare('UPDATE students SET pin_hash = ?, updated_at = ? WHERE id = ?').run(
        nextPinHash,
        now,
        studentRow.id
      );
      studentRow = { ...studentRow, pin_hash: nextPinHash };
    }
  } else {
    const studentId = generateId('student');
    const pinHash = pin ? hashPin(pin) : null;
    db!.prepare(
      `INSERT INTO students (id, class_id, nickname, pin_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(studentId, cls.id, nickname, pinHash, now, now);

    studentRow = {
      id: studentId,
      class_id: cls.id,
      account_id: null,
      nickname,
      pin_hash: pinHash,
    };
    isNewStudent = true;
  }

  const activeSession = db!
    .prepare(
      `SELECT id, title FROM sessions
       WHERE class_id = ? AND is_active = 1
       ORDER BY started_at DESC
       LIMIT 1`
    )
    .get(cls.id) as { id: string; title: string } | undefined;

  if (activeSession) {
    db!.prepare(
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
  } catch (err) {
    const fbErr = handleFirebaseRouteError(err);
    if (fbErr) return fbErr;
    throw err;
  }
}
