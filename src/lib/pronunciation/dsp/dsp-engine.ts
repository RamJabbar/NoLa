/**
 * Real-time Acoustic DSP Engine (Rust/WASM primary, pure-TS TypedArray fallback).
 * Computes real RMS energy (dBFS), clipping ratio, YIN F0 pitch, Levinson-Durbin
 * LPC formant frequencies (F1, F2, F3), FFT magnitude spectrum, and Lobanov-style
 * speaker-relative vowel normalization.
 */

export interface DspFrameMetrics {
  rmsDb: number;
  clippingRatio: number;
  f0Hz: number | null;
  f0Confidence: number;
  f1Hz: number | null;
  f2Hz: number | null;
  f3Hz: number | null;
  formantConfidence: number;
  spectrum: Float32Array;
  engine: 'rust_wasm' | 'ts_fallback';
}

export interface VowelNormalizationStats {
  f1MeanHz: number;
  f1StdHz: number;
  f2MeanHz: number;
  f2StdHz: number;
  sampleCount: number;
}

interface WasmDspExports {
  memory: WebAssembly.Memory;
  nola_input_ptr: () => number;
  nola_output_ptr: () => number;
  nola_spectrum_ptr: () => number;
  nola_analyze_frame: (len: number, sampleRate: number) => number;
}

let wasmExports: WasmDspExports | null = null;
let wasmLoadAttempted = false;
let wasmLoadPromise: Promise<boolean> | null = null;

/** Lazily loads the compiled Rust/WASM DSP module from `/wasm/nola_dsp.wasm`. */
export async function initWasmDsp(wasmUrl = '/wasm/nola_dsp.wasm'): Promise<boolean> {
  if (wasmExports) return true;
  if (wasmLoadPromise) return wasmLoadPromise;
  if (typeof WebAssembly === 'undefined' || typeof fetch === 'undefined') {
    wasmLoadAttempted = true;
    return false;
  }

  wasmLoadPromise = (async () => {
    try {
      const res = await fetch(wasmUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = await res.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes, {});
      const exp = instance.exports as unknown as WasmDspExports;
      if (
        typeof exp.nola_input_ptr === 'function' &&
        typeof exp.nola_output_ptr === 'function' &&
        typeof exp.nola_analyze_frame === 'function' &&
        exp.memory
      ) {
        wasmExports = exp;
        wasmLoadAttempted = true;
        return true;
      }
      throw new Error('Invalid WASM DSP exports');
    } catch {
      wasmLoadAttempted = true;
      return false;
    }
  })();

  return wasmLoadPromise;
}

/** Node/Bun test helper: instantiate WASM directly from raw bytes. */
export async function initWasmDspFromBytes(bytes: BufferSource): Promise<boolean> {
  try {
    const { instance } = await WebAssembly.instantiate(bytes, {});
    const exp = instance.exports as unknown as WasmDspExports;
    wasmExports = exp;
    wasmLoadAttempted = true;
    return true;
  } catch {
    wasmLoadAttempted = true;
    return false;
  }
}

export function isWasmDspLoaded(): boolean {
  return wasmExports !== null;
}

export function getDspEngineKind(): 'rust_wasm' | 'ts_fallback' {
  if (wasmExports) return 'rust_wasm';
  return wasmLoadAttempted ? 'ts_fallback' : 'ts_fallback';
}

