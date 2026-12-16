import { NextResponse } from 'next/server';
import { z } from 'zod';
import { setSessionCookie, verifyPassword } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable } from '@/lib/db/firebase-store';
import {
  eqNoCase,
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeTeacher,
} from '@/lib/db/firebase-utils';
import { jsonError, parseJsonBody } from '@/app/api/_lib/helpers';
import { toTeacherSessionUser, type TeacherDbRow } from '@/app/api/_lib/auth-service';

const loginSchema = z.object({
  email: z.string().trim().email('Format email tidak valid'),
  password: z.string().min(1, 'Kata sandi wajib diisi').max(128),
});

export async function POST(request: Request): Promise<NextResponse> {
  const parsed = await parseJsonBody(request, loginSchema);
  if (!parsed.ok) return parsed.response;

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const useFirebase = isFirebaseDataStore();

  try {
    const row = useFirebase
      ? (await listFirebaseTable<Record<string, unknown>>('teachers'))
          .map(normalizeTeacher)
          .find((t) => eqNoCase(t.email, normalizedEmail))
      : (getDb()
          .prepare(
            `SELECT id, name, email, mapel, password_hash, preferred_language
             FROM teachers
             WHERE email = ? COLLATE NOCASE`
          )
          .get(normalizedEmail) as
          | Pick<TeacherDbRow, 'id' | 'name' | 'email' | 'mapel' | 'password_hash' | 'preferred_language'>
          | undefined);

    if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
      return jsonError('Email atau kata sandi tidak cocok.', 401);
    }

    const teacherUser = toTeacherSessionUser(row);
    const scratch = NextResponse.json({}, { status: 200 });
    const issued = setSessionCookie(scratch, teacherUser, { request });

    const response = NextResponse.json(
      {
        id: teacherUser.id,
        nama: teacherUser.name,
        email: teacherUser.email,
        mapel: teacherUser.mapel,
        isGuru: true,
        token: issued.token,
        tokenType: issued.tokenType,
        expiresIn: issued.expiresIn,
        expiresAt: issued.expiresAt,
        teacher: teacherUser,
      },
      { status: 200 }
    );
    setSessionCookie(response, teacherUser, {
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
