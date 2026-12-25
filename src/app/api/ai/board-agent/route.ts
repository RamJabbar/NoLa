import { z } from 'zod';
import { getTeacherSession } from '@/lib/auth';
import { checkAiRateLimit, sanitizeBoardElements, sanitizeText } from '@/lib/security';
import { localPreview, runBoardAgent } from '@/lib/ai/board/harness';
import { remediationRequestSchema, runRemediationAgent } from '@/lib/ai/board/remediation';

export const runtime = 'nodejs';
export const maxDuration = 25;

const input = z.object({
  prompt: z.string().trim().min(1).max(1000),
  language: z.enum(['id', 'en', 'de']).optional(),
  existingElements: z.array(z.record(z.unknown())).max(149).default([]),
}).strict();

export async function POST(request: Request) {
  if (process.env.NODE_ENV === 'production' && (process.env.NOLA_AUTH_SECRET?.trim().length ?? 0) < 16)
    return Response.json({ error: 'Rahasia sesi guru belum dikonfigurasi.' }, { status: 503 });

  const teacher = await getTeacherSession(request);
  if (!teacher) return Response.json({ error: 'Masuk sebagai guru terlebih dahulu.' }, { status: 401 });

  const rate = checkAiRateLimit('board:teacher:' + teacher.id);
  if (!rate.allowed) return Response.json({ error: 'Batas permintaan tercapai.' }, {
    status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds) },
  });

  const rawBody = await request.json().catch(() => null);

  // Live Pronunciation ADK Remediation cycle (OBSERVE -> DIAGNOSE -> PLAN -> APPROVAL)
  if (rawBody && typeof rawBody === 'object' && (rawBody as { mode?: unknown }).mode === 'remediation') {
    const remParsed = remediationRequestSchema.safeParse(rawBody);
    if (!remParsed.success) {
      return Response.json({ error: 'Payload diagnostik remediasi tidak valid.' }, { status: 400 });
    }
    const proposal = await runRemediationAgent(
      remParsed.data.diagnostics,
      remParsed.data.excludeTexts,
      remParsed.data.previousAttemptFailed,
      request.signal
    );
    return Response.json(
      { ok: true, requiresTeacherApproval: true, proposal },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  const parsed = input.safeParse(rawBody);
  if (!parsed.success) return Response.json({ error: 'Periksa perintah dan isi papan.' }, { status: 400 });
  const prompt = sanitizeText(parsed.data.prompt.normalize('NFC'), 1000);
  if (!prompt) return Response.json({ error: 'Perintah kosong.' }, { status: 400 });
  const lang = parsed.data.language ?? teacher.preferredLanguage ?? 'id';
  const board = sanitizeBoardElements(parsed.data.existingElements);
  const preview = await runBoardAgent(prompt, lang, board, request.signal).catch((err: unknown) => {
    const isTimeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError');
    console.warn(
      '[NoLa ADK Board Agent] Falling back to local preview:',
      err instanceof Error ? `${err.name}: ${err.message}` : String(err)
    );
    return localPreview(prompt, lang, board, isTimeout ? 'timeout' : 'agent_unavailable');
  });
  const ok = preview.elements.length + preview.components.length > 0;
  return Response.json({
    ...preview, ok, previewOnly: true,
    ...(!ok && { error: 'Pratinjau belum tersedia. Coba perintah lain atau gunakan editor manual.' }),
  }, { status: ok ? 200 : 422, headers: { 'Cache-Control': 'private, no-store' } });
}
