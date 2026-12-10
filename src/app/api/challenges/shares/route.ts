import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { generateId } from '@/lib/security';
import { jsonError, parseJsonBody } from '@/app/api/_lib/helpers';
import type { Difficulty, LanguageCode } from '@/types';

const createShareSchema = z.object({
  challengeId: z.string().trim().min(1, 'challengeId wajib diisi'),
  targetClassCode: z
    .string()
    .trim()
    .min(4, 'Kode kelas tujuan minimal 4 karakter')
    .max(12, 'Kode kelas tujuan maksimal 12 karakter'),
});

interface ShareQueryRow {
  id: string;
  challenge_id: string;
  source_teacher_id: string;
  target_class_id: string;
  status: 'pending' | 'accepted' | 'declined';
  created_at: string;
  updated_at: string;
  challenge_title: string;
  challenge_language: LanguageCode;
  challenge_difficulty: Difficulty;
  source_teacher_name: string;
  target_class_name: string;
  target_class_code: string;
}

function mapShareRow(row: ShareQueryRow) {
  return {
    id: row.id,
    challengeId: row.challenge_id,
    sourceTeacherId: row.source_teacher_id,
    sourceTeacherName: row.source_teacher_name,
    targetClassId: row.target_class_id,
    targetClassName: row.target_class_name,
    targetClassCode: row.target_class_code,
    challengeTitle: row.challenge_title,
    challengeLanguage: row.challenge_language,
    challengeDifficulty: row.challenge_difficulty,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function GET(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Hanya guru yang dapat mengelola berbagi challenge.', 401);
  }

  const db = getDb();

  const incomingRows = db
    .prepare(
      `SELECT cs.*, ch.title AS challenge_title, ch.language AS challenge_language,
              ch.difficulty AS challenge_difficulty, t.name AS source_teacher_name,
              c.name AS target_class_name, c.class_code AS target_class_code
       FROM challenge_shares cs
       JOIN challenges ch ON ch.id = cs.challenge_id
       JOIN teachers t ON t.id = cs.source_teacher_id
       JOIN classes c ON c.id = cs.target_class_id
       WHERE c.teacher_id = ?
       ORDER BY cs.created_at DESC`
    )
    .all(teacher.id) as ShareQueryRow[];

  const outgoingRows = db
    .prepare(
      `SELECT cs.*, ch.title AS challenge_title, ch.language AS challenge_language,
              ch.difficulty AS challenge_difficulty, t.name AS source_teacher_name,
              c.name AS target_class_name, c.class_code AS target_class_code
       FROM challenge_shares cs
       JOIN challenges ch ON ch.id = cs.challenge_id
       JOIN teachers t ON t.id = cs.source_teacher_id
       JOIN classes c ON c.id = cs.target_class_id
       WHERE cs.source_teacher_id = ?
       ORDER BY cs.created_at DESC`
    )
    .all(teacher.id) as ShareQueryRow[];

  return NextResponse.json({
    incoming: incomingRows.map(mapShareRow),
    outgoing: outgoingRows.map(mapShareRow),
  });
}

export async function POST(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Hanya guru yang dapat membagikan challenge.', 401);
  }

  const parsed = await parseJsonBody(request, createShareSchema);
  if (!parsed.ok) return parsed.response;

  const { challengeId } = parsed.data;
  const targetCode = parsed.data.targetClassCode.toUpperCase();
  const db = getDb();

  const challenge = db
    .prepare(
      `SELECT id, class_id, teacher_id, title, language, difficulty
       FROM challenges WHERE id = ?`
    )
    .get(challengeId) as
    | {
        id: string;
        class_id: string;
        teacher_id: string;
        title: string;
        language: LanguageCode;
        difficulty: Difficulty;
      }
    | undefined;

  if (!challenge) {
    return jsonError('Challenge tidak ditemukan.', 404);
  }
  if (challenge.teacher_id !== teacher.id) {
    return jsonError('Anda hanya dapat membagikan challenge milik Anda sendiri.', 403);
  }

  const targetClass = db
    .prepare(
      'SELECT id, name, class_code AS code, teacher_id FROM classes WHERE UPPER(class_code) = ?'
    )
    .get(targetCode) as
    | { id: string; name: string; code: string; teacher_id: string }
    | undefined;

  if (!targetClass) {
    return jsonError('Kode kelas tujuan tidak ditemukan.', 404);
  }

  if (targetClass.id === challenge.class_id) {
    return jsonError('Challenge sudah berada di kelas tersebut.', 400);
  }

  const existing = db
    .prepare(
      'SELECT id, status FROM challenge_shares WHERE challenge_id = ? AND target_class_id = ?'
    )
    .get(challenge.id, targetClass.id) as { id: string; status: string } | undefined;

  if (existing) {
    if (existing.status === 'pending') {
      return jsonError('Permintaan berbagi challenge ke kelas ini masih menunggu persetujuan.', 409);
    }
    if (existing.status === 'accepted') {
      return jsonError('Challenge ini sudah disetujui dan dibagikan ke kelas tujuan.', 409);
    }
    // Re-open declined request as pending
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE challenge_shares SET status = 'pending', updated_at = ? WHERE id = ?`
    ).run(now, existing.id);

    return NextResponse.json(
      {
        share: {
          id: existing.id,
          challengeId: challenge.id,
          sourceTeacherId: teacher.id,
          sourceTeacherName: teacher.name,
          targetClassId: targetClass.id,
          targetClassName: targetClass.name,
          targetClassCode: targetClass.code,
          challengeTitle: challenge.title,
          challengeLanguage: challenge.language,
          challengeDifficulty: challenge.difficulty,
          status: 'pending',
          createdAt: now,
          updatedAt: now,
        },
      },
      { status: 201 }
    );
  }

  const now = new Date().toISOString();
  const id = generateId('cshare');

  db.prepare(
    `INSERT INTO challenge_shares
       (id, challenge_id, source_teacher_id, target_class_id, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'pending', ?, ?)`
  ).run(id, challenge.id, teacher.id, targetClass.id, now, now);

  return NextResponse.json(
    {
      share: {
        id,
        challengeId: challenge.id,
        sourceTeacherId: teacher.id,
        sourceTeacherName: teacher.name,
        targetClassId: targetClass.id,
        targetClassName: targetClass.name,
        targetClassCode: targetClass.code,
        challengeTitle: challenge.title,
        challengeLanguage: challenge.language,
        challengeDifficulty: challenge.difficulty,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      },
    },
    { status: 201 }
  );
}
