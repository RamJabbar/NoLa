/**
 * NoLa On-Device LLM Web Worker (module worker)
 *
 * Keeps Qwen 3 0.6B (Transformers.js v4 / ONNX Runtime Web) and
 * Gemma 4 E2B Web (LiteRT-LM / WebGPU) strictly OFF the main UI thread
 * so scrolling, tapping, and Cancel (worker.terminate()) always stay responsive.
 *
 * Verified runtime constraints:
 * - Transformers.js v4 throws if both allowLocalModels and allowRemoteModels are false,
 *   so allowRemoteModels stays true while useBrowserCache resolves cached files with 0 network calls.
 * - LiteRT-LM v0.21 reads the OPFS File directly inside the worker (zero copy).
 */

const OPFS_DIR = 'nola-models';
const TRANSFORMERS_CACHE_NAME = 'transformers-cache';
const TRANSFORMERS_CDN_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4/+esm';
const LITERT_CDN_URL = 'https://cdn.jsdelivr.net/npm/@litert-lm/core@0.21/+esm';
const QWEN3_REPO_ID = 'onnx-community/Qwen3-0.6B-ONNX';
const GEMMA4_FILENAME = 'gemma-4-E2B-it-gpu.litertlm';

let cachedLiteRtEngine = null;
let cachedQwen3 = null;
let cachedQwen3Device = null;

async function getModelOpfsFile(filename) {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle(OPFS_DIR, { create: false });
  return dir.getFileHandle(filename, { create: false });
}

async function detectShaderF16() {
  try {
    if (!self.navigator?.gpu?.requestAdapter) return { webGpu: false, shaderF16: false };
    const adapter = await self.navigator.gpu.requestAdapter();
    return {
      webGpu: Boolean(adapter),
      shaderF16: Boolean(adapter?.features?.has?.('shader-f16')),
    };
  } catch {
    return { webGpu: false, shaderF16: false };
  }
}

async function unloadModel(modelId) {
  if (!modelId || modelId === 'qwen3-0.6b') {
    if (cachedQwen3) {
      try {
        await cachedQwen3.model.dispose?.();
      } catch {
        // ignore dispose errors
      }
      cachedQwen3 = null;
      cachedQwen3Device = null;
    }
  }
  if (!modelId || modelId === 'gemma-4-e2b') {
    if (cachedLiteRtEngine) {
      try {
        await cachedLiteRtEngine.close?.();
      } catch {
        // ignore close errors
      }
      cachedLiteRtEngine = null;
    }
  }
}

function getSystemHint(language) {
  if (language === 'de') {
    return 'Du bist der NoLa-Assistent für eine Sprachtafel. Antworte kurz und klar auf Deutsch.';
  }
  if (language === 'en') {
    return 'You are the NoLa whiteboard assistant. Answer concisely and clearly.';
  }
  return 'Kamu asisten papan tulis bahasa NoLa. Jawab singkat, jelas, dan langsung siap ditempel ke papan tulis.';
}

async function runGemma4(requestId, prompt, language) {
  const sysHint = getSystemHint(language);

  if (!cachedLiteRtEngine) {
    self.postMessage({ id: requestId, type: 'status', message: 'Membuka model Gemma 4 E2B dari OPFS...' });
    const fileHandle = await getModelOpfsFile(GEMMA4_FILENAME);
    const file = await fileHandle.getFile();

    self.postMessage({ id: requestId, type: 'status', message: 'Memuat runtime LiteRT-LM (WebGPU)...' });
    const mod = await import(/* @vite-ignore */ LITERT_CDN_URL);
    cachedLiteRtEngine = await mod.Engine.create({
      model: file,
      maxNumTokens: 2048,
    });
  }

  self.postMessage({ id: requestId, type: 'status', message: 'Menghasilkan jawaban dengan Gemma 4 E2B...' });
  const chat = await cachedLiteRtEngine.createConversation({
    systemMessage: sysHint,
  });

  try {
    let output = '';
    for await (const chunk of chat.sendMessageStream(prompt)) {
      for (const item of chunk.content ?? []) {
        if (item.type === 'text' && typeof item.text === 'string') {
          output += item.text;
        }
      }
    }
    return { text: output.trim(), modelId: 'gemma-4-e2b', backend: 'webgpu' };
  } finally {
    await chat.close?.();
  }
}

