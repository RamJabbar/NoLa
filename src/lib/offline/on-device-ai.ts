/**
 * Optional On-Device AI manager (Hugging Face -> browser Cache API / OPFS).
 * ZERO weight is bundled into Vercel/Next.js builds. Runtimes load dynamically
 * from jsDelivr CDN and model weights download directly from Hugging Face.
 *
 * Browser-verified artifacts (Chromium 156):
 * - Qwen 3 0.6B ONNX q4f16 (~555 MB total): onnx-community/Qwen3-0.6B-ONNX
 *   No GatherBlockQuantized op -> loads cleanly offline from Cache API `transformers-cache`.
 *   Uses non-thinking mode (`enable_thinking: false`). Auto-uses WebGPU only when `shader-f16` exists.
 *   (Gemma 3 270M IT q4/q4f16/quantized were removed because all 3 use GatherBlockQuantized,
 *    which crashes in onnxruntime-web; FunctionGemma 270M q4f16 produced corrupted outputs.)
 * - Gemma 4 E2B Web LiteRT-LM (~2.28 GiB): litert-community/gemma-4-E2B-it-litert-lm
 *   Uses `gemma-4-E2B-it-gpu.litertlm` in OPFS and @litert-lm/core v0.21+ API (WebGPU).
 */

import {
  deleteAiModelRecord,
  listAiModelRecords,
  saveAiModelRecord,
  type AiModelRecord,
} from './db';

export type OnDeviceModelId = 'qwen3-0.6b' | 'gemma-4-e2b';

export interface OnDeviceModelSpec {
  id: OnDeviceModelId;
  name: string;
  subtitle: string;
  runtimeLabel: string;
  repoId: string;
  downloadUrl: string;
  storageType: 'cache' | 'opfs';
  approxSizeMb: number;
  requiresWebGpu: boolean;
  recommendedRamGb: number;
}

export const ON_DEVICE_MODELS: OnDeviceModelSpec[] = [
  {
    id: 'qwen3-0.6b',
    name: 'Qwen 3 0.6B',
    subtitle: 'Model ringan seri Qwen 3 (non-thinking) untuk draf offline di laptop/PC',
    runtimeLabel: 'Transformers.js v4 · ONNX q4f16 (WebGPU f16 / WASM)',
    repoId: 'onnx-community/Qwen3-0.6B-ONNX',
    downloadUrl:
      'https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX/resolve/main/onnx/model_q4f16.onnx',
    storageType: 'cache',
    approxSizeMb: 555,
    requiresWebGpu: false,
    recommendedRamGb: 4,
  },
  {
    id: 'gemma-4-e2b',
    name: 'Gemma 4 E2B Web',
    subtitle: 'Lengkap untuk penjelasan, kuis, & kartu bahasa offline (khusus browser WebGPU)',
    runtimeLabel: 'LiteRT-LM (@litert-lm/core · WebGPU)',
    repoId: 'litert-community/gemma-4-E2B-it-litert-lm',
    downloadUrl:
      'https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it-gpu.litertlm',
    storageType: 'opfs',
    approxSizeMb: 2276,
    requiresWebGpu: true,
    recommendedRamGb: 6,
  },
];

export interface DeviceAiCapabilities {
  webGpu: boolean;
  shaderF16: boolean;
  opfs: boolean;
  isMobile: boolean;
  deviceMemoryGb: number | null;
  storageQuotaMb: number | null;
  storageFreeMb: number | null;
}

export function isMobileAiDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  try {
    return window.matchMedia('(pointer: coarse)').matches && window.innerWidth < 768;
  } catch {
    return false;
  }
}

