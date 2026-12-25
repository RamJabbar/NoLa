'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Eye, Pause, Play } from 'lucide-react';
import {
  ARTICULATION_TARGETS,
  getArticulationTarget,
  type ArticulationTarget,
} from '@/lib/pronunciation/articulation-data';
import type { LipMetrics } from '@/lib/pronunciation/types';

interface ArticulationViewerProps {
  selectedIpa: string;
  onSelectIpa: (ipa: string) => void;
  /** Optional secondary lip estimate from local consent-gated camera. */
  cameraLipMetrics?: LipMetrics | null;
}

const COMPARE_PRESETS: Array<{ label: string; pair: [string, string]; note: string }> = [
  {
    label: 'Tür vs Tier',
    pair: ['yː', 'iː'],
    note: 'Lidah tetap di depan! Cuma bibir yang membulat (Tür) vs melebar (Tier).',
  },
  {
    label: 'sheep vs ship',
    pair: ['iː', 'ɪ'],
    note: 'sheep lidah lebih tinggi & tegang; ship turun sedikit dan lebih rileks.',
  },
  {
    label: 'schön vs a',
    pair: ['øː', 'a'],
    note: 'Bandingkan bibir bulat depan (schön) vs rahang terbuka lebar (a).',
  },
  {
    label: 'ng vs th',
    pair: ['ŋ', 'θ'],
    note: 'ng mengalirkan udara lewat hidung; th menyelipkan ujung lidah di gigi.',
  },
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function interpolateTarget(a: ArticulationTarget, b: ArticulationTarget, t: number) {
  return {
    tongueTipX: lerp(a.tongueTipX, b.tongueTipX, t),
    tongueTipY: lerp(a.tongueTipY, b.tongueTipY, t),
    tongueBodyX: lerp(a.tongueBodyX, b.tongueBodyX, t),
    tongueBodyY: lerp(a.tongueBodyY, b.tongueBodyY, t),
    jawOpen: lerp(a.jawOpen, b.jawOpen, t),
    lipRounding: lerp(a.lipRounding, b.lipRounding, t),
    lipOpen: lerp(a.lipOpen, b.lipOpen, t),
    nasal: t < 0.5 ? a.nasal : b.nasal,
    voiced: t < 0.5 ? a.voiced : b.voiced,
  };
}

/**
 * Studio-grade Animated Sagittal Vocal-Tract Viewer.
 * Replaces primitive 3D boxes/spheres with a crystal-clear, 60 FPS anatomical cross-section
 * showing smooth tongue/jaw/lip morphing, velum/nasal opening, airflow streamlines,
 * vocal-fold vibration, and 1-click contrast comparison (e.g. Tür /yː/ vs Tier /iː/).
 */
export function ArticulationViewer({
  selectedIpa,
  onSelectIpa,
  cameraLipMetrics,
}: ArticulationViewerProps) {
  const activeTarget = getArticulationTarget(selectedIpa);
  const [compareIdx, setCompareIdx] = useState<number | null>(null);
  const [playingCompare, setPlayingCompare] = useState(false);

  // Smooth animation state interpolated via requestAnimationFrame
  const prevTargetRef = useRef<ArticulationTarget>(activeTarget);
  const animStartRef = useRef<number>(0);
  const [pose, setPose] = useState(() => interpolateTarget(activeTarget, activeTarget, 1));
  const [flowPhase, setFlowPhase] = useState(0);

  // Auto-cycle contrast pair when "Bandingkan" animation is playing
  useEffect(() => {
    if (compareIdx === null || !playingCompare) return;
    const preset = COMPARE_PRESETS[compareIdx];
    const timer = window.setInterval(() => {
      const nextIpa = selectedIpa === preset.pair[0] ? preset.pair[1] : preset.pair[0];
      onSelectIpa(nextIpa);
    }, 1700);
    return () => window.clearInterval(timer);
  }, [compareIdx, playingCompare, selectedIpa, onSelectIpa]);

  // Smooth morph transition whenever target phoneme changes
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      prevTargetRef.current = activeTarget;
      setPose(interpolateTarget(activeTarget, activeTarget, 1));
      return;
    }

    const from = prevTargetRef.current;
    animStartRef.current = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const elapsed = now - animStartRef.current;
      const rawT = Math.min(1, elapsed / 420);
      // Smooth cubic ease-out
      const t = 1 - Math.pow(1 - rawT, 3);
      setPose(interpolateTarget(from, activeTarget, t));
      setFlowPhase((now * 0.004) % 1);
      if (rawT < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        prevTargetRef.current = activeTarget;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [activeTarget]);

  // Anatomical SVG coordinate mapping inside 440 x 260 sagittal profile
  const jawDrop = pose.jawOpen * 26;
  const lipProtrude = pose.lipRounding * 18;
  const lipGap = 7 + pose.lipOpen * 24;

  // Tongue spline points
  const tTipX = 114 + pose.tongueTipX * 92;
  const tTipY = 178 - pose.tongueTipY * 86;
  const tDorsX = 166 + pose.tongueBodyX * 114;
  const tDorsY = 184 - pose.tongueBodyY * 94;
  const tBackX = 290 + pose.tongueBodyX * 10;
  const tBackY = 118 + (1 - pose.tongueBodyY) * 26;

  const lipCenterX = 88 - lipProtrude;
  const upperLipY = 116;
  const lowerLipY = 116 + lipGap + jawDrop * 0.45;

  // Optional subtle blend indicator from live camera lips (blue guide bar outside lips)
  const camOpenHeight = cameraLipMetrics ? 10 + cameraLipMetrics.mouthOpenness * 34 : 0;

  return (
    <div className="rounded-3xl border border-[#E7DFD3] bg-white p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-[#0B1A33]">
            Cara Gerak Mulut &amp; Lidah
          </h3>
          <p className="text-xs text-[#64748B]">
            Lihat posisi lidah, bibir, dan aliran udara untuk setiap bunyi sulit.
          </p>
        </div>

        {/* Plain-language label pill showing current sound */}
        <div className="inline-flex items-center gap-2 rounded-full border border-[#FFD7BE] bg-[#FFF3EB] px-3 py-1">
          <span className="font-mono text-sm font-black text-[#B94100]">/{activeTarget.ipa}/</span>
          <span className="text-xs font-bold text-[#7C2D12]">
            {activeTarget.label.replace(/^[^ ]+\s*/, '')}
          </span>
        </div>
      </div>

      {/* Main High-Clarity Anatomical Cross-Section */}
      <div className="flex justify-center overflow-hidden rounded-2xl border border-[#EFE7DA] bg-gradient-to-b from-[#FBF6EE] to-[#F6EFE3] px-2 py-1">
        <svg
          viewBox="0 0 440 260"
          className="h-auto max-h-[290px] w-full max-w-[500px]"
          role="img"
          aria-label={`Diagram penampang artikulasi untuk bunyi ${activeTarget.ipa}`}
        >
          <defs>
            <linearGradient id="nolaTongueGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FF7A38" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#D9481E" stopOpacity="0.88" />
            </linearGradient>
            <linearGradient id="nolaSkinGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FDF8F2" />
              <stop offset="100%" stopColor="#EDE2D3" />
            </linearGradient>
            <linearGradient id="nolaOralBg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3B1D24" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#3B1D24" stopOpacity="0.06" />
            </linearGradient>
          </defs>

          {/* Subtle anatomical head silhouette */}
          <path
            d="M 105 24 C 175 4, 290 12, 344 68 C 366 94, 368 158, 358 242 L 138 242 C 118 222, 108 198, 104 176 L 90 164 C 82 156, 82 146, 90 140 L 84 128 L 86 112 L 64 98 C 58 92, 62 82, 74 72 L 96 52 Z"
            fill="url(#nolaSkinGrad)"
            stroke="#CBBBA6"
            strokeWidth="2"
          />

          {/* Nasal cavity */}
          <path
            d="M 102 68 C 142 36, 232 32, 278 58 C 304 72, 314 96, 312 126 L 274 106 C 254 88, 224 78, 180 78 C 146 78, 124 84, 104 86 Z"
            fill={pose.nasal ? 'rgba(22, 93, 252, 0.18)' : 'rgba(11, 26, 51, 0.05)'}
            stroke={pose.nasal ? '#165DFC' : '#94A3B8'}
            strokeWidth={pose.nasal ? '2' : '1.2'}
            strokeDasharray={pose.nasal ? '0' : '4 3'}
          />

          {/* Oral cavity interior shading */}
          <path
            d={`M 102 92 C 142 82, 228 80, 276 102 L 320 126 L 320 228 L 116 228 L 104 ${140 + jawDrop * 0.6} Z`}
            fill="url(#nolaOralBg)"
          />

          {/* Throat / Pharynx tube */}
          <path
            d="M 294 126 C 318 134, 326 168, 326 232"
            fill="none"
            stroke="#94A3B8"
            strokeWidth="2"
            strokeLinecap="round"
          />

          {/* Hard palate & alveolar ridge */}
          <path
            d="M 118 96 C 142 78, 206 76, 256 90"
            fill="none"
            stroke="#0B1A33"
            strokeWidth="6"
            strokeLinecap="round"
          />

          {/* Soft palate / velum (lowers for nasal sounds like /ŋ/) */}
          <path
            d={
              pose.nasal
                ? 'M 254 90 Q 272 114 274 134'
                : 'M 254 90 Q 278 96 296 104'
            }
            fill="none"
            stroke={pose.nasal ? '#165DFC' : '#334155'}
            strokeWidth="5.5"
            strokeLinecap="round"
          />

          {/* Airflow streamlines (visual teaching cue!) */}
          <path
            d={`M 304 206 C 304 164, 286 122, 228 110 C 174 98, 122 108, ${lipCenterX - 28} ${upperLipY + lipGap * 0.5}`}
            fill="none"
            stroke={pose.voiced ? '#10B981' : '#165DFC'}
            strokeWidth="2.5"
            strokeDasharray="6 8"
            strokeDashoffset={-flowPhase * 28}
            opacity="0.72"
            strokeLinecap="round"
          />
          {pose.nasal && (
            <path
              d="M 296 174 C 296 122, 276 74, 212 60 C 158 48, 108 62, 54 68"
              fill="none"
              stroke="#165DFC"
              strokeWidth="2.5"
              strokeDasharray="6 8"
              strokeDashoffset={-flowPhase * 28}
              opacity="0.88"
              strokeLinecap="round"
            />
          )}

          {/* Upper & lower teeth */}
          <rect
            x="105"
            y="96"
            width="11"
            height="19"
            rx="3"
            fill="#FFFFFF"
            stroke="#0B1A33"
            strokeWidth="1.8"
          />
          <rect
            x={105 + pose.jawOpen * 3}
            y={122 + jawDrop * 0.72}
            width="11"
            height="18"
            rx="3"
            fill="#FFFFFF"
            stroke="#0B1A33"
            strokeWidth="1.8"
          />

          {/* Tongue (smooth anatomical gradient curve) */}
          <path
            d={`M 118 ${186 + jawDrop * 0.42}
                C ${tTipX - 18} ${tTipY + 12}, ${tTipX} ${tTipY}, ${tDorsX - 20} ${tDorsY}
                C ${tDorsX + 20} ${tDorsY - 2}, ${tBackX - 16} ${tBackY}, ${tBackX} ${tBackY + 16}
                L ${tBackX} 230
                L 124 230 Z`}
            fill="url(#nolaTongueGrad)"
            stroke="#9A2B0E"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {/* Tongue highlight ridge */}
          <path
            d={`M ${tTipX + 4} ${tTipY + 6} Q ${tDorsX - 12} ${tDorsY + 6} ${tBackX - 26} ${tBackY + 16}`}
            fill="none"
            stroke="#FFD6C2"
            strokeWidth="3"
            strokeLinecap="round"
            opacity="0.7"
          />

          {/* Jaw floor line */}
          <path
            d={`M 96 ${158 + jawDrop * 0.78} Q 178 ${212 + jawDrop * 0.9} 290 218`}
            fill="none"
            stroke="#786C5F"
            strokeWidth="2.5"
            strokeLinecap="round"
          />

          {/* Upper & lower lips (visibly protrude for rounded vowels /yː/, /øː/, /uː/) */}
          <ellipse
            cx={lipCenterX}
            cy={upperLipY}
            rx={11 + pose.lipRounding * 7}
            ry={8.5}
            fill="#E85D3C"
            stroke="#7C2D12"
            strokeWidth="1.8"
          />
          <ellipse
            cx={lipCenterX}
            cy={lowerLipY}
            rx={11 + pose.lipRounding * 7}
            ry={9}
            fill="#E85D3C"
            stroke="#7C2D12"
            strokeWidth="1.8"
          />

          {/* Optional live camera lip-opening bar (clearly separated from tongue!) */}
          {cameraLipMetrics && (
            <g>
              <line
                x1="46"
                y1={upperLipY}
                x2="46"
                y2={upperLipY + camOpenHeight}
                stroke="#165DFC"
                strokeWidth="5"
                strokeLinecap="round"
              />
              <text x="20" y={upperLipY - 10} fontSize="9.5" fill="#165DFC" fontWeight="700">
                Kamera
              </text>
            </g>
          )}

          {/* Vocal folds indicator at larynx */}
          <g transform="translate(310, 212)">
            {pose.voiced && (
              <circle r="13" fill="#10B981" opacity={0.18 + flowPhase * 0.14} />
            )}
            <circle
              r="7.5"
              fill={pose.voiced ? '#10B981' : '#CBD5E1'}
              stroke="#0B1A33"
              strokeWidth="1.8"
            />
          </g>

          {/* Direct clean Indonesian callout labels */}
          <text x="150" y="64" fontSize="10" fill={pose.nasal ? '#165DFC' : '#64748B'} fontWeight="700">
            {pose.nasal ? 'Udara keluar lewat hidung' : 'Rongga hidung tertutup'}
          </text>
          <text x="180" y="102" fontSize="9.5" fill="#0B1A33" fontWeight="700">
            Langit-langit
          </text>
          <text x="172" y="218" fontSize="10.5" fill="#FFFFFF" fontWeight="800">
            Lidah
          </text>
          <text x="330" y="215" fontSize="9.5" fill="#334155" fontWeight="700">
            {pose.voiced ? 'Bergetar' : 'Tanpa getar'}
          </text>
          <text x="16" y={lowerLipY + 26} fontSize="9.5" fill="#7C2D12" fontWeight="700">
            {pose.lipRounding > 0.6
              ? 'Bibir bulat maju'
              : pose.lipRounding < 0.2
                ? 'Bibir melebar'
                : 'Bibir rileks'}
          </text>
        </svg>
      </div>

      {/* Plain-language instruction card */}
      <p className="mt-3 rounded-2xl bg-[#FBF6EE] px-4 py-2.5 text-sm leading-relaxed text-[#1E293B]">
        <strong className="text-[#B94100]">Tips cepat:</strong> {activeTarget.instructionId}
      </p>

      {/* One-Click Pair Comparison (HIGH IMPACT learning feature!) */}
      <div className="mt-3">
        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#64748B]">
          <ArrowLeftRight className="h-3.5 w-3.5 text-[#FF6B1A]" />
          Bandingkan Gerak Dua Bunyi (Otomatis)
        </p>
        <div className="flex flex-wrap gap-1.5">
          {COMPARE_PRESETS.map((preset, idx) => {
            const active = compareIdx === idx;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  if (active) {
                    setPlayingCompare((p) => !p);
                  } else {
                    setCompareIdx(idx);
                    setPlayingCompare(true);
                    onSelectIpa(preset.pair[0]);
                  }
                }}
                className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition ${
                  active
                    ? 'border-[#0B1A33] bg-[#0B1A33] text-white'
                    : 'border-[#E7DFD3] bg-white text-[#0B1A33] hover:bg-[#FFF3EB]'
                }`}
              >
                {active && playingCompare ? (
                  <Pause className="h-3 w-3 text-[#FF6B1A]" />
                ) : (
                  <Play className="h-3 w-3 text-[#FF6B1A]" />
                )}
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>
        {compareIdx !== null && (
          <p className="mt-1.5 text-xs font-medium text-[#165DFC]">
            {COMPARE_PRESETS[compareIdx].note}
          </p>
        )}
      </div>

      {/* Sound picker strip */}
      <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
        {ARTICULATION_TARGETS.map((item) => {
          const active = item.ipa === activeTarget.ipa;
          return (
            <button
              key={item.ipa}
              type="button"
              onClick={() => {
                setPlayingCompare(false);
                setCompareIdx(null);
                onSelectIpa(item.ipa);
              }}
              className={`shrink-0 rounded-full border px-3 py-1 font-mono text-xs font-bold transition ${
                active
                  ? 'border-[#FF6B1A] bg-[#FF6B1A] text-white'
                  : 'border-[#E7DFD3] bg-[#FBF6EE] text-[#0B1A33] hover:bg-[#FFF3EB]'
              }`}
            >
              /{item.ipa}/
            </button>
          );
        })}
      </div>

      {/* Honest scientific note */}
      <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-[#64748B]">
        <Eye className="h-3.5 w-3.5 shrink-0" />
        <span>
          Diagram ini adalah <strong>contoh posisi target</strong> (bukan pelacakan lidah lewat kamera).
        </span>
      </p>
    </div>
  );
}
