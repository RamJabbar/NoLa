'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  NORMALIZED_VOWEL_REGIONS,
  classifyVowelRegion,
  normalizeVowelPoint,
  type VowelNormalizationStats,
  type VowelTargetRegion,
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

// Clean percentage mapping for beginner horizontal sliders (0% = left, 100% = right)
const TONGUE_F2_HIGH = 2420; // Depan (/iː/)
const TONGUE_F2_LOW = 780; // Belakang (/uː/)
const JAW_F1_LOW = 250; // Rapat (/iː/, /uː/)
const JAW_F1_HIGH = 860; // Lebar (/a/)

// Small label offsets for expert F1–F2 chart so neighboring IPA symbols never collide
const EXPERT_LABEL_OFFSETS: Record<string, { dx: number; dy: number }> = {
  'øː': { dx: -8, dy: -8 },
  ə: { dx: 8, dy: 9 },
  ʊ: { dx: 0, dy: -6 },
  ɔ: { dx: 0, dy: 8 },
  ɪ: { dx: -4, dy: 2 },
};

function clampPct(val: number): number {
  return Math.max(2, Math.min(98, val));
}

function f2ToTonguePct(f2: number): number {
  return clampPct(((TONGUE_F2_HIGH - f2) / (TONGUE_F2_HIGH - TONGUE_F2_LOW)) * 100);
}

function f1ToJawPct(f1: number): number {
  return clampPct(((f1 - JAW_F1_LOW) / (JAW_F1_HIGH - JAW_F1_LOW)) * 100);
}

function findTargetRegion(targetIpa?: string): VowelTargetRegion | null {
  if (!targetIpa) return null;
  return (
    NORMALIZED_VOWEL_REGIONS.find((r) => r.ipa === targetIpa) ??
    NORMALIZED_VOWEL_REGIONS.find((r) => r.ipa.startsWith(targetIpa[0])) ??
    null
  );
}

