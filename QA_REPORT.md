# NoLa — Live Pronunciation: Full QA, Adversarial Testing & Code Audit Report

**Date:** 2026-12-25  
**Target:** NoLa Live Pronunciation (`src/lib/pronunciation/*`, `crates/nola-dsp/*`, `public/wasm/nola_dsp.wasm`, `public/workers/pronunciation-worker.js`, `public/worklets/pcm-capture-processor.js`, `src/components/pronunciation/*`, `src/app/app/speaking/page.tsx`, `src/app/api/sessions/[id]/pronunciation/route.ts`, `src/lib/ai/board/remediation.ts`, `src/app/app/teacher/class/[id]/page.tsx`, `public/sw.js`)  
**Final Verdict:** **CONDITIONALLY READY** (Core DSP/WASM, UI, AuthZ, Privacy, Classroom Diagnostics, and Human-in-the-Loop Remediation are verified and production-clean; full human-annotated multilingual acoustic model evaluation and real physical-microphone / WebGPU testing remain pending.)

---

## 1. Executive Summary
A full-stack engineering audit, deep Rust/WebAssembly safety & numerical overhaul, real **Mozilla Firefox 153.9.0esr** browser E2E & visual regression run, isolated **40-student concurrency & adversarial API stress test**, and **Bun regression suite** were executed against the Live Pronunciation implementation.

- **Bugs discovered & fixed during QA:** **9 real bugs** across Rust/WASM UB/safety (`static mut` aliasing), NaN/Infinity/denormal poisoning, `fast_cos` Taylor range error, LPC formant shadowing, Service Worker stale WASM/Worker caching, Web Worker crash deadlock, client-side tampered classroom score acceptance, duplicate event inflation, and 3 visual UI issues caught via real Firefox screenshots.
- **No push, no public deployment, and no mutation of production Firebase data** were performed. All concurrency/adversarial DB tests ran against isolated SQLite temp databases.

---

## 2. Environment & Browser Matrix Used
- **OS:** Linux (x86_64)
- **Browser:** **Mozilla Firefox 153.9.0esr** driven via **geckodriver 0.37.1** (W3C WebDriver HTTP API, headless, fake media stream prefs `media.navigator.streams.fake=true`, `media.navigator.permission.disabled=true`).
  - **Detected browser capabilities:** `AudioWorklet = true`, `WASM SIMD = true`, **`WebGPU = false`** (WebGPU unavailable in this Firefox ESR Linux headless environment).
  - **Viewport note:** Firefox Linux headless enforces a minimum outer window width of `500px`; `360×800` and `390×844` resize calls rendered at `500px` inner width (`sw=488 <= iw=500`).
- **Runtimes & Toolchains:** Node.js `v20.19.2` (`tsx`), Bun `1.4.5`, Rust `1.100.1` (`cargo`, `rustfmt`, `clippy`, `wasm32-unknown-unknown`), Python `3.13.5`, `ffmpeg`.
- **Production Build:** `NODE_ENV=production ./node_modules/.bin/tsx server.ts` serving Next.js 15 production build (`npm run build`, exit `0`).

---

## 3. Feature-by-Feature Test Matrix

