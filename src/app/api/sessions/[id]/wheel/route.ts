import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getTeacherSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { readFirebaseRecord, transactFirebase } from '@/lib/db/firebase-store';
import {
  FirebaseDomainError,
  handleFirebaseRouteError,
  isFirebaseDataStore,
  normalizeClass,
  normalizeSession,
  snapGet,
  snapPut,
} from '@/lib/db/firebase-utils';
import { generateId, sanitizeBoardElements, sanitizeText } from '@/lib/security';
import {
  emitBoardState,
  emitToSession,
  jsonError,
  listSessionAttendance,
  listSessionAttendanceAsync,
  parseJsonBody,
  safeJsonParse,
} from '@/app/api/_lib/helpers';
import type { BoardElement, WheelGroup, WheelResult } from '@/types';

const memberSchema = z.object({
  studentId: z.string().trim().min(1),
  nickname: z.string().trim().min(1).max(40),
});

const precomputedResultSchema = z.object({
  type: z.enum(['winner', 'groups']),
  winner: memberSchema.optional(),
  groups: z
    .array(
      z.object({
        groupNumber: z.number().int().min(1),
        name: z.string().trim().min(1).max(60),
        members: z.array(memberSchema),
      })
    )
    .optional(),
  spunAt: z.string().optional(),
});

const wheelRequestSchema = z.object({
  mode: z.enum(['pick_one', 'split_groups']).optional(),
  groupCount: z.number().int().min(1).max(20).optional(),
  excludeStudentIds: z.array(z.string()).optional(),
  result: precomputedResultSchema.optional(),
  postToBoard: z.boolean().optional().default(false),
  boardTitle: z.string().trim().max(120).optional(),
});

function secureShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const teacher = await getTeacherSession(request);
  if (!teacher) {
    return jsonError('Masuk sebagai guru untuk menggunakan roda undian kelas.', 401);
  }

  const useFirebase = isFirebaseDataStore();

  try {
    let session:
      | { id: string; class_id: string; board_state_json: string; teacher_id: string }
      | undefined;

    if (useFirebase) {
      const rawSess = await readFirebaseRecord<Record<string, unknown>>('sessions', [id]);
      if (rawSess) {
        const sess = normalizeSession(rawSess);
        const rawCls = await readFirebaseRecord<Record<string, unknown>>('classes', [sess.class_id]);
        if (rawCls) {
          const cls = normalizeClass(rawCls);
          session = {
            id: sess.id,
            class_id: sess.class_id,
            board_state_json: sess.board_state_json,
            teacher_id: cls.teacher_id,
          };
        }
      }
    } else {
      session = getDb()
        .prepare(
          `SELECT s.id, s.class_id, s.board_state_json, c.teacher_id
           FROM sessions s
           JOIN classes c ON c.id = s.class_id
           WHERE s.id = ?`
        )
        .get(id) as
        | { id: string; class_id: string; board_state_json: string; teacher_id: string }
        | undefined;
    }

    if (!session) {
      return jsonError('Sesi kelas tidak ditemukan.', 404);
    }
    if (session.teacher_id !== teacher.id) {
      return jsonError('Hanya guru pemilik kelas yang dapat menjalankan roda undian.', 403);
    }

    const parsed = await parseJsonBody(request, wheelRequestSchema);
    if (!parsed.ok) return parsed.response;

    const now = new Date().toISOString();
    let wheelResult: WheelResult;

    if (parsed.data.result) {
      const presentIds = new Set(
        (await listSessionAttendanceAsync(session.id))
          .filter((a) => a.status === 'present')
          .map((a) => a.studentId)
      );
      if (parsed.data.result.type === 'winner') {
        if (
          !parsed.data.result.winner ||
          !presentIds.has(parsed.data.result.winner.studentId)
        ) {
          return jsonError('Roda undian hanya boleh memilih siswa yang berstatus Hadir.', 400);
        }
      } else if (parsed.data.result.type === 'groups') {
        const groups = parsed.data.result.groups ?? [];
        const hasInvalidMember = groups.some((g) =>
          g.members.some((m) => !presentIds.has(m.studentId))
        );
        if (groups.length === 0 || hasInvalidMember) {
          return jsonError('Roda undian hanya boleh memilih siswa yang berstatus Hadir.', 400);
        }
      }

      wheelResult = {
        type: parsed.data.result.type,
        winner: parsed.data.result.winner
          ? {
              studentId: parsed.data.result.winner.studentId,
              nickname: sanitizeText(parsed.data.result.winner.nickname, 40),
            }
          : undefined,
        groups: parsed.data.result.groups?.map((g) => ({
          groupNumber: g.groupNumber,
          name: sanitizeText(g.name, 60),
          members: g.members.map((m) => ({
            studentId: m.studentId,
            nickname: sanitizeText(m.nickname, 40),
          })),
        })),
        spunAt: parsed.data.result.spunAt || now,
      };
    } else {
      const attendance = await listSessionAttendanceAsync(session.id);
      const present = attendance.filter((a) => a.status === 'present');
      if (present.length === 0) {
        return jsonError('Belum ada siswa yang hadir pada sesi ini.', 400);
      }

      const mode = parsed.data.mode ?? 'pick_one';
      if (mode === 'pick_one') {
        const excluded = new Set(parsed.data.excludeStudentIds ?? []);
        const eligible = present.filter((a) => !excluded.has(a.studentId));
        const pool = eligible.length > 0 ? eligible : present;
        const chosen = pool[crypto.randomInt(0, pool.length)];

        wheelResult = {
          type: 'winner',
          winner: { studentId: chosen.studentId, nickname: chosen.nickname },
          spunAt: now,
        };
      } else {
        const requestedGroups = parsed.data.groupCount ?? 2;
        const clampedCount = Math.max(1, Math.min(requestedGroups, present.length));
        const shuffled = secureShuffle(present);

        const groups: WheelGroup[] = Array.from({ length: clampedCount }, (_, idx) => ({
          groupNumber: idx + 1,
          name: `Kelompok ${idx + 1}`,
          members: [],
        }));

        shuffled.forEach((student, idx) => {
          groups[idx % clampedCount].members.push({
            studentId: student.studentId,
            nickname: student.nickname,
          });
        });

        wheelResult = {
          type: 'groups',
          groups,
          spunAt: now,
        };
      }
    }

    let updatedBoardElements: BoardElement[] | undefined;

    if (parsed.data.postToBoard) {
      const elementId = generateId('el');
      if (useFirebase) {
        updatedBoardElements = await transactFirebase((snap) => {
          const rawSess = snapGet<Record<string, unknown>>(snap, 'sessions', [session!.id]);
          if (!rawSess) {
            throw new FirebaseDomainError(404, 'SESSION_NOT_FOUND', 'Sesi kelas tidak ditemukan.');
          }
          const latestSess = normalizeSession(rawSess);
          const existing = safeJsonParse<BoardElement[]>(latestSess.board_state_json, []);
          const offset = (existing.length % 5) * 32;
          const newElement: BoardElement =
            wheelResult.type === 'groups'
              ? {
                  id: elementId,
                  type: 'groups',
                  x: 60 + offset,
                  y: 60 + offset,
                  width: 440,
                  height: 260,
                  title: sanitizeText(parsed.data.boardTitle || 'Pembagian Kelompok Kelas', 120),
                  color: '#e0f2fe',
                  content: {
                    groups: wheelResult.groups ?? [],
                    spunAt: wheelResult.spunAt,
                  },
                  createdAt: now,
                  updatedAt: now,
                }
              : {
                  id: elementId,
                  type: 'text',
                  x: 60 + offset,
                  y: 60 + offset,
                  width: 340,
                  height: 150,
                  title: sanitizeText(
                    parsed.data.boardTitle || 'Siswa Terpilih (Roda Undian)',
                    120
                  ),
                  color: '#fef3c7',
                  content: {
                    text: wheelResult.winner
                      ? `Giliran: ${wheelResult.winner.nickname}`
                      : 'Hasil roda undian kelas',
                    winner: wheelResult.winner ?? null,
                    spunAt: wheelResult.spunAt,
                  },
                  createdAt: now,
                  updatedAt: now,
                };
          const nextElements = sanitizeBoardElements([...existing, newElement]);
          snapPut(snap, 'sessions', [latestSess.id], {
            ...latestSess,
            board_state_json: JSON.stringify(nextElements),
            updated_at: now,
          });
          return nextElements;
        });
      } else {
        const existing = safeJsonParse<BoardElement[]>(session.board_state_json, []);
        const offset = (existing.length % 5) * 32;

        const newElement: BoardElement =
          wheelResult.type === 'groups'
            ? {
                id: elementId,
                type: 'groups',
                x: 60 + offset,
                y: 60 + offset,
                width: 440,
                height: 260,
                title: sanitizeText(parsed.data.boardTitle || 'Pembagian Kelompok Kelas', 120),
                color: '#e0f2fe',
                content: {
                  groups: wheelResult.groups ?? [],
                  spunAt: wheelResult.spunAt,
                },
                createdAt: now,
                updatedAt: now,
              }
            : {
                id: elementId,
                type: 'text',
                x: 60 + offset,
                y: 60 + offset,
                width: 340,
                height: 150,
                title: sanitizeText(parsed.data.boardTitle || 'Siswa Terpilih (Roda Undian)', 120),
                color: '#fef3c7',
                content: {
                  text: wheelResult.winner
                    ? `Giliran: ${wheelResult.winner.nickname}`
                    : 'Hasil roda undian kelas',
                  winner: wheelResult.winner ?? null,
                  spunAt: wheelResult.spunAt,
                },
                createdAt: now,
                updatedAt: now,
              };

        updatedBoardElements = sanitizeBoardElements([...existing, newElement]);
        getDb()
          .prepare('UPDATE sessions SET board_state_json = ?, updated_at = ? WHERE id = ?')
          .run(JSON.stringify(updatedBoardElements), now, session.id);
      }

      emitBoardState(session.id, {
        sessionId: session.id,
        elements: updatedBoardElements,
        updatedAt: now,
        actorRole: 'teacher',
        actorId: teacher.id,
      });
    }

    emitToSession(session.id, 'wheel_result', {
      sessionId: session.id,
      result: wheelResult,
    });

    return NextResponse.json(
      {
        sessionId: session.id,
        result: wheelResult,
        ...(updatedBoardElements ? { boardElements: updatedBoardElements } : {}),
      },
      { status: 200 }
    );
  } catch (err) {
    const fbErr = handleFirebaseRouteError(err);
    if (fbErr) return fbErr;
    throw err;
  }
}
