'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Cpu, Download, HardDrive, Trash2, X } from 'lucide-react';
import type { AiModelRecord } from '@/lib/offline/db';
import {
  detectAiDeviceCapabilities,
  downloadModelToOpfs,
  getInstalledModels,
  ON_DEVICE_MODELS,
  removeOnDeviceModel,
  setActiveOnDeviceModel,
  type DeviceAiCapabilities,
  type OnDeviceModelId,
} from '@/lib/offline/on-device-ai';

interface OnDeviceAiModalProps {
  open: boolean;
  onClose: () => void;
  onChange?: () => void;
}

export function OnDeviceAiModal({ open, onClose, onChange }: OnDeviceAiModalProps) {
  const [caps, setCaps] = useState<DeviceAiCapabilities | null>(null);
  const [installed, setInstalled] = useState<AiModelRecord[]>([]);
  const [downloadingId, setDownloadingId] = useState<OnDeviceModelId | null>(null);
  const [progress, setProgress] = useState<{ percent: number; loadedMb: number; totalMb: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const reload = async () => {
    const [c, list] = await Promise.all([detectAiDeviceCapabilities(), getInstalledModels()]);
    setCaps(c);
    setInstalled(list);
  };

  useEffect(() => {
    if (open) {
      setError(null);
      void reload();
    }
  }, [open]);

  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!open || !mounted) return null;

  const startDownload = async (id: OnDeviceModelId) => {
    setError(null);
    setDownloadingId(id);
    setProgress({ percent: 0, loadedMb: 0, totalMb: 0 });
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      await downloadModelToOpfs({
        modelId: id,
        signal: ac.signal,
        onProgress: ({ loadedBytes, totalBytes, percent }) => {
          setProgress({
            percent,
            loadedMb: Math.round(loadedBytes / 1024 / 1024),
            totalMb: Math.round(totalBytes / 1024 / 1024),
          });
        },
      });
      await reload();
      onChange?.();
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'Gagal mengunduh model AI dari Hugging Face.');
      }
    } finally {
      setDownloadingId(null);
      setProgress(null);
      abortRef.current = null;
    }
  };

  const handleActivate = async (id: OnDeviceModelId) => {
    await setActiveOnDeviceModel(id);
    await reload();
    onChange?.();
  };

  const handleRemove = async (id: OnDeviceModelId) => {
    await removeOnDeviceModel(id);
    await reload();
    onChange?.();
  };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-3 backdrop-blur-xs sm:p-4">
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-3xl border border-[#E5DFD5] bg-[#FFFCF7] p-4 shadow-2xl sm:p-5">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[#0B1A33]">
              AI On-Device (Opsional · Hugging Face)
            </h2>
            <p className="text-xs text-slate-600">
              Diunduh langsung dari Hugging Face ke browser (OPFS/Cache). Tidak membebani Vercel &amp; tetap bisa dipakai offline. Jika perangkat terbatas, tidak wajib diunduh.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {caps && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold">
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 ${
                caps.webGpu ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
              }`}
            >
              <Cpu className="h-3 w-3" />
              {caps.webGpu
                ? caps.shaderF16
                  ? 'WebGPU f16 Siap'
                  : 'WebGPU (tanpa f16)'
                : 'WebGPU Tidak Tersedia'}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
              <HardDrive className="h-3 w-3" />
              {caps.storageFreeMb !== null ? `Ruang: ~${caps.storageFreeMb} MB` : 'Penyimpanan: cek browser'}
            </span>
            {caps.deviceMemoryGb !== null && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                RAM: ~{caps.deviceMemoryGb} GB
              </span>
            )}
          </div>
        )}

        {caps?.isMobile && (
          <div className="mb-3 flex items-start gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-[11px] leading-relaxed text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <p className="font-extrabold">Peringatan Perangkat HP (Browser)</p>
              <p className="mt-0.5">
                Berbeda dengan aplikasi native seperti <strong>Model Garden / AI Edge Gallery</strong> yang memakai <em>mmap</em> &amp; NPU langsung, browser HP membatasi RAM per tab (~1,5–2 GB meski HP RAM besar) dan tanpa <code>shader-f16</code> model berjalan di CPU WASM 1-thread. Inferensi sudah dipindah ke Web Worker agar UI tidak beku, tetapi di HP tetap disarankan memakai <strong>AI ADK (cloud)</strong> atau <strong>parser lokal instan</strong>.
              </p>
            </div>
          </div>
        )}

        {error && (
          <p className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
            {error}
          </p>
        )}

        <div className="space-y-3">
          {ON_DEVICE_MODELS.map((spec) => {
            const rec = installed.find((m) => m.id === spec.id && m.installed);
            const isDownloading = downloadingId === spec.id;
            const unsupportedWebGpu = spec.requiresWebGpu && caps && !caps.webGpu;

            return (
              <div
                key={spec.id}
                className={`rounded-2xl border p-3.5 ${
                  rec?.active ? 'border-[#165DFC] bg-blue-50/40' : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-extrabold text-[#0B1A33]">{spec.name}</p>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        ~{spec.approxSizeMb} MB
                      </span>
                      {rec?.active && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-[#165DFC] px-2 py-0.5 text-[10px] font-bold text-white">
                          <Check className="h-2.5 w-2.5" /> Aktif
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">{spec.subtitle}</p>
                    <p className="mt-1 font-mono text-[10px] text-slate-500">
                      {spec.runtimeLabel} · {spec.repoId}
                    </p>
                  </div>
                </div>

                {unsupportedWebGpu && (
                  <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                    Membutuhkan WebGPU (mis. Chrome/Edge terbaru). Disarankan memakai Qwen 3 0.6B atau parser lokal bawaan.
                  </p>
                )}

                {isDownloading && progress && (
                  <div className="mt-2.5 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-[#0B1A33]">
                      <span>
                        Mengunduh... {progress.loadedMb} / {progress.totalMb || spec.approxSizeMb} MB
                      </span>
                      <span>{progress.percent}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-[#165DFC] transition-all"
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="text-[11px] font-bold text-red-600 hover:underline"
                    >
                      Batalkan unduhan
                    </button>
                  </div>
                )}

                {!isDownloading && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {!rec ? (
                      <button
                        type="button"
                        disabled={Boolean(downloadingId) || Boolean(unsupportedWebGpu)}
                        onClick={() => void startDownload(spec.id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[#0B1A33] px-3 text-xs font-bold text-white hover:bg-[#162D54] disabled:opacity-40"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download dari Hugging Face
                      </button>
                    ) : (
                      <>
                        {!rec.active && (
                          <button
                            type="button"
                            onClick={() => void handleActivate(spec.id)}
                            className="inline-flex h-8 items-center gap-1 rounded-xl bg-[#165DFC] px-3 text-xs font-bold text-white hover:bg-blue-700"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Aktifkan
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleRemove(spec.id)}
                          className="inline-flex h-8 items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700 hover:bg-red-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Hapus Cache ({Math.round(rec.sizeBytes / 1024 / 1024)} MB)
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <p className="mt-3 text-[11px] text-slate-500">
          Model berjalan di <strong>Web Worker</strong> terpisah agar tampilan tetap responsif &amp; bisa dibatalkan. Tanpa download model pun, papan tetap mendukung <strong>parser lokal instan</strong> dan <strong>AI ADK (online)</strong>.
        </p>
      </div>
    </div>,
    document.body
  );
}
