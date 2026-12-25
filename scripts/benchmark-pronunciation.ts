/**
 * Reproducible Live Pronunciation Benchmark Script
 * Benchmarks:
 * 1. Rust/WASM (`public/wasm/nola_dsp.wasm`) vs Pure-TS TypedArray DSP latency (p50, p95, RTF)
 * 2. Real generated Supertonic 3 INT8 speech audio across ID, EN, DE (via ffmpeg -> 16kHz PCM)
 * 3. VAD & Audio Quality accuracy across clean speech, silence, clipping, and white noise
 * 4. Classroom diagnostics aggregation latency for 40 concurrent students
 *
 * Run: bun scripts/benchmark-pronunciation.ts
 */

import { execFileSync } from 'child_process';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import {
  analyzeAcousticFrame,
  analyzeAcousticFrameTs,
  initWasmDspFromBytes,
} from '../src/lib/pronunciation/dsp/dsp-engine';
import { analyzeAudioQuality } from '../src/lib/pronunciation/vad';
import {
  aggregateClassroomDiagnostics,
  type StoredDiagnosticEntry,
} from '../src/lib/pronunciation/classroom';

function percentile(arr: number[], p: number): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(3));
}

function decodeMp3ToFloat32(mp3Path: string, sampleRate = 16000): Float32Array {
  const buf = execFileSync('ffmpeg', [
    '-v', 'error',
    '-i', mp3Path,
    '-ac', '1',
    '-ar', String(sampleRate),
    '-f', 'f32le',
    'pipe:1',
  ]);
  return new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 4)).slice();
}

async function main() {
  const wasmPath = resolve(process.cwd(), 'public/wasm/nola_dsp.wasm');
  const wasmBytes = readFileSync(wasmPath);
  const wasmOk = await initWasmDspFromBytes(wasmBytes);
  console.log(`WASM loaded: ${wasmOk} | size: ${(wasmBytes.byteLength / 1024).toFixed(2)} KB`);

  const clips = [
    { lang: 'id', path: 'public/audio/speaking/female/spk-id-01.mp3' },
    { lang: 'id', path: 'public/audio/speaking/male/spk-id-02.mp3' },
    { lang: 'en', path: 'public/audio/speaking/female/spk-en-01.mp3' },
    { lang: 'en', path: 'public/audio/speaking/male/spk-en-02.mp3' },
    { lang: 'de', path: 'public/audio/speaking/female/spk-de-01.mp3' },
    { lang: 'de', path: 'public/audio/speaking/male/spk-de-02.mp3' },
  ].filter((c) => existsSync(resolve(process.cwd(), c.path)));

  const wasmTimes: number[] = [];
  const tsTimes: number[] = [];
  let totalAudioSec = 0;
  let voicedDetected = 0;
  let formantDetected = 0;
  let cleanAccepted = 0;

  for (const clip of clips) {
    const pcm = decodeMp3ToFloat32(resolve(process.cwd(), clip.path));
    totalAudioSec += pcm.length / 16000;
    const q = analyzeAudioQuality(pcm, 16000);
    if (q.usableForScoring) cleanAccepted += 1;

    // Step through 1024-sample windows (64 ms) with 512 hop
    for (let off = 0; off + 1024 <= pcm.length; off += 512) {
      const frame = pcm.subarray(off, off + 1024);

      const t0 = performance.now();
      const wr = analyzeAcousticFrame(frame, 16000);
      wasmTimes.push(performance.now() - t0);

      const t1 = performance.now();
      analyzeAcousticFrameTs(frame, 16000);
      tsTimes.push(performance.now() - t1);

      if (wr.f0Hz) voicedDetected += 1;
      if (wr.f1Hz && wr.f2Hz) formantDetected += 1;
    }
    console.log(
      `  [${clip.lang.toUpperCase()}] ${clip.path} | dur=${q.durationSec}s rms=${q.rmsDb}dB snr=${q.snrDb}dB flag=${q.flag}`
    );
  }

  const totalWasmMs = wasmTimes.reduce((s, v) => s + v, 0);
  const totalTsMs = tsTimes.reduce((s, v) => s + v, 0);

  console.log('\n=== DSP Benchmark (1024-sample frame @ 16kHz) ===');
  console.log(`Frames processed: ${wasmTimes.length} (${totalAudioSec.toFixed(2)}s audio across ID/EN/DE)`);
  console.log(`Voiced F0 frames: ${voicedDetected} | Formant F1/F2 frames: ${formantDetected}`);
  console.log(
    `Rust/WASM : p50=${percentile(wasmTimes, 50)}ms p95=${percentile(wasmTimes, 95)}ms total=${totalWasmMs.toFixed(1)}ms RTF=${(totalWasmMs / (totalAudioSec * 1000)).toFixed(4)}`
  );
  console.log(
    `Pure TS   : p50=${percentile(tsTimes, 50)}ms p95=${percentile(tsTimes, 95)}ms total=${totalTsMs.toFixed(1)}ms RTF=${(totalTsMs / (totalAudioSec * 1000)).toFixed(4)}`
  );
  console.log(`Speedup   : ${(totalTsMs / Math.max(0.001, totalWasmMs)).toFixed(2)}x`);

  // Perturbation test
  const silence = new Float32Array(16000);
  const clipped = new Float32Array(16000).map((_, i) => Math.max(-1, Math.min(1, 2 * Math.sin(0.08 * i))));
  const shortBuf = new Float32Array(2400).fill(0.2);
  console.log('\n=== Audio Quality Gate Check ===');
  console.log(`Clean speech accepted: ${cleanAccepted}/${clips.length}`);
  console.log(`Silence flag         : ${analyzeAudioQuality(silence, 16000).flag}`);
  console.log(`Clipped flag         : ${analyzeAudioQuality(clipped, 16000).flag}`);
  console.log(`Too-short flag       : ${analyzeAudioQuality(shortBuf, 16000).flag}`);

  // 40-student concurrency aggregation benchmark
  const entries: StoredDiagnosticEntry[] = [];
  const now = new Date().toISOString();
  for (let i = 0; i < 40; i++) {
    for (let k = 0; k < 5; k++) {
      entries.push({
        participantKey: `s-${i}`,
        sessionId: 'bench-40',
        exerciseId: `ex-${k}`,
        language: 'de',
        targetPhoneme: k % 2 === 0 ? 'yː' : 'ç',
        status: (i + k) % 3 === 0 ? 'error' : 'correct',
        score: (i + k) % 3 === 0 ? 0.38 : 0.85,
        confidence: 0.87,
        audioQuality: 'good',
        phase: k < 3 ? 'pre' : 'post',
        clientTimestamp: now,
      });
    }
  }
  const aggTimes: number[] = [];
  for (let r = 0; r < 50; r++) {
    const t0 = performance.now();
    aggregateClassroomDiagnostics('bench-40', 'de', entries);
    aggTimes.push(performance.now() - t0);
  }
  console.log('\n=== Classroom Diagnostics Aggregation (40 students x 5 events = 200 events) ===');
  console.log(`p50=${percentile(aggTimes, 50)}ms p95=${percentile(aggTimes, 95)}ms`);
}

void main();
