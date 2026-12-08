import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { sanitizeText } from '@/lib/security';
import { jsonError, parseJsonBody } from '@/app/api/_lib/helpers';
import type { LanguageCode } from '@/types';

const patchMadingSchema = z.object({
  title: z.string().trim().min(2).max(150).optional(),
  summary: z.string().trim().max(1000).optional(),
  language: z.enum(['id', 'en', 'de']).optional(),
  pinned: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Hanya guru yang dapat mengubah entri Mading.', 401);
  }

  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, teacher_id, title, summary, language, pinned
       FROM mading_entries
       WHERE id = ?`
    )
    .get(id) as
    | {
        id: string;
        teacher_id: string;
        title: string;
        summary: string;
        language: LanguageCode;
        pinned: number;
      }
    | undefined;

  if (!row) {
    return jsonError('Entri Mading tidak ditemukan.', 404);
  }
  if (row.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin mengubah entri Mading ini.', 403);
  }

  const parsed = await parseJsonBody(request, patchMadingSchema);
  if (!parsed.ok) return parsed.response;

  const nextTitle =
    parsed.data.title !== undefined ? sanitizeText(parsed.data.title, 150) : row.title;
  const nextSummary =
    parsed.data.summary !== undefined
      ? sanitizeText(parsed.data.summary, 1000)
      : row.summary;
  const nextLang = parsed.data.language ?? row.language;
  const nextPinned =
    parsed.data.pinned !== undefined ? (parsed.data.pinned ? 1 : 0) : row.pinned;
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE mading_entries
     SET title = ?, summary = ?, language = ?, pinned = ?, updated_at = ?
     WHERE id = ?`
  ).run(nextTitle, nextSummary, nextLang, nextPinned, now, row.id);

  const updated = db
    .prepare(
      `SELECT me.id, me.class_id, me.material_id, me.title, me.summary,
              me.language, me.pinned, me.published_at, me.updated_at,
              m.share_token,
              c.name AS class_name,
              t.name AS teacher_name
       FROM mading_entries me
       LEFT JOIN materials m ON m.id = me.material_id
       JOIN classes c ON c.id = me.class_id
       JOIN teachers t ON t.id = me.teacher_id
       WHERE me.id = ?`
    )
    .get(row.id) as {
    id: string;
    class_id: string;
    material_id: string | null;
    title: string;
    summary: string;
    language: LanguageCode;
    pinned: number;
    published_at: string;
    updated_at: string;
    share_token: string | null;
    class_name: string;
    teacher_name: string;
  };

  return NextResponse.json(
    {
      entry: {
        id: updated.id,
        classId: updated.class_id,
        materialId: updated.material_id,
        title: updated.title,
        summary: updated.summary,
        language: updated.language,
        pinned: updated.pinned === 1,
        publishedAt: updated.published_at,
        updatedAt: updated.updated_at,
        shareToken: updated.share_token,
        className: updated.class_name,
        teacherName: updated.teacher_name,
      },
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
    return jsonError('Hanya guru yang dapat menghapus entri Mading.', 401);
  }

  const db = getDb();
  const row = db
    .prepare('SELECT id, teacher_id, material_id FROM mading_entries WHERE id = ?')
    .get(id) as { id: string; teacher_id: string; material_id: string | null } | undefined;

  if (!row) {
    return jsonError('Entri Mading tidak ditemukan.', 404);
  }
  if (row.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin menghapus entri Mading ini.', 403);
  }

  const now = new Date().toISOString();
  const deleteTx = db.transaction(() => {
    db.prepare('DELETE FROM mading_entries WHERE id = ?').run(row.id);

    if (row.material_id) {
      const remaining = db
        .prepare('SELECT COUNT(*) AS cnt FROM mading_entries WHERE material_id = ?')
        .get(row.material_id) as { cnt: number };
      if (Number(remaining?.cnt ?? 0) === 0) {
        db.prepare(
          'UPDATE materials SET is_published = 0, updated_at = ? WHERE id = ?'
        ).run(now, row.material_id);
      }
    }
  });

  deleteTx();

  return NextResponse.json({ ok: true }, { status: 200 });
}
