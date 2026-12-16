import { NextResponse } from 'next/server';
import { hashPassword, setSessionCookie } from '@/lib/auth';
import { DEFAULT_POINT_WEIGHTS, DEMO_IDS, getDb, seedDemoData } from '@/lib/db';
import { listFirebaseTable, transactFirebase } from '@/lib/db/firebase-store';
import {
  eqNoCase,
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeClass,
  normalizeSession,
  normalizeTeacher,
  snapGet,
  snapPut,
  snapRows,
} from '@/lib/db/firebase-utils';
import { jsonError } from '@/app/api/_lib/helpers';
import { toTeacherSessionUser, type TeacherDbRow } from '@/app/api/_lib/auth-service';

export async function POST(request: Request): Promise<NextResponse> {
  try {
    let row:
      | Pick<TeacherDbRow, 'id' | 'name' | 'email' | 'mapel' | 'preferred_language'>
      | undefined;
    let activeSessionId: string | undefined;

    if (isFirebaseDataStore()) {
      const teachers = (await listFirebaseTable<Record<string, unknown>>('teachers')).map(
        normalizeTeacher
      );
      let demoTeacher = teachers.find(
        (t) => eqNoCase(t.email, 'guru@nola.edu') || t.id === DEMO_IDS.teacherId
      );

      if (!demoTeacher) {
        const now = '2026-04-01T08:00:00.000Z';
        const passwordHash = hashPassword('nola2026');
        const seeded = await transactFirebase((snap) => {
          const allTeachers = snapRows<Record<string, unknown>>(snap, 'teachers').map(
            normalizeTeacher
          );
          let t = allTeachers.find(
            (x) => eqNoCase(x.email, 'guru@nola.edu') || x.id === DEMO_IDS.teacherId
          );
          if (!t) {
            t = {
              id: DEMO_IDS.teacherId,
              name: 'Ibu Sari Wulandari',
              email: 'guru@nola.edu',
              mapel: 'DE',
              password_hash: passwordHash,
              preferred_language: 'id',
              created_at: now,
              updated_at: now,
            };
            snapPut(snap, 'teachers', [t.id], t as unknown as Record<string, unknown>);
          }
          if (!snapGet(snap, 'classes', [DEMO_IDS.classId])) {
            snapPut(snap, 'classes', [DEMO_IDS.classId], {
              id: DEMO_IDS.classId,
              teacher_id: t.id,
              name: 'Bahasa Jerman & Inggris 10A',
              description: 'Kelas lintas bahasa interaktif untuk pemula (A1) dengan papan tulis pintar NoLa.',
              language: 'de',
              class_code: DEMO_IDS.classCode,
              leaderboard_enabled: 0,
              point_weights_json: JSON.stringify(DEFAULT_POINT_WEIGHTS),
              created_at: now,
              updated_at: now,
            });
          }
          if (!snapGet(snap, 'sessions', [DEMO_IDS.sessionId])) {
            snapPut(snap, 'sessions', [DEMO_IDS.sessionId], {
              id: DEMO_IDS.sessionId,
              class_id: DEMO_IDS.classId,
              title: 'Pertemuan 1: Siklus Air & Kosakata Alam',
              board_state_json: '[]',
              edit_requests_json: '[]',
              is_active: 1,
              started_at: now,
              updated_at: now,
            });
          }
          return t;
        });
        demoTeacher = seeded;
      }

      row = demoTeacher;
      const sessions = (await listFirebaseTable<Record<string, unknown>>('sessions')).map(
        normalizeSession
      );
      const classes = (await listFirebaseTable<Record<string, unknown>>('classes')).map(
        normalizeClass
      );
      const targetClassId =
        classes.find((c) => c.id === DEMO_IDS.classId || eqNoCase(c.class_code, DEMO_IDS.classCode))
          ?.id ?? DEMO_IDS.classId;
      activeSessionId = sessions
        .filter((s) => s.class_id === targetClassId && s.is_active === 1)
        .sort((a, b) => b.started_at.localeCompare(a.started_at))[0]?.id;
    } else {
      const db = getDb();
      seedDemoData(db);

      row = db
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

      const activeSession = db
        .prepare(
          `SELECT id FROM sessions
           WHERE class_id = ? AND is_active = 1
           ORDER BY started_at DESC
           LIMIT 1`
        )
        .get(DEMO_IDS.classId) as { id: string } | undefined;
      activeSessionId = activeSession?.id;
    }

    if (!row) {
      return jsonError('Akun guru demo tidak tersedia.', 500);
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
        demoClassId: DEMO_IDS.classId,
        demoClassCode: DEMO_IDS.classCode,
        demoSessionId: activeSessionId ?? DEMO_IDS.sessionId,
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
