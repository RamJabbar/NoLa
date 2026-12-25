/**
 * Browser WebCrypto E2EE Client for NoLa Prana (`nola-e2ee-v1`).
 *
 * Protocol guarantees (standard NIST/IETF primitives, zero custom crypto, 0 KB extra bundle):
 *   - Ephemeral-static ECDH P-256 (fresh non-extractable client keypair per utterance -> forward secrecy).
 *   - HKDF-SHA256 with random 32-byte salt deriving separate 256-bit request & response keys.
 *   - AES-256-GCM (random 96-bit IV, 128-bit auth tag) with strict AAD binding envelope metadata.
 *   - Random 16 KB bucket padding inside ciphertext to obscure exact speech length on the wire.
 *   - Zero PII sent: payload holds only { language, sampleRate, targetTokens, encoding, pcm }.
 *   - HTTPS enforced for all remote origins (HTTP allowed only on localhost/127.0.0.1).
 */

import type { LanguageCode } from './types';

export const DEFAULT_PRANA_BASE_URL =
  process.env.NEXT_PUBLIC_PRANA_SPACE_URL?.replace(/\/+$/, '') ||
  'https://daffaadityp-prana.hf.space';

const PROTOCOL = 'nola-e2ee-v1';
const BUCKET_BYTES = 16384;

export interface PranaPublicKeyInfo {
  protocol: string;
  curve: string;
  kdf: string;
  cipher: string;
  keyId: string;
  fingerprint: string;
  publicKeySpkiB64: string;
  expiresAt: string;
  modelId: string;
  maxAudioSeconds: number;
  modelReady: boolean;
}

export interface PranaSpan {
  token: string;
  startFrame: number;
  endFrame: number;
  avgPosterior: number;
  avgTargetGopDiff?: Record<string, number>;
}

export interface PranaInferResponse {
  modelId: string;
  backend: 'prana_e2ee_cpu_int8';
  frameDurationSec: number;
  inferenceMs: number;
  spans: PranaSpan[];
  fingerprint: string;
  keyId: string;
}

let cachedKeyInfo: { info: PranaPublicKeyInfo; fetchedAt: number; url: string } | null = null;
const KEY_CACHE_TTL_MS = 10 * 60 * 1000;

function assertSecureOrigin(baseUrl: string): void {
  const parsed = new URL(baseUrl);
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !isLocal) {
    throw new Error('Koneksi Prana wajib menggunakan HTTPS.');
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function randomBase64Url(byteLen: number): string {
  const raw = new Uint8Array(byteLen);
  crypto.getRandomValues(raw);
  return bytesToBase64(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes));
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function encodeInt16Pcm(samples: Float32Array): Uint8Array {
  const buf = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < samples.length; i++) {
    const s = Number.isFinite(samples[i]) ? Math.max(-1, Math.min(1, samples[i])) : 0;
    const val = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
    view.setInt16(i * 2, val, true);
  }
  return new Uint8Array(buf);
}

function packPlaintextFrame(meta: Record<string, unknown>, pcmBytes: Uint8Array): Uint8Array {
  const encoder = new TextEncoder();
  const metaBytes = encoder.encode(JSON.stringify(meta));
  const rawLen = 4 + metaBytes.byteLength + 4 + pcmBytes.byteLength;
  const paddedLen = Math.ceil(rawLen / BUCKET_BYTES) * BUCKET_BYTES;
  const frame = new Uint8Array(paddedLen);
  const view = new DataView(frame.buffer);

  view.setUint32(0, metaBytes.byteLength, false);
  frame.set(metaBytes, 4);
  const pcmLenOff = 4 + metaBytes.byteLength;
  view.setUint32(pcmLenOff, pcmBytes.byteLength, false);
  frame.set(pcmBytes, pcmLenOff + 4);

  if (paddedLen > rawLen) {
    crypto.getRandomValues(frame.subarray(rawLen));
  }
  return frame;
}

export function getCachedPranaKeyInfo(): PranaPublicKeyInfo | null {
  return cachedKeyInfo?.info ?? null;
}

function isAbortLikeError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string };
  return (
    e.name === 'AbortError' ||
    e.name === 'TimeoutError' ||
    /aborted|timeout/i.test(String(e.message ?? ''))
  );
}

