"""
NoLa Prana — Encrypted In-Memory Phoneme Inference Service (nola-e2ee-v1).

Cryptographic protocol:
  - Ephemeral-static ECDH on NIST P-256 (SECP256R1); client creates a fresh keypair per request.
  - HKDF-SHA256 with per-request 32-byte random salt derives two separate 256-bit keys:
      req_key (info="nola-e2ee-v1|req|<keyId>|<sha256Hex(clientSpki)>")
      res_key (info="nola-e2ee-v1|res|<keyId>|<sha256Hex(clientSpki)>")
  - AES-256-GCM (96-bit random IV, 128-bit auth tag) with canonical AAD binding envelope fields.
  - Replay defense: +-120s timestamp window + bounded in-memory TTL nonce cache (409 on replay).
  - Binary plaintext framing inside ciphertext:
      [4B uint32 BE metaLen][meta JSON UTF-8][4B uint32 BE pcmByteLen][int16 LE PCM][random padding]
  - Zero disk writes, zero audio/text logging, explicit zeroization of mutable plaintext buffers.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import struct
import threading
import time
from collections import OrderedDict, deque
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

PROTOCOL = "nola-e2ee-v1"
MODEL_ID = os.environ.get("MODEL_ID", "onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX")
_selected_file = "/code/.selected_model"
if os.path.exists(_selected_file):
    MODEL_FILE = open(_selected_file, "r", encoding="utf-8").read().strip()
else:
    MODEL_FILE = os.environ.get("MODEL_FILE", "onnx/model_uint8.onnx")
MAX_AUDIO_SECONDS = 12.0
MAX_ENVELOPE_BYTES = 1_500_000
MAX_SKEW_MS = 120_000
KEY_ROTATE_SECONDS = 12 * 3600
KEY_GRACE_SECONDS = 5 * 60
REPLAY_TTL_SECONDS = 300
REPLAY_MAX_ENTRIES = 20_000
RATE_LIMIT_MAX_REQ = 30
RATE_LIMIT_WINDOW_SEC = 60.0

raw_origins = os.environ.get(
    "ALLOWED_ORIGINS",
    "https://nola-study.vercel.app,http://localhost:3000,http://127.0.0.1:3000",
)
ALLOWED_ORIGINS = [o.strip() for o in raw_origins.split(",") if o.strip()]


def _b64e(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def _b64d(data: str, field: str, max_bytes: int) -> bytes:
    if not isinstance(data, str) or len(data) == 0:
        raise HTTPException(status_code=400, detail=f"Invalid {field}.")
    if len(data) > ((max_bytes + 2) // 3) * 4 + 8:
        raise HTTPException(status_code=413, detail=f"Field {field} too large.")
    try:
        raw = base64.b64decode(data, validate=True)
    except Exception:
        raise HTTPException(status_code=400, detail=f"Malformed base64 in {field}.")
    if len(raw) > max_bytes:
        raise HTTPException(status_code=413, detail=f"Field {field} exceeds byte limit.")
    return raw


def _format_fingerprint(spki_der: bytes) -> str:
    digest = hashlib.sha256(spki_der).hexdigest().upper()
    return ":".join(digest[i : i + 4] for i in range(0, len(digest), 4))


def _zeroize(buf: Optional[bytearray]) -> None:
    if buf is None or len(buf) == 0:
        return
    buf[:] = b"\x00" * len(buf)


class EphemeralKeyState:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._active: Optional[Dict[str, Any]] = None
        self._previous: Optional[Dict[str, Any]] = None
        self._rotate_locked()

    def _generate_entry(self) -> Dict[str, Any]:
        priv = ec.generate_private_key(ec.SECP256R1())
        spki_der = priv.public_key().public_bytes(
            encoding=serialization.Encoding.DER,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        )
        digest_hex = hashlib.sha256(spki_der).hexdigest()
        now = time.time()
        return {
            "private_key": priv,
            "spki_der": spki_der,
            "spki_b64": _b64e(spki_der),
            "key_id": digest_hex[:16],
            "fingerprint": _format_fingerprint(spki_der),
            "created_at": now,
            "expires_at": now + KEY_ROTATE_SECONDS,
        }

    def _rotate_locked(self) -> None:
        now = time.time()
        if self._active is not None:
            self._previous = {**self._active, "grace_until": now + KEY_GRACE_SECONDS}
        self._active = self._generate_entry()

    def get_active(self) -> Dict[str, Any]:
        with self._lock:
            now = time.time()
            if self._active is None or now >= self._active["expires_at"]:
                self._rotate_locked()
            return self._active

    def get_by_key_id(self, key_id: str) -> Optional[Dict[str, Any]]:
        with self._lock:
            now = time.time()
            if self._active is None or now >= self._active["expires_at"]:
                self._rotate_locked()
            if self._active and self._active["key_id"] == key_id:
                return self._active
            if (
                self._previous
                and self._previous["key_id"] == key_id
                and now <= self._previous.get("grace_until", 0)
            ):
                return self._previous
            return None


class ReplayCache:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._seen: "OrderedDict[str, float]" = OrderedDict()

    def check_and_mark(self, token: str) -> bool:
        """Returns True if nonce is fresh; False if replayed."""
        now = time.time()
        with self._lock:
            cutoff = now - REPLAY_TTL_SECONDS
            while self._seen:
                _, ts = next(iter(self._seen.items()))
                if ts < cutoff:
                    self._seen.popitem(last=False)
                else:
                    break
            if token in self._seen:
                return False
            self._seen[token] = now
            while len(self._seen) > REPLAY_MAX_ENTRIES:
                self._seen.popitem(last=False)
            return True


class RateLimiter:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._hits: Dict[str, deque] = {}

    def allow(self, key: str) -> bool:
        now = time.time()
        with self._lock:
            dq = self._hits.setdefault(key, deque())
            cutoff = now - RATE_LIMIT_WINDOW_SEC
            while dq and dq[0] < cutoff:
                dq.popleft()
            if len(dq) >= RATE_LIMIT_MAX_REQ:
                return False
            dq.append(now)
            if len(self._hits) > 5000:
                stale = [k for k, v in self._hits.items() if not v or v[-1] < cutoff]
                for k in stale:
                    self._hits.pop(k, None)
            return True


class PhonemeModelRunner:
    """Thread-safe lazy loader & runner for quantized INT8 wav2vec2 CTC ONNX model."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.session = None
        self.input_names: List[str] = []
        self.token_to_id: Dict[str, int] = {}
        self.id_to_token: List[str] = []
        self.blank_id = 0
        self.ready = False
        self.load_error: Optional[str] = None

    def ensure_loaded(self) -> None:
        if self.ready:
            return
        with self._lock:
            if self.ready:
                return
            try:
                import onnxruntime as ort
                from huggingface_hub import hf_hub_download

                model_path = hf_hub_download(MODEL_ID, MODEL_FILE)
                vocab_path = hf_hub_download(MODEL_ID, "vocab.json")
                cfg_path = hf_hub_download(MODEL_ID, "config.json")

                with open(vocab_path, "r", encoding="utf-8") as f:
                    self.token_to_id = json.load(f)
                max_id = max(self.token_to_id.values())
                self.id_to_token = [""] * (max_id + 1)
                for tok, idx in self.token_to_id.items():
                    self.id_to_token[idx] = tok

                with open(cfg_path, "r", encoding="utf-8") as f:
                    cfg = json.load(f)
                self.blank_id = int(cfg.get("pad_token_id", 0))

                print(f"[prana] Loading ONNX model {MODEL_ID}/{MODEL_FILE}...", flush=True)
                sess_opts = ort.SessionOptions()
                sess_opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
                sess_opts.intra_op_num_threads = max(1, min(4, os.cpu_count() or 2))
                self.session = ort.InferenceSession(
                    model_path, sess_options=sess_opts, providers=["CPUExecutionProvider"]
                )
                self.input_names = [inp.name for inp in self.session.get_inputs()]
                self.ready = True
                self.load_error = None
                print(f"[prana] Model ready! inputs={self.input_names} vocab={len(self.id_to_token)}", flush=True)
            except Exception as exc:
                self.load_error = f"{type(exc).__name__}: {exc}"
                print(f"[prana] MODEL LOAD ERROR: {self.load_error}", flush=True)
                raise

    def infer_spans(
        self,
        samples: np.ndarray,
        sample_rate: int,
        target_tokens: List[str],
    ) -> Tuple[List[Dict[str, Any]], float, int]:
        self.ensure_loaded()
        assert self.session is not None

        t0 = time.perf_counter()
        if samples.ndim != 1 or samples.size < 400:
            raise ValueError("Audio too short.")
        if not np.all(np.isfinite(samples)):
            raise ValueError("Non-finite audio samples rejected.")

        # Zero-mean, unit-variance normalization matching Wav2Vec2FeatureExtractor.
        x = samples.astype(np.float32, copy=False)
        mean = np.float32(np.mean(x))
        var = np.float32(np.var(x))
        denom = np.float32(np.sqrt(float(var) + 1e-7))
        norm = ((x - mean) / denom).astype(np.float32, copy=False)
        feed: Dict[str, np.ndarray] = {self.input_names[0]: norm.reshape(1, -1)}
        if "attention_mask" in self.input_names:
            feed["attention_mask"] = np.ones((1, norm.shape[0]), dtype=np.int64)

        outputs = self.session.run(None, feed)
        logits = outputs[0][0]  # [T, V]
        if logits.ndim != 2 or logits.shape[0] == 0:
            raise RuntimeError("Unexpected ONNX output tensor shape.")

        # Numerically stable log-softmax per frame.
        row_max = np.max(logits, axis=1, keepdims=True)
        shifted = logits - row_max
        log_z = np.log(np.maximum(np.sum(np.exp(shifted), axis=1, keepdims=True), 1e-12))
        log_probs = shifted - log_z

        best_ids = np.argmax(log_probs, axis=1)
        frame_count = int(logits.shape[0])
        frame_duration_sec = float(samples.size) / float(sample_rate) / max(1, frame_count)

        target_ids: Dict[str, int] = {}
        for tok in target_tokens[:128]:
            if isinstance(tok, str) and tok in self.token_to_id:
                target_ids[tok] = self.token_to_id[tok]

        skip_tokens = {"", "<s>", "</s>", "<unk>", "<pad>"}
        spans: List[Dict[str, Any]] = []
        prev_id = -1
        cur: Optional[Dict[str, Any]] = None

        for t in range(frame_count):
            best_id = int(best_ids[t])
            best_lp = float(log_probs[t, best_id])
            prob = float(np.exp(best_lp))

            if best_id == self.blank_id:
                if cur is not None:
                    spans.append(cur)
                    cur = None
                prev_id = best_id
                continue

            tok = self.id_to_token[best_id] if best_id < len(self.id_to_token) else ""
            if tok in skip_tokens:
                prev_id = best_id
                continue

            if best_id == prev_id and cur is not None:
                cur["endFrame"] = t
                cur["probSum"] += prob
                cur["count"] += 1
                for t_key, t_idx in target_ids.items():
                    cur["targetLpSum"][t_key] += float(log_probs[t, t_idx]) - best_lp
            else:
                if cur is not None:
                    spans.append(cur)
                target_lp_sum = {
                    t_key: float(log_probs[t, t_idx]) - best_lp
                    for t_key, t_idx in target_ids.items()
                }
                cur = {
                    "token": tok,
                    "startFrame": t,
                    "endFrame": t,
                    "probSum": prob,
                    "count": 1,
                    "targetLpSum": target_lp_sum,
                }
            prev_id = best_id

        if cur is not None:
            spans.append(cur)

        compact: List[Dict[str, Any]] = []
        for s in spans:
            cnt = max(1, int(s["count"]))
            compact.append(
                {
                    "token": s["token"],
                    "startFrame": s["startFrame"],
                    "endFrame": s["endFrame"],
                    "avgPosterior": round(s["probSum"] / cnt, 5),
                    "avgTargetGopDiff": {
                        k: round(v / cnt, 5) for k, v in s["targetLpSum"].items()
                    },
                }
            )

        inference_ms = int(round((time.perf_counter() - t0) * 1000))
        return compact, frame_duration_sec, inference_ms


