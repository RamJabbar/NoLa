import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { generateId, sanitizeText } from '@/lib/security';
import { jsonError, parseJsonBody } from '@/app/api/_lib/helpers';
import type { LanguageCode } from '@/types';

const createMadingSchema = z.object({
  materialId: z.string().trim().min(1, 'materialId wajib dipilih'),
  title: z.string().trim().min(2).max(150).optional(),
  summary: z.string().trim().max(1000).optional(),
  language: z.enum(['id', 'en', 'de']).optional(),
  pinned: z.boolean().optional().default(false),
});

interface MadingJoinedRow {
  id: string;
  class_id: string;
  material_id: string | null;
  teacher_id: string;
  title: string;
  summary: string;
  language: LanguageCode;
  pinned: number;
  published_at: string;
  updated_at: string;
  share_token: string | null;
  class_name: string;
  teacher_name: string;
}

function mapMadingEntry(row: MadingJoinedRow) {
  return {
    id: row.id,
    classId: row.class_id,
    materialId: row.material_id,
    title: row.title,
    summary: row.summary,
    language: row.language,
    pinned: row.pinned === 1,
    publishedAt: row.published_at,
    updatedAt: row.updated_at,
    shareToken: row.share_token,
    className: row.class_name,
    teacherName: row.teacher_name,
  };
}

/**
 * Public / student / teacher read-only Mading Digital listing.
 * Strictly read-only for students (no comments, no student uploads).
 */
export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const languageParam = url.searchParams.get('language')?.trim();
  const classIdParam = url.searchParams.get('classId')?.trim();
  const qParam = url.searchParams.get('q')?.trim().toLowerCase() ?? '';

  const whereClauses: string[] = [];
  const params: unknown[] = [];

  if (languageParam === 'id' || languageParam === 'en' || languageParam === 'de') {
    whereClauses.push('me.language = ?');
    params.push(languageParam);
  }
  if (classIdParam) {
    whereClauses.push('me.class_id = ?');
    params.push(classIdParam);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const db = getDb();

  const rows = db
    .prepare(
      `SELECT me.id, me.class_id, me.material_id, me.teacher_id, me.title,
              me.summary, me.language, me.pinned, me.published_at, me.updated_at,
              m.share_token,
              c.name AS class_name,
              t.name AS teacher_name
       FROM mading_entries me
       LEFT JOIN materials m ON m.id = me.material_id
       JOIN classes c ON c.id = me.class_id
       JOIN teachers t ON t.id = me.teacher_id
       ${whereSql}
       ORDER BY me.pinned DESC, me.published_at DESC`
    )
    .all(...params) as MadingJoinedRow[];

  let entries = rows.map(mapMadingEntry);

  if (qParam) {
    entries = entries.filter((e) => {
      const haystack = `${e.title} ${e.summary} ${e.className} ${e.teacherName}`.toLowerCase();
      return haystack.includes(qParam);
    });
  }

  return NextResponse.json({ entries }, { status: 200 });
}

/**
 * Teacher-only: publish a saved Material to the class Mading Digital.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Hanya guru yang dapat mempublikasikan materi ke Mading.', 401);
  }

  const parsed = await parseJsonBody(request, createMadingSchema);
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  const material = db
    .prepare(
      `SELECT m.id, m.class_id, m.teacher_id, m.title, m.summary, m.language,
              m.board_elements_json, m.share_token,
              c.name AS class_name, t.name AS teacher_name
       FROM materials m
       JOIN classes c ON c.id = m.class_id
       JOIN teachers t ON t.id = m.teacher_id
       WHERE m.id = ?`
    )
    .get(parsed.data.materialId) as
    | {
        id: string;
        class_id: string;
        teacher_id: string;
        title: string;
        summary: string;
        language: LanguageCode;
        board_elements_json: string;
        share_token: string;
        class_name: string;
        teacher_name: string;
      }
    | undefined;

  if (!material) {
    return jsonError('Materi sumber tidak ditemukan.', 404);
  }
  if (material.teacher_id !== teacher.id) {
    return jsonError('Anda tidak memiliki izin mempublikasikan materi ini.', 403);
  }

  const cleanTitle = sanitizeText(parsed.data.title || material.title, 150);
  const cleanSummary = sanitizeText(
    parsed.data.summary !== undefined ? parsed.data.summary : material.summary,
    1000
  );
  const lang = parsed.data.language ?? material.language;
  const pinned = parsed.data.pinned ? 1 : 0;
  const now = new Date().toISOString();

  const existing = db
    .prepare('SELECT id FROM mading_entries WHERE material_id = ? LIMIT 1')
    .get(material.id) as { id: string } | undefined;

  const entryId = existing?.id ?? generateId('mading');

  const publishTx = db.transaction(() => {
    if (existing) {
      db.prepare(
        `UPDATE mading_entries
         SET title = ?, summary = ?, content_json = ?, language = ?,
             pinned = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        cleanTitle,
        cleanSummary,
        material.board_elements_json,
        lang,
        pinned,
        now,
        entryId
      );
    } else {
      db.prepare(
        `INSERT INTO mading_entries (
           id, class_id, material_id, teacher_id, title, summary,
           content_json, language, pinned, published_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        entryId,
        material.class_id,
        material.id,
        teacher.id,
        cleanTitle,
        cleanSummary,
        material.board_elements_json,
        lang,
        pinned,
        now,
        now
      );
    }

    db.prepare(
      'UPDATE materials SET is_published = 1, updated_at = ? WHERE id = ?'
    ).run(now, material.id);
  });

  publishTx();

  const joined = db
    .prepare(
      `SELECT me.id, me.class_id, me.material_id, me.teacher_id, me.title,
              me.summary, me.language, me.pinned, me.published_at, me.updated_at,
              m.share_token,
              c.name AS class_name,
              t.name AS teacher_name
       FROM mading_entries me
       LEFT JOIN materials m ON m.id = me.material_id
       JOIN classes c ON c.id = me.class_id
       JOIN teachers t ON t.id = me.teacher_id
       WHERE me.id = ?`
    )
    .get(entryId) as MadingJoinedRow;

  return NextResponse.json({ entry: mapMadingEntry(joined) }, { status: 201 });
}
