/**
 * Human-in-the-Loop ADK Remediation Engine for NoLa Live Pronunciation.
 * Implements the strict cycle:
 *   OBSERVE -> DIAGNOSE -> PLAN -> APPROVAL -> EXECUTE -> VERIFY -> REPLAN
 *
 * Security & Pedagogical Invariants:
 * - Never auto-applies changes to the whiteboard without explicit teacher approval.
 * - Never invents pronunciation scores or claims evidence exists when sample size is insufficient.
 * - Always proposes NEW transfer sentences containing the target weak phoneme.
 * - Uses strict Zod validation on tool outputs.
 */

import { z } from 'zod';
import { getArticulationTarget } from '@/lib/pronunciation/articulation-data';
import { getTransferExercisesForPhonemes } from '@/lib/pronunciation/exercise-bank';
import { getPhonemeCoachHint } from '@/lib/pronunciation/g2p';
import { getMinimalPairsForLanguage } from '@/lib/pronunciation/minimal-pairs';
import type {
  ClassroomDiagnosticsSnapshot,
  PracticeExercise,
  RemediationProposal,
} from '@/lib/pronunciation/types';
import { sanitizeText } from '@/lib/security';
import { resolveBoardAgentModel } from './harness';

export const remediationRequestSchema = z
  .object({
    mode: z.literal('remediation'),
    sessionId: z.string().trim().min(1).max(80),
    language: z.enum(['id', 'en', 'de']),
    diagnostics: z.object({
      sessionId: z.string().trim().min(1).max(80),
      language: z.enum(['id', 'en', 'de']),
      joinedParticipants: z.number().int().min(0).max(500),
      completedEvents: z.number().int().min(0).max(10000),
      uncertainEvents: z.number().int().min(0).max(10000),
      abilityDistribution: z.object({
        developing: z.number().int().min(0),
        steady: z.number().int().min(0),
        proficient: z.number().int().min(0),
      }),
      phonemes: z
        .array(
          z.object({
            phoneme: z.string().trim().min(1).max(12),
            total: z.number().int().min(0),
            errors: z.number().int().min(0),
            correct: z.number().int().min(0),
            uncertain: z.number().int().min(0),
            errorRate: z.number().min(0).max(1),
            avgConfidence: z.number().min(0).max(1),
            preErrorRate: z.number().min(0).max(1).nullable(),
            postErrorRate: z.number().min(0).max(1).nullable(),
            deltaImprovement: z.number().min(-1).max(1).nullable(),
            needsRemediation: z.boolean(),
          })
        )
        .max(40),
      topWeakPhonemes: z.array(z.string().trim().min(1).max(12)).max(8),
      updatedAt: z.string().trim().min(4).max(40),
    }),
    excludeTexts: z.array(z.string().max(300)).max(20).optional().default([]),
    previousAttemptFailed: z.boolean().optional().default(false),
  })
  .strict();

const adkPlanSchema = z
  .object({
    diagnosisSummary: z.string().trim().min(8).max(320),
    rationale: z.string().trim().min(8).max(320),
    whiteboardTitle: z.string().trim().min(3).max(80),
    whiteboardBody: z.string().trim().min(12).max(600),
  })
  .strict();