function toFriendlyPranaError(err: unknown, context: 'key' | 'infer'): Error {
  if (isAbortLikeError(err)) {
    return new Error(
      context === 'key'
        ? 'Server penilaian suara (Prana) sedang bangun atau koneksi lambat. Tunggu sebentar lalu coba lagi.'
        : 'Analisis suara memakan waktu terlalu lama (koneksi lambat atau server sedang sibuk). Silakan ulangi.'
    );
  }
  if (err instanceof TypeError && /fetch|network/i.test(err.message)) {
    return new Error('Tidak dapat terhubung ke server Prana. Periksa koneksi internetmu.');
  }
  return err instanceof Error ? err : new Error('Gagal menghubungi server Prana.');
}

export async function fetchPranaPublicKey(
  baseUrl = DEFAULT_PRANA_BASE_URL,
  forceRefresh = false,
  timeoutMs = 45000
): Promise<PranaPublicKeyInfo> {
  assertSecureOrigin(baseUrl);
  if (
    !forceRefresh &&
    cachedKeyInfo &&
    cachedKeyInfo.url === baseUrl &&
    Date.now() - cachedKeyInfo.fetchedAt < KEY_CACHE_TTL_MS &&
    Date.parse(cachedKeyInfo.info.expiresAt) - Date.now() > 60_000
  ) {
    return cachedKeyInfo.info;
  }

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error('timeout')), timeoutMs);
    try {
      const res = await fetch(`${baseUrl}/v1/crypto/public-key`, {
        method: 'GET',
        cache: 'no-store',
        signal: ctrl.signal,
      });
      if (!res.ok) {
        if (attempt === 0 && (res.status === 502 || res.status === 503 || res.status === 504)) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        throw new Error(`Layanan Prana sedang bangun/menyiapkan model (HTTP ${res.status}).`);
      }
      const info = (await res.json()) as PranaPublicKeyInfo;
      if (
        info.protocol !== PROTOCOL ||
        info.curve !== 'P-256' ||
        info.kdf !== 'HKDF-SHA256' ||
        info.cipher !== 'AES-256-GCM' ||
        !info.publicKeySpkiB64 ||
        !info.keyId
      ) {
        throw new Error('Metadata kriptografi Prana tidak sesuai protokol nola-e2ee-v1.');
      }

      // Independently verify keyId and fingerprint locally from SPKI DER bytes.
      const spkiBytes = base64ToBytes(info.publicKeySpkiB64);
      const localHash = (await sha256Hex(spkiBytes)).toUpperCase();
      const localKeyId = localHash.slice(0, 16).toLowerCase();
      const localFp = localHash.match(/.{1,4}/g)?.join(':') ?? localHash;
      if (info.keyId !== localKeyId || info.fingerprint !== localFp) {
        throw new Error('Verifikasi fingerprint kunci publik Prana gagal.');
      }

      cachedKeyInfo = { info, fetchedAt: Date.now(), url: baseUrl };
      return info;
    } catch (err) {
      lastErr = err;
      if (attempt === 0 && isAbortLikeError(err)) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      throw toFriendlyPranaError(err, 'key');
    } finally {
      clearTimeout(timer);
    }
  }
  throw toFriendlyPranaError(lastErr, 'key');
}

