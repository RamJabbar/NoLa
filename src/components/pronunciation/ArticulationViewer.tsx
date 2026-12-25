'use client';

import { useEffect, useRef, useState } from 'react';
import { Box, Eye, Layers } from 'lucide-react';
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

function SagittalSvgFallback({
  target,
  cameraLipMetrics,
}: {
  target: ArticulationTarget;
  cameraLipMetrics?: LipMetrics | null;
}) {
  // Smooth SVG coordinates inside 300x210 sagittal cross-section
  const jawDrop = target.jawOpen * 22;
  const lipRoundX = target.lipRounding * 14;
  const lipOpenGap = 6 + target.lipOpen * 20;

  const tongueTipX = 76 + target.tongueTipX * 95;
  const tongueTipY = 148 - target.tongueTipY * 72;
  const tongueBodyX = 112 + target.tongueBodyX * 102;
  const tongueBodyY = 152 - target.tongueBodyY * 76;

  return (
    <svg
      viewBox="0 0 300 210"
      className="h-52 w-full rounded-xl border border-[#EFE7DA] bg-[#FBF6EE]"
      role="img"
      aria-label={`Diagram penampang artikulasi target untuk fonem ${target.ipa}`}
    >
      {/* Head / Hard & Soft Palate silhouette */}
      <path
        d="M 55 42 C 110 20, 210 24, 245 78 L 245 190"
        fill="none"
        stroke="#94A3B8"
        strokeWidth="3"
        strokeLinecap="round"
      />
      {/* Hard palate & alveolar ridge */}
      <path
        d="M 78 74 Q 112 52 162 56 Q 198 58 214 76"
        fill="none"
        stroke="#0B1A33"
        strokeWidth="5"
        strokeLinecap="round"
      />
      {/* Velum / soft palate (lowered for nasals) */}
      <path
        d={target.nasal ? 'M 206 72 Q 214 96 220 112' : 'M 206 72 Q 222 80 232 90'}
        fill="none"
        stroke={target.nasal ? '#165DFC' : '#0B1A33'}
        strokeWidth="4"
        strokeLinecap="round"
      />
      {target.nasal && (
        <text x="218" y="48" fontSize="10" fill="#165DFC" fontWeight="700">
          Aliran Hidung
        </text>
      )}

      {/* Upper & lower teeth */}
      <rect x="64" y="74" width="9" height="16" rx="2" fill="#FFFFFF" stroke="#0B1A33" strokeWidth="1.5" />
      <rect
        x={64 + target.jawOpen * 2}
        y={92 + jawDrop * 0.65}
        width="9"
        height="15"
        rx="2"
        fill="#FFFFFF"
        stroke="#0B1A33"
        strokeWidth="1.5"
      />

      {/* Lips (target orange dashed outline) */}
      <ellipse
        cx={52 - lipRoundX}
        cy={76}
        rx={9 + target.lipRounding * 5}
        ry={7}
        fill="#FF6B1A"
        opacity="0.88"
      />
      <ellipse
        cx={52 - lipRoundX}
        cy={76 + lipOpenGap}
        rx={9 + target.lipRounding * 5}
        ry={7}
        fill="#FF6B1A"
        opacity="0.88"
      />

      {/* Optional camera lip marker (blue ring only — NEVER claims tongue tracking) */}
      {cameraLipMetrics && (
        <line
          x1="34"
          y1={76}
          x2="34"
          y2={76 + 10 + cameraLipMetrics.mouthOpenness * 26}
          stroke="#165DFC"
          strokeWidth="4"
          strokeLinecap="round"
        />
      )}

      {/* Jaw base */}
      <path
        d={`M 58 ${126 + jawDrop * 0.8} Q 130 ${168 + jawDrop} 214 156`}
        fill="none"
        stroke="#64748B"
        strokeWidth="3"
        strokeLinecap="round"
      />

      {/* Tongue body (smooth target curve) */}
      <path
        d={`M 82 ${148 + jawDrop * 0.3} Q ${tongueTipX} ${tongueTipY} ${tongueBodyX} ${tongueBodyY} Q 214 ${106} 214 166 L 214 185 L 82 185 Z`}
        fill="rgba(255, 107, 26, 0.25)"
        stroke="#FF6B1A"
        strokeWidth="3"
        strokeLinejoin="round"
      />

      {/* Voicing indicator at larynx */}
      <circle
        cx="236"
        cy="176"
        r="7"
        fill={target.voiced ? '#10B981' : '#CBD5E1'}
        stroke="#0B1A33"
        strokeWidth="1.5"
      />
      <text x="150" y="196" fontSize="10" fill="#475569" fontWeight="600">
        Pita Suara: {target.voiced ? 'Bergetar (Voiced)' : 'Tidak (Voiceless)'}
      </text>

      {/* Direct label */}
      <text x="16" y="24" fontSize="13" fill="#0B1A33" fontWeight="800" fontFamily="monospace">
        /{target.ipa}/
      </text>
      <text x="16" y="39" fontSize="9.5" fill="#64748B" fontWeight="600">
        Referensi Target IPA
      </text>
    </svg>
  );
}

