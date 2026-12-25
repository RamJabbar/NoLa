"""End-to-end cryptographic verification for NoLa Prana E2EE (`nola-e2ee-v1`)."""

import base64
import hashlib
import json
import os
import struct
import time

os.environ["SKIP_MODEL_WARMUP"] = "1"

import numpy as np
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from fastapi.testclient import TestClient

import main as prana_main


def fake_infer(samples: np.ndarray, sample_rate: int, target_tokens):
    assert samples.ndim == 1 and samples.size > 0
    return (
        [
            {
                "token": target_tokens[0] if target_tokens else "iː",
                "startFrame": 1,
                "endFrame": 4,
                "avgPosterior": 0.91,
                "avgTargetGopDiff": {target_tokens[0]: -0.09} if target_tokens else {},
            }
        ],
        0.02,
        12,
    )


def build_envelope(pub_info, pcm_i16: bytes, meta: dict, nonce: str = None, ts: int = None):
    server_spki = base64.b64decode(pub_info["publicKeySpkiB64"])
    server_pub = serialization.load_der_public_key(server_spki)
    key_id = pub_info["keyId"]

    client_priv = ec.generate_private_key(ec.SECP256R1())
    client_spki = client_priv.public_key().public_bytes(
        serialization.Encoding.DER,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    client_spki_b64 = base64.b64encode(client_spki).decode("ascii")
    client_hash = hashlib.sha256(client_spki).hexdigest()

    shared = client_priv.exchange(ec.ECDH(), server_pub)
    salt = os.urandom(32)
    req_key = HKDF(
        hashes.SHA256(), 32, salt, f"nola-e2ee-v1|req|{key_id}|{client_hash}".encode()
    ).derive(shared)
    res_key = HKDF(
        hashes.SHA256(), 32, salt, f"nola-e2ee-v1|res|{key_id}|{client_hash}".encode()
    ).derive(shared)

    nonce = nonce or base64.urlsafe_b64encode(os.urandom(16)).decode().rstrip("=")
    ts = ts if ts is not None else int(time.time() * 1000)
    iv = os.urandom(12)

    meta_bytes = json.dumps(meta, separators=(",", ":")).encode()
    raw_len = 4 + len(meta_bytes) + 4 + len(pcm_i16)
    bucket = ((raw_len + 16383) // 16384) * 16384
    pad = os.urandom(bucket - raw_len)
    frame = struct.pack(">I", len(meta_bytes)) + meta_bytes + struct.pack(">I", len(pcm_i16)) + pcm_i16 + pad

    aad = f"nola-e2ee-v1|req|{key_id}|{nonce}|{ts}|{client_spki_b64}".encode()
    ct = AESGCM(req_key).encrypt(iv, frame, aad)

    env = {
        "protocol": "nola-e2ee-v1",
        "keyId": key_id,
        "clientPublicKeySpkiB64": client_spki_b64,
        "saltB64": base64.b64encode(salt).decode(),
        "ivB64": base64.b64encode(iv).decode(),
        "nonce": nonce,
        "ts": ts,
        "ciphertextB64": base64.b64encode(ct).decode(),
    }
    return env, res_key, client_spki_b64, nonce, ts


def run_tests():
    prana_main.model_runner.infer_spans = fake_infer
    client = TestClient(prana_main.app)

    r_pub = client.get("/v1/crypto/public-key")
    assert r_pub.status_code == 200
    pub_info = r_pub.json()
    assert pub_info["protocol"] == "nola-e2ee-v1"

    pcm = (np.sin(np.linspace(0, 200, 16000)) * 12000).astype("<i2").tobytes()
    env, res_key, c_spki_b64, nonce, ts = build_envelope(
        pub_info, pcm, {"language": "en", "sampleRate": 16000, "targetTokens": ["iː"]}
    )

    # 1. Valid encrypted round-trip
    resp = client.post("/v1/pronunciation/assess-encrypted", json=env)
    assert resp.status_code == 200, resp.text
    out = resp.json()
    res_aad = f"nola-e2ee-v1|res|{pub_info['keyId']}|{nonce}|{ts}|{c_spki_b64}".encode()
    plain = AESGCM(res_key).decrypt(
        base64.b64decode(out["ivB64"]), base64.b64decode(out["ciphertextB64"]), res_aad
    )
    decoded = json.loads(plain.decode())
    assert decoded["backend"] == "prana_e2ee_cpu_int8"
    assert decoded["spans"][0]["token"] == "iː"
    print("PASS 1: Encrypted round-trip + response decryption")

    # 2. Replay attack rejected with 409
    r_replay = client.post("/v1/pronunciation/assess-encrypted", json=env)
    assert r_replay.status_code == 409
    print("PASS 2: Replay attack rejected (409)")

    # 3. Tampered ciphertext rejected with 400
    env2, _, _, _, _ = build_envelope(
        pub_info, pcm, {"language": "en", "sampleRate": 16000, "targetTokens": ["iː"]}
    )
    ct_bad = bytearray(base64.b64decode(env2["ciphertextB64"]))
    ct_bad[10] ^= 0xFF
    env2["ciphertextB64"] = base64.b64encode(bytes(ct_bad)).decode()
    assert client.post("/v1/pronunciation/assess-encrypted", json=env2).status_code == 400
    print("PASS 3: Tampered ciphertext rejected (400)")

    # 4. Tampered AAD (timestamp shifted) rejected
    env3, _, _, _, _ = build_envelope(
        pub_info, pcm, {"language": "en", "sampleRate": 16000, "targetTokens": ["iː"]}
    )
    env3["ts"] += 1000
    assert client.post("/v1/pronunciation/assess-encrypted", json=env3).status_code == 400
    print("PASS 4: Tampered AAD/timestamp rejected (400)")

    # 5. Stale timestamp rejected
    env4, _, _, _, _ = build_envelope(
        pub_info, pcm, {"language": "en", "sampleRate": 16000, "targetTokens": ["iː"]}, ts=int(time.time() * 1000) - 300_000
    )
    assert client.post("/v1/pronunciation/assess-encrypted", json=env4).status_code == 400
    print("PASS 5: Stale timestamp rejected (400)")


if __name__ == "__main__":
    run_tests()
