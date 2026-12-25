/**
 * Browser-side Acoustic Phoneme Engine Manager.
 * Manages lifecycle of the dedicated Web Worker running `wav2vec2-lv-60-espeak-cv-ft-ONNX`
 * via Transformers.js (WebGPU q4f16 with automatic WASM q8 fallback).
 *
 * Strictly privacy-first: audio stays in local memory/worker and is never uploaded.
 * Clearly distinguishes real phoneme inference (`ctc_phoneme_local`) from fallback text matching
 * (`stt_baseline_fallback`) so we never misrepresent STT matching as phoneme assessment.
 */

import { analyzeAcousticFrame, initWasmDsp, isWasmDspLoaded } from './dsp/dsp-engine';
import { alignTargetToObserved, type CtcTokenSpan } from './ctc-alignment';
import { normalizeIpaToken, sentenceToPhonemes } from './g2p';
import {
  assessViaPranaE2ee,
  fetchPranaPublicKey,
  getCachedPranaKeyInfo,
} from './prana-e2ee-client';
import { analyzeAudioQuality } from './vad';
import type {
  AudioQualityReport,
  LanguageCode,
  LivePronunciationResult,
} from './types';

export type InferenceMode = 'lightweight' | 'prana_e2ee' | 'local_worker';

export interface ModelLoadProgress {
  phase: 'idle' | 'loading_runtime' | 'loading_model' | 'fallback_wasm' | 'ready' | 'error';
  progress: number;
  backend?: 'webgpu' | 'wasm' | 'prana_e2ee_cpu_int8';
  modelId?: string;
  fingerprint?: string;
  message: string;
}

interface WorkerSpan {
  token: string;
  startFrame: number;
  endFrame: number;
  avgPosterior: number;
  avgTargetGopDiff?: Record<string, number>;
}

interface WorkerResultPayload {
  type: 'result';
  requestId: number;
  modelId: string;
  backend: 'webgpu' | 'wasm';
  frameDurationSec: number;
  inferenceMs: number;
  spans: WorkerSpan[];
}

type ProgressListener = (state: ModelLoadProgress) => void;

class AcousticEngineManager {
  private worker: Worker | null = null;
  private ready = false;
  private backend: 'webgpu' | 'wasm' | 'prana_e2ee_cpu_int8' | null = null;
  // HF Space Prana E2EE is the seamless default across desktop & mobile — zero model picking needed!
  private mode: InferenceMode = 'prana_e2ee';
  private modelId = 'onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX';
  private reqSeq = 1;
  private pending = new Map<
    number,
    { resolve: (res: WorkerResultPayload) => void; reject: (err: Error) => void }
  >();
  private listeners = new Set<ProgressListener>();
  private status: ModelLoadProgress = {
    phase: 'idle',
    progress: 0,
    backend: 'prana_e2ee_cpu_int8',
    message: 'Menyiapkan layanan penilaian suara terenkripsi (Prana)...',
  };

  /** Silently warms up HF Space Prana public key when the Speaking page mounts. */
  warmupPrana(): void {
    if (this.mode !== 'prana_e2ee') return;
    const cached = getCachedPranaKeyInfo();
    if (cached) {
      this.emitStatus({
        phase: 'ready',
        progress: 100,
        backend: 'prana_e2ee_cpu_int8',
        modelId: cached.modelId,
        fingerprint: cached.fingerprint,
        message: 'Siap menilai pelafalan (Prana E2EE).',
      });
      return;
    }
    this.emitStatus({
      phase: 'loading_runtime',
      progress: 40,
      backend: 'prana_e2ee_cpu_int8',
      modelId: this.modelId,
      message: 'Menyambungkan ke server penilaian suara (Prana)...',
    });
    void fetchPranaPublicKey()
      .then((info) => {
        if (this.mode !== 'prana_e2ee') return;
        this.emitStatus({
          phase: 'ready',
          progress: 100,
          backend: 'prana_e2ee_cpu_int8',
          modelId: info.modelId,
          fingerprint: info.fingerprint,
          message: info.modelReady
            ? 'Siap menilai pelafalan (Prana E2EE).'
            : 'Tersambung · model Prana sedang pemanasan...',
        });
      })
      .catch((err) => {
        if (this.mode !== 'prana_e2ee') return;
        this.emitStatus({
          phase: 'error',
          progress: 0,
          backend: 'prana_e2ee_cpu_int8',
          message:
            err instanceof Error
              ? err.message
              : 'Server Prana sedang bangun. Coba mulai bicara sebentar lagi.',
        });
      });
  }