| # | Capability | Status | Evidence |
|---|---|---|---|
| 4.1 | Continuous Adaptive Practice (FSM, auto difficulty, VAD, Pause/Resume/Skip/Stop, mic cleanup) | **PASS** | Unit tests + Firefox ESR E2E (`liveTracks=1` -> `liveTracksAfterStop=0`, rapid Start/Stop ×3 clean, `0` console/page/rejection errors). |
| 4.2 | Phoneme-Level Assessment (G2P ID/EN/DE, CTC decode, alignment, GOP, abstention) | **PARTIALLY VERIFIED** | G2P, equivalence groups, CTC decode, substitution/omission/insertion, and `uncertain` abstention **PASS** in unit tests. **Not tested end-to-end with downloaded 188–303 MB `wav2vec2-lv-60-espeak-cv-ft-ONNX` weights in Firefox headless** (no human-annotated speech PER/F1 corpus available in this environment). |
| 4.3 | Real-time Vowel Tracking (Rust/WASM DSP, F0 YIN, LPC F1/F2/F3, Lobanov/F0 normalization) | **PASS** | Native Rust tests (`7/7`), TS+WASM tests (`6/6`), real Firefox WASM load (`application/wasm`, `f0=196.01 Hz` on 196 Hz tone, `rcNan=-2`), 700-frame ID/EN/DE speech benchmark. |
| 4.4 | Interactive Articulation (Three.js 3D + 2D SVG sagittal fallback) | **PASS** | Firefox ESR verified real WebGL 3D rendering (`07-speaking-articulation-3d.png`) AND exact click toggle to 2D SVG sagittal view (`08-speaking-articulation-2d.png`). |
| 4.5 | Lip Tracking (optional consent-gated MediaPipe Face Landmarker) | **PARTIALLY VERIFIED** | Verified consent gate UI & camera OFF by default in Firefox ESR. Live MediaPipe inference with real face video was **NOT TESTED** (no physical webcam / face fixture). |
| 4.6 | Interactive Minimal Pairs (`en`, `de`, `id`) | **PASS** | Verified German pairs (`Tür/Tier`, `schon/schön`, `Miete/Mitte`) render with reactive meaning cards in Firefox (`09-speaking-minimal-pairs.png`) and unit tests confirm all 3 languages present. Physical mic contrast test **NOT TESTED**. |
| 4.7 | Live Classroom Diagnostics (privacy metadata, 40-student concurrency, dedupe, RBAC) | **PASS** | Isolated route-handler test: `40/40` concurrent students `POST` succeeded with **`p95 = 72 ms`**, duplicate dedupe verified, unauth `401`, cross-class `403`, student hides teacher buckets, tampered payload downgraded, raw `audioBase64` rejected `400`. |
| 4.8 | AI Remediation & Verification (`OBSERVE->DIAGNOSE->PLAN->APPROVAL->EXECUTE->VERIFY->REPLAN`) | **PASS** | Verified live `@google/adk` (`gemini-3.5-flash-lite`) invocation in unit test + Firefox ESR Teacher `Lafal` tab showing `Menunggu Persetujuan Guru` approval card (`13-teacher-remediation-proposal.png`) and honest insufficient-evidence warning. |

---

## 4. Bugs Discovered & Root Causes

| ID | Severity | Area | Root Cause | Status |
|---|---|---|---|---|
| **B-01** | **P1** | Rust/WASM (`crates/nola-dsp/src/lib.rs`) | `static mut` buffer aliasing (`static_mut_refs` UB risk in Rust 2024). | **FIXED & RETESTED** |
| **B-02** | **P1** | Rust/WASM numerical safety | `NaN`/`Infinity` input samples & `NaN` `sample_rate` bypassed checks and poisoned RMS, F0, LPC, and FFT outputs; denormals unchecked; `MAX_YIN_LAG=512` clipped low male pitch at 48 kHz. | **FIXED & RETESTED** |
| **B-03** | **P1** | Rust/WASM math accuracy | `fast_log10()` polynomial drifted `0.7 dB`; `fast_cos()` Taylor degree-8 without `[0, PI/2]` folding exceeded `0.003` tolerance near `±PI` (caught by new native Rust unit test). | **FIXED & RETESTED** |
| **B-04** | **P1** | LPC formant estimation (Rust & TS) | Greedy peak sorting allowed F3/F4 to shadow F2 on high-front vowels (`/i/` vs `/a/` failed `-50 Hz` delta in test). | **FIXED & RETESTED** |
| **B-05** | **P1** | Service Worker (`public/sw.js`) | `/wasm/nola_dsp.wasm`, `/workers/pronunciation-worker.js`, and `/worklets/pcm-capture-processor.js` were not managed/precached (offline gap & stale binary risk). | **FIXED & RETESTED** |
| **B-06** | **P1** | Acoustic Worker (`src/lib/pronunciation/acoustic-engine.ts`) | Worker `error` event did not reject in-flight `this.pending` promises or clear `this.worker`, risking a 15-second UI hang on worker crash. | **FIXED & RETESTED** |
| **B-07** | **P1** | API Integrity (`src/lib/pronunciation/classroom.ts` & `route.ts`) | Client could submit tampered `status: 'correct'` with `score: 1.0` on `noisy` audio or spam duplicate submissions inflating stats. | **FIXED & RETESTED** |
| **B-08** | **P1** | Visual UI (`src/app/app/teacher/class/[id]/page.tsx`) | Adding 5th tab (`Lafal`) in `w-[360px]` drawer caused `Presensi` & `Kuis` horizontal icons/labels to overlap (`13-teacher-remediation-proposal.png`). | **FIXED & RETESTED** |
| **B-09** | **P2** | Visual UI (`LivePronunciationStudio.tsx`, `speaking/page.tsx`) | Hardcoded stale `DSP: Rust/WASM (5.8 KB)` label (actual binary `11 KB`) and `0/17 selesai` classic progress pill shown during `Live Adaptif` mode. | **FIXED & RETESTED** |
| **B-10** | **P2** | AudioWorklet (`pcm-capture-processor.js`) | Missing `Number.isFinite()` guard on `this.ratio` and incoming PCM samples. | **FIXED & RETESTED** |

