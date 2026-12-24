'use client';

import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Pause, Play } from 'lucide-react';

interface AnimatedQrPanelProps {
  frames: string[];
  label?: string;
  sublabel?: string;
  size?: number;
  initialFps?: number;
}

export function AnimatedQrPanel({
  frames,
  label,
  sublabel,
  size = 240,
  initialFps = 5,
}: AnimatedQrPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [fps, setFps] = useState(initialFps);

  useEffect(() => {
    setIdx(0);
  }, [frames]);

  useEffect(() => {
    if (paused || frames.length <= 1) return;
    const intervalMs = Math.max(110, Math.round(1000 / fps));
    const timer = window.setInterval(() => {
      setIdx((prev) => (prev + 1) % frames.length);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [paused, frames.length, fps]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const current = frames[idx];
    if (!canvas || !current) return;
    void QRCode.toCanvas(canvas, current, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'L',
      color: {
        dark: '#0B1A33',
        light: '#FFFFFF',
      },
    });
  }, [frames, idx, size]);

  if (frames.length === 0) {
    return (
      <div className="flex h-[240px] w-[240px] items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500">
        Menyiapkan QR WebRTC...
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-2.5">
      {label && <p className="text-center text-xs font-extrabold text-[#0B1A33]">{label}</p>}
      <div className="rounded-2xl border-2 border-[#0B1A33] bg-white p-2 shadow-sm">
        <canvas ref={canvasRef} width={size} height={size} className="block rounded-lg" />
      </div>
      <div className="flex items-center gap-2">
        <span className="rounded-full bg-[#0B1A33] px-2.5 py-0.5 font-mono text-[11px] font-bold text-white">
          Frame {idx + 1}/{frames.length}
        </span>
        {frames.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-slate-300 bg-white px-2.5 text-[11px] font-bold text-[#0B1A33] hover:bg-slate-50"
            >
              {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
              {paused ? 'Putar' : 'Jeda'}
            </button>
            <select
              aria-label="Kecepatan animasi QR"
              value={fps}
              onChange={(e) => setFps(Number(e.target.value))}
              className="h-7 rounded-full border border-slate-300 bg-white px-2 text-[11px] font-bold text-[#0B1A33]"
            >
              <option value={3}>3 FPS</option>
              <option value={5}>5 FPS</option>
              <option value={7}>7 FPS</option>
            </select>
          </>
        )}
      </div>
      {sublabel && <p className="max-w-[260px] text-center text-[11px] text-slate-600">{sublabel}</p>}
    </div>
  );
}