export async function detectAiDeviceCapabilities(): Promise<DeviceAiCapabilities> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      webGpu: false,
      shaderF16: false,
      opfs: false,
      isMobile: false,
      deviceMemoryGb: null,
      storageQuotaMb: null,
      storageFreeMb: null,
    };
  }

  let webGpu = false;
  let shaderF16 = false;
  try {
    const gpu = (
      navigator as Navigator & {
        gpu?: { requestAdapter?: () => Promise<{ features?: Set<string> } | null> };
      }
    ).gpu;
    if (gpu?.requestAdapter) {
      const adapter = await gpu.requestAdapter();
      webGpu = Boolean(adapter);
      shaderF16 = Boolean(adapter?.features?.has?.('shader-f16'));
    }
  } catch {
    webGpu = false;
    shaderF16 = false;
  }

  const opfs = Boolean(navigator.storage?.getDirectory);
  const isMobile = isMobileAiDevice();
  const deviceMemoryGb =
    typeof (navigator as Navigator & { deviceMemory?: number }).deviceMemory === 'number'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory!
      : null;

  let storageQuotaMb: number | null = null;
  let storageFreeMb: number | null = null;
  try {
    if (navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number') {
        storageQuotaMb = Math.round(est.quota / 1024 / 1024);
        const used = typeof est.usage === 'number' ? est.usage : 0;
        storageFreeMb = Math.max(0, Math.round((est.quota - used) / 1024 / 1024));
      }
    }
  } catch {
    // ignore estimate errors
  }

  return { webGpu, shaderF16, opfs, isMobile, deviceMemoryGb, storageQuotaMb, storageFreeMb };
}

const OPFS_DIR = 'nola-models';
const TRANSFORMERS_CACHE_NAME = 'transformers-cache';
const QWEN3_REPO_ID = 'onnx-community/Qwen3-0.6B-ONNX';
const ON_DEVICE_WORKER_URL = '/workers/on-device-llm-worker.js';

// Explicit list of files required by Transformers.js for offline Qwen 3 0.6B q4f16 inference
const QWEN3_Q4F16_FILES = [
  'config.json',
  'generation_config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'added_tokens.json',
  'special_tokens_map.json',
  'vocab.json',
  'onnx/model_q4f16.onnx',
];

function getOpfsFilename(id: 'gemma-4-e2b'): string {
  return id === 'gemma-4-e2b' ? 'gemma-4-E2B-it-gpu.litertlm' : 'model.litertlm';
}

async function getModelOpfsFile(filename: string, create: boolean): Promise<FileSystemFileHandle> {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle(OPFS_DIR, { create });
  return dir.getFileHandle(filename, { create });
}

export async function getInstalledModels(): Promise<AiModelRecord[]> {
  const list = await listAiModelRecords();
  // Hide deprecated records cleanly
  return list.filter((item) => item.id === 'qwen3-0.6b' || item.id === 'gemma-4-e2b');
}

export async function setActiveOnDeviceModel(id: OnDeviceModelId | null): Promise<void> {
  const list = await listAiModelRecords();
  for (const item of list) {
    await saveAiModelRecord({ ...item, active: item.id === id });
  }
}

interface HfProgressEvent {
  status?: string;
  file?: string;
  loaded?: number;
  total?: number;
}

interface PendingWorkerCall {
  resolve: (val: { text: string; modelId: OnDeviceModelId; backend?: string }) => void;
  reject: (err: unknown) => void;
  onLoadProgress?: (evt: HfProgressEvent) => void;
  onStatus?: (message: string) => void;
}

let llmWorker: Worker | null = null;
let nextWorkerReqId = 1;
const pendingWorkerCalls = new Map<number, PendingWorkerCall>();

function rejectAllPendingWorkerCalls(err: Error) {
  for (const [, pending] of pendingWorkerCalls) {
    pending.reject(err);
  }
  pendingWorkerCalls.clear();
}

function getOrCreateLlmWorker(): Worker {
  if (typeof Worker === 'undefined') {
    throw new Error('Browser ini tidak mendukung Web Worker untuk menjalankan AI lokal dengan aman.');
  }
  if (llmWorker) return llmWorker;

  const worker = new Worker(ON_DEVICE_WORKER_URL, { type: 'module' });
  worker.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as
      | {
          id?: number;
          type?: string;
          message?: string;
          event?: HfProgressEvent;
          result?: { text: string; modelId: OnDeviceModelId; backend?: string };
          error?: string;
        }
      | undefined;
    if (!data || typeof data.id !== 'number') return;

    const pending = pendingWorkerCalls.get(data.id);
    if (!pending) return;

    if (data.type === 'status' && typeof data.message === 'string') {
      pending.onStatus?.(data.message);
      return;
    }
    if (data.type === 'progress' && data.event) {
      pending.onLoadProgress?.(data.event);
      return;
    }
    if (data.type === 'result' && data.result) {
      pendingWorkerCalls.delete(data.id);
      pending.resolve(data.result);
      return;
    }
    if (data.type === 'unloaded') {
      pendingWorkerCalls.delete(data.id);
      pending.resolve({ text: '', modelId: 'qwen3-0.6b' });
      return;
    }
    if (data.type === 'error') {
      pendingWorkerCalls.delete(data.id);
      pending.reject(new Error(data.error || 'Gagal menjalankan model AI lokal.'));
    }
  });

  worker.addEventListener('error', (event) => {
    const msg = event.message || 'Worker AI lokal mengalami kesalahan.';
    if (llmWorker === worker) {
      llmWorker = null;
    }
    try {
      worker.terminate();
    } catch {
      // ignore terminate failure
    }
    rejectAllPendingWorkerCalls(new Error(msg));
  });

  llmWorker = worker;
  return worker;
}

