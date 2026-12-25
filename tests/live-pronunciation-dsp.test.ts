import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, test } from 'vitest';
import {
  analyzeAcousticFrame,
  analyzeAcousticFrameTs,
  classifyVowelRegion,
  hzToBark,
  initWasmDspFromBytes,
  normalizeVowelPoint,
} from '@/lib/pronunciation/dsp/dsp-engine';
import {
  ContinuousVad,
  analyzeAudioQuality,
  computeClippingRatio,
  estimateNoiseFloorDb,
} from '@/lib/pronunciation/vad';

function makeSine(freqHz: number, durationSec: number, sampleRate = 16000, amp = 0.45): Float32Array {
  const len = Math.round(durationSec * sampleRate);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    out[i] = amp * Math.sin((2 * Math.PI * freqHz * i) / sampleRate);
  }
  return out;
}

function makeSyntheticVowel(f0: number, f1: number, f2: number, len = 2048, sr = 16000): Float32Array {
  // Simple harmonic sum weighted by Gaussian formant peaks for deterministic LPC check
  const out = new Float32Array(len);
  for (let n = 0; n < len; n++) {
    const t = n / sr;
    let val = 0;
    for (let h = 1; h <= 22; h++) {
      const fh = h * f0;
      if (fh > sr * 0.45) break;
      const g1 = Math.exp(-((fh - f1) ** 2) / (2 * 95 ** 2));
      const g2 = Math.exp(-((fh - f2) ** 2) / (2 * 130 ** 2));
      val += (0.04 + g1 + 0.7 * g2) * Math.sin(2 * Math.PI * fh * t);
    }
    out[n] = val * 0.14;
  }
  return out;
}

describe('Live Pronunciation — Rust/WASM DSP & TS Fallback', () => {
  test('Rust/WASM binary loads and matches pure-TS YIN F0 accurately', async () => {
    const wasmBytes = readFileSync(resolve(process.cwd(), 'public/wasm/nola_dsp.wasm'));
    const loaded = await initWasmDspFromBytes(wasmBytes);
    expect(loaded).toBe(true);

    const tone = makeSine(196, 0.15, 16000, 0.45);
    const wasmRes = analyzeAcousticFrame(tone, 16000);
    const tsRes = analyzeAcousticFrameTs(tone, 16000);

    expect(wasmRes.engine).toBe('rust_wasm');
    expect(tsRes.engine).toBe('ts_fallback');
    expect(wasmRes.f0Hz).not.toBeNull();
    expect(Math.abs((wasmRes.f0Hz ?? 0) - 196)).toBeLessThan(8);
    expect(Math.abs((tsRes.f0Hz ?? 0) - 196)).toBeLessThan(8);
    expect(wasmRes.spectrum.length).toBe(512);
    expect(Math.abs(wasmRes.rmsDb - tsRes.rmsDb)).toBeLessThan(0.5);
  });

  test('LPC estimates distinct formant regions for /i/-like vs /a/-like vowels', () => {
    const vowelI = makeSyntheticVowel(140, 300, 2250);
    const vowelA = makeSyntheticVowel(140, 750, 1250);
    const resI = analyzeAcousticFrame(vowelI, 16000);
    const resA = analyzeAcousticFrame(vowelA, 16000);

    expect(resI.f1Hz).not.toBeNull();
    expect(resA.f1Hz).not.toBeNull();
    // /a/ must have higher F1 than /i/, and /i/ must have higher F2 than /a/
    expect((resA.f1Hz ?? 0) - (resI.f1Hz ?? 0)).toBeGreaterThan(250);
    expect((resI.f2Hz ?? 0) - (resA.f2Hz ?? 0)).toBeGreaterThan(500);
  });

  test('speaker vowel normalization adjusts via Lobanov stats and F0 scaling', () => {
    const f0Norm = normalizeVowelPoint(330, 2400, 240, null);
    expect(f0Norm.normalizedBy).toBe('f0_scale');
    expect(f0Norm.f1Norm).toBeLessThan(330);

    const lob = normalizeVowelPoint(320, 2300, 180, {
      f1MeanHz: 520,
      f1StdHz: 140,
      f2MeanHz: 1600,
      f2StdHz: 410,
      sampleCount: 10,
    });
    expect(lob.normalizedBy).toBe('lobanov');

    const cls = classifyVowelRegion(295, 2290);
    expect(cls.region.ipa).toBe('iː');
    expect(cls.confidence).toBeGreaterThan(0.5);
    expect(hzToBark(1000)).toBeGreaterThan(7);
  });

  test('VAD detects speech onset, hangover end-of-speech, and ignores silence', () => {
    const vad = new ContinuousVad({ silenceHangoverMs: 320, minUtteranceMs: 256 }, -55);
    const silent = new Float32Array(512);
    const voiced = makeSine(180, 512 / 16000, 16000, 0.3);

    for (let i = 0; i < 6; i++) {
      expect(vad.pushFrame(silent).state).toBe('waiting_speech');
    }
    let sawSpeech = false;
    for (let i = 0; i < 12; i++) {
      const r = vad.pushFrame(voiced);
      if (r.state === 'in_speech') sawSpeech = true;
    }
    expect(sawSpeech).toBe(true);

    let completed: Float32Array | undefined;
    for (let i = 0; i < 20; i++) {
      const r = vad.pushFrame(silent);
      if (r.state === 'utterance_complete') {
        completed = r.utteranceSamples;
        break;
      }
    }
    expect(completed).toBeDefined();
    expect((completed?.length ?? 0)).toBeGreaterThan(512 * 8);
  });

  test('audio quality flags silence, clipping, too_short, and good audio honestly', () => {
    const silence = new Float32Array(16000);
    expect(analyzeAudioQuality(silence, 16000).flag).toBe('too_quiet');
    expect(analyzeAudioQuality(silence, 16000).usableForScoring).toBe(false);

    const clipped = makeSine(220, 0.8, 16000, 1.5);
    expect(computeClippingRatio(clipped)).toBeGreaterThan(0.1);
    expect(analyzeAudioQuality(clipped, 16000).flag).toBe('clipped');

    const tooShort = makeSine(220, 0.15, 16000, 0.35);
    expect(analyzeAudioQuality(tooShort, 16000).flag).toBe('too_short');

    const good = new Float32Array(16000);
    good.set(makeSine(220, 0.6, 16000, 0.35), 2000);
    expect(estimateNoiseFloorDb(good)).toBeLessThan(-45);
    const q = analyzeAudioQuality(good, 16000);
    expect(q.flag).toBe('good');
    expect(q.usableForScoring).toBe(true);
  });

  test('WASM and TS both reject NaN/Inf/invalid sampleRate without poisoning outputs', () => {
    const nanBuf = new Float32Array(512).fill(0.2);
    nanBuf[10] = Number.NaN;
    const wasmNan = analyzeAcousticFrame(nanBuf, 16000);
    const tsNan = analyzeAcousticFrameTs(nanBuf, 16000);
    // WASM returns -2 so wrapper falls back to TS sanitized empty output
    expect(Number.isFinite(wasmNan.rmsDb)).toBe(true);
    expect(wasmNan.f0Hz).toBeNull();
    expect(wasmNan.f1Hz).toBeNull();
    expect(Number.isFinite(tsNan.rmsDb)).toBe(true);
    expect(tsNan.f0Hz).toBeNull();

    const badSr = analyzeAcousticFrame(new Float32Array(512).fill(0.2), Number.NaN);
    expect(badSr.f0Hz).toBeNull();
    expect(badSr.f1Hz).toBeNull();
  });
});
