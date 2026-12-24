/**
 * Optional On-Device AI manager (Hugging Face -> browser OPFS/Cache API).
 * ZERO weight is bundled into Vercel/Next.js builds — runtimes load dynamically
 * from jsDelivr CDN and model weights download directly from Hugging Face.
 *
 * Verified Hugging Face artifacts:
 * - FunctionGemma 270M ONNX q4f16 (~406 MB): onnx-community/functiongemma-270m-it-ONNX
 * - Gemma 4 E2B Web LiteRT-LM (~1.9 GB): litert-community/gemma-4-E2B-it-litert-lm
 */

import {
  deleteAiModelRecord,
  listAiModelRecords,
  saveAiModelRecord,
  type AiModelRecord,
} from './db';

export type OnDeviceModelId = 'functiongemma-270m' | 'gemma-4-e2b';

export interface OnDeviceModelSpec {
  id: OnDeviceModelId;
  name: string;
  subtitle: string;
  runtimeLabel: string;
  repoId: string;
  downloadUrl: string;
  approxSizeMb: number;
  requiresWebGpu: boolean;
  recommendedRamGb: number;
}

export const ON_DEVICE_MODELS: OnDeviceModelSpec[] = [
  {
    id: 'functiongemma-270m',
    name: 'FunctionGemma 270M',
    subtitle: 'Ringan & cepat untuk perintah papan tulis (function calling)',
    runtimeLabel: 'Transformers.js · ONNX q4f16 (WebGPU / WASM)',
    repoId: 'onnx-community/functiongemma-270m-it-ONNX',
    downloadUrl:
      'https://huggingface.co/onnx-community/functiongemma-270m-it-ONNX/resolve/main/onnx/model_q4f16.onnx_data',
    approxSizeMb: 406,
    requiresWebGpu: false,
    recommendedRamGb: 4,
  },
  {
    id: 'gemma-4-e2b',
    name: 'Gemma 4 E2B Web',
    subtitle: 'Lengkap untuk penjelasan, kuis, & kartu bahasa offline',
    runtimeLabel: 'LiteRT-LM (@litert-lm/core · WebGPU)',
    repoId: 'litert-community/gemma-4-E2B-it-litert-lm',
    downloadUrl:
      'https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/gemma-4-E2B-it-web.litertlm',
    approxSizeMb: 1915,
    requiresWebGpu: true,
    recommendedRamGb: 6,
  },
];

export interface DeviceAiCapabilities {
  webGpu: boolean;
  opfs: boolean;
  deviceMemoryGb: number | null;
  storageQuotaMb: number | null;
  storageFreeMb: number | null;
}

export async function detectAiDeviceCapabilities(): Promise<DeviceAiCapabilities> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      webGpu: false,
      opfs: false,
      deviceMemoryGb: null,
      storageQuotaMb: null,
      storageFreeMb: null,
    };
  }

  let webGpu = false;
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown> } }).gpu;
    if (gpu?.requestAdapter) {
      const adapter = await gpu.requestAdapter();
      webGpu = Boolean(adapter);
    }
  } catch {
    webGpu = false;
  }

  const opfs = Boolean(navigator.storage?.getDirectory);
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

  return { webGpu, opfs, deviceMemoryGb, storageQuotaMb, storageFreeMb };
}

const OPFS_DIR = 'nola-models';

async function getModelOpfsFile(filename: string, create: boolean): Promise<FileSystemFileHandle> {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle(OPFS_DIR, { create });
  return dir.getFileHandle(filename, { create });
}

function getOpfsFilename(id: OnDeviceModelId): string {
  return id === 'gemma-4-e2b' ? 'gemma-4-E2B-it-web.litertlm' : 'functiongemma-270m-q4f16.onnx_data';
}

export async function getInstalledModels(): Promise<AiModelRecord[]> {
  return listAiModelRecords();
}

export async function setActiveOnDeviceModel(id: OnDeviceModelId | null): Promise<void> {
  const list = await listAiModelRecords();
  for (const item of list) {
    await saveAiModelRecord({ ...item, active: item.id === id });
  }
}

