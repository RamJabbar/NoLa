---
title: Prana
emoji: 🌖
colorFrom: blue
colorTo: green
sdk: docker
pinned: false
---

# NoLa Prana — Encrypted In-Memory Phoneme Service (`nola-e2ee-v1`)

Dedicated Docker Space powering **opt-in** phoneme-level pronunciation scoring for [NoLa](https://nola-study.vercel.app) using `onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX` (auto-selected & build-time verified CPU-compatible ONNX graph: `onnx/model_uint8.onnx` → `onnx/model_quantized.onnx` → `onnx/model.onnx`) via CPU `onnxruntime`.

## Security & Privacy Design (`nola-e2ee-v1`)
- **Application-Layer E2EE on top of HTTPS/TLS:**
  - Ephemeral-static **ECDH P-256 (`secp256r1`)** key agreement (client generates a fresh ephemeral keypair per utterance for forward secrecy).
  - **HKDF-SHA256** derives **separate 256-bit request & response keys** (`nola-e2ee-v1|req|...` vs `nola-e2ee-v1|res|...`).
  - **AES-256-GCM** (128-bit auth tag, random 96-bit IV) with strict **AAD** binding protocol, key ID, nonce, timestamp, and client ephemeral public key.
  - **Length bucketing (16 KB)** inside the encrypted envelope reduces packet-size leakage.
  - **Replay protection:** ±120s timestamp skew check + bounded in-memory nonce cache (`409 Conflict` on replay).
  - **Zero audio persistence & zero PII:** Only anonymous `{ language, sampleRate, targetTokens, pcm }` enters RAM; buffers are zeroed after inference; `--no-access-log` enabled.
- **Honest security note:** E2EE protects audio & results across proxies, CDNs, edge logs, and intermediate servers; the Space process itself must decrypt audio strictly in RAM to run `wav2vec2` inference. Users who want zero off-device audio can keep NoLa's default **Mode Ringan** or download the local browser model.

## Endpoints
- `GET /` — Public service health & crypto metadata (no user data).
- `GET /v1/crypto/public-key` — Active server ephemeral ECDH P-256 public key (SPKI DER base64) + SHA-256 fingerprint + expiry.
- `POST /v1/pronunciation/assess-encrypted` — Accepts `nola-e2ee-v1` encrypted envelope, returns encrypted CTC phoneme spans & GOP margins.
