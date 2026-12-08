import { NextResponse } from 'next/server';
import { setSessionCookie } from '@/lib/auth';
import { DEMO_IDS, getDb, seedDemoData } from '@/lib/db';
import { jsonError } from '@/app/api/_lib/helpers';
import type { LanguageCode, TeacherSessionUser } from '@/types';

export async function POST(request: Request): Promise<NextResponse> {
  const db = getDb();
  seedDemoData(db);

  const row = db
    .prepare(
      `SELECT id, name, email, preferred_language
       FROM teachers
       WHERE email = ? COLLATE NOCASE OR id = ?
       LIMIT 1`
    )
    .get('guru@nola.edu', DEMO_IDS.teacherId) as
    | {
        id: string;
        name: string;
        email: string;
        preferred_language: LanguageCode;
      }
    | undefined;

  if (!row) {
    return jsonError('Akun guru demo tidak tersedia.', 500);
  }

  const teacherUser: TeacherSessionUser = {
    role: 'teacher',
    id: row.id,
    name: row.name,
    email: row.email,
    preferredLanguage: row.preferred_language,
  };

  const activeSession = db
    .prepare(
      `SELECT id FROM sessions
       WHERE class_id = ? AND is_active = 1
       ORDER BY started_at DESC
       LIMIT 1`
    )
    .get(DEMO_IDS.classId) as { id: string } | undefined;

  const response = NextResponse.json(
    {
      teacher: teacherUser,
      demoClassId: DEMO_IDS.classId,
      demoClassCode: DEMO_IDS.classCode,
      demoSessionId: activeSession?.id ?? DEMO_IDS.sessionId,
    },
    { status: 200 }
  );
  setSessionCookie(response, teacherUser, { request });
  return response;
}