def _derive_session_keys(
    server_priv: ec.EllipticCurvePrivateKey,
    client_spki_der: bytes,
    salt: bytes,
    key_id: str,
) -> Tuple[bytes, bytes]:
    client_pub = serialization.load_der_public_key(client_spki_der)
    if not isinstance(client_pub, ec.EllipticCurvePublicKey) or not isinstance(
        client_pub.curve, ec.SECP256R1
    ):
        raise HTTPException(status_code=400, detail="Client key must be ECDH P-256.")

    shared_secret = server_priv.exchange(ec.ECDH(), client_pub)
    client_hash = hashlib.sha256(client_spki_der).hexdigest()

    req_info = f"{PROTOCOL}|req|{key_id}|{client_hash}".encode("utf-8")
    res_info = f"{PROTOCOL}|res|{key_id}|{client_hash}".encode("utf-8")

    req_key = HKDF(algorithm=hashes.SHA256(), length=32, salt=salt, info=req_info).derive(
        shared_secret
    )
    res_key = HKDF(algorithm=hashes.SHA256(), length=32, salt=salt, info=res_info).derive(
        shared_secret
    )
    return req_key, res_key


def _decode_plaintext_frame(raw: bytes) -> Tuple[Dict[str, Any], np.ndarray]:
    if len(raw) < 8:
        raise ValueError("Plaintext frame too short.")
    (meta_len,) = struct.unpack(">I", raw[0:4])
    if meta_len == 0 or meta_len > 16_384 or 4 + meta_len + 4 > len(raw):
        raise ValueError("Invalid metadata length in encrypted frame.")
    meta = json.loads(raw[4 : 4 + meta_len].decode("utf-8"))
    pcm_len_off = 4 + meta_len
    (pcm_byte_len,) = struct.unpack(">I", raw[pcm_len_off : pcm_len_off + 4])
    pcm_off = pcm_len_off + 4
    if pcm_byte_len == 0 or pcm_byte_len % 2 != 0 or pcm_off + pcm_byte_len > len(raw):
        raise ValueError("Invalid PCM length in encrypted frame.")
    pcm_bytes = raw[pcm_off : pcm_off + pcm_byte_len]
    int16 = np.frombuffer(pcm_bytes, dtype="<i2")
    samples = int16.astype(np.float32) / 32768.0
    return meta, samples


