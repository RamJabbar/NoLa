# Model Licenses & Attribution

No large model weights are committed to this repository. Models are lazy-loaded from official CDN/Hugging Face repositories on explicit user action or served externally.

## 1. Acoustic Phoneme Recognition (Primary Local Browser Model)
- **Model:** `onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX`
- **Architecture:** `Wav2Vec2ForCTC` (392 IPA/eSpeak vocabulary tokens, 24 transformer layers, hidden size 1024)
- **License:** Apache-2.0
- **Variants:**
  - WebGPU default: `onnx/model_q4f16.onnx` (~188 MB)
  - WASM fallback: `onnx/model_int8.onnx` / `q8` (~303 MB)
- **Vocab coverage verified (2026-12-25):** Includes key ID/EN/DE tokens (`ʃ`, `iː`, `ɪ`, `y`, `yː`, `ø`, `øː`, `œ`, `ɛ`, `ŋ`, `t`, `d`, `s`, `z`, `uː`, `ʊ`, `aɪ`, `ə`, `ç`, `x`, `θ`, `ð`, `tʃ`, `dʒ`, `ɲ`, `ʔ`, `ʁ`, `r`, `ɾ`, `ɐ`). Missing `ʏ` (mapped to `y` in equivalence group), `ʀ` (mapped to `ʁ`/`r`), and ligatures `ʧ`/`ʤ` (normalized to `tʃ`/`dʒ`).

## 2. Alternative Evaluated Model (Not Currently Bundled)
- **Project:** `moglearn/pronunciada` (`https://huggingface.co/kimitonatsu/pronunciada`)
- **Acoustic backbone:** ZIPA (~52 MB, 30 languages including `en`, `de`, and spelling-rule `id`)
- **License:** Code Apache-2.0, ZIPA weights CC BY 4.0
- **Note:** Noted as a promising smaller-footprint upgrade candidate if packaged for browser WASM/ONNX in a future iteration; currently `wav2vec2-lv-60-espeak-cv-ft-ONNX` is integrated directly via Transformers.js WebGPU/WASM with zero extra C++/Emscripten packaging step.

## 3. Reference TTS Audio (Pre-existing Supertonic 3 INT8)
- **Engine:** Supertonic 3 INT8 via `sherpa-onnx`
- **Static assets:** `public/audio/speaking/{female|male}/*.mp3` (96 clips, 3.53 MB total, lazy-loaded per sentence)
- **Dynamic endpoint:** `Daffaadityp/AxonAI-MX4` HF Space via auth-gated `/api/speaking/tts`

## 4. Optional Camera Lip Tracking
- **Library:** `@mediapipe/tasks-vision` (Apache-2.0), loaded lazily on user consent
- **Model:** MediaPipe Face Landmarker (`face_landmarker.task` float16)
- **Privacy:** Local inference only; zero frames or landmarks uploaded or persisted.

## 5. Custom Rust/WASM DSP Engine
- **Crate:** `crates/nola-dsp` (zero external dependencies, `#![no_std]`)
- **Output:** `public/wasm/nola_dsp.wasm` (5.8 KB release binary)
- **Algorithms:** Hamming window, radix-2 Cooley-Tukey FFT, YIN F0 pitch estimator, pre-emphasis + Levinson-Durbin LPC formant tracker (F1/F2/F3), RMS dBFS, clipping ratio.
