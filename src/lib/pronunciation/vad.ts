/**
 * Real-time PCM Voice Activity Detection (VAD) & Audio Quality Analyzer.
 * No fake timers: detects speech onset, active voicing, hangover silence end-of-speech,
 * adaptive noise floor, SNR, and clipping directly from 16kHz mono PCM samples.
 */

import type { AudioQualityFlag, AudioQualityReport } from './types';

export interface VadConfig {
  sampleRate: number;
  frameSize: number;          // e.g. 512 samples (32 ms at 16 kHz)
  minSpeechFrames: number;    // require sustained energy before triggering onset
  silenceHangoverMs: number;  // silence needed to finalize utterance
  minUtteranceMs: number;     // ignore tiny clicks/taps
  maxUtteranceMs: number;     // safety ceiling
  snrMarginDb: number;        // dB above noise floor to classify as speech
  absMinRmsDb: number;        // hard energy floor in dBFS
}

export const DEFAULT_VAD_CONFIG: VadConfig = {
  sampleRate: 16000,
  frameSize: 512,
  minSpeechFrames: 3,
  silenceHangoverMs: 850,
  minUtteranceMs: 320,
  maxUtteranceMs: 12000,
  snrMarginDb: 7.5,
  absMinRmsDb: -54,
};

export function computeRms(frame: Float32Array): number {
  if (frame.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) {
    const x = frame[i];
    sum += x * x;
  }
  return Math.sqrt(sum / frame.length);
}

export function rmsToDb(rms: number): number {
  return 20 * Math.log10(Math.max(rms, 1e-6));
}

export function computeClippingRatio(samples: Float32Array, threshold = 0.985): number {
  if (samples.length === 0) return 0;
  let clipped = 0;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= threshold) clipped += 1;
  }
  return clipped / samples.length;
}

/** Calibrates ambient noise floor from a short slice of PCM samples (median/p25 frame RMS dB). */
export function estimateNoiseFloorDb(
  samples: Float32Array,
  frameSize = 512
): number {
  if (samples.length < frameSize) {
    return Math.min(-35, rmsToDb(computeRms(samples)));
  }
  const frameDbs: number[] = [];
  for (let offset = 0; offset + frameSize <= samples.length; offset += frameSize) {
    frameDbs.push(rmsToDb(computeRms(samples.subarray(offset, offset + frameSize))));
  }
  frameDbs.sort((a, b) => a - b);
  const p25Index = Math.max(0, Math.floor(frameDbs.length * 0.25));
  return Math.max(-75, Math.min(-24, frameDbs[p25Index]));
}

export interface VadTickResult {
  isSpeechFrame: boolean;
  frameDb: number;
  snrDb: number;
  state: 'waiting_speech' | 'in_speech' | 'utterance_complete' | 'timeout_no_speech';
  utteranceSamples?: Float32Array;
}

/**
 * Stateful frame-by-frame VAD for continuous listening loop.
 * Reuses a pre-allocated ring/accumulation list and trims leading/trailing silence.
 */
export class ContinuousVad {
  private readonly cfg: VadConfig;
  private noiseFloorDb: number;
  private speechFrameStreak = 0;
  private silenceAccumMs = 0;
  private totalWaitMs = 0;
  private inSpeech = false;
  private speechStartFrame = 0;
  private lastSpeechFrame = 0;
  private frames: Float32Array[] = [];
  private readonly frameDurationMs: number;
  private readonly maxWaitNoSpeechMs = 15000;

  constructor(config: Partial<VadConfig> = {}, initialNoiseFloorDb = -52) {
    this.cfg = { ...DEFAULT_VAD_CONFIG, ...config };
    this.noiseFloorDb = initialNoiseFloorDb;
    this.frameDurationMs = (this.cfg.frameSize / this.cfg.sampleRate) * 1000;
  }

  setNoiseFloorDb(db: number): void {
    this.noiseFloorDb = Math.max(-75, Math.min(-25, db));
  }

  getNoiseFloorDb(): number {
    return this.noiseFloorDb;
  }

  reset(): void {
    this.speechFrameStreak = 0;
    this.silenceAccumMs = 0;
    this.totalWaitMs = 0;
    this.inSpeech = false;
    this.speechStartFrame = 0;
    this.lastSpeechFrame = 0;
    this.frames = [];
  }