/** Pure TypeScript YIN F0 estimator (used when WASM is unavailable). */
export function computeYinF0Ts(samples: Float32Array, sampleRate: number): { f0Hz: number | null; confidence: number } {
  const n = samples.length;
  if (n < 256) return { f0Hz: null, confidence: 0 };

  const minTau = Math.floor(sampleRate / 420);
  const maxTau = Math.min(Math.floor(sampleRate / 65), Math.floor(n / 2) - 2, 510);
  if (maxTau <= minTau + 2) return { f0Hz: null, confidence: 0 };

  const windowLen = n - maxTau - 1;
  const diff = new Float32Array(maxTau + 1);
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < windowLen; i += 2) {
      const d = samples[i] - samples[i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  const cmnd = new Float32Array(maxTau + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    running += diff[tau];
    cmnd[tau] = running > 1e-12 ? (diff[tau] * tau) / running : 1;
  }

  const threshold = 0.16;
  let bestTau = 0;
  let bestVal = 1;
  for (let tau = minTau; tau < maxTau; tau++) {
    const v = cmnd[tau];
    if (v < threshold) {
      let k = tau;
      while (k + 1 < maxTau && cmnd[k + 1] < cmnd[k]) k++;
      bestTau = k;
      bestVal = cmnd[k];
      break;
    }
    if (v < bestVal) {
      bestVal = v;
      bestTau = tau;
    }
  }

  if (bestTau === 0 || bestVal > 0.45) return { f0Hz: null, confidence: 0 };

  let tauF = bestTau;
  if (bestTau > 1 && bestTau + 1 < maxTau) {
    const s0 = cmnd[bestTau - 1];
    const s1 = cmnd[bestTau];
    const s2 = cmnd[bestTau + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-6) tauF = bestTau + (s2 - s0) / denom;
  }
  const f0 = sampleRate / tauF;
  if (f0 < 65 || f0 > 450) return { f0Hz: null, confidence: 0 };
  return { f0Hz: Number(f0.toFixed(1)), confidence: Number(Math.max(0, Math.min(1, 1 - bestVal)).toFixed(3)) };
}

/** Pure TypeScript pre-emphasis + Hamming + Levinson-Durbin LPC formant tracker. */
export function computeLpcFormantsTs(
  samples: Float32Array,
  sampleRate: number
): { f1Hz: number | null; f2Hz: number | null; f3Hz: number | null; confidence: number } {
  const n = Math.min(samples.length, 4096);
  if (n < 256) return { f1Hz: null, f2Hz: null, f3Hz: null, confidence: 0 };

  const order = Math.max(10, Math.min(16, Math.floor(sampleRate / 1000) + 2));
  const work = new Float32Array(n);
  const nm1 = n - 1;
  for (let i = 0; i < n; i++) {
    const pre = i === 0 ? samples[0] : samples[i] - 0.5 * samples[i - 1];
    const w = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / nm1);
    work[i] = pre * w;
  }

  const r = new Float32Array(order + 1);
  for (let k = 0; k <= order; k++) {
    let sum = 0;
    for (let i = 0; i < n - k; i++) sum += work[i] * work[i + k];
    r[k] = sum;
  }
  if (r[0] < 1e-7) return { f1Hz: null, f2Hz: null, f3Hz: null, confidence: 0 };

  const a = new Float32Array(order + 1);
  const aPrev = new Float32Array(order + 1);
  a[0] = 1;
  let err = r[0];
  for (let i = 1; i <= order; i++) {
    let acc = r[i];
    for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
    const kCoef = -acc / err;
    if (Math.abs(kCoef) >= 0.999) return { f1Hz: null, f2Hz: null, f3Hz: null, confidence: 0 };
    aPrev.set(a);
    a[i] = kCoef;
    for (let j = 1; j < i; j++) a[j] = aPrev[j] + kCoef * aPrev[i - j];
    err *= 1 - kCoef * kCoef;
    if (err <= 1e-10) return { f1Hz: null, f2Hz: null, f3Hz: null, confidence: 0 };
  }

  const minHz = 150;
  const maxHz = Math.min(sampleRate * 0.45, 3800);
  const stepHz = 25;
  const numPts = Math.floor((maxHz - minHz) / stepHz);
  if (numPts < 12) return { f1Hz: null, f2Hz: null, f3Hz: null, confidence: 0 };

  const env = new Float32Array(numPts);
  for (let p = 0; p < numPts; p++) {
    const freq = minHz + p * stepHz;
    const omega = (2 * Math.PI * freq) / sampleRate;
    let re = 1;
    let im = 0;
    for (let k = 1; k <= order; k++) {
      const ang = omega * k;
      re += a[k] * Math.cos(ang);
      im -= a[k] * Math.sin(ang);
    }
    const denom = re * re + im * im;
    env[p] = denom > 1e-9 ? 1 / Math.sqrt(denom) : 100;
  }

  const peakList: Array<{ freq: number; amp: number }> = [];
  for (let p = 1; p < numPts - 1; p++) {
    if (env[p] > env[p - 1] && env[p] >= env[p + 1]) {
      const freq = minHz + p * stepHz;
      if (freq >= 200 && freq <= 3700) peakList.push({ freq, amp: env[p] });
    }
  }
  if (peakList.length < 2) return { f1Hz: null, f2Hz: null, f3Hz: null, confidence: 0 };

  let maxAmp = 0;
  for (const pk of peakList) {
    if (pk.amp > maxAmp) maxAmp = pk.amp;
  }
  const thresh = maxAmp * 0.08;
  const f3Thresh = maxAmp * 0.06;

  // Select LOWEST prominent peak in each formant band so pre-emphasis doesn't mistake F2 for F1 on /uː/ /o/!
  let f1 = 0;
  for (const pk of peakList) {
    if (pk.freq >= 200 && pk.freq <= 950 && pk.amp >= thresh) {
      f1 = pk.freq;
      break;
    }
  }
  if (f1 <= 0) {
    let f1Amp = -1;
    for (const pk of peakList) {
      if (pk.freq >= 200 && pk.freq <= 1050 && pk.amp > f1Amp) {
        f1 = pk.freq;
        f1Amp = pk.amp;
      }
    }
  }
  if (f1 <= 0) return { f1Hz: null, f2Hz: null, f3Hz: null, confidence: 0 };

  const f2Min = Math.max(f1 + 250, 620);
  let f2 = 0;
  for (const pk of peakList) {
    if (pk.freq >= f2Min && pk.freq <= 2850 && pk.amp >= thresh) {
      f2 = pk.freq;
      break;
    }
  }
  if (f2 <= 0) {
    let f2Amp = -1;
    for (const pk of peakList) {
      if (pk.freq >= f2Min && pk.freq <= 2900 && pk.amp > f2Amp) {
        f2 = pk.freq;
        f2Amp = pk.amp;
      }
    }
  }
  if (f2 <= 0) return { f1Hz: null, f2Hz: null, f3Hz: null, confidence: 0 };

  const f3Min = Math.max(f2 + 300, 1900);
  let f3 = 0;
  for (const pk of peakList) {
    if (pk.freq >= f3Min && pk.freq <= 3700 && pk.amp >= f3Thresh) {
      f3 = pk.freq;
      break;
    }
  }
  if (f3 <= 0) {
    let f3Amp = -1;
    for (const pk of peakList) {
      if (pk.freq >= f3Min && pk.freq <= 3700 && pk.amp > f3Amp) {
        f3 = pk.freq;
        f3Amp = pk.amp;
      }
    }
  }

  return {
    f1Hz: Math.round(f1),
    f2Hz: Math.round(f2),
    f3Hz: f3 > 0 ? Math.round(f3) : null,
    confidence: f3 > 0 ? 0.85 : 0.68,
  };
}