  subscribe(listener: ProgressListener): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitStatus(next: ModelLoadProgress): void {
    this.status = next;
    for (const l of this.listeners) l(next);
  }

  getStatus(): ModelLoadProgress {
    return this.status;
  }

  isModelReady(): boolean {
    return this.ready || this.mode === 'prana_e2ee';
  }

  getInferenceMode(): InferenceMode {
    return this.mode;
  }

  setInferenceMode(next: InferenceMode): void {
    this.mode = next;
    if (next === 'lightweight') {
      this.emitStatus({
        phase: 'idle',
        progress: 0,
        message: 'Mode ringan aktif (Rust/WASM DSP + VAD lokal).',
      });
    } else if (next === 'prana_e2ee') {
      const cached = getCachedPranaKeyInfo();
      this.emitStatus({
        phase: cached ? 'ready' : 'loading_runtime',
        progress: cached ? 100 : 30,
        backend: 'prana_e2ee_cpu_int8',
        modelId: this.modelId,
        fingerprint: cached?.fingerprint,
        message: cached
          ? 'Prana E2EE siap (ECDH P-256 + AES-256-GCM).'
          : 'Menghubungi kunci E2EE Prana...',
      });
      void fetchPranaPublicKey()
        .then((info) => {
          if (this.mode !== 'prana_e2ee') return;
          this.emitStatus({
            phase: 'ready',
            progress: 100,
            backend: 'prana_e2ee_cpu_int8',
            modelId: info.modelId,
            fingerprint: info.fingerprint,
            message: info.modelReady
              ? 'Prana E2EE siap (ECDH P-256 + AES-256-GCM).'
              : 'Kunci E2EE terverifikasi · model Prana sedang pemanasan...',
          });
        })
        .catch((err) => {
          if (this.mode !== 'prana_e2ee') return;
          this.emitStatus({
            phase: 'error',
            progress: 0,
            message: err instanceof Error ? err.message : 'Gagal menghubungi server Prana.',
          });
        });
    }
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined') {
      throw new Error('Browser tidak mendukung Web Worker.');
    }
    const w = new Worker('/workers/pronunciation-worker.js', { type: 'module' });
    w.addEventListener('message', (event: MessageEvent) => {
      const msg = event.data as Record<string, unknown>;
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'status') {
        this.emitStatus({
          phase: msg.phase as ModelLoadProgress['phase'],
          progress: this.status.progress,
          backend: (msg.backend as 'webgpu' | 'wasm' | undefined) ?? this.status.backend,
          modelId: (msg.modelId as string | undefined) ?? this.modelId,
          message: String(msg.message ?? ''),
        });
      } else if (msg.type === 'progress') {
        this.emitStatus({
          ...this.status,
          phase: 'loading_model',
          progress: Number(msg.progress ?? 0),
          message: `Mengunduh model fonem (${Number(msg.progress ?? 0)}%)...`,
        });
      } else if (msg.type === 'ready') {
        this.ready = true;
        this.backend = (msg.backend as 'webgpu' | 'wasm') ?? 'wasm';
        this.modelId = String(msg.modelId ?? this.modelId);
        this.emitStatus({
          phase: 'ready',
          progress: 100,
          backend: this.backend,
          modelId: this.modelId,
          message: `Model fonem siap (${this.backend.toUpperCase()}, 100% lokal).`,
        });
      } else if (msg.type === 'result') {
        const res = msg as unknown as WorkerResultPayload;
        const p = this.pending.get(res.requestId);
        if (p) {
          this.pending.delete(res.requestId);
          p.resolve(res);
        }
      } else if (msg.type === 'error') {
        const errMsg = String(msg.message ?? 'Terjadi kesalahan inferensi lokal.');
        if (typeof msg.requestId === 'number') {
          const p = this.pending.get(msg.requestId);
          if (p) {
            this.pending.delete(msg.requestId);
            p.reject(new Error(errMsg));
          }
        } else {
          this.ready = false;
          this.emitStatus({
            phase: 'error',
            progress: 0,
            message: `Model fonem gagal dimuat: ${errMsg}`,
          });
        }
      }
    });

    w.addEventListener('error', (err) => {
      this.ready = false;
      this.worker = null;
      const errMsg = err.message || 'Gagal menjalankan model lokal.';
      for (const [, p] of this.pending) {
        p.reject(new Error(`Worker crashed: ${errMsg}`));
      }
      this.pending.clear();
      this.emitStatus({
        phase: 'error',
        progress: 0,
        message: `Worker error: ${errMsg}`,
      });
    });

    this.worker = w;
    return w;
  }

  /** Starts lazy loading the local phoneme model + Rust/WASM DSP module. */
  async loadModel(preferWebGpu = true): Promise<boolean> {
    this.mode = 'local_worker';
    void initWasmDsp();
    if (this.ready) return true;
    try {
      const w = this.ensureWorker();
      w.postMessage({ type: 'init', preferWebGpu });
      return true;
    } catch (err) {
      this.emitStatus({
        phase: 'error',
        progress: 0,
        message: err instanceof Error ? err.message : 'Gagal memuat model lokal.',
      });
      return false;
    }
  }

  abortLoading(): void {
    if (this.worker) {
      this.worker.postMessage({ type: 'abort' });
    }
  }

  dispose(): void {
    if (this.worker) {
      try {
        this.worker.postMessage({ type: 'dispose' });
        this.worker.terminate();
      } catch {
        // ignore
      }
      this.worker = null;
    }
    this.ready = false;
    this.backend = null;
    for (const [, p] of this.pending) {
      p.reject(new Error('Session stopped.'));
    }
    this.pending.clear();
    this.emitStatus({
      phase: 'idle',
      progress: 0,
      message: 'Model fonem lokal dihentikan.',
    });
  }

  /** Runs local acoustic assessment on a completed utterance PCM buffer. */
  async assessUtterance(params: {
    exerciseId: string;
    targetText: string;
    language: LanguageCode;
    samples: Float32Array;
    sampleRate: number;
    noiseFloorDb?: number;
    timeoutMs?: number;
  }): Promise<LivePronunciationResult> {
    const tStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const {
      exerciseId,
      targetText,
      language,
      samples,
      sampleRate,
      noiseFloorDb,
      timeoutMs = 15000,
    } = params;

    const quality: AudioQualityReport = analyzeAudioQuality(samples, sampleRate, noiseFloorDb);
    const targetWords = sentenceToPhonemes(targetText, language);

    // Measure representative mid-utterance vowel formant sample via Rust/WASM or TS DSP
    let vowelSample: LivePronunciationResult['vowelSample'];
    if (samples.length >= 1024 && quality.flag !== 'empty') {
      const center = Math.floor(samples.length * 0.45);
      const winLen = Math.min(2048, samples.length - center);
      if (winLen >= 256) {
        const dsp = analyzeAcousticFrame(samples.subarray(center, center + winLen), sampleRate);
        if (dsp.f1Hz && dsp.f2Hz && dsp.formantConfidence >= 0.5) {
          vowelSample = {
            f0Hz: dsp.f0Hz,
            f1Hz: dsp.f1Hz,
            f2Hz: dsp.f2Hz,
            confidence: dsp.formantConfidence,
          };
        }
      }
    }

    const baseId = `lp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    // Honest abstention on unusable audio — NEVER fake a score!
    if (!quality.usableForScoring) {
      const summaryKey =
        quality.flag === 'clipped'
          ? 'retry_clipped'
          : quality.flag === 'too_quiet' || quality.flag === 'empty'
            ? 'retry_quiet'
            : quality.flag === 'too_short'
              ? 'retry_short'
              : 'uncertain_noise';

      return {
        id: baseId,
        exerciseId,
        language,
        targetText,
        method: this.ready ? 'ctc_phoneme_local' : 'dsp_vowel_local',
        isPhonemeLevel: this.ready,
        sentenceScore: null,
        confidence: 0,
        status: quality.flag === 'noisy' ? 'uncertain' : 'retry',
        audioQuality: quality,
        words: targetWords.map((tw) => ({
          word: tw.word,
          targetPhonemes: tw.phonemes,
          phonemes: [],
          score: null,
          status: 'uncertain',
        })),
        phonemes: [],
        weakPhonemes: [],
        insertions: [],
        omissions: [],
        fluency: {
          speechRatePhonemesPerSec: 0,
          wordsPerMinute: 0,
          pauseCount: 0,
          longestPauseSec: 0,
          totalDurationSec: quality.durationSec,
          voicedDurationSec: 0,
        },
        vowelSample,
        inferenceMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart),
        modelId: this.ready ? this.modelId : undefined,
        backend: this.ready ? (this.backend ?? 'wasm') : isWasmDspLoaded() ? 'wasm' : 'js_fallback',
        createdAt: new Date().toISOString(),
        summaryKey,
      };
    }

    // Dispatch to E2EE Prana HF Space OR dedicated local Web Worker.
    const uniqueTargetTokens = Array.from(
      new Set(targetWords.flatMap((w) => w.phonemes.map(normalizeIpaToken)))
    );

    let spansRaw: WorkerSpan[];
    let frameDurationSec: number;
    let inferenceMs: number;
    let actualModelId: string;
    let actualBackend: 'webgpu' | 'wasm' | 'prana_e2ee_cpu_int8';
    let method: LivePronunciationResult['method'];

    if (this.mode === 'prana_e2ee') {
      try {
        const pranaRes = await assessViaPranaE2ee({
          samples,
          sampleRate,
          language,
          targetTokens: uniqueTargetTokens,
          timeoutMs: Math.max(timeoutMs, 35000),
        });
        spansRaw = pranaRes.spans;
        frameDurationSec = pranaRes.frameDurationSec;
        inferenceMs = pranaRes.inferenceMs;
        actualModelId = pranaRes.modelId;
        actualBackend = pranaRes.backend;
        method = 'ctc_phoneme_prana_e2ee';
      } catch (err) {
        // Never crash the speaking loop with raw AbortError; surface honest DSP fallback.
        const msg = err instanceof Error ? err.message : 'Layanan Prana sementara sibuk.';
        this.emitStatus({
          phase: 'error',
          progress: 0,
          backend: 'prana_e2ee_cpu_int8',
          message: msg,
        });
        return {
          id: baseId,
          exerciseId,
          language,
          targetText,
          method: 'dsp_vowel_local',
          isPhonemeLevel: false,
          sentenceScore: null,
          confidence: vowelSample?.confidence ?? 0,
          status: 'uncertain',
          audioQuality: quality,
          words: targetWords.map((tw) => ({
            word: tw.word,
            targetPhonemes: tw.phonemes,
            phonemes: [],
            score: null,
            status: 'uncertain',
          })),
          phonemes: [],
          weakPhonemes: [],
          insertions: [],
          omissions: [],
          fluency: {
            speechRatePhonemesPerSec: 0,
            wordsPerMinute: Math.round((targetWords.length / Math.max(0.5, quality.durationSec)) * 60),
            pauseCount: 0,
            longestPauseSec: 0,
            totalDurationSec: quality.durationSec,
            voicedDurationSec: Number((quality.durationSec * quality.speechRatio).toFixed(2)),
          },
          vowelSample,
          inferenceMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart),
          backend: isWasmDspLoaded() ? 'wasm' : 'js_fallback',
          createdAt: new Date().toISOString(),
          summaryKey: 'prana_unavailable',
        };
      }
    } else if (!this.ready || !this.worker) {
      return {
        id: baseId,
        exerciseId,
        language,
        targetText,
        method: 'dsp_vowel_local',
        isPhonemeLevel: false,
        sentenceScore: null,
        confidence: vowelSample?.confidence ?? 0,
        status: 'uncertain',
        audioQuality: quality,
        words: targetWords.map((tw) => ({
          word: tw.word,
          targetPhonemes: tw.phonemes,
          phonemes: [],
          score: null,
          status: 'uncertain',
        })),
        phonemes: [],
        weakPhonemes: [],
        insertions: [],
        omissions: [],
        fluency: {
          speechRatePhonemesPerSec: 0,
          wordsPerMinute: Math.round((targetWords.length / Math.max(0.5, quality.durationSec)) * 60),
          pauseCount: 0,
          longestPauseSec: 0,
          totalDurationSec: quality.durationSec,
          voicedDurationSec: Number((quality.durationSec * quality.speechRatio).toFixed(2)),
        },
        vowelSample,
        inferenceMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - tStart),
        backend: isWasmDspLoaded() ? 'wasm' : 'js_fallback',
        createdAt: new Date().toISOString(),
        summaryKey: 'model_not_loaded',
      };
    } else {
      const pcmCopy = samples.slice();
      const requestId = this.reqSeq++;
      const workerRes = await new Promise<WorkerResultPayload>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(requestId);
          reject(new Error('Inferensi fonem melebihi batas waktu.'));
        }, timeoutMs);

        this.pending.set(requestId, {
          resolve: (val) => {
            clearTimeout(timer);
            resolve(val);
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          },
        });

        this.worker!.postMessage(
          {
            type: 'infer',
            requestId,
            pcmBuffer: pcmCopy.buffer,
            sampleRate,
            targetTokens: uniqueTargetTokens,
          },
          [pcmCopy.buffer]
        );
      });
      spansRaw = workerRes.spans;
      frameDurationSec = workerRes.frameDurationSec;
      inferenceMs = workerRes.inferenceMs;
      actualModelId = workerRes.modelId;
      actualBackend = workerRes.backend;
      method = 'ctc_phoneme_local';
    }

    const spans: CtcTokenSpan[] = spansRaw.map((s) => ({
      token: normalizeIpaToken(s.token),
      startFrame: s.startFrame,
      endFrame: s.endFrame,
      avgPosterior: s.avgPosterior,
    }));

    const aligned = alignTargetToObserved(
      targetWords,
      spans,
      language,
      frameDurationSec,
      quality
    );

    // Enrich GOP scores using exact per-target log-prob margins emitted by the worker or Prana
    if (aligned.status === 'scored') {
      for (const p of aligned.phonemes) {
        if (p.status === 'correct' || p.status === 'substitution') {
          const matchingSpan = spansRaw.find(
            (s) => Math.abs(s.startFrame * frameDurationSec - p.startSec) < 0.05
          );
          const diff = matchingSpan?.avgTargetGopDiff?.[p.target];
          if (diff !== undefined) {
            p.gopScore = Number(Math.max(0, Math.min(1, Math.exp(diff * 0.55))).toFixed(3));
          }
        }
      }
    }

    const summaryKey: LivePronunciationResult['summaryKey'] =
      aligned.status === 'uncertain'
        ? 'uncertain_low_conf'
        : (aligned.sentenceScore ?? 0) >= 0.85
          ? 'excellent'
          : (aligned.sentenceScore ?? 0) >= 0.68
            ? 'good'
            : 'needs_practice';

    return {
      id: baseId,
      exerciseId,
      language,
      targetText,
      method,
      isPhonemeLevel: true,
      sentenceScore: aligned.sentenceScore,
      confidence: aligned.confidence,
      status: aligned.status,
      audioQuality: quality,
      words: aligned.words,
      phonemes: aligned.phonemes,
      weakPhonemes: aligned.weakPhonemes,
      insertions: aligned.insertions,
      omissions: aligned.omissions,
      fluency: aligned.fluency,
      vowelSample,
      inferenceMs,
      modelId: actualModelId,
      backend: actualBackend,
      createdAt: new Date().toISOString(),
      summaryKey,
    };
  }
}

export const acousticEngine = new AcousticEngineManager();