def _linear_resample_to_16k(samples: np.ndarray, src_sr: int) -> np.ndarray:
    if src_sr == 16000:
        return samples
    out_len = max(1, int(round(samples.size * 16000.0 / float(src_sr))))
    x_old = np.linspace(0.0, 1.0, num=samples.size, endpoint=False)
    x_new = np.linspace(0.0, 1.0, num=out_len, endpoint=False)
    return np.interp(x_new, x_old, samples).astype(np.float32)


class EncryptedAssessRequest(BaseModel):
    protocol: str = Field(..., min_length=4, max_length=32)
    keyId: str = Field(..., min_length=8, max_length=32)
    clientPublicKeySpkiB64: str
    saltB64: str
    ivB64: str
    nonce: str = Field(..., min_length=12, max_length=64)
    ts: int
    ciphertextB64: str


app = FastAPI(title="NoLa Prana Encrypted Phoneme Service", docs_url=None, redoc_url=None)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
    max_age=3600,
)

key_state = EphemeralKeyState()
replay_cache = ReplayCache()
rate_limiter = RateLimiter()
model_runner = PhonemeModelRunner()


@app.middleware("http")
async def security_headers(request: Request, call_next):
    resp: Response = await call_next(request)
    resp.headers["Cache-Control"] = "no-store"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "no-referrer"
    return resp