/** Pure TypeScript 512-bin spectrum fallback (simplified radix-2 FFT on 1024-pt zero-padded buffer). */
function computeSpectrumTs(samples: Float32Array): Float32Array {
  const n = 1024;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  const copyLen = Math.min(samples.length, n);
  const nm1 = Math.max(1, copyLen - 1);
  for (let i = 0; i < copyLen; i++) {
    re[i] = samples[i] * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / nm1));
  }
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) { j ^= bit; bit >>= 1; }
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const ang = step * k;
        const wr = Math.cos(ang);
        const wi = Math.sin(ang);
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + half] * wr - im[i + k + half] * wi;
        const vi = re[i + k + half] * wi + im[i + k + half] * wr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + half] = ur - vr;
        im[i + k + half] = ui - vi;
      }
    }
  }
  const out = new Float32Array(n / 2);
  const inv = 1 / n;
  for (let k = 0; k < out.length; k++) {
    out[k] = Math.hypot(re[k], im[k]) * inv;
  }
  return out;
}

/**
 * Analyzes a mono PCM frame using Rust/WASM when loaded, otherwise pure-TS fallback.
 */
export function analyzeAcousticFrame(
  samples: Float32Array,
  sampleRate = 16000
): DspFrameMetrics {
  const len = Math.min(samples.length, 4096);
  if (wasmExports && len >= 128) {
    const inPtr = wasmExports.nola_input_ptr();
    const inView = new Float32Array(wasmExports.memory.buffer, inPtr, len);
    inView.set(samples.subarray(0, len));
    const rc = wasmExports.nola_analyze_frame(len, sampleRate);
    if (rc === 0) {
      const outPtr = wasmExports.nola_output_ptr();
      const metrics = new Float32Array(wasmExports.memory.buffer, outPtr, 8);
      const specPtr = wasmExports.nola_spectrum_ptr();
      const spectrum = new Float32Array(wasmExports.memory.buffer, specPtr, 512).slice();
      return {
        rmsDb: Number(metrics[0].toFixed(1)),
        clippingRatio: Number(metrics[1].toFixed(4)),
        f0Hz: metrics[2] > 0 ? Number(metrics[2].toFixed(1)) : null,
        f0Confidence: Number(metrics[3].toFixed(3)),
        f1Hz: metrics[4] > 0 ? Math.round(metrics[4]) : null,
        f2Hz: metrics[5] > 0 ? Math.round(metrics[5]) : null,
        f3Hz: metrics[6] > 0 ? Math.round(metrics[6]) : null,
        formantConfidence: Number(metrics[7].toFixed(3)),
        spectrum,
        engine: 'rust_wasm',
      };
    }
  }

  return analyzeAcousticFrameTs(samples, sampleRate);
}

