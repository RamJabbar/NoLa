import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  MIN_PASSWORD_LENGTH,
  hashPassword,
  setSessionCookie,
} from '@/lib/auth';
import { getDb } from '@/lib/db';
import { transactFirebase } from '@/lib/db/firebase-store';
import {
  FirebaseDomainError,
  eqNoCase,
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeStudentAccount,
  normalizeTeacher,
  snapPut,
  snapRows,
} from '@/lib/db/firebase-utils';
import { generateId, sanitizeText } from '@/lib/security';
import { emitToSession, jsonError } from '@/app/api/_lib/helpers';
import {
  enrollStudentAccountInClass,
  enrollStudentAccountInSnapshot,
  mapelToLanguage,
  toStudentSessionUser,
  toTeacherSessionUser,
  type EnrolledClassInfo,
} from '@/app/api/_lib/auth-service';
import type { AttendanceRecord, MapelCode } from '@/types';

const VALID_MAPEL = new Set<MapelCode>(['EN', 'ID', 'DE']);

const rawRegisterSchema = z.object({
  isGuru: z.boolean().optional(),
  is_guru: z.boolean().optional(),
  nama: z.string().trim().optional(),
  name: z.string().trim().optional(),
  kelas: z.string().trim().optional(),
  nis: z.string().trim().optional(),
  email: z.string().trim().optional().nullable(),
  mapel: z.string().trim().optional(),
  pw: z.string().optional(),
  password: z.string().optional(),
});

