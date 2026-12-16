import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { transactFirebase, usesFirebaseDataStore } from '@/lib/db/firebase-store';
import { FirebaseDomainError, normalizeChallenge, normalizeChallengeShare, snapGet, snapPut, snapRows } from '@/lib/db/firebase-utils';
import { firebasePublicationResponse } from '@/lib/db/publications';
import { generateId, generateShareCode } from '@/lib/security';
import { jsonError, parseJsonBody } from '@/app/api/_lib/helpers';
import type { Difficulty, LanguageCode } from '@/types';

const decideShareSchema = z.object({
  action: z.enum(['accept', 'decline']),
});

interface ShareRow {
  id: string;
  challenge_id: string;
  source_teacher_id: string;
  target_class_id: string;
  status: 'pending' | 'accepted' | 'declined';
  target_teacher_id: string;
}

interface SourceChallengeRow {
  id: string;
  title: string;
  description: string;
  language: LanguageCode;
  difficulty: Difficulty;
  questions_json: string;
  due_at: string | null;
  max_attempts: number;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Hanya guru pemilik kelas yang dapat menyetujui atau menolak berbagi challenge.', 401);
  }

  const parsed = await parseJsonBody(request, decideShareSchema);
  if (!parsed.ok) return parsed.response;

  const { id } = await context.params;
  if (usesFirebaseDataStore()) return firebasePublicationResponse(async () => {
    const now = new Date().toISOString();
    const clonedId = generateId('chal');
    const candidates = Array.from({ length: 10 }, () => generateShareCode());
    const result = await transactFirebase(data => {
      const raw = snapGet(data, 'challenge_shares', [id]);
      if (!raw) throw new FirebaseDomainError(404, 'NOT_FOUND', 'Permintaan berbagi challenge tidak ditemukan.');
      const share = normalizeChallengeShare(raw);
      const target = snapGet<{ teacher_id: string }>(data, 'classes', [share.target_class_id]);
      if (!target || target.teacher_id !== teacher.id) {
        throw new FirebaseDomainError(403, 'FORBIDDEN', 'Hanya guru pemilik kelas tujuan yang dapat memproses permintaan ini.');
      }
      if (share.status !== 'pending') {
        throw new FirebaseDomainError(409, 'CONFLICT', `Permintaan ini sudah diproses (${share.status}).`);
      }
      const status = parsed.data.action === 'decline' ? 'declined' : 'accepted';
      const response = { share: { id, status, updatedAt: now } };
      snapPut(data, 'challenge_shares', [id], { ...share, status, updated_at: now });
      if (status === 'declined') return response;
      const source = snapGet(data, 'challenges', [share.challenge_id]);
      if (!source) throw new FirebaseDomainError(404, 'NOT_FOUND', 'Challenge sumber sudah tidak tersedia.');
      const row = normalizeChallenge(source);
      const occupied = new Set(snapRows(data, 'challenges').map(item => String(item.share_code).toUpperCase()));
      const code = candidates.find(candidate => !occupied.has(candidate));
      if (!code || snapGet(data, 'challenges', [clonedId])) {
        throw new FirebaseDomainError(409, 'CONFLICT', 'Tidak dapat membuat ID challenge unik.');
      }
      snapPut(data, 'challenges', [clonedId], {
        ...row, id: clonedId, class_id: share.target_class_id, teacher_id: teacher.id,
        share_code: code, is_active: 1, created_at: now, updated_at: now,
      });
      return { ...response, clonedChallenge: {
        id: clonedId, classId: share.target_class_id, title: row.title, language: row.language,
        difficulty: row.difficulty, shareCode: code, createdAt: now,
      } };
    });
    return NextResponse.json(result);
  });

  const db = getDb();

  const share = db
    .prepare(
      `SELECT cs.*, c.teacher_id AS target_teacher_id
       FROM challenge_shares cs
       JOIN classes c ON c.id = cs.target_class_id
       WHERE cs.id = ?`
    )
    .get(id) as ShareRow | undefined;

  if (!share) {
    return jsonError('Permintaan berbagi challenge tidak ditemukan.', 404);
  }

  if (share.target_teacher_id !== teacher.id) {
    return jsonError(
      'Hanya guru pemilik kelas tujuan yang dapat menyetujui atau menolak challenge ini.',
      403
    );
  }

  if (share.status !== 'pending') {
    return jsonError(`Permintaan ini sudah diproses (${share.status}).`, 409);
  }

  const now = new Date().toISOString();

  if (parsed.data.action === 'decline') {
    db.prepare(
      `UPDATE challenge_shares SET status = 'declined', updated_at = ? WHERE id = ?`
    ).run(now, share.id);

    return NextResponse.json({
      share: { id: share.id, status: 'declined', updatedAt: now },
    });
  }

  const sourceChallenge = db
    .prepare(
      `SELECT id, title, description, language, difficulty, questions_json, due_at, max_attempts
       FROM challenges WHERE id = ?`
    )
    .get(share.challenge_id) as SourceChallengeRow | undefined;

  if (!sourceChallenge) {
    return jsonError('Challenge sumber sudah tidak tersedia.', 404);
  }

  const clonedId = generateId('chal');
  const clonedShareCode = generateShareCode();

  const acceptTx = db.transaction(() => {
    db.prepare(
      `UPDATE challenge_shares SET status = 'accepted', updated_at = ? WHERE id = ?`
    ).run(now, share.id);

    db.prepare(
      `INSERT INTO challenges
         (id, class_id, teacher_id, title, description, language, difficulty, questions_json,
          due_at, max_attempts, share_code, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      clonedId,
      share.target_class_id,
      teacher.id,
      sourceChallenge.title,
      sourceChallenge.description,
      sourceChallenge.language,
      sourceChallenge.difficulty,
      sourceChallenge.questions_json,
      sourceChallenge.due_at,
      sourceChallenge.max_attempts,
      clonedShareCode,
      now,
      now
    );
  });

  acceptTx();

  return NextResponse.json({
    share: { id: share.id, status: 'accepted', updatedAt: now },
    clonedChallenge: {
      id: clonedId,
      classId: share.target_class_id,
      title: sourceChallenge.title,
      language: sourceChallenge.language,
      difficulty: sourceChallenge.difficulty,
      shareCode: clonedShareCode,
      createdAt: now,
    },
  });
}
