import { describe, expect, test } from 'vitest';
import {
  aggregateClassroomDiagnostics,
  classroomPronunciationEventSchema,
  type StoredDiagnosticEntry,
} from '@/lib/pronunciation/classroom';
import { runRemediationAgent } from '@/lib/ai/board/remediation';

describe('Live Pronunciation — Classroom Diagnostics & ADK Remediation', () => {
  test('strict schema rejects raw audio, video, transcript, or landmark fields', () => {
    const bad = classroomPronunciationEventSchema.safeParse({
      sessionId: 'sess-1',
      exerciseId: 'spk-de-01',
      language: 'de',
      targetPhoneme: 'yː',
      status: 'error',
      score: 0.4,
      confidence: 0.85,
      audioQuality: 'good',
      phase: 'pre',
      clientTimestamp: new Date().toISOString(),
      audioBase64: 'AAAABBBB',
    });
    expect(bad.success).toBe(false);

    // Tampered client claiming 'correct' + score 1.0 on noisy audio must be downgraded to uncertain/null
    const tampered = classroomPronunciationEventSchema.safeParse({
      sessionId: 'sess-1',
      exerciseId: 'spk-de-01',
      language: 'de',
      targetPhoneme: 'yː',
      status: 'correct',
      score: 1.0,
      confidence: 0.99,
      audioQuality: 'noisy',
      phase: 'pre',
      clientTimestamp: new Date().toISOString(),
    });
    expect(tampered.success).toBe(true);
    if (tampered.success) {
      expect(tampered.data.status).toBe('uncertain');
      expect(tampered.data.score).toBeNull();
    }

    // Tampered client claiming 'correct' with score 0.1 must be downgraded to error
    const inconsistent = classroomPronunciationEventSchema.safeParse({
      sessionId: 'sess-1',
      exerciseId: 'spk-de-01',
      language: 'de',
      targetPhoneme: 'yː',
      status: 'correct',
      score: 0.1,
      confidence: 0.9,
      audioQuality: 'good',
      phase: 'pre',
      clientTimestamp: new Date().toISOString(),
    });
    expect(inconsistent.success).toBe(true);
    if (inconsistent.success) {
      expect(inconsistent.data.status).toBe('error');
    }
  });

  test('aggregates 40 concurrent students with pre-vs-post remediation improvement delta', () => {
    const entries: StoredDiagnosticEntry[] = [];
    const now = new Date().toISOString();

    for (let s = 0; s < 40; s++) {
      const pKey = `student-hash-${s}`;
      // Pre-remediation: 70% error rate on /yː/
      entries.push({
        participantKey: pKey,
        sessionId: 'sess-40',
        exerciseId: 'spk-de-01',
        language: 'de',
        targetPhoneme: 'yː',
        status: s < 28 ? 'error' : 'correct',
        score: s < 28 ? 0.35 : 0.86,
        confidence: 0.88,
        audioQuality: 'good',
        phase: 'pre',
        clientTimestamp: now,
      });
      // Post-remediation transfer test: only 25% error rate on /yː/
      entries.push({
        participantKey: pKey,
        sessionId: 'sess-40',
        exerciseId: 'tr-de-ue-1',
        language: 'de',
        targetPhoneme: 'yː',
        status: s < 10 ? 'error' : 'correct',
        score: s < 10 ? 0.45 : 0.88,
        confidence: 0.9,
        audioQuality: 'good',
        phase: 'post',
        clientTimestamp: now,
      });
    }

    // Add 3 uncertain noisy events (must NOT inflate error rate!)
    for (let u = 0; u < 3; u++) {
      entries.push({
        participantKey: `student-hash-${u}`,
        sessionId: 'sess-40',
        exerciseId: 'spk-de-01',
        language: 'de',
        targetPhoneme: 'yː',
        status: 'uncertain',
        score: null,
        confidence: 0.25,
        audioQuality: 'noisy',
        phase: 'pre',
        clientTimestamp: now,
      });
    }

    const t0 = performance.now();
    const snap = aggregateClassroomDiagnostics('sess-40', 'de', entries);
    const elapsedMs = performance.now() - t0;

    expect(snap.joinedParticipants).toBe(40);
    expect(snap.completedEvents).toBe(83);
    expect(snap.uncertainEvents).toBe(3);
    expect(elapsedMs).toBeLessThan(50);

    const yBucket = snap.phonemes.find((p) => p.phoneme === 'yː');
    expect(yBucket).toBeDefined();
    expect(yBucket!.preErrorRate).toBeCloseTo(0.7, 2);
    expect(yBucket!.postErrorRate).toBeCloseTo(0.25, 2);
    expect(yBucket!.deltaImprovement).toBeCloseTo(0.45, 2);
    expect(yBucket!.needsRemediation).toBe(true);
  });

  test('remediation planner distinguishes sufficient vs insufficient evidence and proposes transfer tasks', async () => {
    const emptySnap = aggregateClassroomDiagnostics('sess-empty', 'de', []);
    const lowPlan = await runRemediationAgent(emptySnap, [], false, new AbortController().signal);
    expect(lowPlan.evidenceLevel).toBe('insufficient');
    expect(lowPlan.stage).toBe('APPROVAL');

    const richSnap = aggregateClassroomDiagnostics(
      'sess-rich',
      'de',
      Array.from({ length: 8 }, (_, i) => ({
        participantKey: `p-${i}`,
        sessionId: 'sess-rich',
        exerciseId: 'spk-de-02',
        language: 'de',
        targetPhoneme: 'yː',
        status: i < 6 ? 'error' : 'correct',
        score: i < 6 ? 0.3 : 0.85,
        confidence: 0.9,
        audioQuality: 'good',
        phase: 'pre',
        clientTimestamp: new Date().toISOString(),
      }))
    );

    const plan = await runRemediationAgent(
      richSnap,
      ['spk-de-02'],
      false,
      new AbortController().signal
    );
    expect(plan.evidenceLevel).toBe('sufficient');
    expect(plan.targetPhonemes).toContain('yː');
    expect(plan.transferExercises.length).toBeGreaterThanOrEqual(1);
    expect(plan.stage).toBe('APPROVAL');

    const replan = await runRemediationAgent(richSnap, [], true, new AbortController().signal);
    expect(replan.stage).toBe('REPLAN');
  }, 30000);
});
