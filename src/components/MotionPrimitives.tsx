'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { usePathname } from 'next/navigation';

/**
 * Wraps route content to trigger a lightweight 60fps GPU-composited
 * enter animation whenever the active pathname changes.
 */
export function PageTransition({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const pathname = usePathname();
  const isFullscreenWorkspace =
    Boolean(pathname?.startsWith('/app/class/')) ||
    Boolean(pathname?.startsWith('/app/teacher/class/'));

  if (isFullscreenWorkspace) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div key={pathname} className={`nola-page-enter ${className}`}>
      {children}
    </div>
  );
}

/**
 * Scroll-triggered reveal using IntersectionObserver with optional stagger delay.
 * Uses only transform & opacity for 60fps performance.
 */
export function ScrollReveal({
  children,
  delay = 0,
  className = '',
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (
      typeof window === 'undefined' ||
      !('IntersectionObserver' in window) ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setVisible(true);
      return;
    }

    // Fast-path elements already inside the initial viewport so route transitions never double-flash
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight + 24 && rect.bottom > -24) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.02, rootMargin: '0px 0px 40px 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const style = delay > 0 ? ({ '--nola-delay': `${delay}ms` } as CSSProperties) : undefined;

  return (
    <div
      ref={ref}
      data-visible={visible ? 'true' : 'false'}
      style={style}
      className={`nola-reveal ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * Measures the active item inside a horizontal nav/segmented container
 * and returns GPU-friendly left offset & width for a smooth sliding pill.
 */
const SLIDE_PILL_TRANSITION =
  'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), width 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease';
const FADE_PILL_TRANSITION = 'opacity 180ms ease';

export function useSlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  activeKey: string | number | null | undefined,
  remeasureDeps: unknown[] = []
) {
  const [rect, setRect] = useState<{
    left: number;
    width: number;
    ready: boolean;
    slide: boolean;
  }>({
    left: 0,
    width: 0,
    ready: false,
    slide: false,
  });
  const armRafRef = useRef<number | null>(null);
  const wasReadyRef = useRef(false);

  const cancelArm = useCallback(() => {
    if (armRafRef.current !== null) {
      cancelAnimationFrame(armRafRef.current);
      armRafRef.current = null;
    }
  }, []);

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container || activeKey === null || activeKey === undefined || activeKey === -1) {
      cancelArm();
      wasReadyRef.current = false;
      setRect((prev) =>
        !prev.ready && !prev.slide ? prev : { left: prev.left, width: prev.width, ready: false, slide: false }
      );
      return;
    }
    const target = container.querySelector<HTMLElement>(
      `[data-slide-key="${CSS.escape(String(activeKey))}"]`
    );
    if (!target || target.offsetWidth === 0) {
      cancelArm();
      wasReadyRef.current = false;
      setRect((prev) =>
        !prev.ready && !prev.slide ? prev : { left: prev.left, width: prev.width, ready: false, slide: false }
      );
      return;
    }
    const nextLeft = target.offsetLeft;
    const nextWidth = target.offsetWidth;
    const wasReady = wasReadyRef.current;
    wasReadyRef.current = true;

    if (!wasReady) {
      setRect({
        left: nextLeft,
        width: nextWidth,
        ready: true,
        slide: false,
      });
      if (typeof requestAnimationFrame !== 'undefined') {
        cancelArm();
        armRafRef.current = requestAnimationFrame(() => {
          armRafRef.current = requestAnimationFrame(() => {
            armRafRef.current = null;
            if (wasReadyRef.current) {
              setRect((prev) => (prev.ready && !prev.slide ? { ...prev, slide: true } : prev));
            }
          });
        });
      }
      return;
    }

    setRect((prev) => {
      if (prev.ready && prev.left === nextLeft && prev.width === nextWidth && prev.slide) {
        return prev;
      }
      return {
        left: nextLeft,
        width: nextWidth,
        ready: true,
        slide: true,
      };
    });
  }, [activeKey, cancelArm, containerRef]);

  useLayoutEffect(() => {
    measure();
    let active = true;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (active) measure();
      });
    }
    return () => {
      active = false;
      cancelArm();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measure, ...remeasureDeps]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measure());
      ro.observe(container);
      const target =
        activeKey !== null && activeKey !== undefined && activeKey !== -1
          ? container.querySelector<HTMLElement>(
              `[data-slide-key="${CSS.escape(String(activeKey))}"]`
            )
          : null;
      if (target) {
        ro.observe(target);
      }
    }

    let mo: MutationObserver | null = null;
    let rafId: number | null = null;
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
      mo = new MutationObserver(() => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          rafId = null;
          measure();
        });
      });
      mo.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-font-scale', 'style'],
      });
    }

    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      mo?.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measure);
    };
  }, [activeKey, containerRef, measure]);

  return {
    ...rect,
    transition: rect.slide ? SLIDE_PILL_TRANSITION : FADE_PILL_TRANSITION,
  };
}
