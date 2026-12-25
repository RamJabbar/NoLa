# NoLa Live Pronunciation — Architecture

## 1. Design Principles
- **Privacy-first by construction:** All audio capture, Voice Activity Detection (VAD), DSP feature extraction, formant estimation, lip tracking, and CTC phoneme inference execute **locally in the browser**. Raw audio, raw video frames, and raw facial landmarks are never uploaded or stored.
- **Honest abstention:** If audio quality is poor (`too_quiet`, `clipped`, `noisy`, `too_short`, `empty`) or model confidence is below threshold, the engine explicitly returns `uncertain` or `retry` with `sentenceScore: null` rather than fabricating a score.
- **Clear separation of responsibilities:**
  - **Acoustic Engine (`src/lib/pronunciation/acoustic-engine.ts` + `public/workers/pronunciation-worker.js`)** — generates phoneme posteriors and GOP scores from audio.
  - **DSP Engine (`crates/nola-dsp/` + `src/lib/pronunciation/dsp/dsp-engine.ts`)** — Rust/WASM (`5.8 KB`) with pure-TS fallback extracting RMS dBFS, clipping ratio, YIN F0, Levinson-Durbin LPC formants (F1/F2/F3), and FFT spectrum.
  - **Adaptive Engine (`src/lib/pronunciation/adaptive-engine.ts`)** — transparent EMA knowledge tracing, spaced review scheduling, speaker-relative Lobanov/F0 vowel normalization, and auto difficulty selection.
  - **LLM / Google ADK (`src/lib/ai/board/remediation.ts`)** — used strictly for teacher-approved remediation cards and explanations, never to invent pronunciation scores.
- **Zero COOP/COEP breakage:** Uses single-threaded WASM (`numThreads = 1`) and WebGPU when available, avoiding `SharedArrayBuffer` headers that could break external Firebase/HF/Font origins.

## 2. Core Pipeline
```text
Microphone (16kHz AudioWorklet)
  -> ContinuousVad (adaptive noise floor, SNR, hangover silence)
  -> Rust/WASM DSP (5.8 KB: F0 YIN, LPC F1/F2/F3, FFT, RMS, clipping)
  -> Dedicated Web Worker (wav2vec2-lv-60-espeak-cv-ft-ONNX, WebGPU q4f16 / WASM q8)
  -> CTC Decode + Linguistic Equivalence Alignment + GOP Scoring
  -> Adaptive Learner Profile (localStorage, EMA per phoneme)
  -> Optional Classroom Metadata Sync (/api/sessions/[id]/pronunciation -> Firebase RTDB 'pronunciation' channel)
  -> ADK Remediation Planner (/api/ai/board-agent, mode='remediation', human-in-the-loop teacher approval)
```

## 3. State Machine (`src/lib/pronunciation/state-machine.ts`)
`IDLE → INITIALIZING → CALIBRATING → PREPARING → LISTENING → ANALYZING → FEEDBACK → NEXT_EXERCISE → PREPARING`, with deterministic handling of `PAUSED`, `STOPPED`, `ERROR`, and `RECOVERING`.

## 4. Browser Compatibility Matrix
| Capability | Chromium (Chrome/Edge) | Firefox ESR | Safari / iOS |
|---|---|---|---|
| Web Audio + AudioWorklet + VAD | Supported | Supported | Supported (14.5+) |
| Rust/WASM DSP (`nola_dsp.wasm`) | Supported | Supported | Supported |
| CTC Phoneme Model (WASM q8) | Supported | Supported | Supported |
| CTC Phoneme Model (WebGPU q4f16) | Supported (GPU dependent) | Limited / fallback WASM | Limited / fallback WASM |
| 3D Articulation (Three.js) | Supported | Supported | Supported (2D SVG fallback) |
| Optional Lip Tracking (MediaPipe) | Supported | Supported | Supported |
| Classic STT Fallback (Web Speech API) | Supported | Not supported (text fallback) | Partial |

## 5. Offline vs Online Boundaries
- **100% Local / Offline (after model/audio cached):** Mic capture, VAD, Rust/WASM DSP, vowel space chart, 3D/2D articulation, verified exercise bank, minimal pairs bank, adaptive engine, Supertonic 3 INT8 cached MP3s.
- **Online Only:** First-time phoneme model download from Hugging Face CDN, optional dynamic HF TTS proxy (`/api/speaking/tts`), live classroom metadata sync, and Google ADK remediation proposals (deterministic local rule-based planner remains available as fallback).