export async function POST(request: Request): Promise<NextResponse> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError('Body permintaan harus berupa JSON yang valid.', 400);
  }

  const parsed = rawRegisterSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError('Format pendaftaran tidak valid.', 400);
  }

  const data = parsed.data;
  const isGuru = Boolean(data.isGuru ?? data.is_guru ?? false);
  const cleanNama = sanitizeText(data.nama ?? data.name ?? '', 80);
  const rawPassword = data.password ?? data.pw ?? '';

  if (cleanNama.length < 2) {
    return jsonError('Nama minimal 2 karakter.', 400);
  }

  if (rawPassword.length < MIN_PASSWORD_LENGTH || rawPassword.length > 128) {
    return jsonError(
      `Password minimal ${MIN_PASSWORD_LENGTH} karakter (maksimal 128 karakter).`,
      400
    );
  }

  const useFirebase = isFirebaseDataStore();
  const db = useFirebase ? null : getDb();
  const now = new Date().toISOString();
  const passwordHash = hashPassword(rawPassword);

  try {
  if (isGuru) {
    const emailRaw = (data.email ?? '').trim().toLowerCase();
    const emailCheck = z.string().email().max(160).safeParse(emailRaw);
    if (!emailCheck.success) {
      return jsonError('Email guru wajib diisi dan harus valid.', 400);
    }

    const mapelUpper = (data.mapel ?? '').trim().toUpperCase() as MapelCode;
    if (!VALID_MAPEL.has(mapelUpper)) {
      return jsonError('Mapel guru harus salah satu dari EN, ID, atau DE.', 400);
    }

    const preferredLang = mapelToLanguage(mapelUpper);
    let id = '';

    if (useFirebase) {
      id = generateId('teacher');
      await transactFirebase((snap) => {
        const teachers = snapRows<Record<string, unknown>>(snap, 'teachers').map(normalizeTeacher);
        if (teachers.some((t) => eqNoCase(t.email, emailRaw))) {
          throw new FirebaseDomainError(409, 'EMAIL_EXISTS', 'Email guru sudah terdaftar. Silakan masuk dengan akun Anda.');
        }
        snapPut(snap, 'teachers', [id], {
          id,
          name: cleanNama,
          email: emailRaw,
          mapel: mapelUpper,
          password_hash: passwordHash,
          preferred_language: preferredLang,
          created_at: now,
          updated_at: now,
        });
      });
    } else {
      const existingTeacher = db!
        .prepare('SELECT id FROM teachers WHERE email = ? COLLATE NOCASE')
        .get(emailRaw);
      if (existingTeacher) {
        return jsonError('Email guru sudah terdaftar. Silakan login.', 409);
      }

      id = generateId('teacher');
      db!.prepare(
        `INSERT INTO teachers (id, name, email, mapel, password_hash, preferred_language, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(id, cleanNama, emailRaw, mapelUpper, passwordHash, preferredLang, now, now);
    }

    const teacherUser = toTeacherSessionUser({
      id,
      name: cleanNama,
      email: emailRaw,
      mapel: mapelUpper,
      preferred_language: preferredLang,
    });

    const response = NextResponse.json({}, { status: 201 });
    const cookieResult = setSessionCookie(response, teacherUser, { request });
    const finalRes = NextResponse.json(
      {
        id,
        nama: cleanNama,
        email: emailRaw,
        mapel: mapelUpper,
        isGuru: true,
        token: cookieResult.token,
        tokenType: cookieResult.tokenType,
        expiresIn: cookieResult.expiresIn,
        expiresAt: cookieResult.expiresAt,
        teacher: teacherUser,
        redirectTo: '/app/teacher',
      },
      { status: 201 }
    );
    setSessionCookie(finalRes, teacherUser, {
      request,
      token: cookieResult.token,
      ttlSeconds: cookieResult.expiresIn,
    });
    return finalRes;
  }

  // Student registration (isGuru = false)
  const cleanKelas = sanitizeText(data.kelas ?? '', 60);
  const cleanNis = sanitizeText(data.nis ?? '', 40).replace(/\s+/g, '');
  const optionalEmailRaw = data.email ? data.email.trim().toLowerCase() : '';

  if (cleanKelas.length < 1) {
    return jsonError('Kelas siswa wajib diisi.', 400);
  }
  if (cleanNis.length < 3) {
    return jsonError('NIS wajib diisi minimal 3 karakter.', 400);
  }

  let verifiedEmail: string | null = null;
  if (optionalEmailRaw) {
    const emailCheck = z.string().email().max(160).safeParse(optionalEmailRaw);
    if (!emailCheck.success) {
      return jsonError('Format email opsional tidak valid.', 400);
    }
    verifiedEmail = optionalEmailRaw;
  }

  let accountId = '';
  let enrollment: EnrolledClassInfo | null = null;

  if (useFirebase) {
    accountId = generateId('stuacct');
    const txResult = await transactFirebase<{
      enrollment: EnrolledClassInfo | null;
      attendance: AttendanceRecord[];
    }>((snap) => {
      const accounts = snapRows<Record<string, unknown>>(snap, 'student_accounts').map(
        normalizeStudentAccount
      );
      if (verifiedEmail && accounts.some((a) => a.email && eqNoCase(a.email, verifiedEmail))) {
        throw new FirebaseDomainError(409, 'EMAIL_EXISTS', 'Email sudah digunakan oleh akun siswa lain.');
      }
      if (accounts.some((a) => eqNoCase(a.nis, cleanNis))) {
        throw new FirebaseDomainError(409, 'NIS_EXISTS', 'NIS sudah terdaftar. Silakan login dengan akun Anda.');
      }
      snapPut(snap, 'student_accounts', [accountId], {
        id: accountId,
        nama: cleanNama,
        kelas: cleanKelas,
        email: verifiedEmail,
        nis: cleanNis,
        password_hash: passwordHash,
        created_at: now,
        updated_at: now,
      });
      const enrolled = enrollStudentAccountInSnapshot(
        snap,
        { id: accountId, nama: cleanNama },
        cleanKelas,
        now
      );
      return {
        enrollment: enrolled?.enrollment ?? null,
        attendance: enrolled?.attendance ?? [],
      };
    });
    enrollment = txResult.enrollment;
    if (enrollment?.activeSessionId) {
      emitToSession(enrollment.activeSessionId, 'attendance_state', {
        sessionId: enrollment.activeSessionId,
        attendance: txResult.attendance,
      });
    }
  } else {
    if (verifiedEmail) {
      const existingStudentEmail = db!
        .prepare('SELECT id FROM student_accounts WHERE email = ? COLLATE NOCASE')
        .get(verifiedEmail);
      if (existingStudentEmail) {
        return jsonError('Email sudah digunakan oleh akun siswa lain.', 409);
      }
    }

    const existingNis = db!
      .prepare('SELECT id FROM student_accounts WHERE nis = ? COLLATE NOCASE')
      .get(cleanNis);
    if (existingNis) {
      return jsonError('NIS sudah terdaftar. Silakan login dengan akun Anda.', 409);
    }

    accountId = generateId('stuacct');
    db!.prepare(
      `INSERT INTO student_accounts (id, nama, kelas, email, nis, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(accountId, cleanNama, cleanKelas, verifiedEmail, cleanNis, passwordHash, now, now);

    // If kelas matches a live classroom code/name, automatically enroll student
    enrollment = enrollStudentAccountInClass(
      db!,
      { id: accountId, nama: cleanNama },
      cleanKelas
    );
  }

  const studentUser = toStudentSessionUser(
    {
      id: accountId,
      nama: cleanNama,
      kelas: cleanKelas,
      email: verifiedEmail,
      nis: cleanNis,
    },
    enrollment
  );

  const response = NextResponse.json({ ok: true }, { status: 201 });
  const cookieResult = setSessionCookie(response, studentUser, { request });

  const finalRes = NextResponse.json(
    {
      id: accountId,
      nama: cleanNama,
      kelas: cleanKelas,
      email: verifiedEmail,
      nis: cleanNis,
      isGuru: false,
      token: cookieResult.token,
      tokenType: cookieResult.tokenType,
      expiresIn: cookieResult.expiresIn,
      expiresAt: cookieResult.expiresAt,
      student: studentUser,
      redirectTo: '/app/student/classes',
    },
    { status: 201 }
  );
  setSessionCookie(finalRes, studentUser, {
    request,
    token: cookieResult.token,
    ttlSeconds: cookieResult.expiresIn,
  });
  return finalRes;
  } catch (err) {
    const fbErr = handleFirebaseRouteError(err);
    if (fbErr) return fbErr;
    throw err;
  }
}