/**
 * Immediately terminates the on-device LLM Web Worker to abort inference and release RAM.
 * Safe to call even when no inference is running.
 */
export function cancelOnDeviceAi(): void {
  if (llmWorker) {
    try {
      llmWorker.terminate();
    } catch {
      // ignore terminate errors
    }
    llmWorker = null;
  }
  rejectAllPendingWorkerCalls(new DOMException('Proses AI lokal dibatalkan.', 'AbortError'));
}

async function downloadQwen3ToBrowserCache(params: {
  signal?: AbortSignal;
  onProgress?: (info: { loadedBytes: number; totalBytes: number; percent: number }) => void;
}): Promise<number> {
  if (typeof caches === 'undefined') {
    throw new Error('Browser ini tidak mendukung Cache API untuk menyimpan model AI.');
  }

  const cache = await caches.open(TRANSFORMERS_CACHE_NAME);
  const totalBytesEst = 555 * 1024 * 1024;
  let loadedBytes = 0;

  for (const relPath of QWEN3_Q4F16_FILES) {
    if (params.signal?.aborted) {
      throw new DOMException('Unduhan dibatalkan.', 'AbortError');
    }
    const url = `https://huggingface.co/${QWEN3_REPO_ID}/resolve/main/${relPath}`;
    const existing = await cache.match(url);
    if (existing) {
      const len = Number(existing.headers.get('content-length') || 0);
      loadedBytes += len;
      params.onProgress?.({
        loadedBytes,
        totalBytes: Math.max(totalBytesEst, loadedBytes),
        percent: Math.min(99, Math.round((loadedBytes / Math.max(totalBytesEst, loadedBytes)) * 100)),
      });
      continue;
    }

    const res = await fetch(url, { signal: params.signal });
    if (!res.ok || !res.body) {
      throw new Error(`Gagal mengunduh ${relPath} dari Hugging Face (HTTP ${res.status}).`);
    }

    const contentType = res.headers.get('content-type') || 'application/octet-stream';
    const contentLength = res.headers.get('content-length');
    const chunks: Uint8Array[] = [];
    const reader = res.body.getReader();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loadedBytes += value.byteLength;
        params.onProgress?.({
          loadedBytes,
          totalBytes: Math.max(totalBytesEst, loadedBytes),
          percent: Math.min(99, Math.round((loadedBytes / Math.max(totalBytesEst, loadedBytes)) * 100)),
        });
      }
    }

    const blob = new Blob(chunks as BlobPart[], { type: contentType });
    const headers = new Headers();
    headers.set('content-type', contentType);
    if (contentLength) headers.set('content-length', contentLength);
    await cache.put(url, new Response(blob, { status: 200, headers }));
  }

  params.onProgress?.({ loadedBytes, totalBytes: loadedBytes || totalBytesEst, percent: 100 });
  return loadedBytes;
}

