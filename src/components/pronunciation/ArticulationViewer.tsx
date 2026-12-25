'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Pause, Play } from 'lucide-react';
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
    note: 'Lidah tetap tinggi di depan! Cuma bibir yang membulat maju (Tür) vs melebar (Tier).',
  },
  {
    label: 'sheep vs ship',
    pair: ['iː', 'ɪ'],
    note: 'sheep lidah lebih tinggi & tegang; ship turun sedikit dan lebih rileks.',
  },
  {
    label: 'schön vs a',
    pair: ['øː', 'a'],
    note: 'Bandingkan bibir bulat depan (schön) vs rahang terbuka lebar & lidah datar (a).',
  },
  {
    label: 'ng vs th',
    pair: ['ŋ', 'θ'],
    note: 'ng menutup belakang mulut & membuka jalur hidung; th menyelipkan ujung lidah di antara gigi.',
  },
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

interface InterpolatedPose {
  tongueTipX: number;
  tongueTipY: number;
  tongueBodyX: number;
  tongueBodyY: number;
  jawOpen: number;
  lipRounding: number;
  lipOpen: number;
  velumOpen: number;
  voiced: boolean;
  nasal: boolean;
  ipa: string;
}

function makePose(t: ArticulationTarget): InterpolatedPose {
  return {
    tongueTipX: t.tongueTipX,
    tongueTipY: t.tongueTipY,
    tongueBodyX: t.tongueBodyX,
    tongueBodyY: t.tongueBodyY,
    jawOpen: t.jawOpen,
    lipRounding: t.lipRounding,
    lipOpen: t.lipOpen,
    velumOpen: t.nasal ? 1 : 0,
    voiced: t.voiced,
    nasal: t.nasal,
    ipa: t.ipa,
  };
}

function interpolatePose(
  a: InterpolatedPose,
  b: ArticulationTarget,
  t: number
): InterpolatedPose {
  return {
    tongueTipX: lerp(a.tongueTipX, b.tongueTipX, t),
    tongueTipY: lerp(a.tongueTipY, b.tongueTipY, t),
    tongueBodyX: lerp(a.tongueBodyX, b.tongueBodyX, t),
    tongueBodyY: lerp(a.tongueBodyY, b.tongueBodyY, t),
    jawOpen: lerp(a.jawOpen, b.jawOpen, t),
    lipRounding: lerp(a.lipRounding, b.lipRounding, t),
    lipOpen: lerp(a.lipOpen, b.lipOpen, t),
    velumOpen: lerp(a.velumOpen, b.nasal ? 1 : 0, t),
    voiced: t < 0.5 ? a.voiced : b.voiced,
    nasal: t < 0.5 ? a.nasal : b.nasal,
    ipa: b.ipa,
  };
}

