'use client';

import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, RefreshCw } from 'lucide-react';
import { QrFrameAssembler, type FrameProgress, type SignalingPacket } from '@/lib/offline/qr-codec';

interface QrVideoScannerProps {
  expectedType: 'offer' | 'answer';
  onDecoded: (packet: SignalingPacket) => void;
  onError?: (message: string) => void;
  active?: boolean;
}

export function QrVideoScanner({
  expectedType,
  onDecoded,
  onError,
  active = true,
}: QrVideoScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const assemblerRef = useRef(new QrFrameAssembler());
  const doneRef = useRef(false);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [progress, setProgress] = useState<FrameProgress | null>(null);
  const [camError, setCamError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    doneRef.current = false;
    assemblerRef.current.reset();
    setProgress(null);
    setCamError(null);

    let stream: MediaStream | null = null;
    let rafId = 0;
    let cancelled = false;
    let lastScanMs = 0;

    const handleRaw = (raw: string) => {
      if (doneRef.current || !raw) return;
      const res = assemblerRef.current.ingest(raw);
      if (res.accepted && res.progress) {
        setProgress(res.progress);
      }
      if (res.done && !doneRef.current) {
        doneRef.current = true;
        void assemblerRef.current
          .decode()
          .then((pkt) => {
            if (pkt.t !== expectedType) {
              doneRef.current = false;
              assemblerRef.current.reset();
              setProgress(null);
              const msg =
                expectedType === 'offer'
                  ? 'QR yang dipindai bukan QR dari Guru.'
                  : 'QR yang dipindai bukan QR Balasan dari Siswa.';
              setCamError(msg);
              onError?.(msg);
              return;
            }
            onDecoded(pkt);
          })
          .catch((err) => {
            doneRef.current = false;
            assemblerRef.current.reset();
            setProgress(null);
            const msg = err instanceof Error ? err.message : 'Gagal membaca QR WebRTC.';
            setCamError(msg);
            onError?.(msg);
          });
      }
    };

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const loop = (now: number) => {
          if (cancelled || doneRef.current) return;
          if (now - lastScanMs >= 75 && video.readyState >= 2) {
            lastScanMs = now;
            const canvas = canvasRef.current;
            if (canvas) {
              const w = video.videoWidth || 320;
              const h = video.videoHeight || 240;
              if (canvas.width !== w) canvas.width = w;
              if (canvas.height !== h) canvas.height = h;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, w, h);
                const imgData = ctx.getImageData(0, 0, w, h);
                const code = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
                if (code?.data) handleRaw(code.data);
              }
            }
          }
          rafId = requestAnimationFrame(loop);
        };
        rafId = requestAnimationFrame(loop);
      } catch (err) {
        const msg =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Izin kamera ditolak. Izinkan akses kamera di browser untuk memindai QR.'
            : 'Kamera tidak dapat diakses. Pastikan tidak sedang dipakai aplikasi lain.';
        setCamError(msg);
        onError?.(msg);
      }
    };

    void start();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [active, facing, expectedType, onDecoded, onError]);

  return (
    <div className="flex w-full flex-col items-center gap-2.5">
      <div className="relative aspect-[4/3] w-full max-w-[320px] overflow-hidden rounded-2xl border-2 border-[#0B1A33] bg-slate-950">
        <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
        <canvas ref={canvasRef} className="hidden" />
        <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-dashed border-[#FF6B1A]/90" />
        <button
          type="button"
          onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}
          aria-label="Ganti kamera depan/belakang"
          className="absolute right-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {progress ? (
        <div className="w-full max-w-[320px] space-y-1">
          <div className="flex items-center justify-between text-[11px] font-bold text-[#0B1A33]">
            <span>
              Membaca QR: {progress.received}/{progress.total} frame
            </span>
            <span>{progress.percent}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-[#165DFC] transition-all"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>
      ) : (
        <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
          <Camera className="h-3.5 w-3.5 text-[#165DFC]" aria-hidden="true" />
          Arahkan kamera ke QR animasi {expectedType === 'offer' ? 'Guru' : 'Siswa'}...
        </p>
      )}

      {camError && (
        <p className="max-w-[320px] rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-center text-[11px] font-semibold text-red-700">
          {camError}
        </p>
      )}
    </div>
  );
}