export async function assessViaPranaE2ee(params: {
  samples: Float32Array;
  sampleRate: number;
  language: LanguageCode;
  targetTokens: string[];
  baseUrl?: string;
  timeoutMs?: number;
}): Promise<PranaInferResponse> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Browser tidak mendukung WebCrypto API untuk enkripsi E2EE.');
  }

  const baseUrl = (params.baseUrl || DEFAULT_PRANA_BASE_URL).replace(/\/+$/, '');
  assertSecureOrigin(baseUrl);
  const timeoutMs = params.timeoutMs ?? 35000;

  const executeAttempt = async (forceRefreshKey: boolean, retryOnTimeout: boolean): Promise<PranaInferResponse> => {
    const pubInfo = await fetchPranaPublicKey(baseUrl, forceRefreshKey, timeoutMs);
    const serverSpki = base64ToBytes(pubInfo.publicKeySpkiB64);
    const serverPubKey = await crypto.subtle.importKey(
      'spki',
      toArrayBuffer(serverSpki),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );

    // Fresh ephemeral non-extractable client keypair per request (Forward Secrecy).
    const clientEph = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits']
    );
    const clientSpki = new Uint8Array(
      await crypto.subtle.exportKey('spki', clientEph.publicKey)
    );
    const clientSpkiB64 = bytesToBase64(clientSpki);
    const clientHashHex = await sha256Hex(clientSpki);

    const sharedBits = await crypto.subtle.deriveBits(
      { name: 'ECDH', public: serverPubKey },
      clientEph.privateKey,
      256
    );
    const hkdfBase = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, [
      'deriveKey',
    ]);

    const salt = new Uint8Array(32);
    crypto.getRandomValues(salt);
    const encoder = new TextEncoder();

    const reqKey = await crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: toArrayBuffer(salt),
        info: toArrayBuffer(encoder.encode(`${PROTOCOL}|req|${pubInfo.keyId}|${clientHashHex}`)),
      },
      hkdfBase,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );
    const resKey = await crypto.subtle.deriveKey(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: toArrayBuffer(salt),
        info: toArrayBuffer(encoder.encode(`${PROTOCOL}|res|${pubInfo.keyId}|${clientHashHex}`)),
      },
      hkdfBase,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );

    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const nonce = randomBase64Url(16);
    const ts = Date.now();

    const pcmBytes = encodeInt16Pcm(params.samples);
    const frame = packPlaintextFrame(
      {
        language: params.language,
        sampleRate: params.sampleRate,
        targetTokens: params.targetTokens.slice(0, 128),
        encoding: 'int16le',
      },
      pcmBytes
    );

    const reqAad = encoder.encode(
      `${PROTOCOL}|req|${pubInfo.keyId}|${nonce}|${ts}|${clientSpkiB64}`
    );
    const ciphertextBuf = await crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(reqAad),
        tagLength: 128,
      },
      reqKey,
      toArrayBuffer(frame)
    );
    // Clear mutable plaintext frame buffer best-effort.
    frame.fill(0);
    pcmBytes.fill(0);

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error('timeout')), timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${baseUrl}/v1/pronunciation/assess-encrypted`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        signal: ctrl.signal,
        body: JSON.stringify({
          protocol: PROTOCOL,
          keyId: pubInfo.keyId,
          clientPublicKeySpkiB64: clientSpkiB64,
          saltB64: bytesToBase64(salt),
          ivB64: bytesToBase64(iv),
          nonce,
          ts,
          ciphertextB64: bytesToBase64(new Uint8Array(ciphertextBuf)),
        }),
      });
    } catch (err) {
      throw toFriendlyPranaError(err, 'infer');
    } finally {
      clearTimeout(timer);
    }

    if (res.status === 409 && !forceRefreshKey) {
      return executeAttempt(true, retryOnTimeout);
    }
    if (!res.ok) {
      if (retryOnTimeout && (res.status === 502 || res.status === 503 || res.status === 504)) {
        await new Promise((r) => setTimeout(r, 1200));
        return executeAttempt(false, false);
      }
      const errBody = (await res.json().catch(() => ({}))) as { detail?: string };
      throw new Error(errBody.detail || `Layanan Prana sementara sibuk (HTTP ${res.status}).`);
    }

    const body = (await res.json()) as {
      protocol: string;
      keyId: string;
      fingerprint: string;
      nonce: string;
      ivB64: string;
      ciphertextB64: string;
    };
    if (body.protocol !== PROTOCOL || body.keyId !== pubInfo.keyId || body.nonce !== nonce) {
      throw new Error('Amplop balasan E2EE tidak cocok dengan sesi permintaan.');
    }

    const resAad = encoder.encode(
      `${PROTOCOL}|res|${pubInfo.keyId}|${nonce}|${ts}|${clientSpkiB64}`
    );
    const decryptedBuf = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(base64ToBytes(body.ivB64)),
        additionalData: toArrayBuffer(resAad),
        tagLength: 128,
      },
      resKey,
      toArrayBuffer(base64ToBytes(body.ciphertextB64))
    );

    const parsed = JSON.parse(new TextDecoder().decode(decryptedBuf)) as {
      modelId: string;
      backend: 'prana_e2ee_cpu_int8';
      frameDurationSec: number;
      inferenceMs: number;
      spans: PranaSpan[];
    };
    return {
      ...parsed,
      fingerprint: pubInfo.fingerprint,
      keyId: pubInfo.keyId,
    };
  };

  try {
    return await executeAttempt(false, true);
  } catch (err) {
    if (isAbortLikeError(err)) {
      return executeAttempt(false, false);
    }
    throw toFriendlyPranaError(err, 'infer');
  }
}
