import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getStudentSession } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { compareSpokenSentence } from '@/lib/logic/speaking';
import { generateId, sanitizeText } from '@/lib/security';
import { jsonError, parseJsonBody, safeJsonParse } from '@/app/api/_lib/helpers';
import type { LanguageCode } from '@/types';

/**
 * Privacy-first speaking attempt schema: strictly text-only fields, NEVER audio.
 */
const speakingAttemptSchema = z.object({
  targetSentence: z.string().trim().min(1, 'Kalimat target wajib diisi').max(500),
  spokenText: z.string().max(500).optional().default(''),
  language: z.enum(['id', 'en', 'de']),
  classId: z.string().trim().max(80).nullable().optional(),
  sessionId: z.string().trim().max(80).nullable().optional(),
  sentenceId: z.string().trim().max(80).nullable().optional(),
});

export async function GET(request: Request): Promise<NextResponse> {
  const student = await getStudentSession(request);
  if (!student) {
    return NextResponse.json({ attempts: [] }, { status: 200 });
  }

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, class_id, session_id, student_id, sentence_id,
              target_sentence, spoken_text, language, accuracy,
              wrong_words_json, feedback_key, created_at
       FROM speaking_attempts
       WHERE student_id = ?
       ORDER BY created_at DESC
       LIMIT 30`
    )
    .all(student.id) as Array<{
    id: string;
    class_id: string | null;
    session_id: string | null;
    student_id: string | null;
    sentence_id: string | null;
    target_sentence: string;
    spoken_text: string;
    language: LanguageCode;
    accuracy: number;
    wrong_words_json: string;
    feedback_key: string;
    created_at: string;
  }>;

  const attempts = rows.map((r) => ({
    id: r.id,
    classId: r.class_id,
    sessionId: r.session_id,
    studentId: r.student_id,
    sentenceId: r.sentence_id,
    targetSentence: r.target_sentence,
    spokenText: r.spoken_text,
    language: r.language,
    accuracy: Number(r.accuracy),
    wrongWords: safeJsonParse<string[]>(r.wrong_words_json, []),
    feedbackKey: r.feedback_key,
    createdAt: r.created_at,
  }));

  return NextResponse.json({ attempts }, { status: 200 });
}

export async function POST(request: Request): Promise<NextResponse> {
  const parsed = await parseJsonBody(request, speakingAttemptSchema);
  if (!parsed.ok) return parsed.response;

  const targetSentence = sanitizeText(parsed.data.targetSentence, 500).normalize('NFC');
  const spokenText = sanitizeText(parsed.data.spokenText, 500).normalize('NFC');

  if (!targetSentence) {
    return jsonError('Kalimat target tidak boleh kosong.', 400);
  }

  const evaluation = compareSpokenSentence(
    targetSentence,
    spokenText,
    parsed.data.language
  );

  const student = await getStudentSession(request);
  let saved = false;
  let attemptId: string | null = null;

  if (student) {
    const db = getDb();
    const resolvedClassId = student.classId;
    if (parsed.data.sessionId) {
      const validSession = db
        .prepare('SELECT id FROM sessions WHERE id = ? AND class_id = ?')
        .get(parsed.data.sessionId, resolvedClassId) as { id: string } | undefined;
      if (!validSession) {
        return jsonError('Sesi kelas tidak ditemukan atau bukan milik kelas Anda.', 400);
      }
    }
    const now = new Date().toISOString();
    attemptId = generateId('spka');

    db.prepare(
      `INSERT INTO speaking_attempts (
         id, class_id, session_id, student_id, sentence_id,
         target_sentence, spoken_text, language, accuracy,
         wrong_words_json, feedback_key, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      attemptId,
      resolvedClassId,
      parsed.data.sessionId ?? null,
      student.id,
      parsed.data.sentenceId ?? null,
      targetSentence,
      spokenText,
      parsed.data.language,
      evaluation.accuracy,
      JSON.stringify(evaluation.wrongWords),
      evaluation.feedbackKey,
      now
    );
    saved = true;
  }

  return NextResponse.json(
    {
      evaluation,
      saved,
      ...(attemptId ? { attemptId } : {}),
    },
    { status: saved ? 201 : 200 }
  );
}
