'use client';

import { useMemo } from 'react';
import { usePathname } from 'next/navigation';

type BackdropVariant = 'landing' | 'studio' | 'teacher' | 'student' | 'archive';

interface VariantConfig {
  primaryPos: string;
  primaryGradient: string;
  secondaryPos: string;
  secondaryGradient: string;
  accentPos: string;
  accentGradient: string;
  halftoneTopClass: string;
  halftoneBottomClass: string;
  waveFlip: boolean;
  ringPositionClass: string;
  crosshairClass: string;
  studioQuiet: boolean;
}

const BLUE_BLOOM_STRONG =
  'radial-gradient(circle at center, rgba(22, 93, 252, 0.16) 0%, rgba(22, 93, 252, 0.06) 42%, rgba(22, 93, 252, 0) 72%)';
const BLUE_BLOOM_SOFT =
  'radial-gradient(circle at center, rgba(22, 93, 252, 0.11) 0%, rgba(22, 93, 252, 0.035) 45%, rgba(22, 93, 252, 0) 72%)';
const ORANGE_BLOOM_STRONG =
  'radial-gradient(circle at center, rgba(255, 107, 26, 0.17) 0%, rgba(255, 107, 26, 0.065) 42%, rgba(255, 107, 26, 0) 72%)';
const ORANGE_BLOOM_SOFT =
  'radial-gradient(circle at center, rgba(255, 107, 26, 0.11) 0%, rgba(255, 107, 26, 0.04) 45%, rgba(255, 107, 26, 0) 72%)';

const VARIANT_CONFIG: Record<BackdropVariant, VariantConfig> = {
  landing: {
    primaryPos: '-top-32 -left-28 h-[640px] w-[640px]',
    primaryGradient: BLUE_BLOOM_STRONG,
    secondaryPos: 'top-8 -right-32 h-[600px] w-[600px]',
    secondaryGradient: ORANGE_BLOOM_STRONG,
    accentPos: 'bottom-[-160px] left-[24%] h-[540px] w-[680px]',
    accentGradient: BLUE_BLOOM_SOFT,
    halftoneTopClass: 'top-16 right-[5%] h-56 w-56 opacity-[0.68]',
    halftoneBottomClass: 'bottom-12 left-[4%] h-48 w-64 opacity-[0.6]',
    waveFlip: false,
    ringPositionClass: 'top-24 right-[6%]',
    crosshairClass: 'bottom-20 left-[6%]',
    studioQuiet: false,
  },
  studio: {
    primaryPos: '-top-36 left-[10%] h-[480px] w-[540px]',
    primaryGradient: BLUE_BLOOM_SOFT,
    secondaryPos: 'bottom-[-140px] -right-24 h-[500px] w-[500px]',
    secondaryGradient: ORANGE_BLOOM_SOFT,
    accentPos: 'bottom-8 -left-28 h-[420px] w-[420px]',
    accentGradient: BLUE_BLOOM_SOFT,
    halftoneTopClass: 'top-20 left-[3%] h-40 w-40 opacity-[0.42]',
    halftoneBottomClass: 'bottom-14 right-[3%] h-40 w-48 opacity-[0.42]',
    waveFlip: true,
    ringPositionClass: 'bottom-12 right-[4%]',
    crosshairClass: 'top-24 left-[4%]',
    studioQuiet: true,
  },
  teacher: {
    primaryPos: '-top-28 right-[4%] h-[580px] w-[580px]',
    primaryGradient: BLUE_BLOOM_STRONG,
    secondaryPos: 'bottom-[-130px] -left-24 h-[560px] w-[560px]',
    secondaryGradient: ORANGE_BLOOM_STRONG,
    accentPos: 'top-[40%] left-[44%] h-[460px] w-[540px]',
    accentGradient: ORANGE_BLOOM_SOFT,
    halftoneTopClass: 'top-24 left-[4%] h-48 w-56 opacity-[0.64]',
    halftoneBottomClass: 'bottom-16 right-[5%] h-48 w-48 opacity-[0.58]',
    waveFlip: true,
    ringPositionClass: 'top-28 left-[5%]',
    crosshairClass: 'bottom-20 right-[7%]',
    studioQuiet: false,
  },
  student: {
    primaryPos: '-top-24 -left-20 h-[560px] w-[560px]',
    primaryGradient: ORANGE_BLOOM_STRONG,
    secondaryPos: 'bottom-[-120px] -right-20 h-[580px] w-[580px]',
    secondaryGradient: BLUE_BLOOM_STRONG,
    accentPos: 'top-[30%] right-[10%] h-[420px] w-[420px]',
    accentGradient: ORANGE_BLOOM_SOFT,
    halftoneTopClass: 'top-20 right-[5%] h-52 w-48 opacity-[0.65]',
    halftoneBottomClass: 'bottom-16 left-[5%] h-44 w-56 opacity-[0.6]',
    waveFlip: false,
    ringPositionClass: 'bottom-20 left-[6%]',
    crosshairClass: 'top-28 right-[8%]',
    studioQuiet: false,
  },
  archive: {
    primaryPos: '-top-32 left-[20%] h-[540px] w-[640px]',
    primaryGradient: ORANGE_BLOOM_SOFT,
    secondaryPos: 'bottom-[-140px] right-[6%] h-[560px] w-[560px]',
    secondaryGradient: BLUE_BLOOM_SOFT,
    accentPos: 'top-[44%] -left-28 h-[460px] w-[460px]',
    accentGradient: BLUE_BLOOM_SOFT,
    halftoneTopClass: 'top-20 right-[7%] h-44 w-52 opacity-[0.58]',
    halftoneBottomClass: 'bottom-14 left-[6%] h-48 w-48 opacity-[0.58]',
    waveFlip: true,
    ringPositionClass: 'top-24 right-[6%]',
    crosshairClass: 'bottom-20 left-[7%]',
    studioQuiet: false,
  },
};

