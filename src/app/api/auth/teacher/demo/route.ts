import { NextResponse } from 'next/server';
import { setSessionCookie } from '@/lib/auth';
import { DEMO_IDS, getDb, seedDemoData } from '@/lib/db';
import { jsonError } from '@/app/api/_lib/helpers';
import { toTeacherSessionUser, type TeacherDbRow } from '@/app/api/_lib/auth-service';

export async function POST(request: Request): Promise<NextResponse> {
  const db = getDb();
  seedDemoData(db);

  const row = db
    .prepare(
      `SELECT id, name, email, mapel, preferred_language
       FROM teachers
       WHERE email = ? COLLATE NOCASE OR id = ?
       LIMIT 1`
    )
    .get('guru@nola.edu', DEMO_IDS.teacherId) as
    | Pick<TeacherDbRow, 'id' | 'name' | 'email' | 'mapel' | 'preferred_language'>
    | undefined;

  if (!row) {
    return jsonError('Akun guru demo tidak tersedia.', 500);
  }

  const teacherUser = toTeacherSessionUser(row);

  const activeSession = db
    .prepare(
      `SELECT id FROM sessions
       WHERE class_id = ? AND is_active = 1
       ORDER BY started_at DESC
       LIMIT 1`
    )
    .get(DEMO_IDS.classId) as { id: string } | undefined;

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
      demoClassId: DEMO_IDS.classId,
      demoClassCode: DEMO_IDS.classCode,
      demoSessionId: activeSession?.id ?? DEMO_IDS.sessionId,
    },
    { status: 200 }
  );
  setSessionCookie(response, teacherUser, {
    request,
    token: issued.token,
    ttlSeconds: issued.expiresIn,
  });
  return response;
}
