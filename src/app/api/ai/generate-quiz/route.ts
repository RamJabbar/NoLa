import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBothSessions } from '@/lib/auth';
import { generateQuestionsFromBoard } from '@/lib/ai/quiz-generator';
import {
  checkAiRateLimit,
  getClientIdentifier,
  sanitizeBoardElements,
} from '@/lib/security';
import { jsonError, parseJsonBody } from '@/app/api/_lib/helpers';

const GenerateQuizRequestSchema = z.object({
  elements: z.array(z.unknown()).max(150).default([]),
  count: z.number().int().min(1).max(15).optional(),
  language: z.enum(['id', 'en', 'de']).optional(),
  includeSpeaking: z.boolean().optional(),
});

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const { teacher, student } = await getBothSessions(request);

    if (!teacher) {
      if (student) {
        return jsonError(
          'Hanya guru yang dapat membuat draf kuis dari materi papan.',
          403,
          { ok: false }
        );
      }
      return jsonError(
        'Autentikasi guru diperlukan untuk membuat kuis dari papan.',
        401,
        { ok: false }
      );
    }

    const rate = checkAiRateLimit(
      getClientIdentifier(request, `teacher:${teacher.id}`)
    );
    if (!rate.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: `Terlalu banyak permintaan pembuatan kuis. Silakan coba lagi dalam ${rate.retryAfterSeconds} detik.`,
          retryAfterSeconds: rate.retryAfterSeconds,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rate.retryAfterSeconds) },
        }
      );
    }

    const parsed = await parseJsonBody(request, GenerateQuizRequestSchema);
    if (!parsed.ok) {
      return parsed.response;
    }

    const cleanElements = sanitizeBoardElements(parsed.data.elements);

    const result = await generateQuestionsFromBoard(cleanElements, {
      count: parsed.data.count ?? 5,
      language: parsed.data.language ?? teacher.preferredLanguage,
      includeSpeaking: parsed.data.includeSpeaking ?? false,
    });

    return NextResponse.json({
      ok: true,
      questions: result.questions,
      source: result.source,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error:
          'Gagal membuat draf kuis otomatis. Guru tetap dapat membuat soal secara manual.',
      },
      { status: 500 }
    );
  }
}
