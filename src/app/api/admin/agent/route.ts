import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminSession } from '@/lib/auth';
import { ManagementError } from '@/lib/admin/provisioning';
import { planManagementScript } from '@/lib/admin/sandbox-agent';
import { jsonError, parseJsonBody } from '@/app/api/_lib/helpers';

const agentRequestSchema = z.object({
  mode: z.enum(['plan', 'execute', 'run']).optional().default('run'),
  prompt: z.string().trim().max(2000).optional(),
  script: z.string().max(25000).optional(),
});

export async function POST(request: Request): Promise<NextResponse> {
  const admin = await getAdminSession(request);
  if (!admin) {
    return jsonError('Akses AI Agent Manajemen hanya untuk Admin dan Superadmin.', 401);
  }

  const parsed = await parseJsonBody(request, agentRequestSchema);
  if (!parsed.ok) return parsed.response;

  const { mode, prompt } = parsed.data;

  try {
    if (mode === 'plan') {
      if (!prompt) {
        return jsonError('Masukkan perintah AI Agent terlebih dahulu.', 400);
      }
      const plan = planManagementScript(prompt, admin);
      return NextResponse.json({ ok: true, plan }, { status: 200 });
    }

    return jsonError('Eksekusi skrip dinonaktifkan sementara demi keamanan. Mode perencanaan tetap tersedia.', 503);
  } catch (err) {
    if (err instanceof ManagementError) {
      return jsonError(err.message, err.status);
    }
    throw err;
  }
}
