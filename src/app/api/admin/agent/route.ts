import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdminSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { ManagementError } from '@/lib/admin/provisioning';
import { executeSandboxScript, planManagementScript } from '@/lib/admin/sandbox-agent';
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

  const { mode, prompt, script } = parsed.data;
  const db = getDb();

  try {
    if (mode === 'plan') {
      if (!prompt) {
        return jsonError('Masukkan perintah AI Agent terlebih dahulu.', 400);
      }
      const plan = planManagementScript(prompt, admin);
      return NextResponse.json({ ok: true, plan }, { status: 200 });
    }

    if (mode === 'execute') {
      if (!script) {
        return jsonError('Script JS Sandbox wajib diisi.', 400);
      }
      const report = executeSandboxScript(db, admin, script);
      return NextResponse.json({ ok: true, report }, { status: 200 });
    }

    // Combined mode ('run'): plan from prompt if script not explicitly overridden, then execute in JS sandbox
    const plan = prompt ? planManagementScript(prompt, admin) : null;
    const targetScript = script?.trim() || plan?.script;
    if (!targetScript) {
      return jsonError('Berikan prompt perintah atau script JS Sandbox.', 400);
    }
    const report = executeSandboxScript(db, admin, targetScript);
    return NextResponse.json({ ok: true, plan, report }, { status: 200 });
  } catch (err) {
    if (err instanceof ManagementError) {
      return jsonError(err.message, err.status);
    }
    throw err;
  }
}
