import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { transactFirebase, usesFirebaseDataStore } from '@/lib/db/firebase-store';
import { cascadeDeleteMaterial, normalizeMaterial, snapGet, snapPut } from '@/lib/db/firebase-utils';
import { firebasePublicationResponse, readMaterial, requireOwned } from '@/lib/db/publications';
import { sanitizeBoardElements, sanitizeText } from '@/lib/security';
import {
  getRequestOrigin,
  jsonError,
  type MaterialDbRow,
  mapMaterialRow,
  parseJsonBody,
} from '@/app/api/_lib/helpers';

const patchMaterialSchema = z.object({
  title: z.string().trim().min(2).max(150).optional(),
  summary: z.string().trim().max(1000).optional(),
  language: z.enum(['id', 'en', 'de']).optional(),
  boardElements: z.array(z.record(z.unknown())).optional(),
  isPublished: z.boolean().optional(),
});

function materialResponse(request: Request, row: MaterialDbRow) {
  const material = mapMaterialRow(row);
  return NextResponse.json({
    material, shareUrl: `${getRequestOrigin(request)}/app/materials/${material.shareToken}`,
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk membuka materi ini.', 401);
  }

  if (usesFirebaseDataStore()) return firebasePublicationResponse(async () =>
    materialResponse(request, requireOwned(await readMaterial(id), teacher.id,
      'Materi tidak ditemukan.', 'Anda tidak memiliki izin melihat materi ini.'))
  );

  const db = getDb();
  const row = db.prepare('SELECT * FROM materials WHERE id = ?').get(id) as
    | MaterialDbRow
    | undefined;
  if (!row) {
    return jsonError('Materi tidak ditemukan.', 404);
  }
  if (row.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin melihat materi ini.', 403);
  }

  const material = mapMaterialRow(row);
  const origin = getRequestOrigin(request);

  return NextResponse.json(
    {
      material,
      shareUrl: `${origin}/app/materials/${material.shareToken}`,
    },
    { status: 200 }
  );
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk memperbarui materi.', 401);
  }

  if (usesFirebaseDataStore()) return firebasePublicationResponse(async () => {
    const parsed = await parseJsonBody(request, patchMaterialSchema);
    if (!parsed.ok) return parsed.response;
    const input = parsed.data;
    const updatedAt = new Date().toISOString();
    const updated = await transactFirebase(data => {
      const current = requireOwned(snapGet<MaterialDbRow>(data, 'materials', [id]), teacher.id,
        'Materi tidak ditemukan.', 'Anda tidak memiliki izin mengubah materi ini.');
      const row = normalizeMaterial({ ...current });
      if (input.title !== undefined) row.title = sanitizeText(input.title, 150);
      if (input.summary !== undefined) row.summary = sanitizeText(input.summary, 1000);
      if (input.language !== undefined) row.language = input.language;
      if (input.boardElements !== undefined) {
        row.board_elements_json = JSON.stringify(sanitizeBoardElements(input.boardElements));
      }
      if (input.isPublished !== undefined) row.is_published = input.isPublished ? 1 : 0;
      row.updated_at = updatedAt;
      snapPut(data, 'materials', [id], { ...row });
      return row;
    });
    return materialResponse(request, updated);
  });

  const db = getDb();
  const row = db.prepare('SELECT * FROM materials WHERE id = ?').get(id) as
    | MaterialDbRow
    | undefined;
  if (!row) {
    return jsonError('Materi tidak ditemukan.', 404);
  }
  if (row.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin mengubah materi ini.', 403);
  }

  const parsed = await parseJsonBody(request, patchMaterialSchema);
  if (!parsed.ok) return parsed.response;

  const nextTitle =
    parsed.data.title !== undefined ? sanitizeText(parsed.data.title, 150) : row.title;
  const nextSummary =
    parsed.data.summary !== undefined
      ? sanitizeText(parsed.data.summary, 1000)
      : row.summary;
  const nextLanguage = parsed.data.language ?? row.language;
  const nextElementsJson =
    parsed.data.boardElements !== undefined
      ? JSON.stringify(sanitizeBoardElements(parsed.data.boardElements))
      : row.board_elements_json;
  const nextPublished =
    parsed.data.isPublished !== undefined
      ? parsed.data.isPublished
        ? 1
        : 0
      : row.is_published;
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE materials
     SET title = ?, summary = ?, language = ?, board_elements_json = ?,
         is_published = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    nextTitle,
    nextSummary,
    nextLanguage,
    nextElementsJson,
    nextPublished,
    now,
    row.id
  );

  const updated = db.prepare('SELECT * FROM materials WHERE id = ?').get(row.id) as MaterialDbRow;
  const material = mapMaterialRow(updated);
  const origin = getRequestOrigin(request);

  return NextResponse.json(
    {
      material,
      shareUrl: `${origin}/app/materials/${material.shareToken}`,
    },
    { status: 200 }
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk menghapus materi.', 401);
  }

  if (usesFirebaseDataStore()) return firebasePublicationResponse(async () => {
    await transactFirebase(data => {
      requireOwned(snapGet<MaterialDbRow>(data, 'materials', [id]), teacher.id,
        'Materi tidak ditemukan.', 'Anda tidak memiliki izin menghapus materi ini.');
      cascadeDeleteMaterial(data, id);
    });
    return NextResponse.json({ ok: true });
  });

  const db = getDb();
  const row = db.prepare('SELECT * FROM materials WHERE id = ?').get(id) as
    | MaterialDbRow
    | undefined;
  if (!row) {
    return jsonError('Materi tidak ditemukan.', 404);
  }
  if (row.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin menghapus materi ini.', 403);
  }

  db.prepare('DELETE FROM materials WHERE id = ?').run(row.id);
  return NextResponse.json({ ok: true }, { status: 200 });
}