/** Exposed pure-TS implementation for reproducible JS-vs-WASM benchmarking. */
export function analyzeAcousticFrameTs(
  samples: Float32Array,
  sampleRate = 16000
): DspFrameMetrics {
  const len = Math.min(samples.length, 4096);
  if (!Number.isFinite(sampleRate) || sampleRate < 4000 || sampleRate > 192000) {
    return {
      rmsDb: -120,
      clippingRatio: 0,
      f0Hz: null,
      f0Confidence: 0,
      f1Hz: null,
      f2Hz: null,
      f3Hz: null,
      formantConfidence: 0,
      spectrum: new Float32Array(512),
      engine: 'ts_fallback',
    };
  }
  const slice = samples.subarray(0, len);
  let sumSq = 0;
  let clipped = 0;
  for (let i = 0; i < slice.length; i++) {
    const x = slice[i];
    if (!Number.isFinite(x)) {
      return {
        rmsDb: -120,
        clippingRatio: 0,
        f0Hz: null,
        f0Confidence: 0,
        f1Hz: null,
        f2Hz: null,
        f3Hz: null,
        formantConfidence: 0,
        spectrum: new Float32Array(512),
        engine: 'ts_fallback',
      };
    }
    const clean = Math.abs(x) < 1e-18 ? 0 : Math.max(-10, Math.min(10, x));
    sumSq += clean * clean;
    if (Math.abs(clean) >= 0.985) clipped++;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, slice.length));
  const rmsDb = 20 * Math.log10(Math.max(rms, 1e-6));
  const clippingRatio = clipped / Math.max(1, slice.length);

  let f0Hz: number | null = null;
  let f0Confidence = 0;
  let f1Hz: number | null = null;
  let f2Hz: number | null = null;
  let f3Hz: number | null = null;
  let formantConfidence = 0;

  if (rmsDb > -48) {
    const f0 = computeYinF0Ts(slice, sampleRate);
    f0Hz = f0.f0Hz;
    f0Confidence = f0.confidence;
    if (f0Confidence >= 0.35 || rmsDb > -38) {
      const fm = computeLpcFormantsTs(slice, sampleRate);
      f1Hz = fm.f1Hz;
      f2Hz = fm.f2Hz;
      f3Hz = fm.f3Hz;
      formantConfidence = fm.confidence;
    }
  }

  return {
    rmsDb: Number(rmsDb.toFixed(1)),
    clippingRatio: Number(clippingRatio.toFixed(4)),
    f0Hz,
    f0Confidence,
    f1Hz,
    f2Hz,
    f3Hz,
    formantConfidence,
    spectrum: computeSpectrumTs(slice),
    engine: 'ts_fallback',
  };
}

/**
 * Bark-scale frequency transform for perceptually uniform vowel space plotting
 * and speaker-independent normalization.
 */
export function hzToBark(hz: number): number {
  return 13 * Math.atan(0.00076 * hz) + 3.5 * Math.atan(Math.pow(hz / 7500, 2));
}

/**
 * Speaker-relative vowel normalization:
 * When the speaker has >= 5 voiced vowel samples, applies Lobanov-style z-score normalization
 * mapped back onto a reference neutral space; otherwise applies F0-scaled vocal tract estimate
 * so children, women, and men are NOT judged against a single rigid universal Hz coordinate.
 */
export function normalizeVowelPoint(
  f1Hz: number,
  f2Hz: number,
  f0Hz: number | null,
  stats?: VowelNormalizationStats | null
): { f1Norm: number; f2Norm: number; normalizedBy: 'lobanov' | 'f0_scale' | 'raw' } {
  if (stats && stats.sampleCount >= 5 && stats.f1StdHz > 20 && stats.f2StdHz > 40) {
    const z1 = Math.max(-2.5, Math.min(2.5, (f1Hz - stats.f1MeanHz) / stats.f1StdHz));
    const z2 = Math.max(-2.5, Math.min(2.5, (f2Hz - stats.f2MeanHz) / stats.f2StdHz));
    // Re-project to reference perceptual vowel space (mean F1=500, SD=155; mean F2=1550, SD=430)
    return {
      f1Norm: Math.round(500 + z1 * 155),
      f2Norm: Math.round(1550 + z2 * 430),
      normalizedBy: 'lobanov',
    };
  }

  if (f0Hz && f0Hz >= 75 && f0Hz <= 360) {
    // Approximate vocal-tract scaling relative to neutral 165 Hz F0 reference
    const scale = Math.max(0.78, Math.min(1.22, Math.pow(165 / f0Hz, 0.22)));
    return {
      f1Norm: Math.round(f1Hz * scale),
      f2Norm: Math.round(f2Hz * scale),
      normalizedBy: 'f0_scale',
    };
  }

  return { f1Norm: Math.round(f1Hz), f2Norm: Math.round(f2Hz), normalizedBy: 'raw' };
}

