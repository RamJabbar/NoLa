import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getStudentSession } from '@/lib/auth';
import { DEFAULT_POINT_WEIGHTS, getDb } from '@/lib/db';
import { transactFirebase, usesFirebaseDataStore } from '@/lib/db/firebase-store';
import { FirebaseDomainError, normalizeChallenge, normalizeSubmission, snapGet, snapPut, snapRows } from '@/lib/db/firebase-utils';
import { firebasePublicationResponse } from '@/lib/db/publications';
import {
  calculateChallengePoints,
  calculateStudentLevel,
  gradeChallengeSubmission,
  type ChallengeAnswerValue,
} from '@/lib/logic/scoring';
import { compareSpokenSentence } from '@/lib/logic/speaking';
import { generateId, sanitizeText } from '@/lib/security';
import {
  getStudentPointsAndLevel,
  getStudentPointsAndLevelFromSubmissions,
  jsonError,
  parseJsonBody,
  safeJsonParse,
} from '@/app/api/_lib/helpers';
import type { Difficulty, LanguageCode, PointWeights, QuizQuestion } from '@/types';

const answerEntrySchema = z.union([
  z.string().max(1000),
  z.object({
    spokenText: z.string().max(1000).optional(),
    accuracy: z.number().min(0).max(1).optional(),
  }),
]);

