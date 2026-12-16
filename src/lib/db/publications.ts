import type { NextResponse } from 'next/server';
import type { MaterialDbRow } from '@/app/api/_lib/helpers';
import type { LanguageCode } from '@/types';
import { listFirebaseTable, readFirebaseRecord } from './firebase-store';
import { FirebaseDomainError, handleFirebaseRouteError, normalizeMaterial } from './firebase-utils';

export type NamedRow = { id: string; name: string };

export type MadingRow = {
  id: string;
  class_id: string;
  material_id?: string | null;
  teacher_id: string;
  title: string;
  summary: string;
  language: LanguageCode;
  pinned: number;
  published_at: string;
  updated_at: string;
};

export type MadingJoinedRow = MadingRow & {
  material_id: string | null;
  share_token: string | null;
  class_name: string;
  teacher_name: string;
};

export function requireOwned<T extends { teacher_id: string }>(
  row: T | null,
  teacherId: string,
  missingMessage: string,
  deniedMessage: string
): T {
  if (!row) throw new FirebaseDomainError(404, 'NOT_FOUND', missingMessage);
  if (row.teacher_id !== teacherId) throw new FirebaseDomainError(403, 'FORBIDDEN', deniedMessage);
  return row;
}

export async function firebasePublicationResponse(run: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await run();
  } catch (error) {
    const response = handleFirebaseRouteError(error);
    if (response) return response;
    throw error;
  }
}

export async function readMaterial(id: string): Promise<MaterialDbRow | null> {
  const row = await readFirebaseRecord<Record<string, unknown>>('materials', [id]);
  return row ? normalizeMaterial(row) : null;
}

export function joinMading(
  row: MadingRow,
  cls: NamedRow | undefined | null,
  teacher: NamedRow | undefined | null,
  material: Pick<MaterialDbRow, 'share_token'> | undefined | null
): MadingJoinedRow | null {
  if (!cls || !teacher) return null;
  return {
    ...row,
    material_id: row.material_id ?? null,
    share_token: material?.share_token ?? null,
    class_name: cls.name,
    teacher_name: teacher.name,
  };
}

export async function listMading(): Promise<MadingJoinedRow[]> {
  const [entries, classes, teachers, materials] = await Promise.all([
    listFirebaseTable<MadingRow>('mading_entries'),
    listFirebaseTable<NamedRow>('classes'),
    listFirebaseTable<NamedRow>('teachers'),
    listFirebaseTable<MaterialDbRow>('materials'),
  ]);
  const classesById = new Map(classes.map(row => [row.id, row]));
  const teachersById = new Map(teachers.map(row => [row.id, row]));
  const materialsById = new Map(materials.map(row => [row.id, row]));
  return entries.flatMap(row => {
    const joined = joinMading(row, classesById.get(row.class_id), teachersById.get(row.teacher_id),
      row.material_id ? materialsById.get(row.material_id) : null);
    return joined ? [joined] : [];
  }).sort((a, b) => b.pinned - a.pinned || b.published_at.localeCompare(a.published_at));
}

export function mapMadingEntry(row: MadingJoinedRow) {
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
