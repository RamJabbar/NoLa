'use client';

import { useEffect, useRef } from 'react';
import {
  NORMALIZED_VOWEL_REGIONS,
  classifyVowelRegion,
  normalizeVowelPoint,
  type VowelNormalizationStats,
} from '@/lib/pronunciation/dsp/dsp-engine';

export interface LiveVowelPoint {
  f1Hz: number;
  f2Hz: number;
  f0Hz: number | null;
  confidence: number;
  at: number;
}

interface VowelSpaceChartProps {
  currentPoint: LiveVowelPoint | null;
  trail: LiveVowelPoint[];
  targetIpa?: string;
  speakerStats?: VowelNormalizationStats | null;
  dspEngine?: 'rust_wasm' | 'ts_fallback';
}

// Traditional acoustic vowel chart axes: F2 right-to-left (high front left, low back right), F1 top-to-bottom
const F2_MIN = 650;
const F2_MAX = 2600;
const F1_MIN = 200;
const F1_MAX = 950;

function mapX(f2: number, w: number, pad: number): number {
  const ratio = (F2_MAX - Math.max(F2_MIN, Math.min(F2_MAX, f2))) / (F2_MAX - F2_MIN);
  return pad + ratio * (w - pad * 2);
}

function mapY(f1: number, h: number, pad: number): number {
  const ratio = (Math.max(F1_MIN, Math.min(F1_MAX, f1)) - F1_MIN) / (F1_MAX - F1_MIN);
  return pad + ratio * (h - pad * 2);
}

export function VowelSpaceChart({
  currentPoint,
  trail,
  targetIpa,
  speakerStats,
  dspEngine = 'ts_fallback',
}: VowelSpaceChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const normalizedCurrent = currentPoint
    ? {
        ...normalizeVowelPoint(
          currentPoint.f1Hz,
          currentPoint.f2Hz,
          currentPoint.f0Hz,
          speakerStats
        ),
        confidence: currentPoint.confidence,
      }
    : null;

  const classification = normalizedCurrent
    ? classifyVowelRegion(normalizedCurrent.f1Norm, normalizedCurrent.f2Norm)
    : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const w = 380;
    const h = 250;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pad = 28;
    ctx.clearRect(0, 0, w, h);

    // Subtle background grid
    ctx.fillStyle = '#FBF6EE';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#E7DFD3';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const gx = pad + ((w - pad * 2) * i) / 4;
      const gy = pad + ((h - pad * 2) * i) / 4;
      ctx.beginPath();
      ctx.moveTo(gx, pad);
      ctx.lineTo(gx, h - pad);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(pad, gy);
      ctx.lineTo(w - pad, gy);
      ctx.stroke();
    }

    // Axis hints
    ctx.fillStyle = '#64748B';
    ctx.font = '600 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Lidah Depan (/i/)', pad, 16);
    ctx.textAlign = 'right';
    ctx.fillText('Lidah Belakang (/u/)', w - pad, 16);
    ctx.textAlign = 'center';
    ctx.fillText('Rahang Terbuka (/a/)', w / 2, h - 8);

    // Vowel target ellipses
    for (const r of NORMALIZED_VOWEL_REGIONS) {
      const cx = mapX(r.f2Center, w, pad);
      const cy = mapY(r.f1Center, h, pad);
      const rx = (r.f2Radius / (F2_MAX - F2_MIN)) * (w - pad * 2);
      const ry = (r.f1Radius / (F1_MAX - F1_MIN)) * (h - pad * 2);
      const isTarget = targetIpa && (r.ipa === targetIpa || r.ipa.startsWith(targetIpa[0]));

      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(12, rx), Math.max(10, ry), 0, 0, Math.PI * 2);
      ctx.fillStyle = isTarget ? 'rgba(255, 107, 26, 0.20)' : 'rgba(22, 93, 252, 0.06)';
      ctx.fill();
      ctx.strokeStyle = isTarget ? '#FF6B1A' : 'rgba(11, 26, 51, 0.16)';
      ctx.lineWidth = isTarget ? 2 : 1;
      ctx.stroke();

      ctx.fillStyle = isTarget ? '#B94100' : '#475569';
      ctx.font = isTarget ? '700 11px monospace' : '600 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(r.ipa, cx, cy);
    }

    // Real measured acoustic trail
    if (trail.length > 1) {
      ctx.beginPath();
      trail.forEach((pt, idx) => {
        const norm = normalizeVowelPoint(pt.f1Hz, pt.f2Hz, pt.f0Hz, speakerStats);
        const px = mapX(norm.f2Norm, w, pad);
        const py = mapY(norm.f1Norm, h, pad);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = 'rgba(22, 93, 252, 0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Live user vowel dot (strictly from real measured formants)
    if (normalizedCurrent && currentPoint) {
      const ux = mapX(normalizedCurrent.f2Norm, w, pad);
      const uy = mapY(normalizedCurrent.f1Norm, h, pad);
      const alpha = Math.max(0.35, Math.min(1, currentPoint.confidence));

      ctx.beginPath();
      ctx.arc(ux, uy, 11, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(22, 93, 252, ${alpha * 0.22})`;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(ux, uy, 6, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(22, 93, 252, ${alpha})`;
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }, [currentPoint, trail, targetIpa, speakerStats, normalizedCurrent]);

  return (
    <div className="rounded-2xl border border-[#E7DFD3] bg-white p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1A33]">
            Ruang Vokal Real-Time (F1–F2)
          </h3>
          <p className="text-[11px] text-[#64748B]">
            Dinormalisasi per pembicara ({normalizedCurrent?.normalizedBy === 'lobanov' ? 'Lobanov Z-score' : normalizedCurrent?.normalizedBy === 'f0_scale' ? 'Skala F0' : 'Siap kalibrasi'})
          </p>
        </div>
        <span className="rounded-full bg-[#F7F1E6] px-2 py-0.5 text-[10px] font-bold text-[#0B1A33]">
          DSP: {dspEngine === 'rust_wasm' ? 'Rust/WASM' : 'TS Fallback'}
        </span>
      </div>

      <canvas
        ref={canvasRef}
        className="h-auto w-full rounded-xl border border-[#EFE7DA]"
        aria-label="Grafik posisi vokal F1 dan F2 secara real-time berdasarkan pengukuran audio nyata"
      />

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        {currentPoint && classification ? (
          <>
            <span className="font-semibold text-[#0B1A33]">
              Terukur: <span className="font-mono text-[#165DFC]">/{classification.region.ipa}/</span>{' '}
              <span className="text-[#64748B]">
                (F1 {currentPoint.f1Hz} Hz · F2 {currentPoint.f2Hz} Hz)
              </span>
            </span>
            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
              Keyakinan {Math.round(currentPoint.confidence * 100)}%
            </span>
          </>
        ) : (
          <span className="text-[#64748B]">
            Ucapkan vokal bersuara untuk melihat posisi forman aktual (tidak menggunakan animasi acak).
          </span>
        )}
      </div>

      {classification && currentPoint && (
        <p className="mt-1.5 rounded-xl bg-[#FBF6EE] px-3 py-1.5 text-[11px] text-[#475569]">
          {classification.region.tip}
        </p>
      )}
    </div>
  );
}
