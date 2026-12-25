/**
 * CTC Decoding, Viterbi Forced Alignment, and Goodness of Pronunciation (GOP) scoring.
 * Pure TypeScript over real acoustic frame log-probabilities emitted by a Wav2Vec2 CTC model
 * (e.g. `onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX`).
 *
 * Abstention policy: if confidence or audio quality falls below threshold, returns `uncertain`
 * instead of fabricating a score.
 */

import { arePhonemesEquivalent, getPhonemeCoachHint, normalizeIpaToken } from './g2p';
import type {
  AudioQualityReport,
  FluencyMetrics,
  LanguageCode,
  PhonemeAssessment,
  WordPhonemeAssessment,
} from './types';

export interface CtcTokenSpan {
  token: string;
  startFrame: number;
  endFrame: number;
  avgPosterior: number;
}

/** Numerically stable log-softmax along the vocab dimension. */
export function logSoftmax(logits: Float32Array): Float32Array {
  let maxVal = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] > maxVal) maxVal = logits[i];
  }
  let sumExp = 0;
  for (let i = 0; i < logits.length; i++) {
    sumExp += Math.exp(logits[i] - maxVal);
  }
  const logZ = maxVal + Math.log(Math.max(sumExp, 1e-12));
  const out = new Float32Array(logits.length);
  for (let i = 0; i < logits.length; i++) {
    out[i] = logits[i] - logZ;
  }
  return out;
}

/** Collapses CTC argmax sequence (removing blanks and consecutive duplicates) with frame spans. */
export function decodeCtcGreedy(
  frameLogProbs: Float32Array[],
  idToToken: string[],
  blankId = 0
): CtcTokenSpan[] {
  const spans: CtcTokenSpan[] = [];
  let prevId = -1;
  let current: { token: string; start: number; end: number; probSum: number; count: number } | null = null;

  for (let t = 0; t < frameLogProbs.length; t++) {
    const row = frameLogProbs[t];
    let bestId = 0;
    let bestLp = -Infinity;
    for (let v = 0; v < row.length; v++) {
      if (row[v] > bestLp) {
        bestLp = row[v];
        bestId = v;
      }
    }
    const prob = Math.exp(bestLp);

    if (bestId === blankId) {
      if (current) {
        spans.push({
          token: current.token,
          startFrame: current.start,
          endFrame: current.end,
          avgPosterior: current.probSum / Math.max(1, current.count),
        });
        current = null;
      }
      prevId = blankId;
      continue;
    }

    const tok = idToToken[bestId] ?? '';
    if (!tok || tok === '<s>' || tok === '</s>' || tok === '<unk>' || tok === '<pad>') {
      prevId = bestId;
      continue;
    }

    if (bestId === prevId && current) {
      current.end = t;
      current.probSum += prob;
      current.count += 1;
    } else {
      if (current) {
        spans.push({
          token: current.token,
          startFrame: current.start,
          endFrame: current.end,
          avgPosterior: current.probSum / Math.max(1, current.count),
        });
      }
      current = { token: normalizeIpaToken(tok), start: t, end: t, probSum: prob, count: 1 };
    }
    prevId = bestId;
  }

  if (current) {
    spans.push({
      token: current.token,
      startFrame: current.start,
      endFrame: current.end,
      avgPosterior: current.probSum / Math.max(1, current.count),
    });
  }

  return spans;
}

/**
 * Aligns target phoneme sequence to decoded observed phoneme sequence using Needleman-Wunsch
 * with linguistic equivalence tolerance & GOP posterior weighting.
 */
const FUSED_ESPEAK_SPLITS: Record<string, string[]> = {
  'ɔːɹ': ['ɔː', 'ɹ'],
  'ɑːɹ': ['ɑː', 'ɹ'],
  'ɜːɹ': ['ɜː', 'ɹ'],
  'ɛɹ': ['ɛ', 'ɹ'],
  'ɪɹ': ['ɪ', 'ɹ'],
  'ʊɹ': ['ʊ', 'ɹ'],
  'aɪə': ['aɪ', 'ə'],
  'aʊə': ['aʊ', 'ə'],
};

function expandObservedSpans(rawSpans: CtcTokenSpan[]): CtcTokenSpan[] {
  const out: CtcTokenSpan[] = [];
  for (const s of rawSpans) {
    const norm = normalizeIpaToken(s.token);
    const split = FUSED_ESPEAK_SPLITS[norm];
    if (split) {
      for (const part of split) {
        out.push({ ...s, token: part });
      }
    } else {
      out.push({ ...s, token: norm });
    }
  }
  return out;
}

