import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import {
  ManagementError,
  createManagedAccount,
  createManagedClass,
  deleteManagedEntity,
  getAdminOverview,
} from '@/lib/admin/provisioning';
import { jsonError, parseJsonBody } from '@/app/api/_lib/helpers';

const managePostSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('account'),
    role: z.enum(['superadmin', 'admin', 'teacher', 'student']),
    nama: z.string().trim().min(1, 'Nama wajib diisi').max(80),
    email: z.string().trim().optional().nullable(),
    password: z.string().min(8, 'Password minimal 8 karakter').max(128),
    mapel: z.string().trim().optional(),
    kelas: z.string().trim().optional(),
    nis: z.string().trim().optional(),
  }),
  z.object({
    type: z.literal('class'),
    name: z.string().trim().min(2, 'Nama kelas minimal 2 karakter').max(100),
    description: z.string().trim().max(400).optional(),
    language: z.enum(['id', 'en', 'de']).optional().default('de'),
    teacherId: z.string().trim().optional(),
    teacherEmail: z.string().trim().optional(),
  }),
]);

const manageDeleteSchema = z.object({
  entityType: z.enum(['admin', 'teacher', 'student', 'class']),
  id: z.string().trim().min(1),
});

export async function GET(request: Request): Promise<NextResponse> {
  const admin = await getAdminSession(request);
  if (!admin) {
    return jsonError('Akses manajemen ditolak. Login sebagai Admin atau Superadmin.', 401);
  }

  const db = getDb();
  const overview = getAdminOverview(db, admin);
  return NextResponse.json(overview, { status: 200 });
}

export async function POST(request: Request): Promise<NextResponse> {
  const admin = await getAdminSession(request);
  if (!admin) {
    return jsonError('Akses manajemen ditolak. Login sebagai Admin atau Superadmin.', 401);
  }

  const parsed = await parseJsonBody(request, managePostSchema);
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  try {
    if (parsed.data.type === 'account') {
      const result = createManagedAccount(db, admin, {
        role: parsed.data.role,
        nama: parsed.data.nama,
        email: parsed.data.email,
        password: parsed.data.password,
        mapel: parsed.data.mapel,
        kelas: parsed.data.kelas,
        nis: parsed.data.nis,
      });
      return NextResponse.json({ ok: true, result }, { status: 201 });
    }

    const result = createManagedClass(db, {
      name: parsed.data.name,
      description: parsed.data.description,
      language: parsed.data.language,
      teacherId: parsed.data.teacherId,
      teacherEmail: parsed.data.teacherEmail,
    });
    return NextResponse.json({ ok: true, result }, { status: 201 });
  } catch (err) {
    if (err instanceof ManagementError) {
      return jsonError(err.message, err.status);
    }
    throw err;
  }
}

export async function DELETE(request: Request): Promise<NextResponse> {
  const admin = await getAdminSession(request);
  if (!admin) {
    return jsonError('Akses manajemen ditolak. Login sebagai Admin atau Superadmin.', 401);
  }

  const parsed = await parseJsonBody(request, manageDeleteSchema);
  if (!parsed.ok) return parsed.response;

  const db = getDb();
  try {
    deleteManagedEntity(db, admin, parsed.data.entityType, parsed.data.id);
    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (err) {
    if (err instanceof ManagementError) {
      return jsonError(err.message, err.status);
    }
    throw err;
  }
}
