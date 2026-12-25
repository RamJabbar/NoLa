import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getActiveJwtClaims } from '@/lib/auth';

const requestSchema = z.object({
  text: z.string().trim().min(1).max(400),
  lang: z.enum(['id', 'en', 'de']).default('id'),
  voice: z.enum(['female', 'male']).default('female'),
  steps: z.number().int().min(3).max(8).optional().default(5),
});

const DEFAULT_SPACE_URL = 'https://daffaadityp-axonai-mx4.hf.space';
const MAX_CACHE = 32;
const audioCache = new Map<string, ArrayBuffer>();

function parseGradioCompleteUrl(sseText: string, spaceUrl: string): string | null {
  const lines = sseText.split(/\r?\n/);
  let currentEvent = '';
  for (const line of lines) {
    if (line.startsWith('event:')) {
      currentEvent = line.slice(6).trim();
    } else if (line.startsWith('data:') && currentEvent === 'complete') {
      try {
        const parsed = JSON.parse(line.slice(5).trim()) as Array<{ url?: string; path?: string } | string>;
        const first = parsed?.[0];
        if (typeof first === 'string' && /^https?:\/\//i.test(first)) return first;
        if (first && typeof first === 'object') {
          if (first.url && /^https?:\/\//i.test(first.url)) return first.url;
          if (first.path) return `${spaceUrl}/gradio_api/file=${encodeURIComponent(first.path)}`;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

export async function POST(request: Request): Promise<NextResponse> {
  // Require authenticated user (teacher/student/admin) to protect HF Space compute
  const claims = await getActiveJwtClaims(request);
  if (!claims) {
    return NextResponse.json({ error: 'UNAUTHENTICATED' }, { status: 401 });
  }

  let body: z.infer<typeof requestSchema>;
  try {
    const parsed = requestSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: 'INVALID_INPUT' }, { status: 400 });
    }
    body = parsed.data;
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
  }

  const spaceUrl = (process.env.NOLA_TTS_SPACE_URL?.trim() || DEFAULT_SPACE_URL).replace(/\/+$/, '');
  const hfToken = process.env.HF_TOKEN?.trim() || '';
  const authHeaders: Record<string, string> = hfToken
    ? { Authorization: `Bearer ${hfToken}` }
    : {};

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${body.lang}|${body.voice}|${body.steps}|${body.text}`)
    .digest('hex')
    .slice(0, 24);

  const cached = audioCache.get(cacheKey);
  if (cached) {
    return new NextResponse(cached, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=604800, immutable',
        'X-Nola-Tts-Cache': 'HIT',
      },
    });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);

  try {
    // 1. Trigger Gradio API job on HF Space
    const callRes = await fetch(`${spaceUrl}/gradio_api/call/synthesize`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: [body.text, body.lang, body.voice, body.steps, 0.96],
      }),
      signal: controller.signal,
    });
    if (!callRes.ok) {
      return NextResponse.json(
        { error: 'TTS_SPACE_UNAVAILABLE', status: callRes.status },
        { status: 503 }
      );
    }
    const callJson = (await callRes.json()) as { event_id?: string };
    if (!callJson.event_id) {
      return NextResponse.json({ error: 'TTS_NO_EVENT_ID' }, { status: 503 });
    }

    // 2. Await SSE result stream
    const sseRes = await fetch(
      `${spaceUrl}/gradio_api/call/synthesize/${encodeURIComponent(callJson.event_id)}`,
      { headers: authHeaders, signal: controller.signal }
    );
    if (!sseRes.ok) {
      return NextResponse.json(
        { error: 'TTS_RESULT_FAILED', status: sseRes.status },
        { status: 503 }
      );
    }
    const sseText = await sseRes.text();
    const audioUrl = parseGradioCompleteUrl(sseText, spaceUrl);
    if (!audioUrl) {
      return NextResponse.json({ error: 'TTS_NO_AUDIO_URL' }, { status: 503 });
    }

    // 3. Download generated MP3 and stream straight to browser
    const mp3Res = await fetch(audioUrl, { headers: authHeaders, signal: controller.signal });
    if (!mp3Res.ok) {
      return NextResponse.json({ error: 'TTS_AUDIO_FETCH_FAILED' }, { status: 503 });
    }
    const mp3Buf = await mp3Res.arrayBuffer();

    audioCache.set(cacheKey, mp3Buf);
    if (audioCache.size > MAX_CACHE) {
      const oldest = audioCache.keys().next().value;
      if (oldest) audioCache.delete(oldest);
    }

    return new NextResponse(mp3Buf, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=604800, immutable',
        'X-Nola-Tts-Cache': 'MISS',
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'TTS_TIMEOUT_OR_ERROR',
        detail: err instanceof Error ? err.message : 'failed',
      },
      { status: 503 }
    );
  } finally {
    clearTimeout(timer);
  }
}