export function ArticulationViewer({
  selectedIpa,
  onSelectIpa,
  cameraLipMetrics,
}: ArticulationViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<'3d' | '2d'>('2d');
  const [webglError, setWebglError] = useState<string | null>(null);
  const target = getArticulationTarget(selectedIpa);

  // Respect prefers-reduced-motion: default to calm 2D sagittal view, let user opt into 3D
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!reduced) {
      setMode('3d');
    }
  }, []);

  // Three.js lazy WebGL vocal-tract model with rotate/zoom & smooth transitions
  const targetRef = useRef(target);
  targetRef.current = target;
  const lipRef = useRef(cameraLipMetrics);
  lipRef.current = cameraLipMetrics;

  useEffect(() => {
    if (mode !== '3d' || !containerRef.current) return;
    let disposed = false;
    let rafId = 0;
    let cleanupFn: (() => void) | null = null;

    import('three')
      .then((THREE) => {
        if (disposed || !containerRef.current) return;
        const container = containerRef.current;
        const width = container.clientWidth || 340;
        const height = 220;

        let renderer: InstanceType<typeof THREE.WebGLRenderer>;
        try {
          renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        } catch {
          setWebglError('WebGL tidak tersedia — menggunakan tampilan 2D.');
          setMode('2d');
          return;
        }

        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        renderer.setSize(width, height);
        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#FBF6EE');

        const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
        let azimuth = 0.35;
        let polar = 1.48;
        let radius = 6.2;

        const updateCam = () => {
          camera.position.set(
            radius * Math.sin(polar) * Math.sin(azimuth),
            radius * Math.cos(polar),
            radius * Math.sin(polar) * Math.cos(azimuth)
          );
          camera.lookAt(0, 0.1, 0);
        };
        updateCam();

        scene.add(new THREE.AmbientLight(0xffffff, 0.85));
        const keyLight = new THREE.DirectionalLight(0xffffff, 0.8);
        keyLight.position.set(3, 5, 4);
        scene.add(keyLight);

        const group = new THREE.Group();
        scene.add(group);

        // Hard Palate arch
        const palateGeo = new THREE.TorusGeometry(1.15, 0.16, 12, 28, Math.PI * 0.9);
        const palateMat = new THREE.MeshStandardMaterial({ color: 0x0b1a33, roughness: 0.7 });
        const palate = new THREE.Mesh(palateGeo, palateMat);
        palate.position.set(0.1, 0.55, 0);
        palate.rotation.z = 0.18;
        group.add(palate);

        // Upper & Lower Teeth
        const toothMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 });
        const upperTeeth = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.9), toothMat);
        upperTeeth.position.set(-1.05, 0.32, 0);
        group.add(upperTeeth);

        const lowerTeeth = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.25, 0.85), toothMat);
        lowerTeeth.position.set(-1.05, -0.2, 0);
        group.add(lowerTeeth);

        // Lips (rounded torus ring)
        const lipMat = new THREE.MeshStandardMaterial({ color: 0xff6b1a, roughness: 0.5 });
        const lips = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.11, 14, 28), lipMat);
        lips.rotation.y = Math.PI / 2;
        lips.position.set(-1.55, 0.08, 0);
        group.add(lips);

        // Tongue (smooth ellipsoid morphing smoothly to target IPA height/backness)
        const tongueMat = new THREE.MeshStandardMaterial({ color: 0xe85d3c, roughness: 0.65 });
        const tongue = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 18), tongueMat);
        tongue.scale.set(1.5, 0.55, 0.9);
        tongue.position.set(0.05, -0.25, 0);
        group.add(tongue);

        // Jaw floor
        const jawMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.8 });
        const jaw = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.18, 1.05), jawMat);
        jaw.position.set(-0.05, -0.85, 0);
        group.add(jaw);

        // Pointer orbit & wheel zoom
        let dragging = false;
        let lastX = 0;
        let lastY = 0;
        const onDown = (e: PointerEvent) => {
          dragging = true;
          lastX = e.clientX;
          lastY = e.clientY;
        };
        const onMove = (e: PointerEvent) => {
          if (!dragging) return;
          azimuth -= (e.clientX - lastX) * 0.012;
          polar = Math.max(0.6, Math.min(2.3, polar - (e.clientY - lastY) * 0.01));
          lastX = e.clientX;
          lastY = e.clientY;
          updateCam();
        };
        const onUp = () => {
          dragging = false;
        };
        const onWheel = (e: WheelEvent) => {
          e.preventDefault();
          radius = Math.max(3.8, Math.min(9.5, radius + e.deltaY * 0.004));
          updateCam();
        };

        const dom = renderer.domElement;
        dom.style.cursor = 'grab';
        dom.addEventListener('pointerdown', onDown);
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        dom.addEventListener('wheel', onWheel, { passive: false });

        const animate = () => {
          if (disposed) return;
          const t = targetRef.current;
          const lipObs = lipRef.current;

          // Smoothly interpolate toward phonetic target configuration
          const tx = -0.3 + t.tongueBodyX * 0.95;
          const ty = -0.58 + t.tongueBodyY * 0.72;
          tongue.position.x += (tx - tongue.position.x) * 0.12;
          tongue.position.y += (ty - tongue.position.y) * 0.12;

          const jawY = -0.62 - t.jawOpen * 0.45;
          jaw.position.y += (jawY - jaw.position.y) * 0.12;
          lowerTeeth.position.y += (0.04 - t.jawOpen * 0.55 - lowerTeeth.position.y) * 0.12;

          const roundFactor = lipObs ? t.lipRounding * 0.65 + lipObs.lipRounding * 0.35 : t.lipRounding;
          const openFactor = lipObs ? t.lipOpen * 0.65 + lipObs.mouthOpenness * 0.35 : t.lipOpen;
          lips.position.x += (-1.42 - roundFactor * 0.28 - lips.position.x) * 0.12;
          lips.scale.x += (1.15 - roundFactor * 0.42 - lips.scale.x) * 0.12;
          lips.scale.y += (0.68 + openFactor * 0.65 - lips.scale.y) * 0.12;

          renderer.render(scene, camera);
          rafId = requestAnimationFrame(animate);
        };
        rafId = requestAnimationFrame(animate);

        cleanupFn = () => {
          cancelAnimationFrame(rafId);
          dom.removeEventListener('pointerdown', onDown);
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          dom.removeEventListener('wheel', onWheel);
          renderer.dispose();
        };
      })
      .catch(() => {
        if (!disposed) {
          setWebglError('Gagal memuat 3D — menggunakan fallback 2D.');
          setMode('2d');
        }
      });

    return () => {
      disposed = true;
      cleanupFn?.();
    };
  }, [mode]);

  return (
    <div className="rounded-2xl border border-[#E7DFD3] bg-white p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1A33]">
            Panduan Artikulasi Interaktif
          </h3>
          <p className="text-[11px] text-[#64748B]">
            Geser untuk putar · scroll untuk zoom (mode 3D)
          </p>
        </div>
        <div className="flex rounded-full border border-[#E7DFD3] bg-[#FBF6EE] p-0.5">
          <button
            type="button"
            onClick={() => setMode('3d')}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${
              mode === '3d' ? 'bg-[#0B1A33] text-white' : 'text-[#64748B]'
            }`}
          >
            <Box className="h-3 w-3" /> 3D
          </button>
          <button
            type="button"
            onClick={() => setMode('2d')}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${
              mode === '2d' ? 'bg-[#0B1A33] text-white' : 'text-[#64748B]'
            }`}
          >
            <Layers className="h-3 w-3" /> 2D
          </button>
        </div>
      </div>

      {webglError && (
        <p className="mb-2 text-[11px] font-medium text-amber-700">{webglError}</p>
      )}

      {mode === '3d' ? (
        <div
          ref={containerRef}
          className="h-[220px] w-full overflow-hidden rounded-xl border border-[#EFE7DA] bg-[#FBF6EE]"
        />
      ) : (
        <SagittalSvgFallback target={target} cameraLipMetrics={cameraLipMetrics} />
      )}

      {/* Phoneme selector strip */}
      <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
        {ARTICULATION_TARGETS.map((item) => {
          const active = item.ipa === target.ipa;
          return (
            <button
              key={item.ipa}
              type="button"
              onClick={() => onSelectIpa(item.ipa)}
              className={`shrink-0 rounded-full border px-2.5 py-1 font-mono text-xs font-bold transition ${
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

      <p className="mt-2 rounded-xl bg-[#FBF6EE] px-3 py-2 text-xs leading-relaxed text-[#334155]">
        <strong className="font-mono text-[#B94100]">/{target.ipa}/</strong> — {target.instructionId}
      </p>

      {/* Honest scientific distinction */}
      <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] font-semibold text-[#64748B]">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[#FF6B1A]" /> Target Referensi (IPA)
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[#165DFC]" /> Estimasi Bibir Kamera (sekunder)
        </span>
        <span className="inline-flex items-center gap-1">
          <Eye className="h-3 w-3" /> Kamera tidak dapat melihat posisi lidah
        </span>
      </div>
    </div>
  );
}