---

## 5. Deep Rust & WebAssembly Audit Findings
- **Safety:** Encapsulated all static buffers inside `SyncState(UnsafeCell<DspState>)` accessed via `core::ptr::addr_of!` / `addr_of_mut!` — zero `static_mut_refs`, zero external Cargo dependencies, `#![cfg_attr(all(not(test), target_arch = "wasm32"), no_std)]`.
- **Bounds & Input Guards:** `nola_analyze_frame()` rejects `len < 128` or non-finite/out-of-range `sample_rate` (`[4000, 192000]`) with `-1`, rejects `NaN`/`Infinity` samples with `-2`, clears output buffers on error, flushes denormals `< 1e-18`, clamps finite input to `[-10, 10]`, and returns finite `out_metrics` + `spectrum` always.
- **Verification Gates Passed:**
  - `cargo fmt --check`: **PASS** (0 diffs)
  - `cargo clippy --all-targets -- -D warnings`: **PASS** (0 warnings)
  - `cargo clippy --target wasm32-unknown-unknown --lib -- -D warnings`: **PASS** (0 warnings)
  - `cargo test` (native x86_64): **7/7 PASS** (`0.05s`)
  - `cargo build --target wasm32-unknown-unknown --release`: **PASS** (`11,228` bytes, `application/wasm`)
  - Live Firefox ESR instantiation test: `f0=196.01 Hz`, `rmsDb=-10.98 dB`, `rcNan=-2`.
- **Build Artifact:** `public/wasm/nola_dsp.wasm` (`11K`, `Content-Type: application/wasm`, `Cache-Control: public, max-age=0`), served network-first with cache fallback via `sw.js` (`nola-offline-v19`).

---

## 6. Acoustic Model Validation Results
- **Primary model:** `onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX` (Apache-2.0, `Wav2Vec2ForCTC`, 392 IPA tokens).
- **Verified:** Config/vocab metadata fetched from Hugging Face confirms key ID/EN/DE tokens exist (`ʃ`, `iː`, `ɪ`, `y`, `yː`, `ø`, `øː`, `œ`, `ɛ`, `ŋ`, `t`, `d`, `s`, `z`, `uː`, `ʊ`, `aɪ`, `ə`, `ç`, `x`, `θ`, `ð`, `tʃ`, `dʒ`, `ɲ`, `ʔ`, `ʁ`, `r`, `ɾ`, `ɐ`). Missing `ʏ`, `ʀ`, `ʧ`, `ʤ` are explicitly mapped in `src/lib/pronunciation/g2p.ts`.
- **Honest gap (NOT tested):** Full 188 MB (`q4f16`) / 303 MB (`q8`) ONNX model download & inference accuracy benchmark (PER / F1 / FAR / FRR / calibration on human-annotated native + non-native speakers across ID/EN/DE) was **NOT executed** in this headless QA environment. No fake scores were substituted.
- **Alternative evaluated:** `moglearn/pronunciada` (Apache-2.0 code / CC BY 4.0 ZIPA 52 MB) noted in `docs/MODEL_LICENSES.md` as future compact candidate.

---

## 7. Performance Benchmarks (Actual Measured)
Source: `bun scripts/benchmark-pronunciation.ts` (`qa-artifacts/live-pronunciation/logs/benchmark.txt`) on 6 real Supertonic 3 INT8 speech clips (`22.65s` audio, `700` frames × `1024` samples @ 16 kHz across ID, EN, DE):