@app.on_event("startup")
def warm_model() -> None:
    if os.environ.get("SKIP_MODEL_WARMUP") == "1":
        return
    threading.Thread(target=lambda: _safe_warmup(), daemon=True).start()


def _safe_warmup() -> None:
    try:
        model_runner.ensure_loaded()
    except Exception:
        # Exposed transparently via / health endpoint without leaking internals.
        pass


@app.get("/")
def root() -> Dict[str, Any]:
    active = key_state.get_active()
    return {
        "service": "NoLa Prana Encrypted Phoneme Service",
        "protocol": PROTOCOL,
        "status": "ready" if model_runner.ready else "warming_up",
        "modelReady": model_runner.ready,
        "loadError": model_runner.load_error,
        "modelId": MODEL_ID,
        "keyId": active["key_id"],
        "fingerprint": active["fingerprint"],
        "privacy": "in-memory only; zero audio persistence; zero PII; --no-access-log",
    }


@app.get("/v1/crypto/public-key")
def get_public_key() -> Dict[str, Any]:
    active = key_state.get_active()
    expires_iso = datetime.fromtimestamp(active["expires_at"], tz=timezone.utc).isoformat()
    return {
        "protocol": PROTOCOL,
        "curve": "P-256",
        "kdf": "HKDF-SHA256",
        "cipher": "AES-256-GCM",
        "keyId": active["key_id"],
        "fingerprint": active["fingerprint"],
        "publicKeySpkiB64": active["spki_b64"],
        "expiresAt": expires_iso,
        "modelId": MODEL_ID,
        "maxAudioSeconds": MAX_AUDIO_SECONDS,
        "modelReady": model_runner.ready,
    }


