import { NextResponse } from 'next/server';
import { getBothSessions } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { getStudentPointsAndLevel } from '@/app/api/_lib/helpers';
import type { LanguageCode, StudentSessionUser, TeacherSessionUser } from '@/types';

export async function GET(request: Request): Promise<NextResponse> {
  const { teacher: cookieTeacher, student: cookieStudent } = await getBothSessions(request);
  const db = getDb();

  let teacher: TeacherSessionUser | null = null;
  if (cookieTeacher) {
    const row = db
      .prepare('SELECT id, name, email, preferred_language FROM teachers WHERE id = ?')
      .get(cookieTeacher.id) as
      | { id: string; name: string; email: string; preferred_language: LanguageCode }
      | undefined;
    if (row) {
      teacher = {
        role: 'teacher',
        id: row.id,
        name: row.name,
        email: row.email,
        preferredLanguage: row.preferred_language,
      };
    }
  }

  let student:
    | (StudentSessionUser & {
        className: string;
        activeSessionId: string | null;
        totalPoints: number;
        completedChallenges: number;
        level: number;
        currentLevelMin: number;
        nextLevelMin: number;
        progressPercent: number;
      })
    | null = null;

  if (cookieStudent) {
    const row = db
      .prepare(
        `SELECT s.id, s.class_id, s.nickname, c.class_code, c.name AS class_name
         FROM students s
         JOIN classes c ON c.id = s.class_id
         WHERE s.id = ?`
      )
      .get(cookieStudent.id) as
      | {
          id: string;
          class_id: string;
          nickname: string;
          class_code: string;
          class_name: string;
        }
      | undefined;

    if (row) {
      const activeSession = db
        .prepare(
          `SELECT id FROM sessions
           WHERE class_id = ? AND is_active = 1
           ORDER BY started_at DESC
           LIMIT 1`
        )
        .get(row.class_id) as { id: string } | undefined;

      const stats = getStudentPointsAndLevel(row.id);

      student = {
        role: 'student',
        id: row.id,
        classId: row.class_id,
        classCode: row.class_code,
        nickname: row.nickname,
        className: row.class_name,
        activeSessionId: activeSession?.id ?? null,
        ...stats,
      };
    }
  }

  return NextResponse.json(
    {
      teacher,
      student,
    },
    { status: 200 }
  );
}
