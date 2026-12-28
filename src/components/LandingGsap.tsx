'use client';

import { useEffect, type RefObject } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

if (typeof window !== 'undefined') {
  gsap.registerPlugin(ScrollTrigger);
}

/**
 * Orchestrates GPU-composited GSAP + ScrollTrigger choreography exclusively
 * for the NoLa landing page. Safe under React 19 Strict Mode (`ctx.revert()`),
 * respects `prefers-reduced-motion`, and never blocks mobile layout width.
 */
export function useLandingGsap(rootRef: RefObject<HTMLElement | null>, langKey: string) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof window === 'undefined') return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return;

    // Prevent ScrollTrigger from jumping on mobile URL-bar show/hide
    ScrollTrigger.config({ ignoreMobileResize: true });

    const ctx = gsap.context(() => {
      const mm = gsap.matchMedia();

      // ------------------------------------------------------------------
      // 1. Razor-thin top scroll progress bar
      // ------------------------------------------------------------------
      const progressBar = root.querySelector('[data-gsap-progress]');
      if (progressBar) {
        gsap.fromTo(
          progressBar,
          { scaleX: 0 },
          {
            scaleX: 1,
            ease: 'none',
            scrollTrigger: {
              trigger: root,
              start: 'top top',
              end: 'bottom bottom',
              scrub: 0.25,
            },
          }
        );
      }

      // ------------------------------------------------------------------
      // 2. Hero Entrance Choreography (fast, snappy, kinetic typography)
      // ------------------------------------------------------------------
      const heroTl = gsap.timeline({
        defaults: { ease: 'power3.out', clearProps: 'transform,opacity' },
      });

      heroTl
        .from('[data-gsap-hero-badge]', {
          y: 18,
          opacity: 0,
          scale: 0.94,
          duration: 0.55,
        })
        .from(
          '[data-gsap-hero-word]',
          {
            yPercent: 112,
            rotate: 2.5,
            duration: 0.72,
            stagger: 0.085,
            ease: 'power4.out',
          },
          '-=0.32'
        )
        .from(
          '[data-gsap-hero-copy]',
          {
            y: 22,
            opacity: 0,
            duration: 0.62,
            stagger: 0.07,
          },
          '-=0.38'
        )
        .from(
          '[data-gsap-hero-stage]',
          {
            y: 34,
            scale: 0.94,
            opacity: 0,
            duration: 0.85,
            ease: 'power3.out',
          },
          '-=0.72'
        )
        .from(
          '[data-gsap-hero-node]',
          {
            y: 16,
            scale: 0.94,
            opacity: 0,
            duration: 0.48,
            stagger: 0.055,
            ease: 'back.out(1.4)',
          },
          '-=0.45'
        );

      // Gentle continuous ambient float on hero sparkle orb & phone quiz card
      const heroOrb = root.querySelector('[data-gsap-orb]');
      if (heroOrb) {
        gsap.to(heroOrb, {
          x: -14,
          y: 18,
          scale: 1.08,
          duration: 4.8,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
        });
      }

      const heroSpark = root.querySelector('[data-gsap-spark]');
      if (heroSpark) {
        gsap.to(heroSpark, {
          y: -7,
          rotation: 8,
          duration: 3.1,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
        });
      }

      const heroQuiz = root.querySelector('[data-gsap-hero-quiz]');
      if (heroQuiz) {
        gsap.to(heroQuiz, {
          y: -5,
          duration: 3.8,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
          delay: 0.6,
        });
      }

      // Subtle scrubbed parallax depth as user scrolls past the Hero
      mm.add('(min-width: 1024px)', () => {
        const heroSection = root.querySelector('[data-gsap-hero]');
        const heroStage = root.querySelector('[data-gsap-hero-stage]');
        const heroText = root.querySelector('[data-gsap-hero-text]');
        if (heroSection && heroStage) {
          gsap.to(heroStage, {
            y: -36,
            scale: 0.975,
            ease: 'none',
            scrollTrigger: {
              trigger: heroSection,
              start: 'top top',
              end: 'bottom top',
              scrub: 0.4,
            },
          });
        }
        if (heroSection && heroText) {
          gsap.to(heroText, {
            y: 26,
            ease: 'none',
            scrollTrigger: {
              trigger: heroSection,
              start: 'top top',
              end: 'bottom top',
              scrub: 0.4,
            },
          });
        }
      });

      // ------------------------------------------------------------------
      // 3. Stats Card + Smooth Number Count-Up
      // ------------------------------------------------------------------
      const statsWrap = root.querySelector('[data-gsap-stats]');
      if (statsWrap) {
        gsap.from(statsWrap, {
          y: 30,
          opacity: 0,
          scale: 0.97,
          duration: 0.65,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: statsWrap,
            start: 'top 90%',
            once: true,
          },
        });

        const statItems = statsWrap.querySelectorAll('[data-gsap-stat-item]');
        if (statItems.length > 0) {
          gsap.from(statItems, {
            y: 18,
            opacity: 0,
            duration: 0.5,
            stagger: 0.08,
            ease: 'power2.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: statsWrap,
              start: 'top 88%',
              once: true,
            },
          });
        }
      }

      // Reusable scroll-triggered counter helper
      root.querySelectorAll<HTMLElement>('[data-gsap-count]').forEach((el) => {
        const target = Number(el.dataset.gsapCount ?? '0');
        if (!Number.isFinite(target)) return;
        const prefix = el.dataset.prefix ?? '';
        const suffix = el.dataset.suffix ?? '';
        const proxy = { value: 0 };

        const counterObj = gsap.to(proxy, {
          value: target,
          duration: target <= 5 ? 0.85 : 1.25,
          ease: 'power2.out',
          paused: true,
          onUpdate: () => {
            el.textContent = `${prefix}${Math.round(proxy.value)}${suffix}`;
          },
          onComplete: () => {
            el.textContent = `${prefix}${target}${suffix}`;
          },
        });

        ScrollTrigger.create({
          trigger: el,
          start: 'top 92%',
          once: true,
          onEnter: () => {
            counterObj.play(0);
          },
        });
      });

      // ------------------------------------------------------------------
      // 4. Generic Section Headings (subtle editorial lift)
      // ------------------------------------------------------------------
      root.querySelectorAll<HTMLElement>('[data-gsap-heading]').forEach((heading) => {
        gsap.from(heading, {
          y: 28,
          opacity: 0,
          duration: 0.65,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: heading,
            start: 'top 89%',
            once: true,
          },
        });
      });

      // ------------------------------------------------------------------
      // 5. 01 Cara Kerja — Staggered spring step cards
      // ------------------------------------------------------------------
      const stepsGrid = root.querySelector('[data-gsap-steps]');
      if (stepsGrid) {
        gsap.from(stepsGrid.querySelectorAll('[data-gsap-step]'), {
          y: 38,
          opacity: 0,
          scale: 0.95,
          rotate: -1.2,
          duration: 0.62,
          stagger: 0.085,
          ease: 'back.out(1.25)',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: stepsGrid,
            start: 'top 86%',
            once: true,
          },
        });
      }

      // ------------------------------------------------------------------
      // 6. 02 Papan Live — Unfolding blue showcase + inner depth scrub
      // ------------------------------------------------------------------
      const boardShowcase = root.querySelector('[data-gsap-board-showcase]');
      if (boardShowcase) {
        gsap.from(boardShowcase, {
          y: 44,
          opacity: 0,
          scale: 0.96,
          duration: 0.78,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: boardShowcase,
            start: 'top 88%',
            once: true,
          },
        });

        const boardInner = boardShowcase.querySelector('[data-gsap-board-inner]');
        if (boardInner) {
          gsap.from(boardInner, {
            y: 30,
            opacity: 0,
            duration: 0.72,
            delay: 0.14,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: boardShowcase,
              start: 'top 86%',
              once: true,
            },
          });

          mm.add('(min-width: 1024px)', () => {
            gsap.fromTo(
              boardInner,
              { y: 12 },
              {
                y: -14,
                ease: 'none',
                scrollTrigger: {
                  trigger: boardShowcase,
                  start: 'top bottom',
                  end: 'bottom top',
                  scrub: 0.45,
                },
              }
            );
          });
        }
      }

      // ------------------------------------------------------------------
      // 7. 03 Fitur — Bento grid cards cascade (previously static!)
      // ------------------------------------------------------------------
      const bentoGrid = root.querySelector('[data-gsap-bento]');
      if (bentoGrid) {
        gsap.from(bentoGrid.querySelectorAll('[data-gsap-bento-card]'), {
          y: 36,
          opacity: 0,
          scale: 0.96,
          duration: 0.6,
          stagger: 0.08,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: bentoGrid,
            start: 'top 87%',
            once: true,
          },
        });
      }

      // ------------------------------------------------------------------
      // 8. 04 Dua Mode — Opposing horizontal glide (desktop) / vertical (mobile)
      // ------------------------------------------------------------------
      const modesGrid = root.querySelector('[data-gsap-modes]');
      if (modesGrid) {
        const leftMode = modesGrid.querySelector('[data-gsap-mode="left"]');
        const rightMode = modesGrid.querySelector('[data-gsap-mode="right"]');

        mm.add('(min-width: 1024px)', () => {
          if (leftMode) {
            gsap.from(leftMode, {
              x: -44,
              opacity: 0,
              duration: 0.72,
              ease: 'power3.out',
              clearProps: 'transform,opacity',
              scrollTrigger: {
                trigger: modesGrid,
                start: 'top 86%',
                once: true,
              },
            });
          }
          if (rightMode) {
            gsap.from(rightMode, {
              x: 44,
              opacity: 0,
              duration: 0.72,
              delay: 0.08,
              ease: 'power3.out',
              clearProps: 'transform,opacity',
              scrollTrigger: {
                trigger: modesGrid,
                start: 'top 86%',
                once: true,
              },
            });
          }
        });

        mm.add('(max-width: 1023px)', () => {
          gsap.from(modesGrid.querySelectorAll('[data-gsap-mode]'), {
            y: 30,
            opacity: 0,
            duration: 0.6,
            stagger: 0.1,
            ease: 'power3.out',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: modesGrid,
              start: 'top 88%',
              once: true,
            },
          });
        });
      }

      // ------------------------------------------------------------------
      // 9. 05 Tiga Bahasa — Dark stage + subtle 3D flip-card reveal
      //    (animates outer slot wrapper so inner flip transform stays untouched)
      // ------------------------------------------------------------------
      const langStage = root.querySelector('[data-gsap-lang-stage]');
      if (langStage) {
        gsap.from(langStage, {
          y: 42,
          opacity: 0,
          scale: 0.965,
          duration: 0.75,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: langStage,
            start: 'top 88%',
            once: true,
          },
        });

        const flipSlots = langStage.querySelectorAll('[data-gsap-flip-slot]');
        if (flipSlots.length > 0) {
          gsap.from(flipSlots, {
            y: 28,
            opacity: 0,
            scale: 0.94,
            duration: 0.65,
            stagger: 0.1,
            delay: 0.12,
            ease: 'back.out(1.2)',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: langStage,
              start: 'top 84%',
              once: true,
            },
          });
        }
      }

      // ------------------------------------------------------------------
      // 10. 06 Progres — Summary card + animated chart bars
      // ------------------------------------------------------------------
      const progressCard = root.querySelector('[data-gsap-progress-card]');
      if (progressCard) {
        gsap.from(progressCard, {
          y: 32,
          opacity: 0,
          scale: 0.97,
          duration: 0.68,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: progressCard,
            start: 'top 87%',
            once: true,
          },
        });

        const bars = progressCard.querySelectorAll('[data-gsap-bar]');
        if (bars.length > 0) {
          gsap.fromTo(
            bars,
            { scaleY: 0.06, opacity: 0.35, transformOrigin: 'bottom center' },
            {
              scaleY: 1,
              opacity: 1,
              duration: 0.85,
              stagger: 0.07,
              ease: 'power3.out',
              clearProps: 'transform,opacity',
              scrollTrigger: {
                trigger: progressCard,
                start: 'top 84%',
                once: true,
              },
            }
          );
        }
      }

      // ------------------------------------------------------------------
      // 11. 07 Inklusif & Privat — Trust card stagger
      // ------------------------------------------------------------------
      const trustGrid = root.querySelector('[data-gsap-trust]');
      if (trustGrid) {
        gsap.from(trustGrid.querySelectorAll('[data-gsap-trust-card]'), {
          y: 26,
          opacity: 0,
          duration: 0.56,
          stagger: 0.075,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: trustGrid,
            start: 'top 88%',
            once: true,
          },
        });
      }

      // ------------------------------------------------------------------
      // 12. 08 CTA Banner + QR pop
      // ------------------------------------------------------------------
      const ctaBanner = root.querySelector('[data-gsap-cta]');
      if (ctaBanner) {
        gsap.from(ctaBanner, {
          y: 38,
          opacity: 0,
          scale: 0.965,
          duration: 0.72,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: ctaBanner,
            start: 'top 89%',
            once: true,
          },
        });

        const qrCard = ctaBanner.querySelector('[data-gsap-qr]');
        if (qrCard) {
          gsap.from(qrCard, {
            scale: 0.82,
            rotate: -4,
            opacity: 0,
            duration: 0.72,
            delay: 0.14,
            ease: 'back.out(1.6)',
            clearProps: 'transform,opacity',
            scrollTrigger: {
              trigger: ctaBanner,
              start: 'top 88%',
              once: true,
            },
          });
        }
      }

      // ------------------------------------------------------------------
      // 13. Footer watermark horizontal scroll drift
      // ------------------------------------------------------------------
      const watermark = root.querySelector('[data-gsap-watermark]');
      if (watermark) {
        mm.add('(min-width: 768px)', () => {
          gsap.fromTo(
            watermark,
            { x: -32 },
            {
              x: 32,
              ease: 'none',
              scrollTrigger: {
                trigger: watermark,
                start: 'top bottom',
                end: 'bottom top',
                scrub: 0.6,
              },
            }
          );
        });
      }

      return () => {
        mm.revert();
      };
    }, root);

    // Ensure accurate trigger offsets after webfonts settle
    const refreshTimer = window.setTimeout(() => ScrollTrigger.refresh(), 280);
    if ('fonts' in document) {
      void document.fonts.ready.then(() => ScrollTrigger.refresh());
    }

    return () => {
      window.clearTimeout(refreshTimer);
      ctx.revert();
    };
  }, [rootRef]);

  // Refresh scroll trigger measurements cleanly when UI language text wraps differently
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      ScrollTrigger.refresh();
    });
    return () => cancelAnimationFrame(raf);
  }, [langKey]);
}
