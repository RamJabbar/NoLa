import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, readFirebaseRecord, transactFirebase, usesFirebaseDataStore } from '@/lib/db/firebase-store';
import { FirebaseDomainError, normalizeMaterial, snapGet, snapPut, snapRows } from '@/lib/db/firebase-utils';
import { firebasePublicationResponse, requireOwned } from '@/lib/db/publications';
import {
  generateId,
  generateShareToken,
  sanitizeBoardElements,
  sanitizeText,
} from '@/lib/security';
import {
  getRequestOrigin,
  jsonError,
  type MaterialDbRow,
  mapMaterialRow,
  parseJsonBody,
  safeJsonParse,
} from '@/app/api/_lib/helpers';
import type { BoardElement } from '@/types';

const createMaterialSchema = z.object({
  classId: z.string().trim().min(1, 'classId wajib diisi'),
  sessionId: z.string().trim().nullable().optional(),
  title: z.string().trim().min(2, 'Judul materi minimal 2 karakter').max(150),
  summary: z.string().trim().max(1000).optional().default(''),
  language: z.enum(['id', 'en', 'de']).optional().default('id'),
  boardElements: z.array(z.record(z.unknown())).optional(),
  publishToMading: z.boolean().optional().default(false),
});

export async function GET(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk melihat daftar materi tersimpan.', 401);
  }

  const url = new URL(request.url);
  const classId = url.searchParams.get('classId')?.trim();
  if (usesFirebaseDataStore()) return firebasePublicationResponse(async () => {
    if (classId) {
      requireOwned(await readFirebaseRecord<{ teacher_id: string }>('classes', [classId]),
        teacher.id, 'Kelas tidak ditemukan.', 'Anda tidak memiliki akses ke materi kelas ini.');
    }
    const rows = (await listFirebaseTable<Record<string, unknown>>('materials')).map(normalizeMaterial)
      .filter(row => row.teacher_id === teacher.id && (!classId || row.class_id === classId))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const origin = getRequestOrigin(request);
    const materials = rows.map(row => {
      const material = mapMaterialRow(row);
      return { ...material, shareUrl: `${origin}/app/materials/${material.shareToken}` };
    });
    return NextResponse.json({ materials });
  });
  const db = getDb();

  let rows: MaterialDbRow[];
  if (classId) {
    const cls = db
      .prepare('SELECT id, teacher_id FROM classes WHERE id = ?')
      .get(classId) as { id: string; teacher_id: string } | undefined;
    if (!cls) {
      return jsonError('Kelas tidak ditemukan.', 404);
    }
    if (cls.teacher_id !== teacher.id) {
      return jsonError('Anda tidak memiliki akses ke materi kelas ini.', 403);
    }
    rows = db
      .prepare('SELECT * FROM materials WHERE class_id = ? ORDER BY created_at DESC')
      .all(classId) as MaterialDbRow[];
  } else {
    rows = db
      .prepare('SELECT * FROM materials WHERE teacher_id = ? ORDER BY created_at DESC')
      .all(teacher.id) as MaterialDbRow[];
  }

  const origin = getRequestOrigin(request);
  const materials = rows.map((row) => {
    const mapped = mapMaterialRow(row);
    return {
      ...mapped,
      shareUrl: `${origin}/app/materials/${mapped.shareToken}`,
    };
  });

  return NextResponse.json({ materials }, { status: 200 });
}