  pushFrame(frame: Float32Array): VadTickResult {
    const copy = new Float32Array(frame);
    const frameDb = rmsToDb(computeRms(copy));
    const thresholdDb = Math.max(this.cfg.absMinRmsDb, this.noiseFloorDb + this.cfg.snrMarginDb);
    const snrDb = frameDb - this.noiseFloorDb;
    const isSpeechFrame = frameDb >= thresholdDb;

    // Slowly adapt noise floor only when clearly not speaking
    if (!this.inSpeech && !isSpeechFrame) {
      this.noiseFloorDb = this.noiseFloorDb * 0.96 + Math.min(frameDb, -25) * 0.04;
    }

    this.frames.push(copy);
    // Keep at most 10 lead-in frames while waiting so onset consonants aren't clipped
    if (!this.inSpeech && this.frames.length > 10) {
      this.frames.shift();
    }

    if (!this.inSpeech) {
      this.totalWaitMs += this.frameDurationMs;
      if (isSpeechFrame) {
        this.speechFrameStreak += 1;
        if (this.speechFrameStreak >= this.cfg.minSpeechFrames) {
          this.inSpeech = true;
          this.speechStartFrame = 0;
          this.lastSpeechFrame = this.frames.length - 1;
          this.silenceAccumMs = 0;
        }
      } else {
        this.speechFrameStreak = 0;
      }

      if (!this.inSpeech && this.totalWaitMs >= this.maxWaitNoSpeechMs) {
        this.reset();
        return { isSpeechFrame, frameDb, snrDb, state: 'timeout_no_speech' };
      }
      return {
        isSpeechFrame,
        frameDb,
        snrDb,
        state: this.inSpeech ? 'in_speech' : 'waiting_speech',
      };
    }

    // Active speech tracking
    if (isSpeechFrame) {
      this.lastSpeechFrame = this.frames.length - 1;
      this.silenceAccumMs = 0;
    } else {
      this.silenceAccumMs += this.frameDurationMs;
    }

    const totalSpeechMs = this.frames.length * this.frameDurationMs;
    const shouldEnd =
      (this.silenceAccumMs >= this.cfg.silenceHangoverMs &&
        totalSpeechMs >= this.cfg.minUtteranceMs) ||
      totalSpeechMs >= this.cfg.maxUtteranceMs;

    if (shouldEnd) {
      const padTail = Math.min(this.frames.length - 1, this.lastSpeechFrame + 4);
      const selected = this.frames.slice(this.speechStartFrame, padTail + 1);
      const totalLen = selected.reduce((sum, f) => sum + f.length, 0);
      const merged = new Float32Array(totalLen);
      let cursor = 0;
      for (const f of selected) {
        merged.set(f, cursor);
        cursor += f.length;
      }
      this.reset();
      return {
        isSpeechFrame,
        frameDb,
        snrDb,
        state: 'utterance_complete',
        utteranceSamples: merged,
      };
    }

    return { isSpeechFrame, frameDb, snrDb, state: 'in_speech' };
  }
}

/**
 * Evaluates full utterance audio quality directly from real PCM samples.
 * Used to abstain with honest `retry` / `uncertain` states instead of fake scores.
 */
export function analyzeAudioQuality(
  samples: Float32Array,
  sampleRate = 16000,
  knownNoiseFloorDb?: number
): AudioQualityReport {
  const durationSec = sampleRate > 0 ? samples.length / sampleRate : 0;
  if (samples.length === 0 || durationSec < 0.05) {
    return {
      flag: 'empty',
      rmsDb: -90,
      noiseFloorDb: knownNoiseFloorDb ?? -60,
      snrDb: 0,
      clippingRatio: 0,
      durationSec,
      speechRatio: 0,
      sampleRate,
      usableForScoring: false,
    };
  }

  const frameSize = Math.max(128, Math.round(sampleRate * 0.032));
  const frameDbs: number[] = [];
  for (let off = 0; off + frameSize <= samples.length; off += frameSize) {
    frameDbs.push(rmsToDb(computeRms(samples.subarray(off, off + frameSize))));
  }
  const overallDb = rmsToDb(computeRms(samples));
  const noiseFloorDb =
    knownNoiseFloorDb !== undefined
      ? knownNoiseFloorDb
      : estimateNoiseFloorDb(samples, frameSize);

  const sorted = [...frameDbs].sort((a, b) => a - b);
  const p85Db = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.85)] : overallDb;
  const snrDb = p85Db - noiseFloorDb;
  const clippingRatio = computeClippingRatio(samples);

  const activeThreshold = Math.max(-52, noiseFloorDb + 7.5);
  const activeFrames = frameDbs.filter((d) => d >= activeThreshold).length;
  const speechRatio = frameDbs.length > 0 ? activeFrames / frameDbs.length : 0;

  let flag: AudioQualityFlag = 'good';
  if (clippingRatio > 0.03) {
    flag = 'clipped';
  } else if (durationSec < 0.3) {
    flag = 'too_short';
  } else if (p85Db < -48 || speechRatio < 0.08) {
    flag = 'too_quiet';
  } else if (snrDb < 7.5 && noiseFloorDb > -38) {
    flag = 'noisy';
  }

  return {
    flag,
    rmsDb: Number(overallDb.toFixed(1)),
    noiseFloorDb: Number(noiseFloorDb.toFixed(1)),
    snrDb: Number(snrDb.toFixed(1)),
    clippingRatio: Number(clippingRatio.toFixed(4)),
    durationSec: Number(durationSec.toFixed(3)),
    speechRatio: Number(speechRatio.toFixed(3)),
    sampleRate,
    usableForScoring: flag === 'good',
  };
}