| Metric | Rust/WASM (`11 KB`) | Pure TS Fallback |
|---|---|---|
| Latency `p50` (per 1024-sample frame) | **`0.682 ms`** | `0.631 ms` |
| Latency `p95` (per 1024-sample frame) | **`0.950 ms`** | `1.124 ms` |
| Real-Time Factor (RTF) | **`0.0206`** (~48× faster than RT) | `0.0207` |
| Voiced F0 frames detected | `327 / 700` | — |
| Formant F1/F2 frames detected | `345 / 700` | — |
| Audio Quality Gate (`clean/silence/clipped/short`) | `6/6 clean accepted`, `too_quiet`, `clipped`, `too_short` | Same |
| **40-student aggregation (`200` events, 50 runs)** | **`p50 = 0.095 ms`, `p95 = 0.338 ms`** | — |
| **40-student concurrent route POSTs (isolated SQLite)** | **`40/40 OK`, `p95 = 72 ms`** | — |

---

## 8. Security & Privacy Findings
- **Zero raw audio/video/landmark uploads:** Confirmed via runtime fetch interception in Firefox ESR (`fetches=3, bad=0`) and strict Zod schema (`400` on `audioBase64`).
- **Server-side score tampering mitigation:** `audioQuality !== 'good'` or `status === 'uncertain'` forced to `{ status: 'uncertain', score: null }`; `correct` with `score < 0.5` downgraded to `error`.
- **RBAC & session isolation:** Verified unauth `401`, cross-class student `403`, student blocked from teacher ADK remediation `401`, student GET hides teacher diagnostic phoneme buckets.
- **Dependency audit (`npm audit --omit=dev`):** Found **11 pre-existing transitive vulnerabilities** (`7 moderate, 4 high`): `uuid <11.1.1` (via `@google-cloud/vertexai`/`gtoken`), `ws 8.0.0–8.22.2` (via `engine.io-client`), and `zod <4.6.6` (major breaking upgrade to v4). Not force-upgraded during this QA pass to avoid breaking existing contracts.

---

## 9. Regression & Build Quality Gates
- `npx tsc --noEmit`: **PASS** (`0` errors)
- `npm run build`: **PASS** (exit `0`, all 41+ routes built cleanly)
- `tests/live-pronunciation-*.test.ts` + `tests/speaking.test.ts`: **31/31 PASS** (`292 expect() calls`)
- `tests/scoring.test.ts` + `tests/attendance.test.ts` + core Live Pronunciation suites: **51/51 PASS** (`957 expect() calls`)
- `scripts/qa-concurrency-sqlite.ts`: **8/8 PASS**
- `scripts/qa-firefox-pronunciation.py` (Mozilla Firefox 153.9.0esr): **19/19 PASS**, `consoleErrors: []`, `pageErrors: []`, `rejections: []`
- Note on pre-existing live-LLM timeout tests: `tests/security.test.ts` quiz test returned `source: "llm"` (live `GEMINI_API_KEY` active instead of mocked fallback `"board-analyzer"`), and 4 tests in `bun-regression-2.txt` hit Bun's default 5s timeout waiting on live `GEMINI_API_KEY` calls (no Live Pronunciation regression).

---

## 10. Screenshot Evidence (`qa-artifacts/live-pronunciation/screenshots/`)
- `01-speaking-guest-gate-1366.png` — Guest access gate (blocks unauthenticated access cleanly)
- `02-speaking-360x800.png`, `03-speaking-390x844.png`, `04-speaking-768x1024.png`, `05-speaking-1366x768.png`, `06-speaking-1920x1080.png` — Responsive viewport checks (`0` overflow; stale `5.8 KB` & `0/17` bugs fixed and re-captured)
- `07-speaking-articulation-3d.png` — Real Three.js WebGL 3D vocal-tract rendering in Firefox ESR
- `08-speaking-articulation-2d.png` — Verified 2D SVG sagittal cross-section fallback (`/yː/`)
- `09-speaking-minimal-pairs.png` — Verified German Minimal Pairs (`Tür / Tier`)
- `10-speaking-live-session-active.png` — Active Live Adaptif session (`Kalibrasi Suara Ruang...`, mic level meter, lazy model progress bar, Pause/Repeat/Skip/Stop controls)
- `11-speaking-classic-mode.png` — Preserved Classic 48-sentence mode with Supertonic 3 INT8 controls & text fallback
- `12-teacher-class-lafal-diagnostics.png` & `13-teacher-remediation-proposal.png` — Verified 5-tab Teacher drawer (`Presensi 6`, `Kuis`, `Akses`, `Tugas`, `Lafal`) with zero overlap and `Menunggu Persetujuan Guru` remediation proposal

