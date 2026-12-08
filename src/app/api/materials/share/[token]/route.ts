import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { jsonError, safeJsonParse } from '@/app/api/_lib/helpers';
import type { BoardElement, LanguageCode } from '@/types';

/**
 * PUBLIC read-only material endpoint via unguessable crypto share_token.
 * Deliberately excludes all private fields (no teacher email, classCode, student data, or sessionId).
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> }
): Promise<NextResponse> {
  const { token } = await context.params;
  const cleanToken = token?.trim();
  if (!cleanToken || cleanToken.length < 8) {
    return jsonError('Tautan materi tidak valid.', 400);
  }

  const db = getDb();
  const row = db
    .prepare(
      `SELECT m.id, m.title, m.summary, m.language, m.board_elements_json,
              m.created_at, m.updated_at,
              c.name AS class_name,
              t.name AS teacher_name
       FROM materials m
       JOIN classes c ON c.id = m.class_id
       JOIN teachers t ON t.id = m.teacher_id
       WHERE m.share_token = ?`
    )
    .get(cleanToken) as
    | {
        id: string;
        title: string;
        summary: string;
        language: LanguageCode;
        board_elements_json: string;
        created_at: string;
        updated_at: string;
        class_name: string;
        teacher_name: string;
      }
    | undefined;

  if (!row) {
    return jsonError('Materi tidak ditemukan atau tautan sudah tidak berlaku.', 404);
  }

  const boardElements = safeJsonParse<BoardElement[]>(row.board_elements_json, []);

  return NextResponse.json(
    {
      material: {
        id: row.id,
        title: row.title,
        summary: row.summary,
        language: row.language,
        boardElements,
        className: row.class_name,
        teacherName: row.teacher_name,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    },
    { status: 200 }
  );
}