function buildLocalRemediationPlan(
  diagnostics: ClassroomDiagnosticsSnapshot,
  excludeTexts: string[],
  previousAttemptFailed: boolean
): RemediationProposal {
  const { language, sessionId } = diagnostics;
  const weakBuckets = diagnostics.phonemes
    .filter((p) => p.needsRemediation || p.errors > 0)
    .sort((a, b) => b.errorRate - a.errorRate);

  const scoredSamples = diagnostics.phonemes.reduce((sum, p) => sum + p.correct + p.errors, 0);
  const sufficient = scoredSamples >= 4 && weakBuckets.length > 0;
  const targetPhonemes = weakBuckets.slice(0, 2).map((p) => p.phoneme);

  const primary = targetPhonemes[0] ?? (language === 'de' ? 'yː' : language === 'en' ? 'iː' : 'ŋ');
  const art = getArticulationTarget(primary);
  const coachTip = getPhonemeCoachHint(primary, language);

  const transferExercises: PracticeExercise[] = getTransferExercisesForPhonemes(
    language,
    targetPhonemes.length > 0 ? targetPhonemes : [primary],
    excludeTexts
  );

  const pairs = getMinimalPairsForLanguage(language);
  const matchingPair = pairs.find((mp) =>
    mp.contrastPhonemes.some((cp) => targetPhonemes.includes(cp))
  );

  const errPct = weakBuckets[0] ? Math.round(weakBuckets[0].errorRate * 100) : 0;
  const stage = previousAttemptFailed ? 'REPLAN' : 'APPROVAL';

  const diagnosisSummary = sufficient
    ? `Ditemukan pola kesulitan konsisten pada bunyi /${targetPhonemes.join('/, /')}/ (tingkat kesalahan tertinggi ${errPct}% dari ${scoredSamples} sampel terukur).`
    : `Data kelas belum cukup (${scoredSamples} sampel terukur, ${diagnostics.uncertainEvents} tidak yakin). Disarankan mengumpulkan latihan diagnostik tambahan sebelum remediasi.`;

  const rationale = previousAttemptFailed
    ? `Hasil uji transfer sebelumnya belum membaik signifikan. Strategi diganti ke latihan kontras minimal pair (${matchingPair?.contrastLabel ?? art.label}) + posisi artikulasi.`
    : `Fokuskan remediasi singkat 3 menit pada bentuk bibir & posisi lidah untuk /${primary}/, lalu uji ulang siswa menggunakan kalimat BARU (uji transfer).`;

  const lines = [
    `Target bunyi: /${(targetPhonemes.length ? targetPhonemes : [primary]).join('/ · /')}/`,
    `Panduan artikulasi: ${coachTip}`,
    matchingPair
      ? `Kontras minimal pair: ${matchingPair.pair[0].word} ${matchingPair.pair[0].ipa} vs ${matchingPair.pair[1].word} ${matchingPair.pair[1].ipa}`
      : `Referensi gerak: ${art.instructionId}`,
    '',
    'Latihan uji transfer (kalimat baru):',
    ...transferExercises.slice(0, 2).map((ex, i) => `${i + 1}. "${ex.text}"`),
  ];

  return {
    id: `rem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sessionId,
    language,
    stage,
    targetPhonemes: targetPhonemes.length > 0 ? targetPhonemes : [primary],
    diagnosisSummary,
    evidenceLevel: sufficient ? 'sufficient' : 'insufficient',
    supportingSampleCount: scoredSamples,
    rationale,
    transferExercises,
    whiteboardTitle: previousAttemptFailed
      ? `Strategi Ulang: /${primary}/`
      : `Remediasi Pelafalan: /${primary}/`,
    whiteboardBody: lines.join('\n').slice(0, 600),
    contrastPairId: matchingPair?.id,
    source: 'local_rule',
    createdAt: new Date().toISOString(),
  };
}

/**
 * Runs the ADK-backed remediation planner (strictly read/propose — NEVER executes
 * whiteboard mutations without teacher approval).
 */
export async function runRemediationAgent(
  diagnostics: ClassroomDiagnosticsSnapshot,
  excludeTexts: string[],
  previousAttemptFailed: boolean,
  signal: AbortSignal
): Promise<RemediationProposal> {
  const baseline = buildLocalRemediationPlan(diagnostics, excludeTexts, previousAttemptFailed);
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || baseline.evidenceLevel === 'insufficient') {
    return baseline;
  }

  const modelName = resolveBoardAgentModel();
  try {
    const [{ Gemini, LlmAgent, FunctionTool, InMemoryRunner, createRunConfig }, { Type }] =
      await Promise.all([
        import('@google/adk/dist/web/index_web.js'),
        import('@google/genai'),
      ]);

    const deadline = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
    let accepted: z.infer<typeof adkPlanSchema> | undefined;

    const agent = new LlmAgent({
      name: 'nola_pronunciation_remediator',
      model: new Gemini({
        model: modelName,
        apiKey: key,
        vertexai: false,
        useInteractionsApi: false,
        retryOptions: { attempts: 1 },
      }),
      instruction: `You are NoLa's pronunciation remediation planner for teachers.
You receive ONLY anonymous aggregate phoneme error statistics (never PII, never audio).
Write concise, warm, pedagogically accurate Indonesian guidance for the teacher.
Explain WHY the target phoneme needs remediation and propose a short whiteboard card.
Call submit_remediation_plan exactly once.`,
      generateContentConfig: { maxOutputTokens: 1024 },
      tools: [
        new FunctionTool({
          name: 'submit_remediation_plan',
          description: 'Propose a structured remediation card requiring teacher approval.',
          parameters: {
            type: Type.OBJECT,
            properties: {
              diagnosisSummary: { type: Type.STRING },
              rationale: { type: Type.STRING },
              whiteboardTitle: { type: Type.STRING },
              whiteboardBody: { type: Type.STRING },
            },
            required: ['diagnosisSummary', 'rationale', 'whiteboardTitle', 'whiteboardBody'],
          } as unknown as NonNullable<ConstructorParameters<typeof FunctionTool>[0]['parameters']>,
          execute: (input: unknown) => {
            const parsed = adkPlanSchema.safeParse(input);
            if (!parsed.success) return { accepted: false, reason: 'Schema invalid' };
            accepted = parsed.data;
            return { accepted: true };
          },
        }),
      ],
    });

    const runner = new InMemoryRunner({ agent, appName: 'nola-remediation' });
    try {
      const session = await runner.sessionService.createSession({
        appName: 'nola-remediation',
        userId: 'teacher',
      });
      const compactStats = {
        language: diagnostics.language,
        joinedParticipants: diagnostics.joinedParticipants,
        completedEvents: diagnostics.completedEvents,
        uncertainEvents: diagnostics.uncertainEvents,
        weakPhonemes: diagnostics.phonemes.slice(0, 4),
        previousAttemptFailed,
        transferSentences: baseline.transferExercises.map((e) => e.text),
      };
      for await (const event of runner.runAsync({
        userId: 'teacher',
        sessionId: session.id,
        abortSignal: deadline,
        runConfig: createRunConfig({ maxLlmCalls: 2 }),
        newMessage: { role: 'user', parts: [{ text: JSON.stringify(compactStats) }] },
      })) {
        if (accepted || event.errorCode) break;
      }
      if (accepted) {
        return {
          ...baseline,
          diagnosisSummary: sanitizeText(accepted.diagnosisSummary, 320),
          rationale: sanitizeText(accepted.rationale, 320),
          whiteboardTitle: sanitizeText(accepted.whiteboardTitle, 80),
          whiteboardBody: sanitizeText(accepted.whiteboardBody, 600),
          source: 'adk',
          model: modelName,
        };
      }
    } finally {
      await runner.close();
    }
  } catch (err) {
    console.warn(
      '[NoLa Remediation ADK] Falling back to deterministic planner:',
      err instanceof Error ? err.message : String(err)
    );
  }

  return baseline;
}