/** Canonical relative vowel target regions in normalized F1–F2 space (illustrative phonetic centroids). */
export interface VowelTargetRegion {
  ipa: string;
  label: string;
  f1Center: number;
  f2Center: number;
  f1Radius: number;
  f2Radius: number;
  tip: string;
}

export const NORMALIZED_VOWEL_REGIONS: VowelTargetRegion[] = [
  { ipa: 'iː', label: 'i / ee', f1Center: 295, f2Center: 2290, f1Radius: 80, f2Radius: 230, tip: 'Lidah tinggi-depan, bibir melebar.' },
  { ipa: 'ɪ', label: 'ɪ (ship)', f1Center: 410, f2Center: 1960, f1Radius: 85, f2Radius: 220, tip: 'Lidah agak rileks & sedikit lebih rendah dari /iː/.' },
  { ipa: 'yː', label: 'ü / yː', f1Center: 315, f2Center: 1780, f1Radius: 85, f2Radius: 210, tip: 'Lidah seperti /i/, tapi bibir dibulatkan seperti /u/.' },
  { ipa: 'ɛ', label: 'e / ɛ', f1Center: 585, f2Center: 1820, f1Radius: 95, f2Radius: 230, tip: 'Mulut terbuka sedang, lidah di depan.' },
  { ipa: 'øː', label: 'ö / øː', f1Center: 460, f2Center: 1520, f1Radius: 90, f2Radius: 200, tip: 'Lidah seperti /e/, bibir bulat maju.' },
  { ipa: 'æ', label: 'æ (bat)', f1Center: 720, f2Center: 1730, f1Radius: 100, f2Radius: 220, tip: 'Rahang turun lebih lebar, lidah tetap di depan.' },
  { ipa: 'a', label: 'a', f1Center: 775, f2Center: 1280, f1Radius: 110, f2Radius: 230, tip: 'Mulut terbuka lebar dan rileks.' },
  { ipa: 'ə', label: 'ə (pepet)', f1Center: 510, f2Center: 1480, f1Radius: 95, f2Radius: 210, tip: 'Lidah netral di tengah rongga mulut.' },
  { ipa: 'ɔ', label: 'o / ɔ', f1Center: 540, f2Center: 960, f1Radius: 100, f2Radius: 200, tip: 'Lidah di belakang, bibir bulat sedang.' },
  { ipa: 'ʊ', label: 'ʊ (full)', f1Center: 430, f2Center: 1080, f1Radius: 90, f2Radius: 200, tip: 'Bibir agak bulat, lebih pendek & rileks dari /uː/.' },
  { ipa: 'uː', label: 'u / oo', f1Center: 315, f2Center: 860, f1Radius: 85, f2Radius: 200, tip: 'Lidah tinggi-belakang, bibir bulat rapat maju.' },
];

/** Finds the nearest canonical vowel region in normalized F1–F2 space with confidence. */
export function classifyVowelRegion(
  f1Norm: number,
  f2Norm: number
): { region: VowelTargetRegion; distance: number; confidence: number } {
  let best = NORMALIZED_VOWEL_REGIONS[0];
  let bestDist = Infinity;
  let secondDist = Infinity;

  for (const r of NORMALIZED_VOWEL_REGIONS) {
    const df1 = (f1Norm - r.f1Center) / r.f1Radius;
    const df2 = (f2Norm - r.f2Center) / r.f2Radius;
    const d = Math.hypot(df1, df2);
    if (d < bestDist) {
      secondDist = bestDist;
      bestDist = d;
      best = r;
    } else if (d < secondDist) {
      secondDist = d;
    }
  }

  // Margin-based confidence so ambiguous points between two vowels get low confidence
  const closeness = Math.max(0, Math.min(1, 1 - bestDist / 2.6));
  const margin = Math.max(0, Math.min(1, (secondDist - bestDist) / 0.8));
  const confidence = Number((closeness * 0.65 + margin * 0.35).toFixed(3));
  return { region: best, distance: Number(bestDist.toFixed(2)), confidence };
}
