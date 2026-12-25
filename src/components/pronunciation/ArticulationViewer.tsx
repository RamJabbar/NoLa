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

/**
 * Anatomical Sagittal Vocal-Tract Viewer (facing left, IPA phonetic reference).
 * Single continuous facial silhouette (forehead -> nose -> integrated lips -> chin -> neck),
 * bone-shaded hard palate & alveolar ridge, animated velum/uvula, sculpted incisors,
 * and a multi-segment organic tongue muscle (tip, blade, dorsum, root, epiglottis).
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

  // Auto-cycle contrast pair when comparison mode is playing
  useEffect(() => {
    if (compareIdx === null || !playingCompare) return;
    const preset = COMPARE_PRESETS[compareIdx];
    const timer = window.setInterval(() => {
      const nextIpa = selectedIpa === preset.pair[0] ? preset.pair[1] : preset.pair[0];
      onSelectIpa(nextIpa);
    }, 1800);
    return () => window.clearInterval(timer);
  }, [compareIdx, playingCompare, selectedIpa, onSelectIpa]);

  // Smooth morph transition whenever target phoneme changes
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

  // Continuous subtle airflow streamline phase (respects prefers-reduced-motion)
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let raf = 0;
    const loop = (now: number) => {
      setFlowPhase((now * 0.0024) % 1);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  // --- ANATOMICAL SAGITTAL GEOMETRY (460 x 300, facing left) ---
  const jawDrop = pose.jawOpen * 26;
  const lipProtrude = pose.lipRounding * 14;
  const lipGap = 5 + pose.lipOpen * 20;

  // Integrated upper & lower lip landmarks
  const upperLipTipX = 112 - lipProtrude;
  const upperLipTipY = 148 - pose.lipRounding * 2;
  const lowerLipTipX = 114 - lipProtrude * 0.92 + jawDrop * 0.14;
  const lowerLipTipY = upperLipTipY + lipGap + jawDrop * 0.55;

  // Chin & lower jaw descend smoothly with jaw opening
  const chinX = 124 + jawDrop * 0.28;
  const chinY = 204 + jawDrop * 0.72;
  const jawCornerY = 228 + jawDrop * 0.35;

  // Upper teeth (fixed to maxilla) & lower teeth (move with mandible)
  const upperToothX = 136;
  const upperToothY = 134;
  const lowerToothX = 136 + jawDrop * 0.2;
  const lowerToothY = 156 + jawDrop * 0.74;

  // Velum / soft palate + uvula swings downward when nasal is active
  const velumEndX = 248 + (1 - pose.velumOpen) * 18;
  const velumEndY = 122 + pose.velumOpen * 25;
  const velumCtrlX = 236 + (1 - pose.velumOpen) * 14;
  const velumCtrlY = 104 + pose.velumOpen * 10;

  // --- ORGANIC TONGUE MUSCLE (tip -> blade -> dorsum -> back -> root -> base) ---
  // Calibrated inside oral vault: hard palate ceiling ~ y=104..116, alveolar ridge ~ (150, 122),
  // pharynx back wall ~ x=284, floor of mouth ~ y=198 + jawDrop*0.45.
  const isInterdental = pose.ipa === 'θ' || pose.ipa === 'ð';
  const tipX = isInterdental
    ? 119
    : 138 + pose.tongueTipX * 52;
  const tipY = isInterdental
    ? 150 + jawDrop * 0.24
    : Math.max(122, 184 + jawDrop * 0.34 - pose.tongueTipY * 58);

  const bladeX = isInterdental ? 148 : tipX + 26 + pose.tongueBodyX * 12;
  const bladeY = isInterdental
    ? 148 + jawDrop * 0.2
    : Math.max(118, Math.min(tipY - 4, 182 + jawDrop * 0.25 - pose.tongueTipY * 54));

  const dorsX = 178 + pose.tongueBodyX * 72;
  const dorsY = Math.max(116, 190 + jawDrop * 0.22 - pose.tongueBodyY * 72);

  const backX = 246 + pose.tongueBodyX * 22;
  const backY = Math.max(124, 198 + jawDrop * 0.14 - pose.tongueBodyY * 62);

  const rootX = 266 - pose.tongueBodyX * 8;
  const rootY = 236;

  // Floor of mouth / frenulum attachment behind chin
  const baseFrontX = 152 + jawDrop * 0.2;
  const baseFrontY = 192 + jawDrop * 0.56;
  const baseMidX = 204 + jawDrop * 0.1;
  const baseMidY = 234 + jawDrop * 0.2;

  const tonguePath = [
    `M ${baseFrontX} ${baseFrontY}`,
    isInterdental
      ? `C ${baseFrontX - 18} ${tipY + 26}, ${tipX + 4} ${tipY + 11}, ${tipX} ${tipY + 2}`
      : `C ${baseFrontX - 10} ${tipY + 18}, ${tipX - 8} ${tipY + 6}, ${tipX} ${tipY}`,
    isInterdental
      ? `C ${tipX - 2} ${tipY - 8}, ${bladeX - 14} ${bladeY - 7}, ${bladeX} ${bladeY}`
      : `C ${tipX + 9} ${tipY - 8}, ${bladeX - 8} ${bladeY - 4}, ${bladeX} ${bladeY}`,
    `C ${bladeX + 18} ${bladeY - 6}, ${dorsX - 24} ${dorsY - 6}, ${dorsX} ${dorsY}`,
    `C ${dorsX + 26} ${dorsY + 2}, ${backX - 12} ${backY - 6}, ${backX} ${backY + 10}`,
    `C ${backX + 12} ${backY + 34}, ${rootX + 8} ${rootY - 22}, ${rootX} ${rootY}`,
    `Q ${baseMidX} ${baseMidY + 14}, ${baseFrontX} ${baseFrontY}`,
    'Z',
  ].join(' ');

  // Continuous profile silhouette (forehead -> nose -> upper lip -> mouth -> lower lip -> chin -> neck -> back skull)
  const headPath = [
    'M 218 14',
    'C 162 14, 126 38, 118 76', // forehead
    'L 106 94', // bridge of nose
    'C 92 114, 84 124, 90 130', // nose tip
    'C 95 135, 114 134, 118 134', // underside of nose / columella
    'C 118 140, 117 142, ' + upperLipTipX + ' ' + (upperLipTipY - 4), // philtrum
    'C ' + (upperLipTipX - 6) + ' ' + upperLipTipY + ', ' + (upperLipTipX - 3) + ' ' + (upperLipTipY + 8) + ', ' + (upperLipTipX + 8) + ' ' + (upperLipTipY + 8), // upper lip curve
    'C ' + (upperLipTipX + 18) + ' ' + (upperLipTipY + 8) + ', 134 146, 146 144', // inner upper lip to gum
    'L 146 ' + (158 + jawDrop * 0.68), // inside mouth front gap
    'C 134 ' + (lowerLipTipY - 5) + ', ' + (lowerLipTipX + 16) + ' ' + (lowerLipTipY - 5) + ', ' + (lowerLipTipX + 7) + ' ' + (lowerLipTipY - 4), // inner lower lip
    'C ' + (lowerLipTipX - 4) + ' ' + (lowerLipTipY - 4) + ', ' + (lowerLipTipX - 5) + ' ' + (lowerLipTipY + 7) + ', ' + (lowerLipTipX + 8) + ' ' + (lowerLipTipY + 12), // outer lower lip
    'C 118 ' + (lowerLipTipY + 18) + ', ' + (chinX - 8) + ' ' + (chinY - 12) + ', ' + chinX + ' ' + chinY, // chin curve
    'C ' + (chinX + 12) + ' ' + (chinY + 16) + ', 170 ' + jawCornerY + ', 204 ' + (jawCornerY + 14), // underside of jaw
    'L 206 286', // front neck
    'L 322 286', // neck bottom
    'C 320 252, 326 220, 336 196', // nape / back of neck
    'C 356 154, 358 102, 338 62', // back of skull
    'C 316 24, 272 14, 218 14', // crown
    'Z',
  ].join(' ');

  // Dark oral-pharyngeal cavity background inside head (gives real depth!)
  const cavityPath = [
    'M 134 144',
    'C 134 128, 146 116, 166 106', // behind upper teeth & alveolar ridge
    'C 192 94, 232 92, 260 100', // roof of palate
    'C 282 108, 294 128, 294 156', // upper pharynx wall
    'L 296 284', // down trachea/larynx
    'L 260 284', // front trachea wall
    'L 260 242',
    'C 226 240, 178 232, 152 ' + (192 + jawDrop * 0.56), // floor of mouth
    'L 134 ' + (164 + jawDrop * 0.72), // behind lower teeth
    'Z',
  ].join(' ');

  // Optional live camera lip opening indicator (clearly external to anatomy!)
  const camOpenHeight = cameraLipMetrics ? 8 + cameraLipMetrics.mouthOpenness * 34 : 0;

  return (
    <div className="rounded-3xl border border-[#E7DFD3] bg-white p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-[#0B1A33]">
            Cara Gerak Mulut &amp; Lidah
          </h3>
          <p className="text-xs text-[#64748B]">
            Penampang samping anatomi referensi IPA: lihat lengkung lidah, langit-langit, bibir, dan aliran udara.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-full border border-[#FFD7BE] bg-[#FFF3EB] px-3 py-1">
          <span className="font-mono text-sm font-black text-[#B94100]">/{activeTarget.ipa}/</span>
          <span className="text-xs font-bold text-[#7C2D12]">
            {activeTarget.label.replace(/^[^ ]+\s*/, '')}
          </span>
        </div>
      </div>

      {/* Anatomical Sagittal Cross-Section */}
      <div className="flex justify-center overflow-hidden rounded-2xl border border-[#EFE7DA] bg-gradient-to-b from-[#FAF5EC] to-[#F2E9DB] px-2 py-2">
        <svg
          viewBox="0 0 460 292"
          className="h-auto max-h-[320px] w-full max-w-[540px]"
          role="img"
          aria-label={`Diagram penampang samping anatomi mulut dan lidah untuk bunyi ${activeTarget.ipa}`}
        >
          <defs>
            <linearGradient id="nolaHeadSkin" x1="0.1" y1="0" x2="0.9" y2="1">
              <stop offset="0%" stopColor="#FBE7D5" />
              <stop offset="55%" stopColor="#F2D4BB" />
              <stop offset="100%" stopColor="#E1BDA0" />
            </linearGradient>
            <linearGradient id="nolaCavityGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#4A2029" />
              <stop offset="60%" stopColor="#3B1821" />
              <stop offset="100%" stopColor="#2A1017" />
            </linearGradient>
            <linearGradient id="nolaTongueMuscle" x1="0" y1="0" x2="0.3" y2="1">
              <stop offset="0%" stopColor="#FF9B85" />
              <stop offset="48%" stopColor="#E55C55" />
              <stop offset="100%" stopColor="#A8323A" />
            </linearGradient>
            <linearGradient id="nolaPalateBone" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#F4E5D3" />
              <stop offset="100%" stopColor="#DFC6AF" />
            </linearGradient>
          </defs>

          {/* 1. Continuous human head silhouette with integrated lips & nose */}
          <path
            d={headPath}
            fill="url(#nolaHeadSkin)"
            stroke="#A88267"
            strokeWidth="2"
            strokeLinejoin="round"
          />

          {/* Subtle anatomical nose wing / nostril curve */}
          <path
            d="M 97 125 C 101 128, 108 128, 113 126"
            fill="none"
            stroke="#B48C70"
            strokeWidth="1.5"
            strokeLinecap="round"
          />

          {/* Subtle ear contour for instant human profile recognition */}
          <path
            d="M 284 128 C 296 122, 304 134, 300 150 C 297 162, 288 166, 284 158"
            fill="#EAC8AC"
            stroke="#B89072"
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.72"
          />

          {/* 2. Dark oral-pharyngeal cavity (makes pink tongue instantly recognizable!) */}
          <path d={cavityPath} fill="url(#nolaCavityGrad)" />

          {/* 3. Nasal cavity (strictly inside head & nasal bridge contour) */}
          <path
            d="M 124 120 C 142 98, 176 80, 212 80 C 242 80, 262 91, 272 111 L 256 105 C 234 96, 198 94, 158 104 C 142 109, 132 115, 126 120 Z"
            fill={pose.nasal ? 'rgba(37, 99, 235, 0.28)' : '#5B2A34'}
            stroke={pose.nasal ? '#2563EB' : '#8C6268'}
            strokeWidth={pose.nasal ? '2' : '1.2'}
            strokeLinejoin="round"
          />
          {/* Nasal conchae subtle ridges */}
          <path
            d="M 154 91 Q 188 81 228 86 M 162 98 Q 196 89 238 94"
            fill="none"
            stroke={pose.nasal ? '#93C5FD' : '#7D4852'}
            strokeWidth="1.4"
            strokeLinecap="round"
            opacity="0.65"
          />

          {/* 4. Hard palate & alveolar ridge (bone roof of mouth + gum bump) */}
          <path
            d="M 134 130 C 136 122, 144 114, 153 114 C 159 114, 162 111, 168 108 C 186 100, 212 98, 234 103 L 232 94 C 204 89, 174 92, 150 104 C 136 110, 130 118, 128 130 Z"
            fill="url(#nolaPalateBone)"
            stroke="#8B684E"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />

          {/* 5. Soft palate / velum + uvula teardrop (lowers cleanly for /ŋ/) */}
          <path
            d={`M 232 99 Q ${velumCtrlX} ${velumCtrlY} ${velumEndX} ${velumEndY} C ${velumEndX + 5} ${velumEndY + 8}, ${velumEndX - 5} ${velumEndY + 12}, ${velumEndX - 7} ${velumEndY + 3} Q ${velumCtrlX - 4} ${velumCtrlY + 8} 228 104 Z`}
            fill={pose.nasal ? '#60A5FA' : '#E7A39A'}
            stroke={pose.nasal ? '#1D4ED8' : '#9E4B4C'}
            strokeWidth="1.3"
            strokeLinejoin="round"
          />

          {/* 6. Epiglottis leaf rising behind tongue root */}
          <path
            d="M 271 246 Q 277 224 274 206 Q 268 214 267 238 Z"
            fill="#DC7B75"
            stroke="#8B353B"
            strokeWidth="1.1"
          />

          {/* 7. Sculpted upper & lower incisor teeth */}
          <path
            d={`M ${upperToothX} ${upperToothY - 4} C ${upperToothX + 4} ${upperToothY - 6}, ${upperToothX + 10} ${upperToothY - 4}, ${upperToothX + 10} ${upperToothY + 1} L ${upperToothX + 9} ${upperToothY + 13} C ${upperToothX + 6} ${upperToothY + 17}, ${upperToothX + 1} ${upperToothY + 16}, ${upperToothX} ${upperToothY + 12} Z`}
            fill="#FFFFFF"
            stroke="#6B7280"
            strokeWidth="1.2"
          />
          <path
            d={`M ${lowerToothX} ${lowerToothY + 12} L ${lowerToothX + 1} ${lowerToothY} C ${lowerToothX + 3} ${lowerToothY - 3}, ${lowerToothX + 8} ${lowerToothY - 2}, ${lowerToothX + 9} ${lowerToothY + 2} L ${lowerToothX + 9} ${lowerToothY + 14} Z`}
            fill="#FFFFFF"
            stroke="#6B7280"
            strokeWidth="1.2"
          />

          {/* 8. Organic Tongue Muscle (Tip -> Blade -> Dorsum -> Back -> Root) */}
          <path
            d={tonguePath}
            fill="url(#nolaTongueMuscle)"
            stroke="#7A1F28"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          {/* Dorsal surface highlight so the curved tongue reads unmistakably in 3D */}
          <path
            d={`M ${tipX + 4} ${tipY + 4} C ${bladeX - 6} ${bladeY + 3}, ${dorsX - 20} ${dorsY + 3}, ${dorsX + 14} ${dorsY + 6}`}
            fill="none"
            stroke="#FFD4C9"
            strokeWidth="2.8"
            strokeLinecap="round"
            opacity="0.72"
          />
          {/* Subtle inner muscle fiber crease */}
          <path
            d={`M ${baseFrontX + 12} ${baseFrontY - 2} Q ${dorsX - 18} ${dorsY + 34} ${backX - 14} ${backY + 48}`}
            fill="none"
            stroke="#9E2A32"
            strokeWidth="1.4"
            strokeLinecap="round"
            opacity="0.35"
          />

          {/* Lip vermilion tint integrated seamlessly on outer lips */}
          <path
            d={`M ${upperLipTipX - 3} ${upperLipTipY + 1} C ${upperLipTipX + 4} ${upperLipTipY - 4}, ${upperLipTipX + 14} ${upperLipTipY - 2}, ${upperLipTipX + 18} ${upperLipTipY + 6} C ${upperLipTipX + 10} ${upperLipTipY + 8}, ${upperLipTipX + 2} ${upperLipTipY + 8}, ${upperLipTipX - 3} ${upperLipTipY + 1} Z`}
            fill="#D9534F"
            opacity="0.88"
          />
          <path
            d={`M ${lowerLipTipX - 2} ${lowerLipTipY + 1} C ${lowerLipTipX + 6} ${lowerLipTipY - 5}, ${lowerLipTipX + 15} ${lowerLipTipY - 4}, ${lowerLipTipX + 19} ${lowerLipTipY + 2} C ${lowerLipTipX + 12} ${lowerLipTipY + 10}, ${lowerLipTipX + 2} ${lowerLipTipY + 9}, ${lowerLipTipX - 2} ${lowerLipTipY + 1} Z`}
            fill="#D9534F"
            opacity="0.88"
          />

          {/* 9. Animated airflow streamlines */}
          <path
            d={`M 278 268 C 278 206, 280 144, 232 122 C 194 104, 154 114, ${upperLipTipX - 34} ${upperLipTipY + (lowerLipTipY - upperLipTipY) * 0.45}`}
            fill="none"
            stroke={pose.voiced ? '#34D399' : '#38BDF8'}
            strokeWidth="2.4"
            strokeDasharray="6 9"
            strokeDashoffset={-flowPhase * 30}
            opacity="0.78"
            strokeLinecap="round"
          />
          {pose.nasal && (
            <path
              d="M 278 232 C 280 162, 270 110, 224 90 C 184 74, 146 92, 92 122"
              fill="none"
              stroke="#60A5FA"
              strokeWidth="2.6"
              strokeDasharray="6 9"
              strokeDashoffset={-flowPhase * 30}
              opacity="0.95"
              strokeLinecap="round"
            />
          )}

          {/* 10. Vocal folds inside larynx/trachea */}
          <g transform="translate(278, 260)">
            {pose.voiced && (
              <circle r={12 + Math.sin(flowPhase * Math.PI * 2) * 3} fill="#10B981" opacity="0.28" />
            )}
            <path
              d="M -10 0 Q 0 -6 10 0 Q 0 6 -10 0 Z"
              fill={pose.voiced ? '#10B981' : '#94A3B8'}
              stroke="#0B1A33"
              strokeWidth="1.2"
            />
          </g>

          {/* Optional live camera lip opening bar (external guide, never fakes tongue!) */}
          {cameraLipMetrics && (
            <g>
              <line
                x1="70"
                y1={upperLipTipY}
                x2="70"
                y2={upperLipTipY + camOpenHeight}
                stroke="#165DFC"
                strokeWidth="5"
                strokeLinecap="round"
              />
              <text x="50" y={upperLipTipY - 10} fontSize="10" fill="#165DFC" fontWeight="700">
                Kamera
              </text>
            </g>
          )}

          {/* 11. Clean, non-overlapping external Indonesian callout labels */}
          <g fontFamily="system-ui, sans-serif" fontSize="10.5" fontWeight="700">
            {/* Nasal cavity callout (top-left) */}
            <line x1="168" y1="84" x2="96" y2="48" stroke={pose.nasal ? '#1D4ED8' : '#64748B'} strokeWidth="1" />
            <circle cx="168" cy="84" r="2.2" fill={pose.nasal ? '#1D4ED8' : '#64748B'} />
            <text x="12" y="42" fill={pose.nasal ? '#1D4ED8' : '#475569'}>
              {pose.nasal ? 'Udara lewat hidung' : 'Jalur hidung tertutup'}
            </text>

            {/* Hard palate callout (top-right) */}
            <line x1="210" y1="98" x2="342" y2="56" stroke="#475569" strokeWidth="1" />
            <circle cx="210" cy="98" r="2.2" fill="#475569" />
            <text x="348" y="60" fill="#0B1A33">Langit-langit keras</text>

            {/* Soft palate / Velum callout (right upper) */}
            <line x1={velumEndX} y1={velumEndY} x2="346" y2="112" stroke={pose.nasal ? '#1D4ED8' : '#475569'} strokeWidth="1" />
            <circle cx={velumEndX} cy={velumEndY} r="2.2" fill={pose.nasal ? '#1D4ED8' : '#475569'} />
            <text x="352" y="116" fill={pose.nasal ? '#1D4ED8' : '#334155'}>
              {pose.nasal ? 'Velum turun' : 'Velum naik'}
            </text>

            {/* Tongue label seated cleanly inside tongue muscle */}
            <text
              x={Math.max(176, Math.min(228, (baseFrontX + backX) / 2))}
              y={Math.max(174, Math.min(216, (dorsY + baseMidY) / 2 + 8))}
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="800"
              fill="#FFFFFF"
              style={{ textShadow: '0 1px 2px rgba(122,31,40,0.65)' }}
            >
              Lidah
            </text>

            {/* Vocal folds callout (bottom-right) */}
            <line x1="289" y1="260" x2="348" y2="254" stroke={pose.voiced ? '#059669' : '#64748B'} strokeWidth="1" />
            <text x="354" y="252" fill={pose.voiced ? '#047857' : '#475569'}>Pita suara</text>
            <text x="354" y="266" fontSize="9.8" fontWeight="600" fill="#64748B">
              {pose.voiced ? 'Bergetar' : 'Tidak bergetar'}
            </text>

            {/* Lip shape callout (bottom-left) */}
            <line x1={lowerLipTipX + 2} y1={lowerLipTipY + 4} x2="82" y2="220" stroke="#9A3412" strokeWidth="1" />
            <circle cx={lowerLipTipX + 2} cy={lowerLipTipY + 4} r="2.2" fill="#9A3412" />
            <text x="12" y="223" fill="#9A3412">
              {pose.lipRounding > 0.6
                ? 'Bibir bulat maju'
                : pose.lipOpen > 0.65
                  ? 'Bibir terbuka'
                  : pose.lipRounding < 0.2
                    ? 'Bibir melebar'
                    : 'Bibir rileks'}
            </text>
          </g>
        </svg>
      </div>

      {/* Plain-language instruction card */}
      <p className="mt-3 rounded-2xl bg-[#FBF6EE] px-4 py-2.5 text-sm leading-relaxed text-[#1E293B]">
        <strong className="text-[#B94100]">Tips cepat:</strong> {activeTarget.instructionId}
      </p>

      {/* One-Click Pair Comparison */}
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
                setCompareIdx(null);
                setPlayingCompare(false);
                onSelectIpa(item.ipa);
              }}
              className={`shrink-0 rounded-full border px-3 py-1 font-mono text-xs font-bold transition ${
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