export function alignTargetToObserved(
  targetWords: { word: string; phonemes: string[] }[],
  rawObservedSpans: CtcTokenSpan[],
  language: LanguageCode,
  frameDurationSec: number,
  audioQuality: AudioQualityReport,
  frameLogProbs?: Float32Array[],
  tokenToId?: Record<string, number>,
  confidenceThreshold = 0.34
): {
  words: WordPhonemeAssessment[];
  phonemes: PhonemeAssessment[];
  omissions: string[];
  insertions: string[];
  weakPhonemes: string[];
  sentenceScore: number | null;
  confidence: number;
  status: 'scored' | 'uncertain';
  fluency: FluencyMetrics;
} {
  const observedSpans = expandObservedSpans(rawObservedSpans);
  const flatTarget: { wordIdx: number; phoneme: string }[] = [];
  targetWords.forEach((w, wIdx) => {
    w.phonemes.forEach((p) => {
      flatTarget.push({ wordIdx: wIdx, phoneme: normalizeIpaToken(p) });
    });
  });

  const m = flatTarget.length;
  const n = observedSpans.length;

  const MATCH = 3.0;
  const MISMATCH = -1.2;
  const GAP = -1.6;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  const trace: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = 1; i <= m; i++) { dp[i][0] = i * GAP; trace[i][0] = 1; }
  for (let j = 1; j <= n; j++) { dp[0][j] = j * GAP; trace[0][j] = 2; }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const eq = arePhonemesEquivalent(flatTarget[i - 1].phoneme, observedSpans[j - 1].token);
      const diag = dp[i - 1][j - 1] + (eq ? MATCH : MISMATCH);
      const up = dp[i - 1][j] + GAP;
      const left = dp[i][j - 1] + GAP;
      if (diag >= up && diag >= left) { dp[i][j] = diag; trace[i][j] = 0; }
      else if (up >= left) { dp[i][j] = up; trace[i][j] = 1; }
      else { dp[i][j] = left; trace[i][j] = 2; }
    }
  }

  const alignedPhonemes: PhonemeAssessment[] = [];
  const wordBuckets: PhonemeAssessment[][] = targetWords.map(() => []);
  const insertions: string[] = [];
  const omissions: string[] = [];

  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && trace[i][j] === 0) {
      const targetEntry = flatTarget[i - 1];
      const obs = observedSpans[j - 1];
      const startSec = Number((obs.startFrame * frameDurationSec).toFixed(3));
      const endSec = Number(((obs.endFrame + 1) * frameDurationSec).toFixed(3));

      // Compute GOP-like posterior score: target log-prob minus best competing log-prob
      let gop = obs.avgPosterior;
      if (frameLogProbs && tokenToId) {
        const targetId = tokenToId[targetEntry.phoneme];
        if (targetId !== undefined) {
          let sumLogTarget = 0;
          let sumLogBest = 0;
          let count = 0;
          for (let f = obs.startFrame; f <= obs.endFrame && f < frameLogProbs.length; f++) {
            const row = frameLogProbs[f];
            let bestLp = -Infinity;
            for (let v = 0; v < row.length; v++) {
              if (row[v] > bestLp) bestLp = row[v];
            }
            sumLogTarget += row[targetId] ?? -10;
            sumLogBest += bestLp;
            count += 1;
          }
          if (count > 0) {
            const gopDiff = (sumLogTarget - sumLogBest) / count; // <= 0
            // Map [-4.5, 0] smoothly to [0, 1]
            gop = Math.max(0, Math.min(1, Math.exp(gopDiff * 0.55)));
          }
        }
      }

      const isMatch = arePhonemesEquivalent(targetEntry.phoneme, obs.token);
      const lowConf = obs.avgPosterior < confidenceThreshold || !audioQuality.usableForScoring;

      const status: PhonemeAssessment['status'] = lowConf
        ? 'uncertain'
        : isMatch
          ? 'correct'
          : 'substitution';

      const assessment: PhonemeAssessment = {
        target: targetEntry.phoneme,
        observed: obs.token,
        status,
        gopScore: status === 'uncertain' ? null : Number(gop.toFixed(3)),
        confidence: Number(obs.avgPosterior.toFixed(3)),
        startSec,
        endSec,
        ...(status === 'substitution'
          ? { hint: getPhonemeCoachHint(targetEntry.phoneme, language) }
          : {}),
      };
      alignedPhonemes.push(assessment);
      wordBuckets[targetEntry.wordIdx].push(assessment);
      i--;
      j--;
    } else if (i > 0 && (j === 0 || trace[i][j] === 1)) {
      const targetEntry = flatTarget[i - 1];
      // Natural Indonesian fast speech routinely elides unstressed pepet /ə/ (e.g. "selamat" -> "slamat",
      // "menulis" -> "mnulis"). wav2vec2-espeak also drops /ə/ even on clean reference speech.
      // Exclude optional Indonesian schwa elision from harsh omission penalties (still strict on full vowels/contrasts).
      const isSoftSchwaElision =
        audioQuality.usableForScoring &&
        language === 'id' &&
        targetEntry.phoneme === 'ə' &&
        observedSpans.length >= Math.max(2, Math.floor(flatTarget.length * 0.55));
      const status: PhonemeAssessment['status'] = !audioQuality.usableForScoring || isSoftSchwaElision
        ? 'uncertain'
        : 'omission';
      const assessment: PhonemeAssessment = {
        target: targetEntry.phoneme,
        observed: null,
        status,
        gopScore: status === 'uncertain' ? null : 0,
        confidence: isSoftSchwaElision ? 0.55 : audioQuality.usableForScoring ? 0.65 : 0.25,
        startSec: 0,
        endSec: 0,
        hint: getPhonemeCoachHint(targetEntry.phoneme, language),
      };
      if (status === 'omission') omissions.push(targetEntry.phoneme);
      alignedPhonemes.push(assessment);
      wordBuckets[targetEntry.wordIdx].push(assessment);
      i--;
    } else {
      insertions.push(observedSpans[j - 1].token);
      j--;
    }
  }

  alignedPhonemes.reverse();
  omissions.reverse();
  insertions.reverse();
  wordBuckets.forEach((b) => b.reverse());

  const words: WordPhonemeAssessment[] = targetWords.map((tw, idx) => {
    const list = wordBuckets[idx];
    const scored = list.filter((p) => p.status !== 'uncertain');
    const omittedCount = list.filter((p) => p.status === 'omission').length;
    if (scored.length === 0) {
      return { word: tw.word, targetPhonemes: tw.phonemes, phonemes: list, score: null, status: 'uncertain' };
    }
    const correctCount = scored.filter((p) => p.status === 'correct').length;
    const avgGop = scored.reduce((s, p) => s + (p.gopScore ?? 0), 0) / scored.length;
    const score = Number(((correctCount / scored.length) * 0.65 + avgGop * 0.35).toFixed(3));
    const status =
      omittedCount === list.length
        ? 'omitted'
        : score >= 0.78
          ? 'correct'
          : 'needs_practice';
    return { word: tw.word, targetPhonemes: tw.phonemes, phonemes: list, score, status };
  });

  // Fluency calculations from real frame timestamps
  let pauseCount = 0;
  let longestPauseSec = 0;
  for (let k = 1; k < observedSpans.length; k++) {
    const gap = Math.max(0, (observedSpans[k].startFrame - observedSpans[k - 1].endFrame) * frameDurationSec);
    if (gap >= 0.25) pauseCount += 1;
    if (gap > longestPauseSec) longestPauseSec = gap;
  }
  const firstStart = n > 0 ? observedSpans[0].startFrame * frameDurationSec : 0;
  const lastEnd = n > 0 ? (observedSpans[n - 1].endFrame + 1) * frameDurationSec : 0;
  const voicedDurationSec = Math.max(0, Number((lastEnd - firstStart).toFixed(3)));
  const totalDurationSec = Math.max(audioQuality.durationSec, voicedDurationSec);
  const fluency: FluencyMetrics = {
    speechRatePhonemesPerSec: totalDurationSec > 0 ? Number((n / totalDurationSec).toFixed(2)) : 0,
    wordsPerMinute: totalDurationSec > 0 ? Number(((targetWords.length / totalDurationSec) * 60).toFixed(1)) : 0,
    pauseCount,
    longestPauseSec: Number(longestPauseSec.toFixed(2)),
    totalDurationSec: Number(totalDurationSec.toFixed(2)),
    voicedDurationSec,
  };

  // Abstention check: if > 50% of phonemes are uncertain or mean confidence is too low
  const avgConf =
    alignedPhonemes.length > 0
      ? alignedPhonemes.reduce((s, p) => s + p.confidence, 0) / alignedPhonemes.length
      : 0;
  const uncertainRatio =
    alignedPhonemes.length > 0
      ? alignedPhonemes.filter((p) => p.status === 'uncertain').length / alignedPhonemes.length
      : 1;

  const isUncertain = !audioQuality.usableForScoring || uncertainRatio > 0.6 || avgConf < confidenceThreshold;

  const weakPhonemes = Array.from(
    new Set(
      alignedPhonemes
        .filter((p) => p.status === 'substitution' || p.status === 'omission')
        .map((p) => p.target)
    )
  );

  if (isUncertain) {
    return {
      words,
      phonemes: alignedPhonemes,
      omissions,
      insertions,
      weakPhonemes: [],
      sentenceScore: null,
      confidence: Number(avgConf.toFixed(3)),
      status: 'uncertain',
      fluency,
    };
  }

  const scoredPhonemes = alignedPhonemes.filter((p) => p.status !== 'uncertain');
  const correctRatio =
    scoredPhonemes.length > 0
      ? scoredPhonemes.filter((p) => p.status === 'correct').length / scoredPhonemes.length
      : 0;
  const gopMean =
    scoredPhonemes.length > 0
      ? scoredPhonemes.reduce((s, p) => s + (p.gopScore ?? 0), 0) / scoredPhonemes.length
      : 0;
  const sentenceScore = Number((correctRatio * 0.65 + gopMean * 0.35).toFixed(3));

  return {
    words,
    phonemes: alignedPhonemes,
    omissions,
    insertions,
    weakPhonemes,
    sentenceScore,
    confidence: Number(avgConf.toFixed(3)),
    status: 'scored',
    fluency,
  };
}
