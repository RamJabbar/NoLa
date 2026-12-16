import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, transactFirebase, usesFirebaseDataStore } from '@/lib/db/firebase-store';
import { FirebaseDomainError, normalizeChallenge, normalizeChallengeShare, snapGet, snapPut, snapRows, type ChallengeRecord } from '@/lib/db/firebase-utils';
import { firebasePublicationResponse, requireOwned, type NamedRow } from '@/lib/db/publications';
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

  if (usesFirebaseDataStore()) return firebasePublicationResponse(async () => {
    const [shares, challenges, people, classes] = await Promise.all([
      listFirebaseTable<Record<string, unknown>>('challenge_shares'),
      listFirebaseTable<Record<string, unknown>>('challenges'),
      listFirebaseTable<NamedRow>('teachers'),
      listFirebaseTable<ClassLookup>('classes'),
    ]);
    const sourceById = new Map(challenges.map(normalizeChallenge).map(row => [row.id, row]));
    const nameById = new Map(people.map(row => [row.id, row.name]));
    const classById = new Map(classes.map(row => [row.id, row]));
    const incoming = [];
    const outgoing = [];
    for (const raw of shares.map(normalizeChallengeShare).sort((a, b) => b.created_at.localeCompare(a.created_at))) {
      const target = classById.get(raw.target_class_id);
      const source = sourceById.get(raw.challenge_id);
      const name = nameById.get(raw.source_teacher_id);
      if (!target || !source || name === undefined) continue;
      const share = joinedShare(raw, source, name, target);
      if (target.teacher_id === teacher.id) incoming.push(share);
      if (raw.source_teacher_id === teacher.id) outgoing.push(share);
    }
    return NextResponse.json({ incoming, outgoing });
  });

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
  if (usesFirebaseDataStore()) return firebasePublicationResponse(async () => {
    const proposedId = generateId('cshare');
    const now = new Date().toISOString();
    const share = await transactFirebase(data => {
      const challenge = requireOwned(snapGet<ChallengeRecord>(data, 'challenges', [challengeId]), teacher.id,
        'Challenge tidak ditemukan.', 'Anda hanya dapat membagikan challenge milik Anda sendiri.');
      const target = snapRows<ClassLookup>(data, 'classes').find(row => row.class_code.toUpperCase() === targetCode);
      if (!target) throw new FirebaseDomainError(404, 'NOT_FOUND', 'Kode kelas tujuan tidak ditemukan.');
      if (target.id === challenge.class_id) throw new FirebaseDomainError(400, 'INVALID_CLASS', 'Challenge sudah berada di kelas tersebut.');
      const existing = snapRows(data, 'challenge_shares').map(normalizeChallengeShare)
        .find(row => row.challenge_id === challengeId && row.target_class_id === target.id);
      if (existing && existing.status !== 'declined') {
        throw new FirebaseDomainError(409, 'CONFLICT', existing.status === 'pending'
          ? 'Permintaan berbagi challenge ke kelas ini masih menunggu persetujuan.'
          : 'Challenge ini sudah disetujui dan dibagikan ke kelas tujuan.');
      }
      if (!existing && snapGet(data, 'challenge_shares', [proposedId])) {
        throw new FirebaseDomainError(409, 'CONFLICT', 'ID permintaan berbagi sudah dipakai.');
      }
      const raw = {
        id: existing?.id ?? proposedId, challenge_id: challengeId, source_teacher_id: teacher.id,
        target_class_id: target.id, status: 'pending' as const, created_at: existing?.created_at ?? now, updated_at: now,
      };
      snapPut(data, 'challenge_shares', [raw.id], raw);
      return joinedShare(raw, challenge, teacher.name, target);
    });
    return NextResponse.json({ share }, { status: 201 });
  });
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

type ClassLookup = NamedRow & { class_code: string; teacher_id: string };

function joinedShare(row: ReturnType<typeof normalizeChallengeShare>, source: ChallengeRecord, name: string, target: ClassLookup) {
  return mapShareRow({
    ...row, challenge_title: source.title, challenge_language: source.language, challenge_difficulty: source.difficulty,
    source_teacher_name: name, target_class_name: target.name, target_class_code: target.class_code,
  });
}
