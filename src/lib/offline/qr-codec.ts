/**
 * Compact WebRTC SDP compression + multi-frame animated QR codec.
 * Format per QR frame:
 *   N1:<msgId>:<idx>/<total>:<crc4>:<chunk>
 * - Compressed with CompressionStream('deflate-raw') when supported (fallback: raw UTF-8)
 * - Prefixed with 'z' (deflated) or 'r' (raw) inside the base64url payload
 * - CRC-16 (4 hex chars) guards against partial/glitched camera scans
 */

export interface SignalingPacket {
  t: 'offer' | 'answer';
  sid: string;
  peerId: string;
  sdp: string;
  name?: string;
}

const DEFAULT_CHUNK_SIZE = 150;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function crc16Hex(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i += 1) {
    crc ^= input.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).padStart(4, '0');
}

function randomMsgId(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let id = '';
  for (let i = 0; i < 4; i += 1) {
    id += chars[Math.floor(Math.random() * chars.length)];
  }
  return id;
}

async function compressString(text: string): Promise<string> {
  const raw = new TextEncoder().encode(text);
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      // Read readable stream CONCURRENTLY with write/close so internal buffer never deadlocks on >1KB SDP!
      const readPromise = new Response(cs.readable).arrayBuffer();
      const writer = cs.writable.getWriter();
      await Promise.all([
        readPromise,
        (async () => {
          await writer.write(raw);
          await writer.close();
        })(),
      ]);
      const buf = await readPromise;
      return 'z' + bytesToBase64Url(new Uint8Array(buf));
    } catch {
      // fall through to uncompressed
    }
  }
  return 'r' + bytesToBase64Url(raw);
}

async function decompressString(encoded: string): Promise<string> {
  const mode = encoded[0];
  const body = encoded.slice(1);
  const bytes = base64UrlToBytes(body);
  if (mode === 'z' && typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const readPromise = new Response(ds.readable).arrayBuffer();
    const writer = ds.writable.getWriter();
    await Promise.all([
      readPromise,
      (async () => {
        await writer.write(bytes as unknown as BufferSource);
        await writer.close();
      })(),
    ]);
    const buf = await readPromise;
    return new TextDecoder().decode(buf);
  }
  if (mode === 'r') {
    return new TextDecoder().decode(bytes);
  }
  throw new Error('Browser tidak mendukung dekompresi QR WebRTC (deflate-raw).');
}

/**
 * Compresses and slices a WebRTC SDP signaling packet into scannable QR frames.
 */
export async function encodePacketToQrFrames(
  packet: SignalingPacket,
  chunkSize = DEFAULT_CHUNK_SIZE
): Promise<string[]> {
  // Trim unnecessary SDP boilerplate safely while keeping valid ICE/DTLS/media lines
  const trimmedSdp = packet.sdp
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0 && !line.startsWith('a=extmap-allow-mixed'))
    .join('\r\n') + '\r\n';

  const compactJson = JSON.stringify({ ...packet, sdp: trimmedSdp });
  const encoded = await compressString(compactJson);
  const msgId = randomMsgId();
  const total = Math.max(1, Math.ceil(encoded.length / chunkSize));
  const frames: string[] = [];

  for (let i = 0; i < total; i += 1) {
    const chunk = encoded.slice(i * chunkSize, (i + 1) * chunkSize);
    const crc = crc16Hex(chunk);
    frames.push(`N1:${msgId}:${i + 1}/${total}:${crc}:${chunk}`);
  }
  return frames;
}

export interface FrameProgress {
  msgId: string;
  received: number;
  total: number;
  percent: number;
  complete: boolean;
}

/**
 * Reassembles multi-frame QR strings (out-of-order tolerant, CRC checked).
 */
export class QrFrameAssembler {
  private msgId: string | null = null;
  private total = 0;
  private chunks = new Map<number, string>();

  reset(): void {
    this.msgId = null;
    this.total = 0;
    this.chunks.clear();
  }

  ingest(rawFrame: string): {
    accepted: boolean;
    progress: FrameProgress | null;
    done: boolean;
  } {
    const match = /^N1:([a-z0-9]{4}):(\d+)\/(\d+):([0-9a-f]{4}):([\s\S]+)$/.exec(rawFrame.trim());
    if (!match) {
      return { accepted: false, progress: this.getProgress(), done: false };
    }
    const [, msgId, idxStr, totalStr, crc, chunk] = match;
    const idx = Number(idxStr);
    const total = Number(totalStr);
    if (!Number.isInteger(idx) || !Number.isInteger(total) || idx < 1 || idx > total || total > 64) {
      return { accepted: false, progress: this.getProgress(), done: false };
    }
    if (crc16Hex(chunk) !== crc) {
      return { accepted: false, progress: this.getProgress(), done: false };
    }

    if (this.msgId !== msgId || this.total !== total) {
      this.msgId = msgId;
      this.total = total;
      this.chunks.clear();
    }

    this.chunks.set(idx, chunk);
    const progress = this.getProgress();
    return {
      accepted: true,
      progress,
      done: Boolean(progress?.complete),
    };
  }

  getProgress(): FrameProgress | null {
    if (!this.msgId || !this.total) return null;
    const received = this.chunks.size;
    return {
      msgId: this.msgId,
      received,
      total: this.total,
      percent: Math.round((received / this.total) * 100),
      complete: received === this.total,
    };
  }

  async decode(): Promise<SignalingPacket> {
    if (!this.total || this.chunks.size !== this.total) {
      throw new Error('Frame QR belum lengkap.');
    }
    let combined = '';
    for (let i = 1; i <= this.total; i += 1) {
      const part = this.chunks.get(i);
      if (part === undefined) throw new Error(`Frame QR #${i} hilang.`);
      combined += part;
    }
    const json = await decompressString(combined);
    const parsed = JSON.parse(json) as SignalingPacket;
    if ((parsed.t !== 'offer' && parsed.t !== 'answer') || typeof parsed.sdp !== 'string') {
      throw new Error('Data pairing WebRTC tidak valid.');
    }
    return parsed;
  }
}
