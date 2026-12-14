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

  useEffect(() => {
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
      { threshold: 0.08, rootMargin: '0px 0px -36px 0px' }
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
export function useSlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  activeKey: string | number | null | undefined,
  remeasureDeps: unknown[] = []
) {
  const [rect, setRect] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const measure = useCallback(() => {
    const container = containerRef.current;
    if (!container || activeKey === null || activeKey === undefined || activeKey === -1) {
      setRect((prev) => (prev.width === 0 && !prev.ready ? prev : { left: 0, width: 0, ready: false }));
      return;
    }
    const target = container.querySelector<HTMLElement>(
      `[data-slide-key="${CSS.escape(String(activeKey))}"]`
    );
    if (!target || target.offsetWidth === 0) {
      setRect((prev) => (prev.width === 0 ? prev : { left: 0, width: 0, ready: false }));
      return;
    }
    setRect({
      left: target.offsetLeft,
      width: target.offsetWidth,
      ready: true,
    });
  }, [activeKey, containerRef]);

  useLayoutEffect(() => {
    measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measure, ...remeasureDeps]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(container);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [containerRef, measure]);

  return rect;
}
