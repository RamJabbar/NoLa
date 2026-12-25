'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  BookOpen,
  ChevronDown,
  Globe,
  GraduationCap,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Mic,
  Newspaper,
  QrCode,
  ShieldCheck,
  Trophy,
  User,
  Users,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n';
import {
  notifyAuthChanged,
  useI18n,
  type FontScale,
} from '@/components/I18nProvider';
import { useSlidingIndicator } from '@/components/MotionPrimitives';
import { NolaLogo } from '@/components/NolaLogo';
import { clearOfflineSession } from '@/lib/offline/db';
import type {
  AdminSessionUser,
  LanguageCode,
  StudentSessionUser,
  TeacherSessionUser,
} from '@/types';

interface AuthMeResponse {
  teacher: TeacherSessionUser | null;
  student:
    | (StudentSessionUser & {
        className?: string;
        level?: number;
        totalPoints?: number;
      })
    | null;
  admin: AdminSessionUser | null;
}

interface NavLinkItem {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
}

const FONT_SCALE_OPTIONS: Array<{ value: FontScale; label: string; aria: string }> = [
  { value: 'normal', label: 'A', aria: '100%' },
  { value: 'large', label: 'A+', aria: '112.5%' },
  { value: 'xlarge', label: 'A++', aria: '125%' },
];

// Preserve hydrated auth across fullscreen workspace unmounts (e.g., /app/class/* -> /app)
// so returning to normal pages never flickers back to the Guest navbar.
let cachedNavbarAuth: AuthMeResponse | null = null;

export function Navbar() {
  const pathname = usePathname();
  const isLearningSession =
    Boolean(pathname?.startsWith('/app/teacher/class/')) ||
    Boolean(pathname?.startsWith('/app/class/')) ||
    Boolean(pathname?.startsWith('/app/offline/board'));
  const isManajemenConsole =
    Boolean(pathname?.startsWith('/app/manajemen')) &&
    pathname !== '/app/manajemen/login';

  if (isLearningSession || isManajemenConsole) {
    return null;
  }

  return <NavbarInner pathname={pathname} />;
}