/** Prevents IPA tokens like /iː/ from splitting across lines on narrow mobile screens. */
function renderInstructionWithNoWrapIpa(text: string) {
  const parts = text.split(/(\/[^/\s]+\/)/g);
  return parts.map((part, i) =>
    part.startsWith('/') && part.endsWith('/') ? (
      <span key={i} className="font-mono font-bold text-[#0B1A33] whitespace-nowrap">
        {part}
      </span>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}

/**
 * Clean Editorial Sagittal Vocal-Tract Viewer (facing left, IPA phonetic reference).
 * Tight viewBox keeps the head & tongue large on 360px phones; plain Indonesian status
 * chips live below the illustration instead of cramped side callout labels.
 */
export function ArticulationViewer({
  selectedIpa,
  onSelectIpa,
  cameraLipMetrics,
}: ArticulationViewerProps) {
  const activeTarget = getArticulationTarget(selectedIpa);
  const [compareIdx, setCompareIdx] = useState<number | null>(null);
  const [playingCompare, setPlayingCompare] = useState(false);

  const currentPoseRef = useRef<InterpolatedPose>(makePose(activeTarget));
  const [pose, setPose] = useState<InterpolatedPose>(() => makePose(activeTarget));
  const [flowPhase, setFlowPhase] = useState(0);

  useEffect(() => {
    if (compareIdx === null || !playingCompare) return;
    const preset = COMPARE_PRESETS[compareIdx];
    const timer = window.setInterval(() => {
      const nextIpa = selectedIpa === preset.pair[0] ? preset.pair[1] : preset.pair[0];
      onSelectIpa(nextIpa);
    }, 1800);
    return () => window.clearInterval(timer);
  }, [compareIdx, playingCompare, selectedIpa, onSelectIpa]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      const next = makePose(activeTarget);
      currentPoseRef.current = next;
      setPose(next);
      return;
    }

    const from = currentPoseRef.current;
    const start = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const rawT = Math.min(1, (now - start) / 420);
      const t = 1 - Math.pow(1 - rawT, 3);
      const next = interpolatePose(from, activeTarget, t);
      currentPoseRef.current = next;
      setPose(next);
      if (rawT < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [activeTarget]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let raf = 0;
    const loop = (now: number) => {
      setFlowPhase((now * 0.0022) % 1);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // --- REFINED SAGITTAL GEOMETRY (tight viewBox="70 10 278 268", facing left) ---
  const jawDrop = pose.jawOpen * 23;
  const lipProtrude = pose.lipRounding * 8.5; // restrained, natural rounding (no duck beak)
  const lipGap = 4.5 + pose.lipOpen * 16;

  // Lip landmarks
  const upperLipX = 117 - lipProtrude;
  const upperLipY = 148 - pose.lipRounding * 1.5;
  const lowerLipX = 118.5 - lipProtrude * 0.88 + jawDrop * 0.14;
  const lowerLipY = upperLipY + lipGap + jawDrop * 0.56;

  // Chin & lower mandible
  const chinX = 128 + jawDrop * 0.25;
  const chinY = 202 + jawDrop * 0.68;
  const jawCornerY = 224 + jawDrop * 0.3;

  // Incisors
  const upperToothX = 138;
  const upperToothY = 135;
  const lowerToothX = 138 + jawDrop * 0.18;
  const lowerToothY = 156 + jawDrop * 0.72;

  // Velum / soft palate + uvula
  const velumEndX = 247 + (1 - pose.velumOpen) * 16;
  const velumEndY = 122 + pose.velumOpen * 24;
  const velumCtrlX = 234 + (1 - pose.velumOpen) * 13;
  const velumCtrlY = 104 + pose.velumOpen * 9;

  // --- SLENDER, NATURAL TONGUE CONTOUR (no bloated blob) ---
  const isInterdental = pose.ipa === 'θ' || pose.ipa === 'ð';
  const tipX = isInterdental
    ? 130.5
    : 141 + pose.tongueTipX * 44;
  const tipY = isInterdental
    ? 148.5 + jawDrop * 0.34
    : Math.max(125, 184 + jawDrop * 0.38 - pose.tongueTipY * 50);

  const bladeX = isInterdental ? 154 : tipX + 24 + pose.tongueBodyX * 10;
  const bladeY = isInterdental
    ? 147.5 + jawDrop * 0.25
    : Math.max(121, Math.min(tipY - 2, 182 + jawDrop * 0.3 - pose.tongueTipY * 46));

  const dorsX = 180 + pose.tongueBodyX * 64;
  const dorsY = Math.max(119, 189 + jawDrop * 0.28 - pose.tongueBodyY * 62);

  const backX = 243 + pose.tongueBodyX * 20;
  const backY = Math.max(126, 194 + jawDrop * 0.18 - pose.tongueBodyY * 54);

  const rootX = 261 - pose.tongueBodyX * 6;
  const rootY = 232;

  const baseFrontX = 152 + jawDrop * 0.22;
  const baseFrontY = 190 + jawDrop * 0.56;
  const baseMidX = 204 + jawDrop * 0.1;
  const baseMidY = 228 + jawDrop * 0.18;

  const tonguePath = [
    `M ${baseFrontX} ${baseFrontY}`,
    isInterdental
      ? `C ${baseFrontX - 10} ${tipY + 18}, ${tipX + 6} ${tipY + 7}, ${tipX} ${tipY + 1}`
      : `C ${baseFrontX - 6} ${tipY + 16}, ${tipX - 6} ${tipY + 6}, ${tipX} ${tipY}`,
    isInterdental
      ? `C ${tipX - 1} ${tipY - 5}, ${bladeX - 12} ${bladeY - 5}, ${bladeX} ${bladeY}`
      : `C ${tipX + 8} ${tipY - 7}, ${bladeX - 8} ${bladeY - 4}, ${bladeX} ${bladeY}`,
    `C ${bladeX + 16} ${bladeY - 5}, ${dorsX - 22} ${dorsY - 4}, ${dorsX} ${dorsY}`,
    `C ${dorsX + 24} ${dorsY + 2}, ${backX - 11} ${backY - 5}, ${backX} ${backY + 9}`,
    `C ${backX + 11} ${backY + 30}, ${rootX + 7} ${rootY - 20}, ${rootX} ${rootY}`,
    `Q ${baseMidX} ${baseMidY + 12}, ${baseFrontX} ${baseFrontY}`,
    'Z',
  ].join(' ');

  // Continuous human profile silhouette
  const headPath = [
    'M 218 22',
    'C 164 22, 130 46, 122 80', // forehead
    'L 111 98', // nasal bridge
    'C 99 116, 94 124, 99 130', // refined nose tip
    'C 103 135, 117 134, 122 134', // underside of nose
    `C 122 139, 121 142, ${upperLipX} ${upperLipY - 3}`, // philtrum
    `C ${upperLipX - 4.5} ${upperLipY + 1}, ${upperLipX - 2} ${upperLipY + 6.5}, ${upperLipX + 7} ${upperLipY + 6.5}`, // upper lip
    `C ${upperLipX + 16} ${upperLipY + 6.5}, 136 146, 146 144`, // inner upper lip
    `L 146 ${156 + jawDrop * 0.66}`, // front mouth cavity edge
    `C 136 ${lowerLipY - 4}, ${lowerLipX + 14} ${lowerLipY - 4}, ${lowerLipX + 6} ${lowerLipY - 3.5}`, // inner lower lip
    `C ${lowerLipX - 3} ${lowerLipY - 3}, ${lowerLipX - 4} ${lowerLipY + 6}, ${lowerLipX + 7} ${lowerLipY + 10}`, // lower lip
    `C 122 ${lowerLipY + 16}, ${chinX - 7} ${chinY - 10}, ${chinX} ${chinY}`, // chin
    `C ${chinX + 10} ${chinY + 14}, 170 ${jawCornerY}, 202 ${jawCornerY + 12}`, // jaw underside
    'L 204 282', // front neck
    'L 314 282', // back neck base
    'C 312 248, 318 218, 326 196', // nape
    'C 342 154, 344 104, 328 68', // back skull
    'C 310 30, 268 22, 218 22', // crown
    'Z',
  ].join(' ');

  // Soft muted hair silhouette so profile reads immediately as a calm human head
  const hairPath = [
    'M 122 80',
    'C 124 44, 162 18, 220 18',
    'C 278 18, 322 40, 336 86',
    'C 344 114, 342 150, 329 184',
    'L 319 180',
    'C 324 148, 320 118, 304 98',
    'C 288 78, 266 64, 232 58',
    'C 192 52, 152 58, 128 76',
    'Z',
  ].join(' ');

  // Oral-pharyngeal cavity (soft warm plum so it reads as friendly anatomy, not a black cave)
  const cavityPath = [
    'M 136 144',
    'C 136 128, 147 117, 166 107',
    'C 191 95, 231 93, 258 101',
    'C 279 109, 290 128, 290 156',
    'L 292 280',
    'L 257 280',
    'L 257 238',
    `C 224 236, 178 228, 152 ${190 + jawDrop * 0.56}`,
    `L 136 ${162 + jawDrop * 0.7}`,
    'Z',
  ].join(' ');

  const lipLabel =
    pose.lipRounding > 0.6
      ? 'Bibir bulat maju'
      : pose.lipOpen > 0.65
        ? 'Bibir terbuka'
        : pose.lipRounding < 0.2
          ? 'Bibir melebar'
          : 'Bibir rileks';

  const camOpenHeight = cameraLipMetrics ? 6 + cameraLipMetrics.mouthOpenness * 30 : 0;

  return (
    <div className="rounded-3xl border border-[#E7DFD3] bg-white p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-black text-[#0B1A33]">
            Cara Gerak Mulut &amp; Lidah
          </h3>
          <p className="text-xs text-[#64748B]">
            Ilustrasi samping posisi lidah, langit-langit, bibir, dan aliran udara.
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-full border border-[#FFD7BE] bg-[#FFF3EB] px-3 py-1 whitespace-nowrap">
          <span className="font-mono text-sm font-black text-[#B94100]">/{activeTarget.ipa}/</span>
          <span className="text-xs font-bold text-[#7C2D12]">
            {activeTarget.label.replace(/^[^ ]+\s*/, '')}
          </span>
        </div>
      </div>

      {/* Tight-framed Anatomical Illustration (huge & crisp on 360px phones) */}
      <div className="relative flex justify-center overflow-hidden rounded-2xl border border-[#EFE7DA] bg-gradient-to-b from-[#FAF5EC] to-[#F1E8DA]">
        {cameraLipMetrics && (
          <span className="absolute left-2.5 top-2.5 rounded-full border border-[#165DFC]/25 bg-white/90 px-2 py-0.5 text-[10px] font-bold text-[#165DFC]">
            Kamera: bukaan bibir aktif
          </span>
        )}
        <svg
          viewBox="68 8 286 270"
          className="h-auto max-h-[270px] w-full max-w-[350px]"
          role="img"
          aria-label={`Diagram penampang samping anatomi mulut dan lidah untuk bunyi ${activeTarget.ipa}`}
        >
          <defs>
            <linearGradient id="nolaHeadSkinV4" x1="0.1" y1="0" x2="0.9" y2="1">
              <stop offset="0%" stopColor="#F8E4D3" />
              <stop offset="100%" stopColor="#E9CBB2" />
            </linearGradient>
            <linearGradient id="nolaCavityGradV4" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#653841" />
              <stop offset="100%" stopColor="#3F2129" />
            </linearGradient>
            <linearGradient id="nolaTongueV4" x1="0" y1="0" x2="0.2" y2="1">
              <stop offset="0%" stopColor="#EB938C" />
              <stop offset="65%" stopColor="#D4716B" />
              <stop offset="100%" stopColor="#B85652" />
            </linearGradient>
            <linearGradient id="nolaPalateV4" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#F2E2D0" />
              <stop offset="100%" stopColor="#DDC3AA" />
            </linearGradient>
            <clipPath id="nolaFrameClip">
              <rect x="68" y="8" width="286" height="270" />
            </clipPath>
          </defs>

          <g clipPath="url(#nolaFrameClip)">
            {/* 1. Head silhouette */}
            <path
              d={headPath}
              fill="url(#nolaHeadSkinV4)"
              stroke="#A9866D"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />

            {/* Soft hair cap so profile immediately reads human */}
            <path d={hairPath} fill="#1E293B" opacity="0.88" />

            {/* Subtle eyebrow & calm closed eye arc */}
            <path
              d="M 129 88 Q 140 83 151 87"
              fill="none"
              stroke="#334155"
              strokeWidth="2.1"
              strokeLinecap="round"
              opacity="0.72"
            />
            <path
              d="M 131 99 Q 140 103 149 99"
              fill="none"
              stroke="#475569"
              strokeWidth="1.6"
              strokeLinecap="round"
              opacity="0.7"
            />

            {/* Nostril & ear hint */}
            <path
              d="M 105 126 C 109 128, 114 128, 118 126"
              fill="none"
              stroke="#B48C70"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
            <path
              d="M 282 128 C 292 124, 298 134, 295 148 C 293 158, 285 161, 282 154"
              fill="#EACAB0"
              stroke="#B89072"
              strokeWidth="1.3"
              strokeLinecap="round"
              opacity="0.78"
            />

            {/* 2. Oral-pharyngeal cavity */}
            <path d={cavityPath} fill="url(#nolaCavityGradV4)" />

            {/* 3. Nasal cavity */}
            <path
              d="M 128 120 C 145 100, 178 83, 212 83 C 240 83, 259 93, 268 112 L 253 106 C 232 97, 198 95, 160 105 C 144 110, 134 115, 129 120 Z"
              fill={pose.nasal ? 'rgba(59, 130, 246, 0.30)' : '#73444D'}
              stroke={pose.nasal ? '#2563EB' : '#966A70'}
              strokeWidth={pose.nasal ? '1.8' : '1'}
              strokeLinejoin="round"
            />

            {/* 4. Hard palate & alveolar ridge */}
            <path
              d="M 136 131 C 138 123, 145 115, 154 115 C 160 115, 163 112, 169 109 C 186 101, 211 99, 232 104 L 230 95 C 203 90, 175 93, 151 105 C 138 111, 132 119, 130 131 Z"
              fill="url(#nolaPalateV4)"
              stroke="#8B684E"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />

            {/* 5. Soft palate / velum + uvula */}
            <path
              d={`M 230 100 Q ${velumCtrlX} ${velumCtrlY} ${velumEndX} ${velumEndY} C ${velumEndX + 4} ${velumEndY + 7}, ${velumEndX - 4} ${velumEndY + 11}, ${velumEndX - 6} ${velumEndY + 3} Q ${velumCtrlX - 4} ${velumCtrlY + 7} 226 105 Z`}
              fill={pose.nasal ? '#60A5FA' : '#E7ACA4'}
              stroke={pose.nasal ? '#1D4ED8' : '#9E5454'}
              strokeWidth="1.2"
              strokeLinejoin="round"
            />

            {/* 6. Epiglottis */}
            <path
              d="M 268 242 Q 273 222 271 206 Q 266 213 264 235 Z"
              fill="#D4847E"
              stroke="#8F4344"
              strokeWidth="1"
            />

            {/* 7. Upper & lower incisors */}
            <path
              d={`M ${upperToothX} ${upperToothY - 3} C ${upperToothX + 4} ${upperToothY - 5}, ${upperToothX + 9} ${upperToothY - 3}, ${upperToothX + 9} ${upperToothY + 1} L ${upperToothX + 8.5} ${upperToothY + 11.5} C ${upperToothX + 5.5} ${upperToothY + 15}, ${upperToothX + 1} ${upperToothY + 14}, ${upperToothX} ${upperToothY + 10.5} Z`}
              fill="#FFFFFF"
              stroke="#94A3B8"
              strokeWidth="1.1"
            />
            <path
              d={`M ${lowerToothX} ${lowerToothY + 11} L ${lowerToothX + 1} ${lowerToothY + 1} C ${lowerToothX + 3} ${lowerToothY - 2}, ${lowerToothX + 7.5} ${lowerToothY - 1}, ${lowerToothX + 8.5} ${lowerToothY + 2} L ${lowerToothX + 8.5} ${lowerToothY + 13} Z`}
              fill="#FFFFFF"
              stroke="#94A3B8"
              strokeWidth="1.1"
            />

            {/* 8. Refined matte-editorial tongue muscle */}
            <path
              d={tonguePath}
              fill="url(#nolaTongueV4)"
              stroke="#8A3E3F"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path
              d={`M ${tipX + 4} ${tipY + 3.5} C ${bladeX - 5} ${bladeY + 2.5}, ${dorsX - 18} ${dorsY + 2.5}, ${dorsX + 12} ${dorsY + 5}`}
              fill="none"
              stroke="#F9CFC8"
              strokeWidth="2.2"
              strokeLinecap="round"
              opacity="0.7"
            />

            {/* Soft muted outer lip vermilion */}
            <path
              d={`M ${upperLipX - 2} ${upperLipY + 1} C ${upperLipX + 3} ${upperLipY - 3}, ${upperLipX + 11} ${upperLipY - 1.5}, ${upperLipX + 15} ${upperLipY + 5.5} C ${upperLipX + 9} ${upperLipY + 6.5}, ${upperLipX + 2} ${upperLipY + 6.5}, ${upperLipX - 2} ${upperLipY + 1} Z`}
              fill="#C97470"
              opacity="0.88"
            />
            <path
              d={`M ${lowerLipX - 1.5} ${lowerLipY + 1} C ${lowerLipX + 4.5} ${lowerLipY - 4}, ${lowerLipX + 12} ${lowerLipY - 3}, ${lowerLipX + 16} ${lowerLipY + 2} C ${lowerLipX + 10} ${lowerLipY + 8.5}, ${lowerLipX + 2} ${lowerLipY + 7.5}, ${lowerLipX - 1.5} ${lowerLipY + 1} Z`}
              fill="#C97470"
              opacity="0.88"
            />

            {/* 9. Animated airflow streamlines */}
            <path
              d={`M 274 264 C 274 204, 276 144, 230 123 C 194 106, 156 115, ${Math.max(76, upperLipX - 28)} ${upperLipY + (lowerLipY - upperLipY) * 0.45}`}
              fill="none"
              stroke={pose.voiced ? '#34D399' : '#38BDF8'}
              strokeWidth="2.3"
              strokeDasharray="6 8"
              strokeDashoffset={-flowPhase * 28}
              opacity="0.85"
              strokeLinecap="round"
            />
            {pose.nasal && (
              <path
                d="M 274 230 C 276 162, 266 112, 222 93 C 184 78, 148 94, 96 123"
                fill="none"
                stroke="#60A5FA"
                strokeWidth="2.5"
                strokeDasharray="6 8"
                strokeDashoffset={-flowPhase * 28}
                opacity="0.95"
                strokeLinecap="round"
              />
            )}

            {/* 10. Vocal folds inside larynx */}
            <g transform="translate(274, 256)">
              {pose.voiced && (
                <circle r={11 + Math.sin(flowPhase * Math.PI * 2) * 2.5} fill="#10B981" opacity="0.28" />
              )}
              <path
                d="M -9 0 Q 0 -5.5 9 0 Q 0 5.5 -9 0 Z"
                fill={pose.voiced ? '#10B981' : '#94A3B8'}
                stroke="#0B1A33"
                strokeWidth="1.1"
              />
            </g>

            {/* Optional external lip opening bar from local camera */}
            {cameraLipMetrics && (
              <line
                x1="82"
                y1={upperLipY}
                x2="82"
                y2={upperLipY + camOpenHeight}
                stroke="#165DFC"
                strokeWidth="4"
                strokeLinecap="round"
              />
            )}
          </g>
        </svg>
      </div>

      {/* Crisp live status legend below illustration (replaces cramped mobile SVG labels) */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EFE7DA] bg-[#FBF6EE] px-2.5 py-1 text-[#7C2D12]">
          <span className="h-2 w-2 rounded-full bg-[#C97470]" />
          {lipLabel}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EFE7DA] bg-[#FBF6EE] px-2.5 py-1 text-[#7A3535]">
          <span className="h-2 w-2 rounded-full bg-[#D4716B]" />
          Lidah
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
            pose.nasal
              ? 'border-blue-200 bg-blue-50 text-blue-800'
              : 'border-[#EFE7DA] bg-[#FBF6EE] text-[#475569]'
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${pose.nasal ? 'bg-blue-500' : 'bg-[#966A70]'}`} />
          {pose.nasal ? 'Udara lewat hidung' : 'Jalur hidung tertutup'}
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
            pose.voiced
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-[#EFE7DA] bg-[#FBF6EE] text-[#475569]'
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${pose.voiced ? 'bg-emerald-500' : 'bg-slate-400'}`} />
          Pita suara: {pose.voiced ? 'bergetar' : 'tidak bergetar'}
        </span>
      </div>

      {/* Plain-language instruction card */}
      <p className="mt-3 rounded-2xl bg-[#FBF6EE] px-3.5 py-2.5 text-xs leading-relaxed text-[#1E293B] sm:px-4 sm:text-sm">
        <strong className="text-[#B94100]">Tips cepat:</strong>{' '}
        {renderInstructionWithNoWrapIpa(activeTarget.instructionId)}
      </p>

      {/* One-Click Pair Comparison */}
      <div className="mt-3">
        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#64748B]">
          <ArrowLeftRight className="h-3.5 w-3.5 text-[#FF6B1A]" />
          Bandingkan Gerak Dua Bunyi
        </p>
        <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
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
                className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-bold transition whitespace-nowrap ${
                  active
                    ? 'border-[#0B1A33] bg-[#0B1A33] text-white'
                    : 'border-[#E7DFD3] bg-white text-[#0B1A33] hover:bg-[#FFF3EB]'
                }`}
              >
                {active && playingCompare ? (
                  <Pause className="h-3 w-3 shrink-0 text-[#FF6B1A]" />
                ) : (
                  <Play className="h-3 w-3 shrink-0 text-[#FF6B1A]" />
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
                setCompareIdx(null);
                setPlayingCompare(false);
                onSelectIpa(item.ipa);
              }}
              className={`shrink-0 rounded-full border px-3 py-1 font-mono text-xs font-bold transition whitespace-nowrap ${
                active
                  ? 'border-[#FF6B1A] bg-[#FF6B1A] text-white'
                  : 'border-[#E7DFD3] bg-white text-[#334155] hover:border-[#0B1A33]/30'
              }`}
            >
              /{item.ipa}/
            </button>
          );
        })}
      </div>

      <p className="mt-2.5 text-[11px] leading-relaxed text-[#64748B]">
        Catatan: Diagram menampilkan posisi artikulasi referensi fonetik IPA (bukan rekaman posisi lidah dari kamera).
      </p>
    </div>
  );
}