export async function POST(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk menyimpan materi papan tulis.', 401);
  }

  const parsed = await parseJsonBody(request, createMaterialSchema);
  if (!parsed.ok) return parsed.response;

  if (usesFirebaseDataStore()) return firebasePublicationResponse(async () => {
    const input = parsed.data;
    const materialId = generateId('mat');
    const madingId = generateId('mading');
    const token = generateShareToken(18);
    const now = new Date().toISOString();
    const row = await transactFirebase(data => {
      const cls = requireOwned(snapGet<{ id: string; teacher_id: string }>(data, 'classes', [input.classId]),
        teacher.id, 'Kelas tidak ditemukan.', 'Anda tidak memiliki izin menyimpan materi di kelas ini.');
      const session = input.sessionId
        ? snapGet<{ id: string; class_id: string; board_state_json: string }>(data, 'sessions', [input.sessionId])
        : null;
      if (input.sessionId && session?.class_id !== cls.id) {
        throw new FirebaseDomainError(404, 'NOT_FOUND', 'Sesi kelas tidak ditemukan.');
      }
      if (snapGet(data, 'materials', [materialId]) ||
          snapRows(data, 'materials').some(row => row.share_token === token)) {
        throw new FirebaseDomainError(409, 'CONFLICT', 'Gagal membuat tautan materi unik.');
      }
      if (input.publishToMading && snapGet(data, 'mading_entries', [madingId])) {
        throw new FirebaseDomainError(409, 'CONFLICT', 'ID entri Mading sudah dipakai.');
      }
      const board = input.boardElements
        ? sanitizeBoardElements(input.boardElements)
        : safeJsonParse<BoardElement[]>(session?.board_state_json ?? '[]', []);
      const row: MaterialDbRow = {
        id: materialId, class_id: cls.id, session_id: session?.id ?? null, teacher_id: teacher.id,
        title: sanitizeText(input.title, 150), summary: sanitizeText(input.summary, 1000),
        language: input.language, board_elements_json: JSON.stringify(board), share_token: token,
        is_published: input.publishToMading ? 1 : 0, created_at: now, updated_at: now,
      };
      snapPut(data, 'materials', [row.id], { ...row });
      if (input.publishToMading) {
        snapPut(data, 'mading_entries', [madingId], {
          id: madingId, class_id: row.class_id, material_id: row.id, teacher_id: row.teacher_id,
          title: row.title, summary: row.summary, language: row.language,
          content_json: row.board_elements_json, pinned: 0, published_at: now, updated_at: now,
        });
      }
      return row;
    });
    const material = mapMaterialRow(row);
    return NextResponse.json({
      material, shareUrl: `${getRequestOrigin(request)}/app/materials/${material.shareToken}`,
    }, { status: 201 });
  });

  const db = getDb();
  const cls = db
    .prepare('SELECT id, teacher_id, language FROM classes WHERE id = ?')
    .get(parsed.data.classId) as
    | { id: string; teacher_id: string; language: string }
    | undefined;

  if (!cls) {
    return jsonError('Kelas tidak ditemukan.', 404);
  }
  if (cls.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin menyimpan materi di kelas ini.', 403);
  }

  let validSessionId: string | null = null;
  let boardElements: BoardElement[] = [];

  if (parsed.data.sessionId) {
    const sess = db
      .prepare('SELECT id, board_state_json FROM sessions WHERE id = ? AND class_id = ?')
      .get(parsed.data.sessionId, cls.id) as
      | { id: string; board_state_json: string }
      | undefined;
    if (!sess) {
      return jsonError('Sesi kelas tidak ditemukan.', 404);
    }
    validSessionId = sess.id;
    if (!parsed.data.boardElements) {
      boardElements = safeJsonParse<BoardElement[]>(sess.board_state_json, []);
    }
  }

  if (parsed.data.boardElements) {
    boardElements = sanitizeBoardElements(parsed.data.boardElements);
  }

  const cleanTitle = sanitizeText(parsed.data.title, 150);
  const cleanSummary = sanitizeText(parsed.data.summary, 1000);
  const shareToken = generateShareToken(18);
  const materialId = generateId('mat');
  const now = new Date().toISOString();
  const serializedBoard = JSON.stringify(boardElements);

  const saveTx = db.transaction(() => {
    db.prepare(
      `INSERT INTO materials (
         id, class_id, session_id, teacher_id, title, summary, language,
         board_elements_json, share_token, is_published, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      materialId,
      cls.id,
      validSessionId,
      teacher.id,
      cleanTitle,
      cleanSummary,
      parsed.data.language,
      serializedBoard,
      shareToken,
      parsed.data.publishToMading ? 1 : 0,
      now,
      now
    );

    if (parsed.data.publishToMading) {
      db.prepare(
        `INSERT INTO mading_entries (
           id, class_id, material_id, teacher_id, title, summary,
           content_json, language, pinned, published_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      ).run(
        generateId('mading'),
        cls.id,
        materialId,
        teacher.id,
        cleanTitle,
        cleanSummary,
        serializedBoard,
        parsed.data.language,
        now,
        now
      );
    }
  });

  saveTx();

  const row = db
    .prepare('SELECT * FROM materials WHERE id = ?')
    .get(materialId) as MaterialDbRow;
  const material = mapMaterialRow(row);
  const origin = getRequestOrigin(request);

  return NextResponse.json(
    {
      material,
      shareUrl: `${origin}/app/materials/${material.shareToken}`,
    },
    { status: 201 }
  );
}