async function runQwen3(requestId, prompt, language) {
  const sysHint = getSystemHint(language);

  if (!cachedQwen3) {
    self.postMessage({ id: requestId, type: 'status', message: 'Memuat runtime Transformers.js...' });
    const mod = await import(/* @vite-ignore */ TRANSFORMERS_CDN_URL);
    mod.env.allowLocalModels = false;
    mod.env.allowRemoteModels = true;
    mod.env.useBrowserCache = true;
    mod.env.cacheKey = TRANSFORMERS_CACHE_NAME;

    const caps = await detectShaderF16();
    const preferredDevice = caps.webGpu && caps.shaderF16 ? 'webgpu' : 'wasm';
    cachedQwen3Device = preferredDevice;

    const onProgress = (evt) => {
      if (!evt) return;
      self.postMessage({
        id: requestId,
        type: 'progress',
        event: {
          status: evt.status,
          file: evt.file,
          loaded: evt.loaded,
          total: evt.total,
        },
      });
    };

    self.postMessage({
      id: requestId,
      type: 'status',
      message:
        preferredDevice === 'webgpu'
          ? 'Memuat Qwen 3 0.6B ke WebGPU (f16)...'
          : 'Memuat Qwen 3 0.6B ke CPU WASM (1-thread, mungkin lambat di HP)...',
    });

    const tokenizer = await mod.AutoTokenizer.from_pretrained(QWEN3_REPO_ID, {
      progress_callback: onProgress,
    });
    const model = await mod.AutoModelForCausalLM.from_pretrained(QWEN3_REPO_ID, {
      dtype: 'q4f16',
      device: preferredDevice,
      progress_callback: onProgress,
    });
    cachedQwen3 = { tokenizer, model };
  }

  self.postMessage({
    id: requestId,
    type: 'status',
    message:
      cachedQwen3Device === 'webgpu'
        ? 'Menghasilkan jawaban dengan Qwen 3 0.6B (WebGPU)...'
        : 'Menghasilkan jawaban dengan Qwen 3 0.6B (CPU WASM)...',
  });

  const inputs = cachedQwen3.tokenizer.apply_chat_template(
    [
      { role: 'system', content: sysHint },
      { role: 'user', content: prompt },
    ],
    {
      tokenize: true,
      add_generation_prompt: true,
      enable_thinking: false,
      return_dict: true,
    }
  );

  const output = await cachedQwen3.model.generate({
    ...inputs,
    max_new_tokens: 160,
    do_sample: true,
    temperature: 0.4,
    top_p: 0.9,
    repetition_penalty: 1.1,
  });

  const decoded = cachedQwen3.tokenizer.decode(
    output.slice(0, [inputs.input_ids.dims[1], null]),
    { skip_special_tokens: true }
  );
  const cleaned = decoded.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  return { text: cleaned, modelId: 'qwen3-0.6b', backend: cachedQwen3Device || 'wasm' };
}

self.addEventListener('message', async (event) => {
  const data = event.data || {};
  const { id, type } = data;

  try {
    if (type === 'unload') {
      await unloadModel(data.modelId);
      self.postMessage({ id, type: 'unloaded' });
      return;
    }

    if (type === 'generate') {
      const { modelId, prompt, language } = data;
      const result =
        modelId === 'gemma-4-e2b'
          ? await runGemma4(id, prompt, language)
          : await runQwen3(id, prompt, language);
      self.postMessage({ id, type: 'result', result });
      return;
    }

    self.postMessage({ id, type: 'error', error: `Perintah worker tidak dikenal: ${String(type)}` });
  } catch (err) {
    self.postMessage({
      id,
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