---

## 11. Remaining Issues & Honest Limitations
1. **In-memory classroom diagnostic buffer (`src/app/api/sessions/[id]/pronunciation/route.ts`):** On multi-instance serverless hosting (Vercel), aggregated snapshots are mirrored to Firebase RTDB `'pronunciation'` channel, but raw event deduplication lives in instance memory. For production multi-instance scale, move event storage into persistent Firebase RTDB or Redis.
2. **Acoustic model empirical validation:** Full `wav2vec2-lv-60-espeak-cv-ft-ONNX` inference accuracy (PER/F1 per language ID/EN/DE) on real human non-native recordings has not yet been benchmarked.
3. **Physical microphone / webcam & 15–30 min soak test:** Tested with Firefox fake media stream + real converted Supertonic 3 INT8 audio clips; physical mic acoustics, real MediaPipe face video, and 30-minute battery/thermal/heap soak tests remain **NOT TESTED**.
4. **WebGPU unavailable in this Firefox ESR Linux headless environment:** Verified WASM fallback path; WebGPU (`q4f16`) remains **NOT TESTED** in browser.
5. **Pre-existing dependency advisories:** `uuid`, `ws`, and `zod <4.6.6` flagged by `npm audit --omit=dev`.
6. **Node.js `v20.19.2` + `better-sqlite3` ABI:** Local SQLite runtime works cleanly under `bun` but segfaults under Node `v20.19.2`; production uses Firebase RTDB (`NOLA_DATA_STORE=firebase`) under `tsx server.ts`.

---

## 12. Key Files Modified During QA
- `crates/nola-dsp/Cargo.toml`, `crates/nola-dsp/src/lib.rs`, `public/wasm/nola_dsp.wasm`
- `src/lib/pronunciation/dsp/dsp-engine.ts`
- `src/lib/pronunciation/acoustic-engine.ts`
- `src/lib/pronunciation/classroom.ts`
- `src/app/api/sessions/[id]/pronunciation/route.ts`
- `public/workers/pronunciation-worker.js`, `public/worklets/pcm-capture-processor.js`, `public/sw.js`
- `src/components/pronunciation/LivePronunciationStudio.tsx`
- `src/app/app/speaking/page.tsx`
- `src/app/app/teacher/class/[id]/page.tsx`
- `tests/live-pronunciation-dsp.test.ts`, `tests/live-pronunciation-classroom.test.ts`
- `scripts/qa-firefox-pronunciation.py`, `scripts/qa-concurrency-sqlite.ts`, `scripts/benchmark-pronunciation.ts`

---

## 13. Commands to Reproduce
```bash
# 1. Full Rust/WASM quality & safety verification
cd crates/nola-dsp && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo clippy --target wasm32-unknown-unknown --lib -- -D warnings && cargo test && cargo build --target wasm32-unknown-unknown --release && cp target/wasm32-unknown-unknown/release/nola_dsp.wasm ../../public/wasm/nola_dsp.wasm && cd ../..

# 2. TypeScript, unit & regression tests, and DSP benchmark
npx tsc --noEmit
NOLA_DATA_STORE=sqlite bun test tests/speaking.test.ts tests/live-pronunciation-dsp.test.ts tests/live-pronunciation-phonemes.test.ts tests/live-pronunciation-adaptive.test.ts tests/live-pronunciation-classroom.test.ts
bun scripts/benchmark-pronunciation.ts

# 3. Isolated 40-student API concurrency & security test
bun scripts/qa-concurrency-sqlite.ts

# 4. Production build & real Firefox ESR E2E/visual QA
npm run build
NODE_ENV=production NOLA_AUTH_SECRET="nola-qa-isolated-local-secret-2026" PORT=3000 ./node_modules/.bin/tsx server.ts
python3 scripts/qa-firefox-pronunciation.py
```