export async function downloadModelToOpfs(params: {
  modelId: OnDeviceModelId;
  signal?: AbortSignal;
  onProgress?: (info: { loadedBytes: number; totalBytes: number; percent: number }) => void;
}): Promise<AiModelRecord> {
  const spec = ON_DEVICE_MODELS.find((m) => m.id === params.modelId);
  if (!spec) throw new Error('Model tidak dikenali.');

  if (spec.id === 'qwen3-0.6b') {
    const loadedBytes = await downloadQwen3ToBrowserCache({
      signal: params.signal,
      onProgress: params.onProgress,
    });
    const record: AiModelRecord = {
      id: spec.id,
      installed: true,
      sizeBytes: loadedBytes,
      storageType: 'cache',
      installedAt: new Date().toISOString(),
      active: true,
    };
    await saveAiModelRecord(record);
    await setActiveOnDeviceModel(spec.id);
    return record;
  }

  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    throw new Error('Browser ini tidak mendukung OPFS untuk menyimpan model besar.');
  }

  const res = await fetch(spec.downloadUrl, { signal: params.signal });
  if (!res.ok || !res.body) {
    throw new Error(`Gagal mengunduh dari Hugging Face (HTTP ${res.status}).`);
  }

  const headerTotal = Number(res.headers.get('content-length') || 0);
  const totalBytes = headerTotal > 0 ? headerTotal : spec.approxSizeMb * 1024 * 1024;
  const fileHandle = await getModelOpfsFile(getOpfsFilename('gemma-4-e2b'), true);
  const writable = await fileHandle.createWritable();

  const reader = res.body.getReader();
  let loadedBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        await writable.write(value as unknown as BufferSource);
        loadedBytes += value.byteLength;
        params.onProgress?.({
          loadedBytes,
          totalBytes,
          percent: Math.min(99, Math.round((loadedBytes / totalBytes) * 100)),
        });
      }
    }
    await writable.close();
  } catch (err) {
    try {
      await writable.abort();
    } catch {
      // ignore abort failure
    }
    throw err;
  }

  params.onProgress?.({ loadedBytes, totalBytes: loadedBytes || totalBytes, percent: 100 });

  const record: AiModelRecord = {
    id: spec.id,
    installed: true,
    sizeBytes: loadedBytes,
    storageType: 'opfs',
    installedAt: new Date().toISOString(),
    active: true,
  };
  await saveAiModelRecord(record);
  await setActiveOnDeviceModel(spec.id);
  return record;
}

export async function removeOnDeviceModel(id: OnDeviceModelId): Promise<void> {
  // Always stop any running inference and free worker RAM before deleting cached weights
  if (llmWorker) {
    if (pendingWorkerCalls.size > 0) {
      cancelOnDeviceAi();
    } else {
      try {
        const reqId = nextWorkerReqId++;
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, 1000);
          pendingWorkerCalls.set(reqId, {
            resolve: () => {
              window.clearTimeout(timer);
              resolve();
            },
            reject: () => {
              window.clearTimeout(timer);
              resolve();
            },
          });
          llmWorker?.postMessage({ id: reqId, type: 'unload', modelId: id });
        });
      } catch {
        cancelOnDeviceAi();
      }
    }
  }

  if (id === 'qwen3-0.6b') {
    try {
      if (typeof caches !== 'undefined') {
        const cache = await caches.open(TRANSFORMERS_CACHE_NAME);
        const keys = await cache.keys();
        await Promise.all(
          keys
            .filter((req) => req.url.includes(QWEN3_REPO_ID))
            .map((req) => cache.delete(req))
        );
      }
    } catch {
      // ignore cache cleanup failures
    }
  } else if (id === 'gemma-4-e2b') {
    try {
      if (navigator.storage?.getDirectory) {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(OPFS_DIR, { create: false });
        await dir.removeEntry(getOpfsFilename('gemma-4-e2b'));
      }
    } catch {
      // file may already be deleted
    }
  }

  await deleteAiModelRecord(id);
}

/**
 * Runs a prompt through the active on-device model inside a dedicated module Web Worker
 * so the main UI thread never freezes and cancelOnDeviceAi() always responds immediately.
 * Returns null if no model is active.
 */
export async function generateWithOnDeviceAi(
  prompt: string,
  language: 'id' | 'en' | 'de' = 'id',
  onLoadProgress?: (evt: HfProgressEvent) => void,
  onStatus?: (message: string) => void
): Promise<{ text: string; modelId: OnDeviceModelId; backend?: string } | null> {
  const installed = await getInstalledModels();
  const active = installed.find((m) => m.installed && m.active);
  if (!active) return null;

  const worker = getOrCreateLlmWorker();
  const reqId = nextWorkerReqId++;

  return new Promise((resolve, reject) => {
    pendingWorkerCalls.set(reqId, { resolve, reject, onLoadProgress, onStatus });
    worker.postMessage({
      id: reqId,
      type: 'generate',
      modelId: active.id,
      prompt,
      language,
    });
  });
}
