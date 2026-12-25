/**
 * NoLa Dedicated Web Worker — Local Acoustic Phoneme Inference
 * Runs `onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX` completely in the browser
 * via Transformers.js (CDN lazy-loaded only on user opt-in / Start Live Session).
 *
 * Feature detection: uses WebGPU (`q4f16` ~188 MB) if available, otherwise WASM (`q8` ~303 MB).
 * Never requires SharedArrayBuffer or COOP/COEP headers.
 * Raw audio stays strictly in worker memory and is discarded immediately after computing posteriors.
 */

const MODEL_ID = 'onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX';
const TRANSFORMERS_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1';

let tfModule = null;
let model = null;
let processor = null;
let idToToken = null;
let tokenToId = null;
let activeBackend = 'wasm';
let loadingPromise = null;
let aborted = false;

function post(msg) {
  self.postMessage(msg);
}

async function detectWebGpu() {
  try {
    if (typeof navigator === 'undefined' || !('gpu' in navigator) || !navigator.gpu) {
      return false;
    }
    const adapter = await navigator.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

function logSoftmaxRow(row, len) {
  let maxVal = -Infinity;
  for (let i = 0; i < len; i++) {
    if (row[i] > maxVal) maxVal = row[i];
  }
  let sum = 0;
  for (let i = 0; i < len; i++) sum += Math.exp(row[i] - maxVal);
  const logZ = maxVal + Math.log(Math.max(sum, 1e-12));
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) out[i] = row[i] - logZ;
  return out;
}

async function ensureLoaded(preferWebGpu = true) {
  if (model && processor && idToToken) return { backend: activeBackend, modelId: MODEL_ID };
  if (loadingPromise) return loadingPromise;

  aborted = false;
  loadingPromise = (async () => {
    try {
      post({ type: 'status', phase: 'loading_runtime', message: 'Memuat runtime inferensi lokal...' });
      tfModule = await import(/* webpackIgnore: true */ TRANSFORMERS_CDN);
      const { AutoProcessor, AutoModelForCTC, env } = tfModule;

      env.allowLocalModels = false;
      env.useBrowserCache = true;
      // Single-threaded WASM works cleanly without COOP/COEP SharedArrayBuffer headers
      if (env.backends && env.backends.onnx && env.backends.onnx.wasm) {
        env.backends.onnx.wasm.numThreads = 1;
        env.backends.onnx.wasm.proxy = false;
      }

      const hasWebGpu = preferWebGpu && (await detectWebGpu());
      activeBackend = hasWebGpu ? 'webgpu' : 'wasm';
      const dtype = hasWebGpu ? 'q4f16' : 'q8';

      post({
        type: 'status',
        phase: 'loading_model',
        backend: activeBackend,
        modelId: MODEL_ID,
        dtype,
        message: `Mengunduh model fonem (${activeBackend.toUpperCase()} / ${dtype})...`,
      });

      const progressCallback = (info) => {
        if (aborted) return;
        if (info && typeof info.progress === 'number') {
          post({
            type: 'progress',
            file: info.file || '',
            progress: Math.min(100, Math.round(info.progress)),
            loaded: info.loaded || 0,
            total: info.total || 0,
          });
        }
      };

      processor = await AutoProcessor.from_pretrained(MODEL_ID, { progress_callback: progressCallback });
      try {
        model = await AutoModelForCTC.from_pretrained(MODEL_ID, {
          device: activeBackend,
          dtype,
          progress_callback: progressCallback,
        });
      } catch (gpuErr) {
        if (activeBackend === 'webgpu') {
          activeBackend = 'wasm';
          post({
            type: 'status',
            phase: 'fallback_wasm',
            backend: 'wasm',
            message: 'WebGPU tidak tersedia di perangkat ini, beralih ke WASM...',
          });
          model = await AutoModelForCTC.from_pretrained(MODEL_ID, {
            device: 'wasm',
            dtype: 'q8',
            progress_callback: progressCallback,
          });
        } else {
          throw gpuErr;
        }
      }

      // Build vocab maps from HF model config/tokenizer
      const vocabRes = await fetch(`https://huggingface.co/${MODEL_ID}/raw/main/vocab.json`);
      if (!vocabRes.ok) throw new Error('Gagal memuat vocab fonem IPA.');
      tokenToId = await vocabRes.json();
      const maxId = Math.max(...Object.values(tokenToId));
      idToToken = new Array(maxId + 1).fill('');
      for (const [tok, idx] of Object.entries(tokenToId)) {
        idToToken[idx] = tok;
      }

      post({
        type: 'ready',
        backend: activeBackend,
        modelId: MODEL_ID,
        vocabSize: idToToken.length,
      });
      return { backend: activeBackend, modelId: MODEL_ID };
    } catch (err) {
      loadingPromise = null;
      const message = err instanceof Error ? err.message : String(err);
      post({ type: 'error', phase: 'load', message });
      throw err;
    }
  })();

  return loadingPromise;
}

self.addEventListener('message', async (event) => {
  const data = event.data;
  if (!data || typeof data.type !== 'string') return;

  if (data.type === 'init') {
    try {
      await ensureLoaded(data.preferWebGpu !== false);
    } catch {
      // already posted error event
    }
    return;
  }

  if (data.type === 'abort') {
    aborted = true;
    return;
  }

  if (data.type === 'dispose') {
    aborted = true;
    try {
      if (model && typeof model.dispose === 'function') await model.dispose();
    } catch {
      // ignore
    }
    model = null;
    processor = null;
    loadingPromise = null;
    idToToken = null;
    tokenToId = null;
    post({ type: 'disposed' });
    return;
  }

  if (data.type === 'infer') {
    const requestId = data.requestId;
    const t0 = performance.now();
    try {
      await ensureLoaded(data.preferWebGpu !== false);
      const pcmBuffer = data.pcmBuffer;
      if (!(pcmBuffer instanceof ArrayBuffer) || pcmBuffer.byteLength < 512) {
        throw new Error('Buffer audio PCM tidak valid atau terlalu pendek.');
      }
      const samples = new Float32Array(pcmBuffer);
      for (let i = 0; i < samples.length; i++) {
        if (!Number.isFinite(samples[i])) {
          throw new Error('Terdeteksi sampel audio NaN/Infinity.');
        }
      }
      const sampleRate = Number(data.sampleRate) || 16000;
      if (!Number.isFinite(sampleRate) || sampleRate < 4000 || sampleRate > 192000) {
        throw new Error('Sample rate tidak valid.');
      }

      const inputs = await processor(samples, { sampling_rate: sampleRate });
      const outputs = await model(inputs);
      const logitsTensor = outputs.logits;
      const dims = logitsTensor.dims; // [1, T, V]
      const T = dims[1];
      const V = dims[2];
      const rawLogits = logitsTensor.data;

      // Collapse greedy CTC spans + gather compact GOP matrix for target alignment on main side
      const frameDurationSec = samples.length / sampleRate / Math.max(1, T);
      const blankId = 0;
      const spans = [];
      let prevId = -1;
      let cur = null;

      // Also collect per-frame log-probs for target token IDs only (tiny transfer!)
      const targetTokens = Array.isArray(data.targetTokens) ? data.targetTokens : [];
      const targetIds = {};
      for (const tok of targetTokens) {
        if (tokenToId[tok] !== undefined) targetIds[tok] = tokenToId[tok];
      }

      const compactSpans = [];
      for (let t = 0; t < T; t++) {
        const off = t * V;
        const row = rawLogits.subarray(off, off + V);
        const lp = logSoftmaxRow(row, V);
        let bestId = 0;
        let bestLp = -Infinity;
        for (let v = 0; v < V; v++) {
          if (lp[v] > bestLp) { bestLp = lp[v]; bestId = v; }
        }
        const prob = Math.exp(bestLp);

        if (bestId === blankId) {
          if (cur) { spans.push(cur); cur = null; }
          prevId = blankId;
          continue;
        }
        const tok = idToToken[bestId] || '';
        if (!tok || tok === '<s>' || tok === '</s>' || tok === '<unk>' || tok === '<pad>') {
          prevId = bestId;
          continue;
        }
        if (bestId === prevId && cur) {
          cur.endFrame = t;
          cur.probSum += prob;
          cur.count += 1;
          for (const [tKey, tIdx] of Object.entries(targetIds)) {
            cur.targetLpSum[tKey] = (cur.targetLpSum[tKey] || 0) + (lp[tIdx] - bestLp);
          }
        } else {
          if (cur) spans.push(cur);
          const targetLpSum = {};
          for (const [tKey, tIdx] of Object.entries(targetIds)) {
            targetLpSum[tKey] = lp[tIdx] - bestLp;
          }
          cur = {
            token: tok,
            startFrame: t,
            endFrame: t,
            probSum: prob,
            count: 1,
            targetLpSum,
          };
        }
        prevId = bestId;
      }
      if (cur) spans.push(cur);

      for (const s of spans) {
        const avgTargetGopDiff = {};
        for (const [k, sum] of Object.entries(s.targetLpSum)) {
          avgTargetGopDiff[k] = sum / Math.max(1, s.count);
        }
        compactSpans.push({
          token: s.token,
          startFrame: s.startFrame,
          endFrame: s.endFrame,
          avgPosterior: s.probSum / Math.max(1, s.count),
          avgTargetGopDiff,
        });
      }

      const inferenceMs = Math.round(performance.now() - t0);
      post({
        type: 'result',
        requestId,
        modelId: MODEL_ID,
        backend: activeBackend,
        frameDurationSec,
        inferenceMs,
        spans: compactSpans,
      });
    } catch (err) {
      post({
        type: 'error',
        phase: 'infer',
        requestId,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
});