export async function downloadModelToOpfs(params: {
  modelId: OnDeviceModelId;
  signal?: AbortSignal;
  onProgress?: (info: { loadedBytes: number; totalBytes: number; percent: number }) => void;
}): Promise<AiModelRecord> {
  const spec = ON_DEVICE_MODELS.find((m) => m.id === params.modelId);
  if (!spec) throw new Error('Model tidak dikenali.');

  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
    throw new Error('Browser ini tidak mendukung OPFS untuk menyimpan model besar.');
  }

  const res = await fetch(spec.downloadUrl, { signal: params.signal });
  if (!res.ok || !res.body) {
    throw new Error(`Gagal mengunduh dari Hugging Face (HTTP ${res.status}).`);
  }

  const headerTotal = Number(res.headers.get('content-length') || 0);
  const totalBytes = headerTotal > 0 ? headerTotal : spec.approxSizeMb * 1024 * 1024;
  const fileHandle = await getModelOpfsFile(getOpfsFilename(spec.id), true);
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
  try {
    if (navigator.storage?.getDirectory) {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle(OPFS_DIR, { create: false });
      await dir.removeEntry(getOpfsFilename(id));
    }
  } catch {
    // file may already be deleted
  }
  await deleteAiModelRecord(id);
}

// Dynamic CDN loader helper that bypasses Next.js bundler static analysis
async function importRemoteEsm<T = Record<string, unknown>>(url: string): Promise<T> {
  const loader = new Function('u', 'return import(u)') as (u: string) => Promise<T>;
  return loader(url);
}

interface LiteRtConversation {
  sendMessageStreaming: (text: string) => AsyncIterable<string>;
}
interface LiteRtEngine {
  createConversation: (opts?: {
    preface?: { messages: Array<{ role: string; content: string }> };
  }) => Promise<LiteRtConversation>;
}

let cachedLiteRtEngine: LiteRtEngine | null = null;
let cachedTransformersPipe: ((prompt: string, opts?: Record<string, unknown>) => Promise<unknown>) | null = null;

/**
 * Runs a prompt through the active on-device model (Gemma 4 E2B via LiteRT-LM
 * or FunctionGemma 270M via Transformers.js). Returns null if no model is active
 * or runtime cannot initialize — caller seamlessly falls back to fast local parser.
 */
export async function generateWithOnDeviceAi(
  prompt: string,
  language: 'id' | 'en' | 'de' = 'id'
): Promise<{ text: string; modelId: OnDeviceModelId } | null> {
  const installed = await listAiModelRecords();
  const active = installed.find((m) => m.installed && m.active);
  if (!active) return null;

  const sysHint =
    language === 'de'
      ? 'Du bist der NoLa-Assistent für eine Offline-Sprachtafel. Antworte kurz und klar auf Deutsch.'
      : language === 'en'
        ? 'You are the NoLa offline whiteboard assistant. Answer concisely and clearly.'
        : 'Kamu asisten papan tulis bahasa NoLa (offline). Jawab singkat, jelas, dan langsung siap ditempel ke papan tulis.';

  if (active.id === 'gemma-4-e2b') {
    const fileHandle = await getModelOpfsFile(getOpfsFilename('gemma-4-e2b'), false);
    const file = await fileHandle.getFile();
    const objectUrl = URL.createObjectURL(file);
    try {
      if (!cachedLiteRtEngine) {
        const mod = await importRemoteEsm<{
          Engine: {
            create: (opts: Record<string, unknown>) => Promise<LiteRtEngine>;
          };
        }>('https://cdn.jsdelivr.net/npm/@litert-lm/core/+esm');
        cachedLiteRtEngine = await mod.Engine.create({
          model: objectUrl,
          mainExecutorSettings: { maxNumTokens: 2048 },
        });
      }
      const chat = await cachedLiteRtEngine.createConversation({
        preface: { messages: [{ role: 'system', content: sysHint }] },
      });
      let output = '';
      for await (const chunk of chat.sendMessageStreaming(prompt)) {
        output += typeof chunk === 'string' ? chunk : String(chunk ?? '');
      }
      return { text: output.trim(), modelId: 'gemma-4-e2b' };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  if (active.id === 'functiongemma-270m') {
    if (!cachedTransformersPipe) {
      const mod = await importRemoteEsm<{
        pipeline: (
          task: string,
          model: string,
          opts?: Record<string, unknown>
        ) => Promise<(prompt: string, opts?: Record<string, unknown>) => Promise<unknown>>;
      }>('https://cdn.jsdelivr.net/npm/@huggingface/transformers/+esm');
      cachedTransformersPipe = await mod.pipeline(
        'text-generation',
        'onnx-community/functiongemma-270m-it-ONNX',
        { dtype: 'q4f16' }
      );
    }
    const result = (await cachedTransformersPipe(`${sysHint}\n\n${prompt}`, {
      max_new_tokens: 180,
      do_sample: false,
    })) as Array<{ generated_text?: string }>;
    const fullText = result?.[0]?.generated_text ?? '';
    const cleaned = fullText.startsWith(`${sysHint}\n\n${prompt}`)
      ? fullText.slice(`${sysHint}\n\n${prompt}`.length).trim()
      : fullText.trim();
    return { text: cleaned, modelId: 'functiongemma-270m' };
  }

  return null;
}