function resolveVariant(pathname: string | null): BackdropVariant {
  if (!pathname || pathname === '/') return 'landing';
  if (pathname.startsWith('/app/teacher/class/') || pathname.startsWith('/app/class/')) {
    return 'studio';
  }
  if (pathname.startsWith('/app/teacher')) return 'teacher';
  if (
    pathname.startsWith('/app/join') ||
    pathname.startsWith('/app/speaking') ||
    pathname.startsWith('/app/student')
  ) {
    return 'student';
  }
  return 'archive';
}

export function NolaBackdrop() {
  const pathname = usePathname();
  const variant = useMemo(() => resolveVariant(pathname), [pathname]);
  const cfg = VARIANT_CONFIG[variant];

  return (
    <div
      aria-hidden="true"
      className="no-print pointer-events-none fixed inset-0 z-[-1] select-none overflow-hidden [contain:strict]"
    >
      {/* Layer 1: Pre-feathered radial-gradient blooms (zero Gaussian blur pass -> locked 60fps) */}
      <div className={`absolute ${cfg.primaryPos}`}>
        <div
          className="nola-bg-anim-drift-a h-full w-full rounded-full"
          style={{ background: cfg.primaryGradient }}
        />
      </div>
      <div className={`absolute ${cfg.secondaryPos}`}>
        <div
          className="nola-bg-anim-drift-b h-full w-full rounded-full"
          style={{ background: cfg.secondaryGradient }}
        />
      </div>
      <div className={`hidden absolute sm:block ${cfg.accentPos}`}>
        <div
          className="nola-bg-anim-drift-a h-full w-full rounded-full"
          style={{ background: cfg.accentGradient }}
        />
      </div>

      {/* Layer 2a: Fine archival paper dot micro-texture */}
      <div className="nola-bg-grid absolute inset-0" />

      {/* Layer 2b: Accent halftone dot matrices at balanced periphery */}
      <div className={`nola-bg-halftone absolute rounded-full transition-opacity duration-500 ${cfg.halftoneTopClass}`}>
        <div className="nola-bg-anim-bob h-full w-full" />
      </div>
      <div className={`nola-bg-halftone-warm absolute rounded-full transition-opacity duration-500 ${cfg.halftoneBottomClass}`}>
        <div className="nola-bg-anim-drift-b h-full w-full" />
      </div>

      {/* Layer 3: Flowing organic voice-wave lines framed neatly at outer margins (GPU transform only) */}
      <div
        className={`absolute inset-0 transition-opacity duration-500 ${
          cfg.waveFlip ? '-scale-x-100' : ''
        } ${cfg.studioQuiet ? 'opacity-50' : 'opacity-90'}`}
        style={{
          WebkitMaskImage:
            'radial-gradient(ellipse 68% 68% at 50% 50%, rgba(0,0,0,0.22) 25%, #000 88%)',
          maskImage:
            'radial-gradient(ellipse 68% 68% at 50% 50%, rgba(0,0,0,0.22) 25%, #000 88%)',
        }}
      >
        <svg
          viewBox="0 0 1440 900"
          preserveAspectRatio="none"
          className="nola-bg-anim-wave h-full w-full"
        >
          <path
            d="M-60 115 C 240 65, 480 185, 760 135 S 1220 55, 1510 120"
            fill="none"
            stroke="#165DFC"
            strokeOpacity="0.14"
            strokeWidth="1.75"
          />
          <path
            d="M-40 142 C 260 95, 490 210, 780 158 S 1240 82, 1510 145"
            fill="none"
            stroke="#FF6B1A"
            strokeOpacity="0.16"
            strokeWidth="1.4"
            strokeDasharray="6 8"
          />
          <path
            d="M-60 795 C 260 735, 520 845, 860 785 S 1240 715, 1510 785"
            fill="none"
            stroke="#0B1A33"
            strokeOpacity="0.1"
            strokeWidth="1.5"
          />
          <path
            d="M-40 820 C 290 765, 540 865, 880 810 S 1250 740, 1500 810"
            fill="none"
            stroke="#165DFC"
            strokeOpacity="0.12"
            strokeWidth="1.25"
            strokeDasharray="10 10"
          />
        </svg>
      </div>

      {/* Layer 4: Sleek editorial geometric accents */}
      <div
        className={`absolute transition-opacity duration-500 ${cfg.ringPositionClass} ${
          cfg.studioQuiet ? 'opacity-55' : 'opacity-95'
        }`}
      >
        <svg width="164" height="164" viewBox="0 0 164 164" fill="none" className="nola-bg-anim-orbit">
          <circle
            cx="82"
            cy="82"
            r="68"
            stroke="#165DFC"
            strokeOpacity="0.28"
            strokeWidth="1.75"
            strokeDasharray="5 7"
          />
          <circle
            cx="82"
            cy="82"
            r="46"
            stroke="#FF6B1A"
            strokeOpacity="0.34"
            strokeWidth="1.5"
          />
          <circle cx="130" cy="40" r="5" fill="#FF6B1A" fillOpacity="0.45" />
          <circle cx="24" cy="116" r="4" fill="#165DFC" fillOpacity="0.42" />
        </svg>
      </div>

      <div
        className={`absolute transition-opacity duration-500 ${cfg.crosshairClass} ${
          cfg.studioQuiet ? 'opacity-50' : 'opacity-90'
        }`}
      >
        <div className="nola-bg-anim-bob flex items-end gap-4">
          <svg width="128" height="128" viewBox="0 0 128 128" fill="none">
            <rect
              x="16"
              y="18"
              width="54"
              height="54"
              rx="16"
              stroke="#0B1A33"
              strokeOpacity="0.2"
              strokeWidth="1.75"
              transform="rotate(-10 43 45)"
            />
            <path
              d="M94 26V40M87 33H101"
              stroke="#FF6B1A"
              strokeOpacity="0.52"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d="M44 92V104M38 98H50"
              stroke="#165DFC"
              strokeOpacity="0.46"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx="96" cy="88" r="3.5" fill="#0B1A33" fillOpacity="0.26" />
          </svg>
          {!cfg.studioQuiet && (
            <div className="mb-3 hidden items-end gap-1 rounded-2xl border border-[#0B1A33]/10 bg-white/45 px-2.5 py-2 backdrop-blur-2xs sm:flex">
              {[0, 120, 240, 90, 200].map((delay, i) => (
                <span
                  key={i}
                  style={{ animationDelay: `${delay}ms` }}
                  className={`nola-eq-bar w-1 rounded-full ${
                    i % 2 === 0 ? 'h-5 bg-[#165DFC]/35' : 'h-3.5 bg-[#FF6B1A]/40'
                  }`}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
