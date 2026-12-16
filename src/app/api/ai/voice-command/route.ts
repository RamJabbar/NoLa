import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getBothSessions } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listFirebaseTable, usesFirebaseDataStore } from '@/lib/db/firebase-store';
import { interpretVoiceCommand } from '@/lib/ai/voice-parser';
import {
  checkAiRateLimit,
  getClientIdentifier,
  sanitizeBoardElements,
  sanitizeText,
} from '@/lib/security';
import { jsonError, parseJsonBody } from '@/app/api/_lib/helpers';

const VoiceCommandRequestSchema = z.object({
  transcript: z.string().max(1000, 'Perintah suara maksimal 1000 karakter.'),
  language: z.enum(['id', 'en', 'de']).optional(),
  existingElements: z.array(z.unknown()).max(150).optional(),
  simulateFailure: z.boolean().optional(),
  preferLlm: z.boolean().optional(),
});

async function hasActiveEditLock(studentId: string): Promise<boolean> {
  try {
    if (usesFirebaseDataStore()) {
      const sessions = await listFirebaseTable<{ edit_lock_student_id?: string; is_active: number }>('sessions');
      return sessions.some(session => session.is_active === 1 && session.edit_lock_student_id === studentId);
    }
    const db = getDb();
    const row = db
      .prepare(
        'SELECT id FROM sessions WHERE edit_lock_student_id = ? AND is_active = 1 LIMIT 1'
      )
      .get(studentId) as { id: string } | undefined;
    return Boolean(row);
  } catch {
    return false;
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const { teacher, student } = await getBothSessions(request);

    if (!teacher && !student) {
      return jsonError('Autentikasi diperlukan untuk menggunakan perintah suara AI.', 401, {
        ok: false,
        canUseManual: true,
      });
    }

    if (!teacher && student && !(await hasActiveEditLock(student.id))) {
      return jsonError(
        'Hanya guru atau siswa dengan izin edit aktif yang dapat menggunakan perintah suara papan.',
        403,
        { ok: false, canUseManual: true }
      );
    }

    const actorId = teacher ? `teacher:${teacher.id}` : `student:${student!.id}`;
    const rate = checkAiRateLimit(getClientIdentifier(request, actorId));
    if (!rate.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: `Terlalu banyak permintaan AI. Silakan coba lagi dalam ${rate.retryAfterSeconds} detik.`,
          retryAfterSeconds: rate.retryAfterSeconds,
          canUseManual: true,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rate.retryAfterSeconds) },
        }
      );
    }

    const parsed = await parseJsonBody(request, VoiceCommandRequestSchema);
    if (!parsed.ok) {
      return parsed.response;
    }

    const cleanTranscript = sanitizeText(parsed.data.transcript, 1000).normalize('NFC');
    const cleanExisting = parsed.data.existingElements
      ? sanitizeBoardElements(parsed.data.existingElements)
      : [];

    if (!cleanTranscript) {
      return NextResponse.json(
        {
          ok: false,
          intent: 'text',
          elements: [],
          source: 'fallback',
          error: 'Transkrip suara kosong. Silakan ucapkan ulang atau ketik perintah manual.',
          canUseManual: true,
        },
        { status: 400 }
      );
    }

    const result = await interpretVoiceCommand(cleanTranscript, {
      language: parsed.data.language ?? teacher?.preferredLanguage,
      existingElements: cleanExisting,
      simulateFailure: parsed.data.simulateFailure,
      preferLlm: parsed.data.preferLlm,
    });

    if (!result.ok) {
      const safeFallback = result.fallbackTemplate
        ? sanitizeBoardElements([result.fallbackTemplate])[0]
        : undefined;
      return NextResponse.json(
        {
          ok: false,
          intent: result.intent,
          elements: [],
          ...(safeFallback ? { fallbackTemplate: safeFallback } : {}),
          quizCount: result.quizCount,
          source: result.source,
          warning: result.message,
          canUseManual: result.canUseManual ?? true,
          error:
            result.error ??
            'AI tidak dapat memproses perintah suara saat ini. Templat kosong siap diisi manual.',
        },
        { status: parsed.data.simulateFailure ? 502 : 400 }
      );
    }

    const safeElements = sanitizeBoardElements(result.elements);

    return NextResponse.json({
      ok: true,
      intent: result.intent,
      elements: safeElements,
      quizCount: result.quizCount,
      quizTopic: result.quizTopic,
      language: result.language,
      source: result.source,
      warning: result.message,
      canUseManual: result.canUseManual ?? true,
    });
  } catch {
    return NextResponse.json(
      {
        ok: false,
        intent: 'text',
        elements: [],
        source: 'fallback',
        canUseManual: true,
        error:
          'Terjadi gangguan saat memproses perintah suara. Anda tetap dapat mengedit papan secara manual.',
      },
      { status: 500 }
    );
  }
}
