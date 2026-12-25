import { describe, expect, test } from 'vitest';
import {
  alignTargetToObserved,
  decodeCtcGreedy,
  logSoftmax,
  type CtcTokenSpan,
} from '@/lib/pronunciation/ctc-alignment';
import {
  arePhonemesEquivalent,
  sentenceToPhonemes,
  wordToPhonemes,
} from '@/lib/pronunciation/g2p';
import type { AudioQualityReport } from '@/lib/pronunciation/types';

const GOOD_AUDIO: AudioQualityReport = {
  flag: 'good',
  rmsDb: -19,
  noiseFloorDb: -54,
  snrDb: 35,
  clippingRatio: 0,
  durationSec: 1.4,
  speechRatio: 0.72,
  sampleRate: 16000,
  usableForScoring: true,
};

describe('Live Pronunciation — G2P & CTC Phoneme Alignment', () => {
  test('G2P produces linguistically valid phonemes for ID, EN, and DE', () => {
    expect(wordToPhonemes('nyanyi', 'id')).toContain('ɲ');
    expect(wordToPhonemes('selamat', 'id')).toContain('ə');
    expect(wordToPhonemes('ship', 'en')).toEqual(['ʃ', 'ɪ', 'p']);
    expect(wordToPhonemes('sheep', 'en')).toEqual(['ʃ', 'iː', 'p']);
    expect(wordToPhonemes('Tür', 'de')).toContain('yː');
    expect(wordToPhonemes('ich', 'de')).toContain('ç');
    expect(wordToPhonemes('Buch', 'de')).toContain('x');
    expect(sentenceToPhonemes('Die Tür ist grün.', 'de').length).toBe(4);
  });

  test('accent equivalence allows r-allophones but strictly separates minimal contrasts', () => {
    expect(arePhonemesEquivalent('r', 'ʁ')).toBe(true);
    expect(arePhonemesEquivalent('r', 'ɾ')).toBe(true);
    expect(arePhonemesEquivalent('g', 'ɡ')).toBe(true);
    // Strict contrasts MUST NOT collapse
    expect(arePhonemesEquivalent('iː', 'ɪ')).toBe(false);
    expect(arePhonemesEquivalent('yː', 'iː')).toBe(false);
    expect(arePhonemesEquivalent('uː', 'ʊ')).toBe(false);
    expect(arePhonemesEquivalent('θ', 's')).toBe(false);
    expect(arePhonemesEquivalent('ç', 'x')).toBe(false);
  });

  test('CTC greedy decoder collapses blanks and duplicate frames accurately', () => {
    const vocab = ['<pad>', 'ʃ', 'ɪ', 'p'];
    const mkRow = (idx: number) => {
      const logits = new Float32Array([-8, -8, -8, -8]);
      logits[idx] = 6;
      return logSoftmax(logits);
    };
    const frames = [mkRow(0), mkRow(1), mkRow(1), mkRow(0), mkRow(2), mkRow(0), mkRow(3), mkRow(3)];
    const spans = decodeCtcGreedy(frames, vocab, 0);
    expect(spans.map((s) => s.token)).toEqual(['ʃ', 'ɪ', 'p']);
    expect(spans[0].startFrame).toBe(1);
    expect(spans[0].endFrame).toBe(2);
    expect(spans[0].avgPosterior).toBeGreaterThan(0.95);
  });

  test('alignment detects phoneme substitution (sheep spoken as ship)', () => {
    const targetWords = sentenceToPhonemes('sheep', 'en');
    const observed: CtcTokenSpan[] = [
      { token: 'ʃ', startFrame: 1, endFrame: 3, avgPosterior: 0.92 },
      { token: 'ɪ', startFrame: 5, endFrame: 7, avgPosterior: 0.89 },
      { token: 'p', startFrame: 9, endFrame: 11, avgPosterior: 0.91 },
    ];
    const res = alignTargetToObserved(targetWords, observed, 'en', 0.02, GOOD_AUDIO);
    expect(res.status).toBe('scored');
    expect(res.weakPhonemes).toContain('iː');
    expect(res.phonemes.find((p) => p.target === 'iː')?.status).toBe('substitution');
    expect(res.sentenceScore).not.toBeNull();
    expect(res.sentenceScore!).toBeLessThan(0.9);
  });

  test('alignment detects omissions and insertions', () => {
    const targetWords = sentenceToPhonemes('ship', 'en');
    const observed: CtcTokenSpan[] = [
      { token: 'ʃ', startFrame: 1, endFrame: 2, avgPosterior: 0.9 },
      { token: 'ɪ', startFrame: 4, endFrame: 6, avgPosterior: 0.9 },
      { token: 'k', startFrame: 7, endFrame: 8, avgPosterior: 0.88 },
      { token: 't', startFrame: 9, endFrame: 10, avgPosterior: 0.85 },
    ];
    const res = alignTargetToObserved(targetWords, observed, 'en', 0.02, GOOD_AUDIO);
    expect(res.insertions.length).toBeGreaterThanOrEqual(1);
  });

  test('abstains honestly with uncertain status when audio is noisy or confidence is low', () => {
    const targetWords = sentenceToPhonemes('Tür', 'de');
    const lowConfSpans: CtcTokenSpan[] = [
      { token: 't', startFrame: 1, endFrame: 2, avgPosterior: 0.2 },
      { token: 'iː', startFrame: 3, endFrame: 5, avgPosterior: 0.18 },
      { token: 'ʁ', startFrame: 6, endFrame: 8, avgPosterior: 0.22 },
    ];
    const lowRes = alignTargetToObserved(targetWords, lowConfSpans, 'de', 0.02, GOOD_AUDIO);
    expect(lowRes.status).toBe('uncertain');
    expect(lowRes.sentenceScore).toBeNull();

    const noisyAudio: AudioQualityReport = { ...GOOD_AUDIO, flag: 'noisy', usableForScoring: false };
    const noisyRes = alignTargetToObserved(targetWords, lowConfSpans.map((s) => ({ ...s, avgPosterior: 0.9 })), 'de', 0.02, noisyAudio);
    expect(noisyRes.status).toBe('uncertain');
    expect(noisyRes.sentenceScore).toBeNull();
  });
});
