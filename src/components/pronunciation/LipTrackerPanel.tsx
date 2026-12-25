'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, ShieldCheck } from 'lucide-react';
import type { LipMetrics } from '@/lib/pronunciation/types';

interface LipTrackerPanelProps {
  onMetricsUpdate?: (metrics: LipMetrics | null) => void;
}

// Verified live HTTP 200 MediaPipe Vision v0.10.18 (0.10.22 returns 404 on CDNs!)
const VISION_CDN_CANDIDATES = [
  {
    module: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs',
    wasm: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm',
  },
  {
    module: 'https://unpkg.com/@mediapipe/tasks-vision@0.10.18/vision_bundle.mjs',
    wasm: 'https://unpkg.com/@mediapipe/tasks-vision@0.10.18/wasm',
  },
];
const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

/**
 * Optional, consent-gated local Lip Tracking using MediaPipe Face Landmarker.
 * - ZERO uploads, ZERO frame storage, strictly local inference.
 * - Secondary articulation cue only — NEVER claimed as primary pronunciation scorer.
 */
export function LipTrackerPanel({ onMetricsUpdate }: LipTrackerPanelProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const prevOpenRef = useRef<number>(0);

  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<LipMetrics | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setEnabled(false);
    setLoading(false);
    setMetrics(null);
    onMetricsUpdate?.(null);
  }, [onMetricsUpdate]);

  useEffect(() => stopCamera, [stopCamera]);

  const startCamera = async () => {
    setError(null);
    setLoading(true);
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        throw new Error('Browser tidak mendukung akses kamera.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } },
        audio: false,
      });
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      // Dynamically load MediaPipe Face Landmarker lazily from verified CDNs with fallback
      type VisionApi = {
        FilesetResolver: { forVisionTasks: (url: string) => Promise<unknown> };
        FaceLandmarker: {
          createFromOptions: (
            fileset: unknown,
            opts: Record<string, unknown>
          ) => Promise<{
            detectForVideo: (
              video: HTMLVideoElement,
              ts: number
            ) => { faceLandmarks?: Array<Array<{ x: number; y: number; z: number }>> };
            close?: () => void;
          }>;
        };
      };

      let vision: VisionApi | null = null;
      let wasmRoot = VISION_CDN_CANDIDATES[0].wasm;
      let lastLoadErr: unknown = null;
      for (const candidate of VISION_CDN_CANDIDATES) {
        try {
          vision = (await import(/* webpackIgnore: true */ candidate.module)) as VisionApi;
          wasmRoot = candidate.wasm;
          break;
        } catch (err) {
          lastLoadErr = err;
        }
      }
      if (!vision) {
        throw new Error(
          lastLoadErr instanceof Error
            ? `Modul pelacak bibir gagal dimuat dari CDN. Cek koneksi internet atau coba browser lain.`
            : 'Gagal memuat MediaPipe Face Landmarker.'
        );
      }

      const fileset = await vision.FilesetResolver.forVisionTasks(wasmRoot);
      let landmarker: Awaited<ReturnType<VisionApi['FaceLandmarker']['createFromOptions']>>;
      try {
        landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'GPU' },
          runningMode: 'VIDEO',
          numFaces: 1,
        });
      } catch {
        // Fallback to CPU delegate on older mobile/laptop GPUs
        landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'CPU' },
          runningMode: 'VIDEO',
          numFaces: 1,
        });
      }

      setEnabled(true);
      setLoading(false);

      const loop = () => {
        const video = videoRef.current;
        if (!streamRef.current || !video) {
          landmarker.close?.();
          return;
        }
        if (video.readyState >= 2) {
          const res = landmarker.detectForVideo(video, performance.now());
          const lm = res.faceLandmarks?.[0];
          if (lm && lm.length > 300) {
            // Key MediaPipe lip landmarks: upper inner (13), lower inner (14), left (61), right (291)
            const top = lm[13];
            const bottom = lm[14];
            const left = lm[61];
            const right = lm[291];
            const lipHeight = Math.hypot(bottom.x - top.x, bottom.y - top.y);
            const lipWidth = Math.max(0.02, Math.hypot(right.x - left.x, right.y - left.y));
            const mar = lipHeight / lipWidth;
            const mouthOpenness = Math.max(0, Math.min(1, mar / 0.65));
            const lipRounding = Math.max(0, Math.min(1, (0.28 - lipWidth) / 0.14));
            const lipSpreading = Math.max(0, Math.min(1, (lipWidth - 0.18) / 0.16));
            const motionEnergy = Math.min(1, Math.abs(mouthOpenness - prevOpenRef.current) * 6);
            prevOpenRef.current = mouthOpenness;

            const next: LipMetrics = {
              mouthOpenness: Number(mouthOpenness.toFixed(2)),
              lipRounding: Number(lipRounding.toFixed(2)),
              lipSpreading: Number(lipSpreading.toFixed(2)),
              mouthAspectRatio: Number(mar.toFixed(2)),
              motionEnergy: Number(motionEnergy.toFixed(2)),
              timestampMs: Math.round(performance.now()),
            };
            setMetrics(next);
            onMetricsUpdate?.(next);
          }
        }
        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);
    } catch (err) {
      stopCamera();
      setError(
        err instanceof Error
          ? err.message
          : 'Izin kamera ditolak atau MediaPipe gagal dimuat.'
      );
    }
  };

  return (
    <div className="rounded-2xl border border-[#E7DFD3] bg-white p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1A33]">
            Pelacak Bentuk Bibir (Opsional)
          </h3>
          <p className="text-[11px] text-[#64748B]">
            100% lokal di browser · panduan tambahan saja
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={enabled ? stopCamera : () => void startCamera()}
          className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition ${
            enabled
              ? 'bg-red-50 text-red-700 hover:bg-red-100'
              : 'bg-[#0B1A33] text-white hover:bg-[#1E293B]'
          }`}
        >
          {enabled ? <CameraOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
          <span>{loading ? 'Memuat...' : enabled ? 'Matikan' : 'Aktifkan Kamera'}</span>
        </button>
      </div>

      {error && (
        <p className="mb-2 rounded-xl bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-800">
          {error}
        </p>
      )}

      <div className="relative overflow-hidden rounded-xl border border-[#EFE7DA] bg-[#FBF6EE]">
        <video
          ref={videoRef}
          muted
          playsInline
          className={`h-36 w-full scale-x-[-1] object-cover ${enabled ? 'block' : 'hidden'}`}
        />
        {!enabled && (
          <div className="flex h-24 flex-col items-center justify-center gap-1 px-4 text-center text-[11px] text-[#64748B]">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>
              Video tidak pernah dikirim atau disimpan ke server. Berguna untuk melihat pembulatan
              bibir (/uː/, /yː/, /øː/).
            </span>
          </div>
        )}
      </div>

      {metrics && (
        <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-[#FBF6EE] p-2">
            <p className="text-[10px] font-bold text-[#64748B]">Terbuka</p>
            <p className="text-sm font-black tabular-nums text-[#0B1A33]">
              {Math.round(metrics.mouthOpenness * 100)}%
            </p>
          </div>
          <div className="rounded-xl bg-[#FBF6EE] p-2">
            <p className="text-[10px] font-bold text-[#64748B]">Membulat</p>
            <p className="text-sm font-black tabular-nums text-[#FF6B1A]">
              {Math.round(metrics.lipRounding * 100)}%
            </p>
          </div>
          <div className="rounded-xl bg-[#FBF6EE] p-2">
            <p className="text-[10px] font-bold text-[#64748B]">Melebar</p>
            <p className="text-sm font-black tabular-nums text-[#165DFC]">
              {Math.round(metrics.lipSpreading * 100)}%
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