function buildActionHint(
  f1Norm: number,
  f2Norm: number,
  target: VowelTargetRegion | null,
  nearest: VowelTargetRegion
): { badge: string; tone: string; hint: string } {
  if (!target) {
    return {
      badge: `Terdeteksi /${nearest.ipa}/`,
      tone: 'bg-blue-50 text-blue-800',
      hint: nearest.tip,
    };
  }

  const df1 = (f1Norm - target.f1Center) / target.f1Radius;
  const df2 = (f2Norm - target.f2Center) / target.f2Radius;
  const dist = Math.hypot(df1, df2);

  if (dist <= 1.15) {
    return {
      badge: 'Pas!',
      tone: 'bg-emerald-50 text-emerald-800',
      hint: `Posisi vokalmu sudah dekat dengan target /${target.ipa}/. Pertahankan ya!`,
    };
  }

  const cues: string[] = [];
  // Higher F2 = more front (left on track); lower F2 = more back (right on track)
  if (df2 > 0.9) cues.push('Tarik lidah sedikit ke belakang');
  else if (df2 < -0.9) cues.push('Majukan lidah sedikit ke depan');

  // Higher F1 = more open jaw (right on track); lower F1 = more closed (left on track)
  if (df1 > 0.9) cues.push('tutup sedikit rahang');
  else if (df1 < -0.9) cues.push('buka mulut sedikit lebih lebar');

  const rawHint =
    cues.length > 0
      ? `${cues.join(' dan ')}.`.replace(/^./, (c) => c.toUpperCase())
      : `Sedikit lagi mendekati /${target.ipa}/ — ${target.tip}`;

  return {
    badge: dist <= 2.0 ? 'Hampir pas' : 'Geser sedikit',
    tone: dist <= 2.0 ? 'bg-amber-50 text-amber-900' : 'bg-[#FFF3EB] text-[#B94100]',
    hint: rawHint,
  };
}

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
  const [showExpertMap, setShowExpertMap] = useState(false);

  const normalizedCurrent = useMemo(() => {
    if (!currentPoint) return null;
    return {
      ...normalizeVowelPoint(
        currentPoint.f1Hz,
        currentPoint.f2Hz,
        currentPoint.f0Hz,
        speakerStats
      ),
      confidence: currentPoint.confidence,
    };
  }, [currentPoint, speakerStats]);

  const classification = useMemo(
    () =>
      normalizedCurrent
        ? classifyVowelRegion(normalizedCurrent.f1Norm, normalizedCurrent.f2Norm)
        : null,
    [normalizedCurrent]
  );

  const targetRegion = useMemo(() => findTargetRegion(targetIpa), [targetIpa]);

  const tongueRange = targetRegion
    ? {
        left: f2ToTonguePct(targetRegion.f2Center + targetRegion.f2Radius),
        right: f2ToTonguePct(targetRegion.f2Center - targetRegion.f2Radius),
      }
    : null;

  const jawRange = targetRegion
    ? {
        left: f1ToJawPct(targetRegion.f1Center - targetRegion.f1Radius),
        right: f1ToJawPct(targetRegion.f1Center + targetRegion.f1Radius),
      }
    : null;

  const liveTonguePct = normalizedCurrent ? f2ToTonguePct(normalizedCurrent.f2Norm) : null;
  const liveJawPct = normalizedCurrent ? f1ToJawPct(normalizedCurrent.f1Norm) : null;

  const coaching =
    normalizedCurrent && classification
      ? buildActionHint(
          normalizedCurrent.f1Norm,
          normalizedCurrent.f2Norm,
          targetRegion,
          classification.region
        )
      : null;

  // Expert acoustic F1–F2 canvas only renders when expanded (progressive disclosure)
  useEffect(() => {
    if (!showExpertMap) return;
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

    ctx.fillStyle = '#FBF6EE';
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#EAE2D6';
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

    ctx.fillStyle = '#64748B';
    ctx.font = '600 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Lidah Depan (/iː/)', pad, 16);
    ctx.textAlign = 'right';
    ctx.fillText('Lidah Belakang (/uː/)', w - pad, 16);
    ctx.textAlign = 'center';
    ctx.fillText('Rahang Terbuka (/a/)', w / 2, h - 8);

    // Draw ellipses first, labels in a second pass so labels stay legible above overlapping zones
    for (const r of NORMALIZED_VOWEL_REGIONS) {
      const cx = mapX(r.f2Center, w, pad);
      const cy = mapY(r.f1Center, h, pad);
      const rx = (r.f2Radius / (F2_MAX - F2_MIN)) * (w - pad * 2);
      const ry = (r.f1Radius / (F1_MAX - F1_MIN)) * (h - pad * 2);
      const isTarget = targetRegion?.ipa === r.ipa;

      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(12, rx), Math.max(10, ry), 0, 0, Math.PI * 2);
      ctx.fillStyle = isTarget ? 'rgba(255, 107, 26, 0.20)' : 'rgba(22, 93, 252, 0.05)';
      ctx.fill();
      ctx.strokeStyle = isTarget ? '#FF6B1A' : 'rgba(11, 26, 51, 0.14)';
      ctx.lineWidth = isTarget ? 2 : 1;
      ctx.stroke();
    }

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

    for (const r of NORMALIZED_VOWEL_REGIONS) {
      const offset = EXPERT_LABEL_OFFSETS[r.ipa] ?? { dx: 0, dy: 0 };
      const cx = mapX(r.f2Center, w, pad) + offset.dx;
      const cy = mapY(r.f1Center, h, pad) + offset.dy;
      const isTarget = targetRegion?.ipa === r.ipa;

      ctx.fillStyle = isTarget ? '#B94100' : '#475569';
      ctx.font = isTarget ? '700 11px monospace' : '600 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(r.ipa, cx, cy);
    }

    if (normalizedCurrent && currentPoint) {
      const ux = mapX(normalizedCurrent.f2Norm, w, pad);
      const uy = mapY(normalizedCurrent.f1Norm, h, pad);
      const alpha = Math.max(0.4, Math.min(1, currentPoint.confidence));

      ctx.beginPath();
      ctx.arc(ux, uy, 10, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(22, 93, 252, ${alpha * 0.22})`;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(ux, uy, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(22, 93, 252, ${alpha})`;
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }, [showExpertMap, currentPoint, trail, targetRegion, speakerStats, normalizedCurrent]);

  return (
    <div className="rounded-3xl border border-[#E7DFD3] bg-white p-4 sm:p-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-black text-[#0B1A33]">
            Posisi Lidah &amp; Rahang
          </h3>
          <p className="text-xs text-[#64748B]">
            Titik biru bergerak mengikuti suara aslimu secara langsung.
          </p>
        </div>

        {targetRegion ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FFD7BE] bg-[#FFF3EB] px-2.5 py-1 text-xs font-bold text-[#B94100] whitespace-nowrap">
            Target <span className="font-mono font-black">/{targetRegion.ipa}/</span>
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full bg-[#F7F1E6] px-2.5 py-1 text-[11px] font-bold text-[#475569]">
            Target vokal
          </span>
        )}
      </div>

      {/* Simple Beginner Live Guide Bars (100% real F1/F2 DSP data) */}
      <div className="mt-4 space-y-4">
        {/* Track 1: Tongue front <-> back (F2) */}
        <div className="rounded-2xl border border-[#EFE7DA] bg-[#FBF6EE]/70 px-3.5 py-3">
          <div className="mb-2 flex items-center justify-between gap-2 text-xs">
            <span className="font-extrabold text-[#0B1A33]">Posisi Lidah</span>
            <span className="text-[11px] font-semibold text-[#64748B]">
              {liveTonguePct === null
                ? 'Menunggu suara'
                : liveTonguePct < 36
                  ? 'Di depan'
                  : liveTonguePct > 64
                    ? 'Di belakang'
                    : 'Di tengah'}
            </span>
          </div>

          <div className="relative h-5 rounded-full bg-[#EAE2D6]">
            {tongueRange && (
              <div
                className="absolute inset-y-0.5 rounded-full border border-[#FF6B1A]/70 bg-[#FF6B1A]/25 transition-all duration-300"
                style={{
                  left: `${tongueRange.left}%`,
                  width: `${Math.max(10, tongueRange.right - tongueRange.left)}%`,
                }}
                aria-hidden="true"
              />
            )}
            {liveTonguePct !== null && (
              <div
                className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#165DFC] shadow-md transition-all duration-150"
                style={{ left: `${liveTonguePct}%` }}
                aria-label="Posisi lidah terukur dari audio"
              />
            )}
          </div>

          <div className="mt-1.5 flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
            <span>Depan (/i/)</span>
            <span>Belakang (/u/)</span>
          </div>
        </div>

        {/* Track 2: Mouth / Jaw closed <-> open (F1) */}
        <div className="rounded-2xl border border-[#EFE7DA] bg-[#FBF6EE]/70 px-3.5 py-3">
          <div className="mb-2 flex items-center justify-between gap-2 text-xs">
            <span className="font-extrabold text-[#0B1A33]">Bukaan Mulut</span>
            <span className="text-[11px] font-semibold text-[#64748B]">
              {liveJawPct === null
                ? 'Menunggu suara'
                : liveJawPct < 34
                  ? 'Rapat'
                  : liveJawPct > 64
                    ? 'Terbuka lebar'
                    : 'Sedang'}
            </span>
          </div>

          <div className="relative h-5 rounded-full bg-[#EAE2D6]">
            {jawRange && (
              <div
                className="absolute inset-y-0.5 rounded-full border border-[#FF6B1A]/70 bg-[#FF6B1A]/25 transition-all duration-300"
                style={{
                  left: `${jawRange.left}%`,
                  width: `${Math.max(10, jawRange.right - jawRange.left)}%`,
                }}
                aria-hidden="true"
              />
            )}
            {liveJawPct !== null && (
              <div
                className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#165DFC] shadow-md transition-all duration-150"
                style={{ left: `${liveJawPct}%` }}
                aria-label="Bukaan rahang terukur dari audio"
              />
            )}
          </div>

          <div className="mt-1.5 flex items-center justify-between text-[11px] font-semibold text-[#64748B]">
            <span>Rapat (/i, u/)</span>
            <span>Lebar (/a/)</span>
          </div>
        </div>
      </div>

      {/* Compact color legend */}
      <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] font-semibold text-[#64748B]">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-full border border-[#FF6B1A]/70 bg-[#FF6B1A]/25" />
          Zona target
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-[#165DFC]" />
          Suaramu sekarang
        </span>
      </div>

      {/* Plain coaching feedback */}
      {currentPoint && classification && coaching ? (
        <div className="mt-3 rounded-2xl border border-[#EFE7DA] bg-[#FBF6EE] px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${coaching.tone}`}>
              {coaching.badge}
            </span>
            <span className="text-[11px] font-semibold text-[#475569]">
              Mirip <span className="font-mono font-bold text-[#165DFC]">/{classification.region.ipa}/</span> · Yakin{' '}
              {Math.round(currentPoint.confidence * 100)}%
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-[#1E293B]">{coaching.hint}</p>
        </div>
      ) : (
        <p className="mt-3 rounded-2xl bg-[#FBF6EE] px-3.5 py-2.5 text-xs leading-relaxed text-[#64748B]">
          Ucapkan bunyi vokal saat mikrofon aktif — titik biru akan berpindah mengikuti frekuensi suara aslimu.
          {!targetRegion && (
            <> Pilih bunyi vokal (mis. <span className="font-mono whitespace-nowrap">/iː/</span>,{' '}
            <span className="font-mono whitespace-nowrap">/yː/</span>, atau{' '}
            <span className="font-mono whitespace-nowrap">/uː/</span>) untuk menampilkan zona target oranye.</>
          )}
        </p>
      )}

      {/* Progressive disclosure: full acoustic F1–F2 vowel chart for teachers / judges */}
      <div className="mt-3 border-t border-[#EFE7DA] pt-3">
        <button
          type="button"
          onClick={() => setShowExpertMap((prev) => !prev)}
          className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-left text-xs font-bold text-[#334155] transition hover:bg-[#FBF6EE]"
          aria-expanded={showExpertMap}
        >
          <span>Lihat Peta Fonem Lengkap (F1–F2 · Mode Guru/Juri)</span>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[#64748B] transition-transform ${
              showExpertMap ? 'rotate-180' : ''
            }`}
          />
        </button>

        {showExpertMap && (
          <div className="mt-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
              <span>
                Normalisasi:{' '}
                <strong className="text-[#0B1A33]">
                  {normalizedCurrent?.normalizedBy === 'lobanov'
                    ? 'Lobanov Z-score'
                    : normalizedCurrent?.normalizedBy === 'f0_scale'
                      ? 'Skala F0'
                      : 'Siap kalibrasi'}
                </strong>
              </span>
              <span className="rounded-full bg-[#F7F1E6] px-2 py-0.5 text-[10px] font-bold text-[#0B1A33]">
                DSP: {dspEngine === 'rust_wasm' ? 'Rust/WASM' : 'TS Fallback'}
              </span>
            </div>

            <canvas
              ref={canvasRef}
              className="h-auto w-full rounded-xl border border-[#EFE7DA]"
              aria-label="Grafik posisi vokal F1 dan F2 secara real-time berdasarkan pengukuran audio nyata"
            />

            {currentPoint && (
              <p className="text-[11px] font-medium text-[#64748B]">
                Terukur aktual: <span className="font-mono text-[#0B1A33]">F1 {currentPoint.f1Hz} Hz</span> ·{' '}
                <span className="font-mono text-[#0B1A33]">F2 {currentPoint.f2Hz} Hz</span>
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