const submitChallengeSchema = z.object({
  answers: z.record(z.string(), answerEntrySchema),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  const { id } = await context.params;
  const student = await getStudentSession(request);
  if (!student) {
    return jsonError('Masuk sebagai siswa untuk mengumpulkan jawaban challenge.', 401);
  }

  if (usesFirebaseDataStore()) return firebasePublicationResponse(async () => {
    const parsed = await parseJsonBody(request, submitChallengeSchema);
    if (!parsed.ok) return parsed.response;
    const submissionId = generateId('sub');
    const now = new Date().toISOString();

    const result = await transactFirebase(data => {
      const raw = snapGet(data, 'challenges', [id]);
      if (!raw) throw new FirebaseDomainError(404, 'NOT_FOUND', 'Challenge tidak ditemukan.');
      const row = normalizeChallenge(raw);
      const cls = snapGet<{ point_weights_json: string }>(data, 'classes', [row.class_id]);
      if (!cls) throw new FirebaseDomainError(404, 'NOT_FOUND', 'Challenge tidak ditemukan.');
      const enrollment = snapGet<{ class_id: string }>(data, 'students', [student.id]);
      if (student.classId !== row.class_id || enrollment?.class_id !== row.class_id) {
        throw new FirebaseDomainError(403, 'FORBIDDEN', 'Anda tidak terdaftar di kelas untuk challenge ini.');
      }
      if (row.is_active !== 1) throw new FirebaseDomainError(400, 'INACTIVE', 'Challenge ini sudah tidak aktif.');
      if (row.due_at && Date.parse(row.due_at) < Date.parse(now)) {
        throw new FirebaseDomainError(400, 'DEADLINE', 'Tenggat waktu challenge sudah berakhir.');
      }
      const previous = snapRows(data, 'submissions').map(normalizeSubmission)
        .filter(item => item.student_id === student.id);
      const attemptNumber = previous.filter(item => item.challenge_id === id).length + 1;
      const { speakingLogs, graded, scorePercent, storedAnswers } =
        gradeAnswers(safeJsonParse<QuizQuestion[]>(row.questions_json, []), parsed.data.answers, row.language);
      const pointsCalc = calculateChallengePoints({
        difficulty: row.difficulty, accuracy: graded.accuracy, attemptNumber, maxAttempts: row.max_attempts,
        pointWeights: safeJsonParse<PointWeights>(cls.point_weights_json, DEFAULT_POINT_WEIGHTS),
      });
      if (!pointsCalc.allowed) throw new FirebaseDomainError(403, 'ATTEMPT_LIMIT',
        `Batas maksimal percobaan (${row.max_attempts}x) untuk challenge ini sudah habis.`);
      const stored = {
        id: submissionId, challenge_id: id, class_id: row.class_id, student_id: student.id,
        attempt_number: attemptNumber, answers_json: JSON.stringify(storedAnswers), score: scorePercent,
        max_score: 100, points_awarded: pointsCalc.points, submitted_at: now,
      };
      if (snapGet(data, 'submissions', [submissionId])) {
        throw new FirebaseDomainError(409, 'CONFLICT', 'ID submission sudah dipakai.');
      }
      snapPut(data, 'submissions', [submissionId], stored);
      for (const [index, log] of speakingLogs.entries()) {
        const attemptId = `spka_${submissionId}_${index}`;
        snapPut(data, 'speaking_attempts', [attemptId], {
          id: attemptId, class_id: row.class_id, student_id: student.id,
          target_sentence: log.targetSentence, spoken_text: log.spokenText, language: log.language,
          accuracy: log.accuracy, wrong_words_json: JSON.stringify(log.wrongWords),
          feedback_key: log.feedbackKey, created_at: now,
        });
      }
      const stats = getStudentPointsAndLevelFromSubmissions(student.id, [...previous, stored]);
      return { row, graded, scorePercent, pointsCalc, attemptNumber, stats };
    });

    return submissionResponse(id, submissionId, now, result.row.max_attempts, result);
  });

  const db = getDb();
  const row = db
    .prepare(
      `SELECT ch.*, c.point_weights_json
       FROM challenges ch
       JOIN classes c ON c.id = ch.class_id
       WHERE ch.id = ?`
    )
    .get(id) as
    | {
        id: string;
        class_id: string;
        title: string;
        language: LanguageCode;
        difficulty: Difficulty;
        questions_json: string;
        due_at: string | null;
        max_attempts: number;
        is_active: number;
        point_weights_json: string;
      }
    | undefined;

  if (!row) {
    return jsonError('Challenge tidak ditemukan.', 404);
  }
  if (student.classId !== row.class_id) {
    return jsonError('Anda tidak terdaftar di kelas untuk challenge ini.', 403);
  }
  if (row.is_active !== 1) {
    return jsonError('Challenge ini sudah tidak aktif.', 400);
  }

  // Enforce optional deadline
  if (row.due_at) {
    const dueMs = Date.parse(row.due_at);
    if (!Number.isNaN(dueMs) && Date.now() > dueMs) {
      return jsonError('Tenggat waktu challenge sudah berakhir.', 400);
    }
  }

  const parsed = await parseJsonBody(request, submitChallengeSchema);
  if (!parsed.ok) return parsed.response;

  const questions = safeJsonParse<QuizQuestion[]>(row.questions_json, []);
  const pointWeights = safeJsonParse<PointWeights>(
    row.point_weights_json,
    DEFAULT_POINT_WEIGHTS
  );

  const { speakingLogs, graded, scorePercent, storedAnswers } =
    gradeAnswers(questions, parsed.data.answers, row.language);
  const submissionId = generateId('sub');
  const now = new Date().toISOString();

  const saveTx = db.transaction(() => {
    const attemptRow = db
      .prepare(
        'SELECT COUNT(*) AS cnt FROM submissions WHERE challenge_id = ? AND student_id = ?'
      )
      .get(row.id, student.id) as { cnt: number };

    const attemptsUsed = Number(attemptRow?.cnt ?? 0);
    if (attemptsUsed >= row.max_attempts) {
      return {
        ok: false as const,
        status: 403,
        error: `Batas maksimal percobaan (${row.max_attempts}x) untuk challenge ini sudah habis.`,
      };
    }

    const attemptNumber = attemptsUsed + 1;
    const pointsCalc = calculateChallengePoints({
      difficulty: row.difficulty,
      accuracy: graded.accuracy,
      attemptNumber,
      maxAttempts: row.max_attempts,
      pointWeights,
    });

    if (!pointsCalc.allowed) {
      return {
        ok: false as const,
        status: 403,
        error: 'Batas percobaan challenge sudah tercapai.',
      };
    }

    db.prepare(
      `INSERT INTO submissions (
         id, challenge_id, class_id, student_id, attempt_number,
         answers_json, score, max_score, points_awarded, submitted_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 100, ?, ?)`
    ).run(
      submissionId,
      row.id,
      row.class_id,
      student.id,
      attemptNumber,
      JSON.stringify(storedAnswers),
      scorePercent,
      pointsCalc.points,
      now
    );

    // Record text-only speaking evaluation metrics for teacher dashboard analytics (NEVER audio!)
    for (const spk of speakingLogs) {
      db.prepare(
        `INSERT INTO speaking_attempts (
           id, class_id, session_id, student_id, sentence_id,
           target_sentence, spoken_text, language, accuracy,
           wrong_words_json, feedback_key, created_at
         ) VALUES (?, ?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        generateId('spka'),
        row.class_id,
        student.id,
        spk.targetSentence,
        spk.spokenText,
        spk.language,
        spk.accuracy,
        JSON.stringify(spk.wrongWords),
        spk.feedbackKey,
        now
      );
    }

    return {
      ok: true as const,
      attemptNumber,
      pointsCalc,
    };
  });

  const txResult = saveTx();
  if (!txResult.ok) {
    return jsonError(txResult.error, txResult.status);
  }

  const { attemptNumber, pointsCalc } = txResult;

  const updatedStats = getStudentPointsAndLevel(student.id);
  return submissionResponse(id, submissionId, now, row.max_attempts, {
    graded, scorePercent, pointsCalc, attemptNumber, stats: updatedStats,
  });
}

function submissionResponse(challengeId: string, submissionId: string, now: string, maxAttempts: number, result: {
  graded: ReturnType<typeof gradeChallengeSubmission>;
  scorePercent: number;
  pointsCalc: ReturnType<typeof calculateChallengePoints>;
  attemptNumber: number;
  stats: { totalPoints: number };
}) {
  const { graded, scorePercent, pointsCalc, attemptNumber, stats } = result;
  const levelProgress = calculateStudentLevel(stats.totalPoints);
  const remainingAttempts = Math.max(0, maxAttempts - attemptNumber);

  return NextResponse.json(
    {
      submission: {
        id: submissionId,
        challengeId,
        score: scorePercent,
        maxScore: 100,
        pointsAwarded: pointsCalc.points,
        multiplier: pointsCalc.multiplier,
        basePoints: pointsCalc.basePoints,
        attemptNumber,
        correctCount: graded.correctCount,
        totalCount: graded.totalCount,
        details: graded.details,
        submittedAt: now,
      },
      student: {
        totalPoints: stats.totalPoints,
        level: levelProgress.level,
        currentLevelMin: levelProgress.currentLevelMin,
        nextLevelMin: levelProgress.nextLevelMin,
        progressPercent: levelProgress.progressPercent,
      },
      remainingAttempts,
    },
    { status: 201 }
  );
}

function gradeAnswers(questions: QuizQuestion[], answers: z.infer<typeof submitChallengeSchema>['answers'], language: LanguageCode) {
  // Server-side sanitization & anti-forgery verification for speaking answers
  const verifiedAnswers: Record<string, ChallengeAnswerValue> = {};
  const speakingLogs: Array<{
    targetSentence: string;
    spokenText: string;
    language: LanguageCode;
    accuracy: number;
    wrongWords: string[];
    feedbackKey: string;
  }> = [];

  for (const q of questions) {
    const raw = answers[q.id];
    if (q.type === 'speaking') {
      const targetSentence = q.targetSentence || q.correctAnswer;
      const qLang: LanguageCode = q.language ?? language;
      const spokenText = sanitizeText(
        typeof raw === 'string' ? raw : raw?.spokenText ?? '',
        500
      );

      // Recompute accuracy strictly server-side from spokenText (never trust client-forged accuracy)
      const evalResult = compareSpokenSentence(targetSentence, spokenText, qLang);
      verifiedAnswers[q.id] = {
        spokenText,
        accuracy: evalResult.accuracy,
      };
      if (spokenText.trim().length > 0) {
        speakingLogs.push({
          targetSentence,
          spokenText,
          language: qLang,
          accuracy: evalResult.accuracy,
          wrongWords: evalResult.wrongWords,
          feedbackKey: evalResult.feedbackKey,
        });
      }
    } else {
      const textVal = sanitizeText(
        typeof raw === 'string' ? raw : raw?.spokenText ?? '',
        500
      );
      verifiedAnswers[q.id] = textVal;
    }
  }

  const graded = gradeChallengeSubmission(questions, verifiedAnswers);
  const scorePercent = Math.round(graded.accuracy * 100);

  // Store plain string summary of answers for audit/review
  const storedAnswers: Record<string, string> = {};
  for (const [k, v] of Object.entries(verifiedAnswers)) {
    storedAnswers[k] = typeof v === 'string' ? v : (v.spokenText ?? '');
  }

  return { speakingLogs, graded, scorePercent, storedAnswers };
}