@app.post("/v1/pronunciation/assess-encrypted")
async def assess_encrypted(req: EncryptedAssessRequest, request: Request) -> Dict[str, Any]:
    client_ip = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip() or (
        request.client.host if request.client else "unknown"
    )
    if not rate_limiter.allow(client_ip):
        raise HTTPException(status_code=429, detail="Rate limit exceeded. Try again shortly.")

    if req.protocol != PROTOCOL:
        raise HTTPException(status_code=400, detail="Unsupported E2EE protocol.")

    now_ms = int(time.time() * 1000)
    if abs(now_ms - req.ts) > MAX_SKEW_MS:
        raise HTTPException(status_code=400, detail="Request timestamp skew exceeded.")

    key_entry = key_state.get_by_key_id(req.keyId)
    if key_entry is None:
        raise HTTPException(status_code=409, detail="Server key rotated. Refresh public key.")

    replay_token = f"{req.keyId}:{req.nonce}"
    if not replay_cache.check_and_mark(replay_token):
        raise HTTPException(status_code=409, detail="Replayed nonce rejected.")

    client_spki_der = _b64d(req.clientPublicKeySpkiB64, "clientPublicKeySpkiB64", 256)
    salt = _b64d(req.saltB64, "saltB64", 64)
    if len(salt) != 32:
        raise HTTPException(status_code=400, detail="Salt must be 32 bytes.")
    iv = _b64d(req.ivB64, "ivB64", 32)
    if len(iv) != 12:
        raise HTTPException(status_code=400, detail="IV must be 12 bytes.")
    ciphertext = _b64d(req.ciphertextB64, "ciphertextB64", MAX_ENVELOPE_BYTES)

    req_key, res_key = _derive_session_keys(
        server_priv=key_entry["private_key"],
        client_spki_der=client_spki_der,
        salt=salt,
        key_id=req.keyId,
    )

    aad_str = (
        f"{PROTOCOL}|req|{req.keyId}|{req.nonce}|{req.ts}|{req.clientPublicKeySpkiB64}"
    )
    plaintext_buf: Optional[bytearray] = None
    try:
        try:
            decrypted = AESGCM(req_key).decrypt(iv, ciphertext, aad_str.encode("utf-8"))
        except InvalidTag:
            raise HTTPException(status_code=400, detail="E2EE authentication tag invalid.")

        plaintext_buf = bytearray(decrypted)
        try:
            meta, raw_samples = _decode_plaintext_frame(plaintext_buf)
        except Exception:
            raise HTTPException(status_code=400, detail="Malformed encrypted payload.")

        sample_rate = int(meta.get("sampleRate", 16000))
        if sample_rate < 8000 or sample_rate > 48000:
            raise HTTPException(status_code=400, detail="Unsupported sample rate.")
        duration_sec = raw_samples.size / float(sample_rate)
        if duration_sec < 0.1 or duration_sec > MAX_AUDIO_SECONDS:
            raise HTTPException(status_code=400, detail="Audio duration out of bounds.")

        target_tokens = meta.get("targetTokens")
        if not isinstance(target_tokens, list):
            target_tokens = []

        samples_16k = _linear_resample_to_16k(raw_samples, sample_rate)
        try:
            spans, frame_duration_sec, inference_ms = model_runner.infer_spans(
                samples_16k, 16000, target_tokens
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        except Exception as exc:
            print(f"[prana] INFER ERROR: {type(exc).__name__}: {exc}", flush=True)
            raise HTTPException(
                status_code=503,
                detail=f"Phoneme model unavailable: {type(exc).__name__}: {str(exc)[:180]}",
            )

        result_payload = {
            "modelId": MODEL_ID,
            "backend": "prana_e2ee_cpu_int8",
            "frameDurationSec": round(frame_duration_sec, 6),
            "inferenceMs": inference_ms,
            "spans": spans,
        }
        result_bytes = json.dumps(result_payload, separators=(",", ":")).encode("utf-8")

        res_iv = os.urandom(12)
        res_aad = (
            f"{PROTOCOL}|res|{req.keyId}|{req.nonce}|{req.ts}|{req.clientPublicKeySpkiB64}"
        ).encode("utf-8")
        res_ct = AESGCM(res_key).encrypt(res_iv, result_bytes, res_aad)

        return {
            "protocol": PROTOCOL,
            "keyId": req.keyId,
            "fingerprint": key_entry["fingerprint"],
            "nonce": req.nonce,
            "ivB64": _b64e(res_iv),
            "ciphertextB64": _b64e(res_ct),
        }
    finally:
        _zeroize(plaintext_buf)