function NavbarInner({ pathname }: { pathname: string | null }) {
  const router = useRouter();
  const { lang, setLang, messages, fontScale, setFontScale, isOnline } = useI18n();
  const navLinkSizeClass =
    fontScale === 'xlarge'
      ? 'px-[8px] py-[4px] text-[11px] min-h-[28px] xl:px-[10px]'
      : fontScale === 'large'
        ? 'px-[8px] py-[4px] text-[11px] xl:px-[10px] xl:text-[11.5px] min-h-[32px]'
        : 'px-[8px] py-[4px] text-[11.5px] xl:px-[10px] xl:text-xs min-h-[32px]';

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [appearanceMenuOpen, setAppearanceMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [auth, setAuth] = useState<AuthMeResponse>(
    () =>
      cachedNavbarAuth ?? {
        teacher: null,
        student: null,
        admin: null,
      }
  );
  const [authLoaded, setAuthLoaded] = useState<boolean>(() => cachedNavbarAuth !== null);
  const [loggingOut, setLoggingOut] = useState(false);

  const headerRef = useRef<HTMLElement>(null);
  const navContainerRef = useRef<HTMLDivElement>(null);
  const appearanceMenuRef = useRef<HTMLDivElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const authLoadedRef = useRef(false);
  const authReqIdRef = useRef(0);
  const prevPathnameRef = useRef<string | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const fetchAuth = useCallback(async () => {
    const reqId = ++authReqIdRef.current;
    try {
      const res = await fetch('/api/auth/me', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (reqId !== authReqIdRef.current) return;
      if (!res.ok) return;
      const data = (await res.json()) as AuthMeResponse;
      if (reqId !== authReqIdRef.current) return;
      const nextAuth: AuthMeResponse = {
        teacher: data.teacher ?? null,
        student: data.student ?? null,
        admin: data.admin ?? null,
      };
      cachedNavbarAuth = nextAuth;
      setAuth(nextAuth);
      setAuthLoaded(true);
    } catch {
      if (reqId === authReqIdRef.current) {
        setAuthLoaded(true);
      }
    }
  }, []);

  useEffect(() => {
    const prev = prevPathnameRef.current;
    prevPathnameRef.current = pathname;
    const leftAuthRoute =
      prev !== pathname &&
      Boolean(
        prev?.startsWith('/app/login') ||
          prev?.startsWith('/app/join') ||
          prev?.startsWith('/app/manajemen/login')
      );
    if (!authLoadedRef.current || leftAuthRoute) {
      authLoadedRef.current = true;
      void fetchAuth();
    }
  }, [fetchAuth, pathname]);

  useEffect(() => {
    const onAuthChange = () => {
      void fetchAuth();
    };
    window.addEventListener('nola-auth-changed', onAuthChange);
    return () => {
      window.removeEventListener('nola-auth-changed', onAuthChange);
    };
  }, [fetchAuth]);

  // Close menus on route change
  useEffect(() => {
    setMobileMenuOpen(false);
    setAppearanceMenuOpen(false);
    setAccountMenuOpen(false);
  }, [pathname]);

  // Close floating popovers and tablet drawer on Escape or outside pointer click
  useEffect(() => {
    if (!appearanceMenuOpen && !accountMenuOpen && !mobileMenuOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAppearanceMenuOpen(false);
        setAccountMenuOpen(false);
        setMobileMenuOpen(false);
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (
        appearanceMenuOpen &&
        appearanceMenuRef.current &&
        !appearanceMenuRef.current.contains(target)
      ) {
        setAppearanceMenuOpen(false);
      }
      if (
        accountMenuOpen &&
        accountMenuRef.current &&
        !accountMenuRef.current.contains(target)
      ) {
        setAccountMenuOpen(false);
      }
      if (
        mobileMenuOpen &&
        window.innerWidth >= 768 &&
        headerRef.current &&
        !headerRef.current.contains(target)
      ) {
        setMobileMenuOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [appearanceMenuOpen, accountMenuOpen, mobileMenuOpen]);

  // Close tablet/mobile menu when crossing into desktop breakpoint (>= 1024px)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setMobileMenuOpen(false);
    };
    if (mq.matches) setMobileMenuOpen(false);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const handleLogout = async (role: 'teacher' | 'student' | 'all' = 'all') => {
    setLoggingOut(true);
    setAccountMenuOpen(false);
    setMobileMenuOpen(false);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ role }),
      });
      try {
        window.sessionStorage.removeItem('nola_jwt');
      } catch {
        // Ignore storage restrictions
      }
      await clearOfflineSession();
      const cleared: AuthMeResponse = { teacher: null, student: null, admin: null };
      cachedNavbarAuth = cleared;
      setAuth(cleared);
      setAuthLoaded(true);
      notifyAuthChanged();
      if (
        pathname?.startsWith('/app/teacher') ||
        pathname?.startsWith('/app/class') ||
        pathname?.startsWith('/app/student') ||
        pathname?.startsWith('/app/manajemen')
      ) {
        router.push('/app');
      }
    } catch {
      // Ignore network errors during offline logout attempt
    } finally {
      setLoggingOut(false);
    }
  };

  const shortDictLabel =
    lang === 'de' ? 'Wörterbuch' : lang === 'en' ? 'Dictionary' : 'Kamus';
  const shortSpeakLabel =
    lang === 'de' ? 'Sprechen' : lang === 'en' ? 'Speaking' : 'Bicara';
  const shortMadingLabel =
    lang === 'de' ? 'Mading' : lang === 'en' ? 'Wall' : 'Mading';

  const navLinks: NavLinkItem[] = auth.admin
    ? [
        {
          href: '/app/manajemen',
          label:
            lang === 'de'
              ? 'Verwaltung'
              : lang === 'en'
                ? 'Management Console'
                : 'Konsol Manajemen',
          icon: ShieldCheck,
        },
      ]
    : auth.teacher
      ? [
          {
            href: '/app/teacher',
            label:
              lang === 'de'
                ? 'Meine Klassen'
                : lang === 'en'
                  ? 'My Classes'
                  : 'Kelas Saya',
            icon: LayoutDashboard,
          },
          {
            href: '/app/teacher/students',
            label:
              lang === 'de' ? 'Schüler' : lang === 'en' ? 'Students' : 'Siswa',
            icon: Users,
          },
          {
            href: '/app/teacher/challenges',
            label: messages.nav.challenges,
            icon: Trophy,
          },
          {
            href: '/app/teacher/dashboard',
            label:
              lang === 'de'
                ? 'Fortschritt'
                : lang === 'en'
                  ? 'Progress'
                  : 'Progres',
            icon: BarChart3,
          },
          {
            href: '/app/mading',
            label: shortMadingLabel,
            icon: Newspaper,
          },
          {
            href: '/app/dictionary',
            label: shortDictLabel,
            icon: BookOpen,
          },
        ]
      : auth.student
        ? [
            {
              href: '/app/student/classes',
              label:
                lang === 'de'
                  ? 'Meine Klassen'
                  : lang === 'en'
                    ? 'My Classes'
                    : 'Kelasku',
              icon: GraduationCap,
            },
            {
              href: '/app/student/challenges',
              label: messages.nav.challenges,
              icon: Trophy,
            },
            {
              href: '/app/speaking',
              label: shortSpeakLabel,
              icon: Mic,
            },
            {
              href: '/app/dictionary',
              label: shortDictLabel,
              icon: BookOpen,
            },
            {
              href: '/app/mading',
              label: shortMadingLabel,
              icon: Newspaper,
            },
          ]
        : [
            {
              href: '/app',
              label: lang === 'de' ? 'Start' : lang === 'en' ? 'Home' : 'Beranda',
              icon: Home,
            },
            {
              href: '/app/dictionary',
              label: shortDictLabel,
              icon: BookOpen,
            },
            {
              href: '/app/mading',
              label: shortMadingLabel,
              icon: Newspaper,
            },
          ];

  const isActive = (href: string) => {
    if (href === '/app/teacher') {
      return (
        pathname === '/app/teacher' ||
        Boolean(pathname?.startsWith('/app/teacher/class/'))
      );
    }
    if (href === '/app/student/classes') {
      return (
        pathname === '/app/student/classes' ||
        Boolean(pathname?.startsWith('/app/class/'))
      );
    }
    if (href === '/app') return pathname === '/app';
    return pathname === href || Boolean(pathname?.startsWith(`${href}/`));
  };

  const activeNavHref = navLinks.find((item) => isActive(item.href))?.href ?? null;
  const navPill = useSlidingIndicator(navContainerRef, activeNavHref, [
    lang,
    fontScale,
    pathname,
    auth.teacher?.id,
    auth.student?.id,
    auth.student?.classCode,
    auth.admin?.role,
  ]);

  const currentFontLabel =
    FONT_SCALE_OPTIONS.find((opt) => opt.value === fontScale)?.label ?? 'A';

  const brandHref = auth.admin
    ? '/app/manajemen'
    : auth.teacher
      ? '/app/teacher'
      : auth.student
        ? '/app'
        : '/';

  const switchClassLabel =
    lang === 'de'
      ? 'Klasse wechseln'
      : lang === 'en'
        ? 'Switch / Join Class'
        : 'Ganti / Gabung Kelas';

  const teacherPillLabel =
    lang === 'de' ? 'LEHRER' : lang === 'en' ? 'TEACHER' : 'GURU';
  const studentPillLabel =
    lang === 'de' ? 'SCHÜLER' : lang === 'en' ? 'STUDENT' : 'SISWA';

  const mobileBottomLinks = auth.teacher
    ? [
        {
          href: '/app/teacher',
          label: lang === 'de' ? 'Klassen' : lang === 'en' ? 'Classes' : 'Kelas',
          icon: LayoutDashboard,
          active:
            pathname === '/app/teacher' ||
            Boolean(pathname?.startsWith('/app/teacher/class/')),
        },
        {
          href: '/app/teacher/students',
          label: lang === 'de' ? 'Schüler' : lang === 'en' ? 'Students' : 'Siswa',
          icon: Users,
          active: Boolean(pathname?.startsWith('/app/teacher/students')),
        },
        {
          href: '/app/teacher/challenges',
          label:
            lang === 'de' ? 'Aufgaben' : lang === 'en' ? 'Tasks' : 'Tantangan',
          icon: Trophy,
          active: Boolean(pathname?.startsWith('/app/teacher/challenges')),
        },
        {
          href: '/app/teacher/dashboard',
          label: lang === 'de' ? 'Stand' : lang === 'en' ? 'Stats' : 'Progres',
          icon: BarChart3,
          active: Boolean(pathname?.startsWith('/app/teacher/dashboard')),
        },
        {
          href: '/app/mading',
          label: lang === 'de' ? 'Wand' : lang === 'en' ? 'Wall' : 'Mading',
          icon: Newspaper,
          active: Boolean(pathname?.startsWith('/app/mading')),
        },
      ]
    : auth.student
      ? [
          {
            href: '/app/student/classes',
            label:
              lang === 'de' ? 'Klassen' : lang === 'en' ? 'Classes' : 'Kelasku',
            icon: GraduationCap,
            active:
              pathname === '/app/student/classes' ||
              Boolean(pathname?.startsWith('/app/class/')),
          },
          {
            href: '/app/student/challenges',
            label:
              lang === 'de' ? 'Aufgaben' : lang === 'en' ? 'Tasks' : 'Tantangan',
            icon: Trophy,
            active: Boolean(pathname?.startsWith('/app/student/challenges')),
          },
          {
            href: '/app/speaking',
            label: lang === 'de' ? 'Üben' : lang === 'en' ? 'Speak' : 'Bicara',
            icon: Mic,
            active: Boolean(pathname?.startsWith('/app/speaking')),
          },
          {
            href: '/app/dictionary',
            label: lang === 'de' ? 'Wörter' : lang === 'en' ? 'Dict' : 'Kamus',
            icon: BookOpen,
            active: Boolean(pathname?.startsWith('/app/dictionary')),
          },
          {
            href: '/app/student/profile',
            label: lang === 'de' ? 'Profil' : lang === 'en' ? 'Profile' : 'Profil',
            icon: User,
            active: Boolean(pathname?.startsWith('/app/student/profile')),
          },
        ]
      : [
          {
            href: '/app',
            label: lang === 'de' ? 'Start' : lang === 'en' ? 'Home' : 'Beranda',
            icon: Home,
            active: pathname === '/app',
          },
          {
            href: '/app/dictionary',
            label: lang === 'de' ? 'Wörter' : lang === 'en' ? 'Dict' : 'Kamus',
            icon: BookOpen,
            active: Boolean(pathname?.startsWith('/app/dictionary')),
          },
          {
            href: '/app/mading',
            label: lang === 'de' ? 'Wand' : lang === 'en' ? 'Wall' : 'Mading',
            icon: Newspaper,
            active: Boolean(pathname?.startsWith('/app/mading')),
          },
          {
            href: '/app/login',
            label: messages.nav.login,
            icon: User,
            active: Boolean(pathname?.startsWith('/app/login')),
          },
        ];

  return (
    <>
      <a href="#main-content" className="skip-link">
        {lang === 'de'
          ? 'Direkt zum Hauptinhalt springen'
          : lang === 'en'
            ? 'Skip to main content'
            : 'Langsung ke konten utama'}
      </a>

      <header
        ref={headerRef}
        className={`no-print pointer-events-none sticky top-3 z-50 px-[12px] transition-transform duration-200 ease-out sm:px-[16px] ${
          auth.admin ? '' : 'hidden md:block'
        } ${
          scrolled ? '-translate-y-0.5' : 'translate-y-0'
        }`}
      >
        <div
          className={`pointer-events-auto mx-auto flex h-[58px] w-full max-w-[1600px] items-center justify-between gap-[6px] rounded-full border px-[12px] backdrop-blur-md transition-[background-color,border-color,box-shadow] duration-200 ease-out sm:px-[16px] ${
            scrolled
              ? 'border-[#D5CBBF] bg-white/98 shadow-[0_12px_28px_rgba(11,26,51,0.10)]'
              : 'border-[#E7DFD3] bg-white/95 shadow-[0_4px_18px_rgba(11,26,51,0.05)]'
          }`}
        >
          {/* Brand Logo + Distinct Role Pill (Top-Left) */}
          <div className="flex shrink-0 items-center gap-[8px]">
            <Link
              href={brandHref}
              className="flex shrink-0 items-center rounded-full py-0.5 pr-1 transition-opacity hover:opacity-90"
              aria-label={`${messages.common.appName} — ${messages.common.appTagline}`}
            >
              <NolaLogo />
            </Link>
            {auth.admin ? (
              <span
                className={`hidden items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider xl:inline-flex ${
                  auth.admin.isSuperAdmin
                    ? 'border border-[#FF6B1A]/40 bg-[#0B1A33] text-[#FF6B1A]'
                    : 'border border-[#BFDBFE] bg-[#EEF4FF] text-[#165DFC]'
                }`}
              >
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                {auth.admin.isSuperAdmin ? 'SUPERADMIN' : 'ADMIN'}
              </span>
            ) : auth.teacher ? (
              <span className="hidden items-center gap-1 rounded-full border border-[#FF6B1A]/35 bg-[#FFF3EB] px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#B94100] xl:inline-flex">
                <GraduationCap className="h-3 w-3" aria-hidden="true" />
                {teacherPillLabel}
              </span>
            ) : auth.student ? (
              <span className="hidden items-center gap-1 rounded-full border border-[#165DFC]/30 bg-[#EEF4FF] px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#165DFC] xl:inline-flex">
                <User className="h-3 w-3" aria-hidden="true" />
                {studentPillLabel}
              </span>
            ) : null}
          </div>

          {/* Desktop Navigation — px breakpoint immune to A+/A++ root font-size scaling */}
          <nav
            aria-label="Primary Navigation"
            className="hidden min-w-0 flex-1 items-center justify-center min-[1024px]:flex"
          >
            <div ref={navContainerRef} className="relative flex items-center gap-[2px]">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 left-0 rounded-full bg-[#0B1A33] shadow-xs"
                style={{
                  width: navPill.width,
                  transform: `translate3d(${navPill.left}px, 0, 0)`,
                  opacity: navPill.ready ? 1 : 0,
                  transition: navPill.transition,
                }}
              />
              {navLinks.map(({ href, label, icon: Icon, badge }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    data-slide-key={href}
                    aria-current={active ? 'page' : undefined}
                    className={`relative z-10 inline-flex items-center gap-1.5 rounded-full font-semibold transition-colors duration-200 ${navLinkSizeClass} ${
                      active
                        ? navPill.ready
                          ? 'text-white'
                          : 'bg-[#0B1A33] text-white'
                        : 'text-[#4A5568] hover:text-[#0B1A33]'
                    }`}
                  >
                    <Icon
                      className="hidden h-3.5 w-3.5 shrink-0 2xl:inline"
                      aria-hidden="true"
                    />
                    <span className="whitespace-nowrap">{label}</span>
                    {badge && (
                      <span
                        className={`hidden rounded-full px-1.5 py-0.5 font-mono text-[10px] font-extrabold tracking-wide xl:inline-block ${
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-[#EEF4FF] text-[#165DFC]'
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </nav>

          {/* Right Utilities: Compact Appearance Popover, Role Account Dropdown / CTAs, Mobile Menu */}
          <div className="flex shrink-0 items-center gap-[6px]">
            {/* Compact Appearance Popover (ID · A) */}
            <div ref={appearanceMenuRef} className="relative hidden md:block">
              <button
                type="button"
                onClick={() => {
                  setAppearanceMenuOpen((prev) => {
                    const next = !prev;
                    if (next) {
                      setAccountMenuOpen(false);
                      setMobileMenuOpen(false);
                    }
                    return next;
                  });
                }}
                aria-expanded={appearanceMenuOpen}
                aria-haspopup="true"
                aria-controls="navbar-appearance-popover"
                aria-label={`${messages.nav.languageSwitcher} & ${messages.whiteboard.fontSizeLabel}`}
                className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  appearanceMenuOpen
                    ? 'border-[#0B1A33] bg-[#0B1A33] text-white'
                    : 'border-[#E7DFD3] bg-[#F7F1E6] text-[#0B1A33] hover:border-[#D5CBBF] hover:bg-[#EFE6D7]'
                }`}
              >
                <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">
                  {lang.toUpperCase()} · {currentFontLabel}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                    appearanceMenuOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {appearanceMenuOpen && (
                <div
                  id="navbar-appearance-popover"
                  className="nola-dropdown-in absolute top-full right-0 z-50 mt-2 w-60 rounded-2xl border border-[#E7DFD3] bg-white p-3 shadow-[0_14px_34px_rgba(11,26,51,0.14)]"
                >
                  <div>
                    <p className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
                      {messages.nav.languageSwitcher}
                    </p>
                    <div
                      role="group"
                      aria-label={messages.nav.languageSwitcher}
                      className="grid grid-cols-3 gap-1 rounded-xl border border-[#E7DFD3] bg-[#F7F1E6] p-1"
                    >
                      {SUPPORTED_LANGUAGES.map((item) => {
                        const selected = item.code === lang;
                        return (
                          <button
                            key={item.code}
                            type="button"
                            onClick={() => setLang(item.code as LanguageCode)}
                            aria-pressed={selected}
                            aria-label={`${messages.nav.languageSwitcher}: ${item.nativeLabel}`}
                            className={`min-h-8 rounded-lg px-2 py-1 text-xs font-bold uppercase transition-colors ${
                              selected
                                ? 'bg-[#0B1A33] text-white shadow-xs'
                                : 'text-[#4A5568] hover:text-[#0B1A33]'
                            }`}
                          >
                            {item.flagCode ?? item.code.toUpperCase()}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-3 border-t border-[#E7DFD3] pt-2.5">
                    <p className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
                      {messages.whiteboard.fontSizeLabel}
                    </p>
                    <div
                      role="group"
                      aria-label={messages.whiteboard.fontSizeLabel}
                      className="grid grid-cols-3 gap-1 rounded-xl border border-[#E7DFD3] bg-[#F7F1E6] p-1"
                    >
                      {FONT_SCALE_OPTIONS.map((opt) => {
                        const selected = fontScale === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setFontScale(opt.value)}
                            aria-pressed={selected}
                            aria-label={`${messages.whiteboard.fontSizeLabel}: ${opt.aria}`}
                            title={`${messages.whiteboard.fontSizeLabel} (${opt.aria})`}
                            className={`min-h-8 rounded-lg px-2 py-1 text-xs font-bold transition-colors ${
                              selected
                                ? 'bg-[#0B1A33] text-white shadow-xs'
                                : 'text-[#4A5568] hover:text-[#0B1A33]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Role-Aware Desktop/Tablet Right Actions (md:flex) */}
            {auth.admin ? (
              <div className="hidden items-center gap-1.5 md:flex">
                <Link
                  href="/app/manajemen"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#0B1A33] bg-[#0B1A33] px-3 py-1 text-xs font-bold text-white transition-colors hover:bg-[#172C52]"
                  title={`${auth.admin.isSuperAdmin ? 'Superadmin' : 'Admin'}: ${auth.admin.name}`}
                >
                  <ShieldCheck
                    className="h-3.5 w-3.5 shrink-0 text-[#FF6B1A]"
                    aria-hidden="true"
                  />
                  <span className="max-w-[96px] truncate xl:max-w-[140px]">
                    {auth.admin.isSuperAdmin ? 'Superadmin' : 'Admin'} ·{' '}
                    {auth.admin.name}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => void handleLogout('all')}
                  disabled={loggingOut}
                  aria-label={messages.nav.logout}
                  title={messages.nav.logout}
                  className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-full border border-[#E7DFD3] bg-white px-2 text-xs font-semibold text-[#4A5568] transition-colors hover:border-[var(--nola-danger)] hover:bg-[var(--nola-danger-soft)] hover:text-[var(--nola-danger)]"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ) : auth.teacher ? (
              <div ref={accountMenuRef} className="relative hidden md:block">
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen((prev) => {
                      const next = !prev;
                      if (next) {
                        setAppearanceMenuOpen(false);
                        setMobileMenuOpen(false);
                      }
                      return next;
                    });
                  }}
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  aria-controls="navbar-account-menu"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#FF6B1A]/35 bg-[#FFF3EB] px-3 py-1 text-xs font-bold text-[#B94100] transition-colors hover:bg-[#FFE6D4]"
                >
                  <GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="max-w-[96px] truncate xl:max-w-[140px]">
                    {auth.teacher.name}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                      accountMenuOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {accountMenuOpen && (
                  <div
                    id="navbar-account-menu"
                    role="menu"
                    className="nola-dropdown-in absolute top-full right-0 z-50 mt-2 w-56 rounded-2xl border border-[#E7DFD3] bg-white p-1.5 shadow-[0_14px_34px_rgba(11,26,51,0.14)]"
                  >
                    <Link
                      href="/app/speaking"
                      role="menuitem"
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-[#0B1A33] transition-colors hover:bg-[#FBF6EE]"
                    >
                      <Mic className="h-4 w-4 shrink-0 text-[#FF6B1A]" aria-hidden="true" />
                      <span>{messages.nav.speaking}</span>
                    </Link>
                    <Link
                      href="/app"
                      role="menuitem"
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-[#0B1A33] transition-colors hover:bg-[#FBF6EE]"
                    >
                      <Home className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true" />
                      <span>{messages.landing.workspace}</span>
                    </Link>
                    <div className="my-1 border-t border-[#E7DFD3]" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleLogout('all')}
                      disabled={loggingOut}
                      className="flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-[#4A5568] transition-colors hover:bg-[var(--nola-danger-soft)] hover:text-[var(--nola-danger)]"
                    >
                      <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{messages.nav.logout}</span>
                    </button>
                  </div>
                )}
              </div>
            ) : auth.student ? (
              <div ref={accountMenuRef} className="relative hidden md:block">
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen((prev) => {
                      const next = !prev;
                      if (next) {
                        setAppearanceMenuOpen(false);
                        setMobileMenuOpen(false);
                      }
                      return next;
                    });
                  }}
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  aria-controls="navbar-account-menu"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#165DFC]/30 bg-[#EEF4FF] px-3 py-1 text-xs font-bold text-[#165DFC] transition-colors hover:bg-[#DCE8FF]"
                >
                  <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="max-w-[96px] truncate xl:max-w-[140px]">
                    {auth.student.nickname}
                  </span>
                  {auth.student.level !== undefined && (
                    <span className="rounded-full bg-[#165DFC] px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                      Lv.{auth.student.level}
                    </span>
                  )}
                  <ChevronDown
                    className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                      accountMenuOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {accountMenuOpen && (
                  <div
                    id="navbar-account-menu"
                    role="menu"
                    className="nola-dropdown-in absolute top-full right-0 z-50 mt-2 w-60 rounded-2xl border border-[#E7DFD3] bg-white p-1.5 shadow-[0_14px_34px_rgba(11,26,51,0.14)]"
                  >
                    <Link
                      href="/app/student/profile"
                      role="menuitem"
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex min-h-10 items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-[#0B1A33] transition-colors hover:bg-[#FBF6EE]"
                    >
                      <span className="flex items-center gap-2.5">
                        <User
                          className="h-4 w-4 shrink-0 text-[#165DFC]"
                          aria-hidden="true"
                        />
                        <span>{messages.nav.profile}</span>
                      </span>
                      {(auth.student.level !== undefined ||
                        auth.student.totalPoints !== undefined) && (
                        <span className="rounded-full bg-[#EEF4FF] px-2 py-0.5 text-[10px] font-extrabold text-[#165DFC]">
                          {auth.student.level !== undefined
                            ? `Lv.${auth.student.level}`
                            : ''}
                          {auth.student.level !== undefined &&
                          auth.student.totalPoints !== undefined
                            ? ' · '
                            : ''}
                          {auth.student.totalPoints !== undefined
                            ? `${auth.student.totalPoints} pts`
                            : ''}
                        </span>
                      )}
                    </Link>
                    <Link
                      href="/app/student/classes"
                      role="menuitem"
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex min-h-10 items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold text-[#0B1A33] transition-colors hover:bg-[#FBF6EE]"
                    >
                      <QrCode
                        className="h-4 w-4 shrink-0 text-[#64748B]"
                        aria-hidden="true"
                      />
                      <span>{switchClassLabel}</span>
                    </Link>
                    <div className="my-1 border-t border-[#E7DFD3]" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleLogout('all')}
                      disabled={loggingOut}
                      className="flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-bold text-[#4A5568] transition-colors hover:bg-[var(--nola-danger-soft)] hover:text-[var(--nola-danger)]"
                    >
                      <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{messages.nav.logout}</span>
                    </button>
                  </div>
                )}
              </div>
            ) : !authLoaded ? (
              <div
                className="hidden h-9 w-36 animate-pulse rounded-full bg-[#F7F1E6] sm:block"
                aria-hidden="true"
              />
            ) : (
              <div className="hidden items-center gap-1.5 md:flex">
                <Link
                  href="/app/join"
                  className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#D5CBBF] bg-white px-3 py-1.5 text-[12px] font-bold text-[#0B1A33] transition hover:border-[#0B1A33] hover:bg-[#FBF6EE]"
                >
                  {messages.nav.joinClass}
                </Link>
                <Link
                  href="/app/login"
                  className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#0B1A33] px-3.5 py-1.5 text-[12px] font-bold text-white transition hover:bg-[#162D54]"
                >
                  {messages.nav.login}
                </Link>
              </div>
            )}

            {/* Mobile Hamburger Button (44x44 ergonomic target on < 1024px) */}
            <button
              type="button"
              onClick={() => {
                setAppearanceMenuOpen(false);
                setAccountMenuOpen(false);
                setMobileMenuOpen((open) => !open);
              }}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-menu"
              aria-label={mobileMenuOpen ? messages.common.close : 'Menu'}
              className="touch-target inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] text-[#0B1A33] transition-transform duration-150 hover:bg-[#E7DFD3]/40 active:scale-[0.97] min-[1024px]:hidden"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Tablet Dropdown Drawer (768px–1023px) — Desktop >= 1024px unaffected */}
        {mobileMenuOpen && (
          <div
            id="mobile-nav-menu"
            className="nola-dropdown-in pointer-events-auto mx-auto mt-2 hidden max-w-7xl rounded-3xl border border-[#E7DFD3] bg-white p-4 shadow-xl md:block min-[1024px]:hidden"
          >
            <nav aria-label="Mobile Navigation" className="grid grid-cols-2 gap-2">
              {navLinks.map(({ href, label, icon: Icon, badge }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`touch-target flex items-center gap-2 rounded-2xl border px-3 py-2 text-sm font-semibold transition-colors ${
                      active
                        ? 'border-[#0B1A33] bg-[#0B1A33] text-white'
                        : 'border-[#E7DFD3] bg-[#FBF6EE] text-[#0B1A33]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="leading-tight">{label}</span>
                    {badge && (
                      <span
                        className={`ml-auto rounded-full px-1.5 py-0.5 font-mono text-[10px] font-extrabold ${
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-[#EEF4FF] text-[#165DFC]'
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nola-border)] pt-3">
              {/* Tablet Language Switcher */}
              <div
                role="group"
                aria-label={messages.nav.languageSwitcher}
                className="inline-flex items-center rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-0.5"
              >
                {SUPPORTED_LANGUAGES.map((item) => {
                  const selected = item.code === lang;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => setLang(item.code as LanguageCode)}
                      aria-pressed={selected}
                      className={`min-h-9 rounded-md px-3 py-1 text-xs font-bold uppercase ${
                        selected
                          ? 'bg-[var(--nola-ink)] text-white'
                          : 'text-[var(--nola-ink-secondary)]'
                      }`}
                    >
                      {item.flagCode ?? item.code.toUpperCase()}
                    </button>
                  );
                })}
              </div>

              {/* Tablet Font Size Switcher */}
              <div
                role="group"
                aria-label={messages.whiteboard.fontSizeLabel}
                className="inline-flex items-center rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-0.5"
              >
                {FONT_SCALE_OPTIONS.map((opt) => {
                  const selected = fontScale === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setFontScale(opt.value)}
                      aria-pressed={selected}
                      className={`min-h-9 rounded-md px-3 py-1 text-xs font-bold ${
                        selected
                          ? 'bg-[var(--nola-ink)] text-white'
                          : 'text-[var(--nola-ink-secondary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tablet Account Shortcut & Logout / Guest CTAs */}
            {auth.teacher || auth.student || auth.admin ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nola-border)] pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  {auth.admin ? (
                    <Link
                      href="/app/manajemen"
                      onClick={() => setMobileMenuOpen(false)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#0B1A33] px-3 py-1 text-xs font-bold text-white"
                    >
                      <ShieldCheck
                        className="h-3.5 w-3.5 text-[#FF6B1A]"
                        aria-hidden="true"
                      />
                      <span>
                        {auth.admin.isSuperAdmin ? 'Superadmin' : 'Admin'}:{' '}
                        {auth.admin.name}
                      </span>
                    </Link>
                  ) : auth.teacher ? (
                    <>
                      <Link
                        href="/app/teacher"
                        onClick={() => setMobileMenuOpen(false)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[var(--nola-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--nola-primary-ink)]"
                      >
                        <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{auth.teacher.name}</span>
                      </Link>
                      <Link
                        href="/app/speaking"
                        onClick={() => setMobileMenuOpen(false)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-[#FBF6EE] px-3 py-1 text-xs font-bold text-[#0B1A33]"
                      >
                        <Mic className="h-3.5 w-3.5 text-[#FF6B1A]" aria-hidden="true" />
                        <span>{messages.nav.speaking}</span>
                      </Link>
                    </>
                  ) : auth.student ? (
                    <>
                      <Link
                        href="/app/student/profile"
                        onClick={() => setMobileMenuOpen(false)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[var(--nola-accent-soft)] px-3 py-1 text-xs font-bold text-[#165DFC]"
                      >
                        <User className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {messages.nav.profile} ({auth.student.nickname})
                        </span>
                      </Link>
                      <Link
                        href="/app/join"
                        onClick={() => setMobileMenuOpen(false)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-[#FBF6EE] px-3 py-1 text-xs font-bold text-[#0B1A33]"
                      >
                        <QrCode className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                        <span>{switchClassLabel}</span>
                      </Link>
                    </>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => void handleLogout('all')}
                  disabled={loggingOut}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--nola-danger)]/40 bg-[var(--nola-danger-soft)] px-3 py-1 text-xs font-bold text-[var(--nola-danger)]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{messages.nav.logout}</span>
                </button>
              </div>
            ) : (
              <div className="mt-3 flex items-center justify-end gap-2 border-t border-[var(--nola-border)] pt-3">
                <Link
                  href="/app/join"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-[#D5CBBF] bg-[#FBF6EE] px-4 text-xs font-bold text-[#0B1A33]"
                >
                  <QrCode className="h-3.5 w-3.5 text-[#165DFC]" aria-hidden="true" />
                  <span>{messages.nav.joinClass}</span>
                </Link>
                <Link
                  href="/app/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex min-h-10 items-center justify-center rounded-full bg-[#0B1A33] px-5 text-xs font-bold text-white"
                >
                  {messages.nav.login}
                </Link>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Mobile-Only Native Bottom Sheet Navigation (< 768px) */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Navigasi Mobile NoLa"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
          className="no-print fixed inset-0 z-[60] flex items-end bg-[#0F172A]/45 backdrop-blur-xs md:hidden"
        >
          <div className="nola-sheet-up max-h-[85dvh] w-full overflow-y-auto rounded-t-3xl border-t border-[#EBE3D9] bg-white px-4 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#D5CBBF]" aria-hidden="true" />
            <div className="mb-3 flex items-center justify-between">
              <NolaLogo />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label={messages.common.close}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#FDF8F2] text-[#0F172A] transition-transform duration-150 active:scale-[0.97]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <nav aria-label="Navigasi Mobile" className="grid grid-cols-2 gap-2.5">
              {navLinks.map(({ href, label, icon: Icon, badge }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex min-h-[48px] items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-sm font-bold transition-transform duration-150 active:scale-[0.97] ${
                      active
                        ? 'border-[#0F172A] bg-[#0F172A] text-white shadow-xs'
                        : 'border-[#EBE3D9] bg-[#FDF8F2] text-[#0F172A]'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${active ? 'text-[#FF6B1A]' : 'text-[#64748B]'}`}
                      aria-hidden="true"
                    />
                    <span className="leading-tight">{label}</span>
                    {badge && (
                      <span
                        className={`ml-auto rounded-full px-1.5 py-0.5 font-mono text-[10px] font-extrabold ${
                          active
                            ? 'bg-white/20 text-white'
                            : 'bg-[#EEF4FF] text-[#165DFC]'
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>

            {/* Role-specific quick shortcuts in mobile sheet */}
            {auth.teacher && (
              <div className="mt-2.5">
                <Link
                  href="/app/speaking"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-2.5 rounded-2xl border border-[#EBE3D9] bg-[#FDF8F2] px-3.5 py-2 text-sm font-bold text-[#0F172A] active:scale-[0.98]"
                >
                  <Mic className="h-4 w-4 shrink-0 text-[#FF6B1A]" aria-hidden="true" />
                  <span>{messages.nav.speaking}</span>
                </Link>
              </div>
            )}
            {auth.student && (
              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                <Link
                  href="/app/student/profile"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-2 rounded-2xl border border-[#165DFC]/25 bg-[#EEF4FF] px-3.5 py-2 text-xs font-bold text-[#165DFC] active:scale-[0.98]"
                >
                  <User className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{messages.nav.profile}</span>
                </Link>
                <Link
                  href="/app/join"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[44px] items-center gap-2 rounded-2xl border border-[#EBE3D9] bg-[#FDF8F2] px-3.5 py-2 text-xs font-bold text-[#0F172A] active:scale-[0.98]"
                >
                  <QrCode className="h-4 w-4 shrink-0 text-[#64748B]" aria-hidden="true" />
                  <span className="truncate">{switchClassLabel}</span>
                </Link>
              </div>
            )}

            {/* Language & Font Controls (44px targets) */}
            <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-[#EBE3D9] pt-4">
              <div
                role="group"
                aria-label={messages.nav.languageSwitcher}
                className="grid grid-cols-3 rounded-2xl border border-[#EBE3D9] bg-[#FDF8F2] p-1"
              >
                {SUPPORTED_LANGUAGES.map((item) => {
                  const selected = item.code === lang;
                  return (
                    <button
                      key={item.code}
                      type="button"
                      onClick={() => setLang(item.code as LanguageCode)}
                      aria-pressed={selected}
                      className={`min-h-[44px] rounded-xl text-xs font-extrabold uppercase transition-transform duration-150 active:scale-[0.97] ${
                        selected ? 'bg-[#0F172A] text-white' : 'text-[#4A5568]'
                      }`}
                    >
                      {item.flagCode ?? item.code.toUpperCase()}
                    </button>
                  );
                })}
              </div>

              <div
                role="group"
                aria-label={messages.whiteboard.fontSizeLabel}
                className="grid grid-cols-3 rounded-2xl border border-[#EBE3D9] bg-[#FDF8F2] p-1"
              >
                {FONT_SCALE_OPTIONS.map((opt) => {
                  const selected = fontScale === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setFontScale(opt.value)}
                      aria-pressed={selected}
                      className={`min-h-[44px] rounded-xl text-xs font-extrabold transition-transform duration-150 active:scale-[0.97] ${
                        selected ? 'bg-[#0F172A] text-white' : 'text-[#4A5568]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bottom Account / Auth Action (Thumb Zone) */}
            <div className="mt-4 border-t border-[#EBE3D9] pt-4">
              {auth.admin || auth.teacher || auth.student ? (
                <div className="flex items-center justify-between gap-2.5">
                  {auth.admin ? (
                    <Link
                      href="/app/manajemen"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex min-h-[48px] flex-1 items-center gap-2 rounded-2xl bg-[#0F172A] px-3.5 text-xs font-bold text-white active:scale-[0.98]"
                    >
                      <ShieldCheck className="h-4 w-4 shrink-0 text-[#FF6B1A]" aria-hidden="true" />
                      <span className="truncate">
                        {auth.admin.isSuperAdmin ? 'Superadmin' : 'Admin'}:{' '}
                        {auth.admin.name}
                      </span>
                    </Link>
                  ) : auth.teacher ? (
                    <Link
                      href="/app/teacher"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex min-h-[48px] flex-1 items-center gap-2 rounded-2xl border border-[#FF6B1A]/30 bg-[#FFF3EB] px-3.5 text-xs font-bold text-[#B94100] active:scale-[0.98]"
                    >
                      <GraduationCap className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{auth.teacher.name}</span>
                    </Link>
                  ) : auth.student ? (
                    <Link
                      href="/app/student/profile"
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex min-h-[48px] flex-1 items-center gap-2 rounded-2xl border border-[#165DFC]/30 bg-[#EEF4FF] px-3.5 text-xs font-bold text-[#165DFC] active:scale-[0.98]"
                    >
                      <User className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {auth.student.nickname}
                        {auth.student.level !== undefined
                          ? ` · Lv.${auth.student.level}`
                          : ''}
                      </span>
                    </Link>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => void handleLogout('all')}
                    disabled={loggingOut}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl border border-red-200 bg-red-50 px-4 text-xs font-bold text-red-700 transition-transform duration-150 active:scale-[0.97]"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>{messages.nav.logout}</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <Link
                    href="/app/join"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl border border-[#D5CBBF] bg-[#FDF8F2] text-sm font-bold text-[#0F172A] transition-transform duration-150 active:scale-[0.98]"
                  >
                    <QrCode className="h-4 w-4 text-[#165DFC]" aria-hidden="true" />
                    <span>{messages.nav.joinClass}</span>
                  </Link>
                  <Link
                    href="/app/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex min-h-[48px] items-center justify-center rounded-2xl bg-[#0F172A] text-sm font-bold text-white transition-transform duration-150 active:scale-[0.98]"
                  >
                    {messages.nav.login}
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Native Mobile Floating Pill Bottom Nav (< 768px only — zero impact on desktop) */}
      {!auth.admin && (
        <nav
          aria-label={
            lang === 'de'
              ? 'Schnellnavigation'
              : lang === 'en'
                ? 'Bottom Navigation'
                : 'Navigasi Bawah'
          }
          className="no-print pointer-events-none fixed inset-x-0 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 px-[8px] md:hidden"
        >
          <div className="pointer-events-auto mx-auto flex max-w-sm items-center justify-between gap-[2px] rounded-full border border-white/12 bg-[#0B1A33] p-[5px] shadow-[0_14px_34px_rgba(11,26,51,0.34),0_4px_12px_rgba(11,26,51,0.18)]">
            {mobileBottomLinks.map(({ href, label, icon: Icon, active }) => (
              <Link
                key={href}
                href={href}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
                className={`no-nola-motion flex min-h-[44px] items-center justify-center rounded-full transition-[background-color,color,padding,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.94] ${
                  active
                    ? 'gap-[5px] bg-white px-[10px] py-[8px] text-[#0B1A33] shadow-[0_2px_10px_rgba(0,0,0,0.16)]'
                    : 'w-[40px] shrink-0 text-slate-300/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon
                  className={`shrink-0 ${
                    active ? 'h-[18px] w-[18px] text-[#FF6B1A]' : 'h-[19px] w-[19px]'
                  }`}
                  strokeWidth={active ? 2.4 : 1.85}
                  aria-hidden="true"
                />
                {active && (
                  <span className="max-w-[78px] truncate whitespace-nowrap text-xs font-extrabold tracking-tight text-[#0B1A33]">
                    {label}
                  </span>
                )}
              </Link>
            ))}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={lang === 'de' ? 'Menü öffnen' : lang === 'en' ? 'Open menu' : 'Buka menu & akun'}
              className="no-nola-motion flex h-[44px] w-[40px] shrink-0 items-center justify-center rounded-full text-slate-300/90 transition hover:bg-white/10 hover:text-white active:scale-[0.94]"
            >
              <Menu className="h-[19px] w-[19px]" strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </nav>
      )}

      {/* Honest Offline Banner (PRD 7 / PWA Offline Scope) */}
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="no-print border-b border-[var(--nola-warning)]/40 bg-[var(--nola-warning-soft)] px-4 py-2.5 text-sm text-[var(--nola-ink)]"
        >
          <div className="mx-auto flex max-w-7xl flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
            <span className="inline-flex shrink-0 items-center gap-1.5 font-bold text-[var(--nola-warning)]">
              <WifiOff className="h-4 w-4" aria-hidden="true" />
              {messages.sync.offline} — {messages.landing.honestOfflineBadge}
            </span>
            <p className="text-xs leading-relaxed text-[var(--nola-ink-secondary)] sm:text-sm">
              {messages.landing.honestOfflineSupported}{' '}
              <span className="font-semibold text-[var(--nola-ink)]">
                {messages.landing.honestOfflineRequiresNetwork}
              </span>
            </p>
          </div>
        </div>
      )}
    </>
  );
}
