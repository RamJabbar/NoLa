'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BookOpen,
  Bot,
  GraduationCap,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Mic,
  Newspaper,
  QrCode,
  ShieldCheck,
  User,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n';
import {
  notifyAuthChanged,
  useI18n,
  type FontScale,
} from '@/components/I18nProvider';
import { useSlidingIndicator } from '@/components/MotionPrimitives';
import { NolaLogo } from '@/components/NolaLogo';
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

const FONT_SCALE_OPTIONS: Array<{ value: FontScale; label: string; aria: string }> = [
  { value: 'normal', label: 'A', aria: '100%' },
  { value: 'large', label: 'A+', aria: '112.5%' },
  { value: 'xlarge', label: 'A++', aria: '125%' },
];

export function Navbar() {
  const pathname = usePathname();
  const isLearningSession =
    Boolean(pathname?.startsWith('/app/teacher/class/')) ||
    Boolean(pathname?.startsWith('/app/class/'));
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
      ? 'px-1.5 py-1 text-[11px] min-h-7'
      : fontScale === 'large'
        ? 'px-1.5 py-1 text-[11px] xl:px-2 xl:text-[11.5px] min-h-8'
        : 'px-2 py-1 text-[11.5px] xl:px-2.5 xl:text-xs min-h-8';
  const utilityPillTextClass =
    fontScale === 'xlarge' || fontScale === 'large' ? 'text-[11px] min-h-7' : 'text-[11px] min-h-7';

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [auth, setAuth] = useState<AuthMeResponse>({
    teacher: null,
    student: null,
    admin: null,
  });
  const [loggingOut, setLoggingOut] = useState(false);
  const [currentTabParam, setCurrentTabParam] = useState<string>('');

  useEffect(() => {
    const syncSearch = () => {
      const sp = new URLSearchParams(window.location.search);
      setCurrentTabParam(sp.get('tab') ?? '');
    };
    syncSearch();
    window.addEventListener('popstate', syncSearch);
    window.addEventListener('nola-manajemen-tab-changed', syncSearch);
    return () => {
      window.removeEventListener('popstate', syncSearch);
      window.removeEventListener('nola-manajemen-tab-changed', syncSearch);
    };
  }, [pathname]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const fetchAuth = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as AuthMeResponse;
      setAuth({
        teacher: data.teacher ?? null,
        student: data.student ?? null,
        admin: data.admin ?? null,
      });
    } catch {
      // Offline or unreachable server — preserve existing UI state quietly
    }
  }, []);

  useEffect(() => {
    void fetchAuth();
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

  // Close mobile menu when navigating
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  const handleLogout = async (role: 'teacher' | 'student' | 'all' = 'all') => {
    setLoggingOut(true);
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
      setAuth({ teacher: null, student: null, admin: null });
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

  const navLinks = auth.admin
    ? [
        { href: '/app/manajemen', label: 'AI Agent & Overview', icon: Bot },
        { href: '/app/manajemen?tab=teachers', label: 'Kelola Guru', icon: GraduationCap },
        { href: '/app/manajemen?tab=students', label: 'Kelola Siswa', icon: Users },
        { href: '/app/manajemen?tab=classes', label: 'Kelola Kelas', icon: BookOpen },
        ...(auth.admin.isSuperAdmin
          ? [{ href: '/app/manajemen?tab=admins', label: 'Kelola Admin', icon: ShieldCheck }]
          : []),
      ]
    : [
        { href: '/app', label: messages.landing.workspace, icon: Home },
        { href: '/app/teacher', label: messages.roles.teacher, icon: LayoutDashboard },
        { href: '/app/join', label: messages.nav.joinClass, icon: QrCode },
        { href: '/app/mading', label: messages.nav.mading, icon: Newspaper },
        { href: '/app/speaking', label: messages.nav.speaking, icon: Mic },
        { href: '/app/dictionary', label: messages.nav.dictionary, icon: BookOpen },
      ];

  const navContainerRef = useRef<HTMLDivElement>(null);
  const langContainerRef = useRef<HTMLDivElement>(null);
  const fontContainerRef = useRef<HTMLDivElement>(null);

  const isActive = (href: string) => {
    if (auth.admin && pathname === '/app/manajemen') {
      if (href === '/app/manajemen') return !currentTabParam;
      const qIdx = href.indexOf('?tab=');
      if (qIdx >= 0) {
        return currentTabParam === href.slice(qIdx + 5);
      }
      return false;
    }
    if (href === '/app') return pathname === '/app';
    return pathname === href || pathname?.startsWith(`${href}/`);
  };

  const activeNavHref = navLinks.find((item) => isActive(item.href))?.href ?? null;
  const navPill = useSlidingIndicator(navContainerRef, activeNavHref, [
    lang,
    fontScale,
    pathname,
    currentTabParam,
    auth.admin?.role,
  ]);
  const langPill = useSlidingIndicator(langContainerRef, lang, [fontScale, pathname]);
  const fontPill = useSlidingIndicator(fontContainerRef, fontScale, [lang, pathname]);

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
        className={`no-print pointer-events-none sticky z-40 px-3 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-5 ${
          scrolled ? 'top-2.5' : 'top-3.5'
        }`}
      >
        <div
          className={`pointer-events-auto mx-auto flex w-full max-w-[1600px] items-center justify-between gap-2 overflow-hidden rounded-full border px-3.5 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-5 ${
            scrolled
              ? 'min-h-[56px] border-[#D5CBBF] bg-white/98 py-1.5 shadow-[0_12px_32px_rgba(11,26,51,0.10)] backdrop-blur-lg'
              : 'min-h-[60px] border-[#E7DFD3] bg-white/95 py-2 shadow-[0_4px_20px_rgba(11,26,51,0.05)] backdrop-blur-md'
          }`}
        >
          {/* Brand Logo + Distinct Role Console Badge (Top-Left) */}
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href={auth.admin ? '/app/manajemen' : '/'}
              className="flex shrink-0 items-center rounded-full py-0.5 pr-1 transition-opacity hover:opacity-90"
              aria-label={`${messages.common.appName} — ${messages.common.appTagline}`}
            >
              <NolaLogo />
            </Link>
            {auth.admin && (
              <span
                className={`hidden items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider sm:inline-flex ${
                  auth.admin.isSuperAdmin
                    ? 'border border-[#FF6B1A]/40 bg-[#0B1A33] text-[#FF6B1A]'
                    : 'border border-[#BFDBFE] bg-[#EEF4FF] text-[#165DFC]'
                }`}
              >
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                {auth.admin.isSuperAdmin ? 'SUPERADMIN' : 'ADMIN'}
              </span>
            )}
          </div>

          {/* Desktop Navigation — px breakpoint immune to A+/A++ root font-size scaling */}
          <nav
            aria-label="Primary Navigation"
            className="hidden min-w-0 flex-1 items-center justify-center min-[1024px]:flex"
          >
            <div ref={navContainerRef} className="relative flex items-center gap-0.5">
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
              {navLinks.map(({ href, label, icon: Icon }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    data-slide-key={href}
                    aria-current={active ? 'page' : undefined}
                    className={`relative z-10 inline-flex items-center gap-1.5 rounded-full font-semibold transition-colors duration-200 ${navLinkSizeClass} ${active
                        ? navPill.ready
                          ? 'text-white'
                          : 'bg-[#0B1A33] text-white'
                        : 'text-[#4A5568] hover:text-[#0B1A33]'
                      }`}
                  >
                    <Icon className="hidden h-3.5 w-3.5 shrink-0 2xl:inline" aria-hidden="true" />
                    <span className="whitespace-nowrap">{label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>

          {/* Right Utilities: Language, Font Size, Auth Badge, Mobile Menu Button */}
          <div className="flex shrink-0 items-center gap-1.5">
            {/* Language Switcher — sliding pill */}
            <div
              ref={langContainerRef}
              role="group"
              aria-label={messages.nav.languageSwitcher}
              className="relative hidden items-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] p-0.5 sm:inline-flex"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-full bg-[#0B1A33] shadow-xs"
                style={{
                  width: langPill.width,
                  transform: `translate3d(${langPill.left}px, 0, 0)`,
                  opacity: langPill.ready ? 1 : 0,
                  transition: langPill.transition,
                }}
              />
              {SUPPORTED_LANGUAGES.map((item) => {
                const selected = item.code === lang;
                return (
                  <button
                    key={item.code}
                    type="button"
                    data-slide-key={item.code}
                    onClick={() => setLang(item.code as LanguageCode)}
                    aria-pressed={selected}
                    aria-label={`${messages.nav.languageSwitcher}: ${item.nativeLabel}`}
                    className={`relative z-10 rounded-full px-2 py-1 font-bold uppercase transition-colors duration-200 ${utilityPillTextClass} ${selected
                        ? langPill.ready
                          ? 'text-white'
                          : 'bg-[#0B1A33] text-white'
                        : 'text-[#5A6577] hover:text-[#0B1A33]'
                      }`}
                  >
                    {item.flagCode ?? item.code.toUpperCase()}
                  </button>
                );
              })}
            </div>

            {/* Font Size Switcher — sliding pill */}
            <div
              ref={fontContainerRef}
              role="group"
              aria-label={messages.whiteboard.fontSizeLabel}
              className="relative hidden items-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] p-0.5 md:inline-flex"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-full bg-[#0B1A33] shadow-xs"
                style={{
                  width: fontPill.width,
                  transform: `translate3d(${fontPill.left}px, 0, 0)`,
                  opacity: fontPill.ready ? 1 : 0,
                  transition: fontPill.transition,
                }}
              />
              {FONT_SCALE_OPTIONS.map((opt) => {
                const selected = fontScale === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    data-slide-key={opt.value}
                    onClick={() => setFontScale(opt.value)}
                    aria-pressed={selected}
                    aria-label={`${messages.whiteboard.fontSizeLabel}: ${opt.aria}`}
                    title={`${messages.whiteboard.fontSizeLabel} (${opt.aria})`}
                    className={`relative z-10 rounded-full px-2 py-1 font-bold transition-colors duration-200 ${utilityPillTextClass} ${selected
                        ? fontPill.ready
                          ? 'text-white'
                          : 'bg-[#0B1A33] text-white'
                        : 'text-[#5A6577] hover:text-[#0B1A33]'
                      }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Signed-in Single Account Badge OR Login CTA (Desktop) */}
            {auth.admin ? (
              <div className="hidden items-center gap-1.5 sm:flex">
                <Link
                  href="/app/manajemen"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#0B1A33] bg-[#0B1A33] px-3 py-1 text-xs font-bold text-white transition-colors hover:bg-[#172C52]"
                  title={`${auth.admin.isSuperAdmin ? 'Superadmin' : 'Admin'}: ${auth.admin.name}`}
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#FF6B1A]" aria-hidden="true" />
                  <span className="max-w-28 xl:max-w-36 truncate">
                    {auth.admin.isSuperAdmin ? 'Superadmin' : 'Admin'} · {auth.admin.name}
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
              <div className="hidden items-center gap-1.5 sm:flex">
                <Link
                  href="/app/teacher"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#FF6B1A]/30 bg-[#FFF3EB] px-3 py-1 text-xs font-bold text-[#B94100] transition-colors hover:bg-[#FF6B1A] hover:text-white"
                  title={`${messages.roles.teacher}: ${auth.teacher.name}`}
                >
                  <GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="max-w-28 xl:max-w-36 truncate">{auth.teacher.name}</span>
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
            ) : auth.student ? (
              <div className="hidden items-center gap-1.5 sm:flex">
                <Link
                  href={
                    auth.student.classCode
                      ? `/app/class/${encodeURIComponent(auth.student.classCode)}`
                      : '/app/join'
                  }
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[#165DFC]/30 bg-[#EEF4FF] px-3 py-1 text-xs font-bold text-[#165DFC] transition-colors hover:bg-[#165DFC] hover:text-white"
                  title={`${messages.roles.student}: ${auth.student.nickname}`}
                >
                  <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="max-w-28 xl:max-w-36 truncate">{auth.student.nickname}</span>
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
            ) : (
              <Link
                href="/app/login"
                className="hidden min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#0B1A33] px-3.5 py-1.5 text-[12px] font-bold text-white transition hover:bg-[#162D54] sm:inline-flex"
              >
                {messages.nav.login}
              </Link>
            )}

            {/* Mobile Hamburger Button (44x44 ergonomic target on < 1024px) */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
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
              {navLinks.map(({ href, label, icon: Icon }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className={`touch-target flex items-center gap-2 rounded-2xl border px-3 py-2 text-sm font-semibold transition-colors ${active
                        ? 'border-[#0B1A33] bg-[#0B1A33] text-white'
                        : 'border-[#E7DFD3] bg-[#FBF6EE] text-[#0B1A33]'
                      }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="leading-tight">{label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nola-border)] pt-3">
              {/* Mobile Language Switcher */}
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
                      className={`min-h-9 rounded-md px-3 py-1 text-xs font-bold uppercase ${selected
                          ? 'bg-[var(--nola-ink)] text-white'
                          : 'text-[var(--nola-ink-secondary)]'
                        }`}
                    >
                      {item.flagCode ?? item.code.toUpperCase()}
                    </button>
                  );
                })}
              </div>

              {/* Mobile Font Size Switcher */}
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
                      className={`min-h-9 rounded-md px-3 py-1 text-xs font-bold ${selected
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

            {/* Mobile Signed-in Single Account Badge & Logout */}
            {(auth.teacher || auth.student || auth.admin) && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nola-border)] pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  {auth.admin ? (
                    <Link
                      href="/app/manajemen"
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#0B1A33] px-3 py-1 text-xs font-bold text-white"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-[#FF6B1A]" aria-hidden="true" />
                      <span>
                        {auth.admin.isSuperAdmin ? 'Superadmin' : 'Admin'}: {auth.admin.name}
                      </span>
                    </Link>
                  ) : auth.teacher ? (
                    <Link
                      href="/app/teacher"
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[var(--nola-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--nola-primary-ink)]"
                    >
                      <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {messages.roles.teacher}: {auth.teacher.name}
                      </span>
                    </Link>
                  ) : auth.student ? (
                    <Link
                      href={
                        auth.student.classCode
                          ? `/app/class/${encodeURIComponent(auth.student.classCode)}`
                          : '/app/join'
                      }
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[var(--nola-accent-soft)] px-3 py-1 text-xs font-bold text-[var(--nola-ink)]"
                    >
                      <User className="h-3.5 w-3.5 text-[var(--nola-accent)]" aria-hidden="true" />
                      <span>
                        {messages.roles.student}: {auth.student.nickname}
                      </span>
                    </Link>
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
          className="no-print fixed inset-0 z-50 flex items-end bg-[#0F172A]/45 backdrop-blur-xs md:hidden"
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
              {navLinks.map(({ href, label, icon: Icon }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex min-h-[48px] items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-sm font-bold transition-transform duration-150 active:scale-[0.97] ${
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
                  </Link>
                );
              })}
            </nav>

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
                        {auth.admin.isSuperAdmin ? 'Superadmin' : 'Admin'}: {auth.admin.name}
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
                      href={
                        auth.student.classCode
                          ? `/app/class/${encodeURIComponent(auth.student.classCode)}`
                          : '/app/join'
                      }
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex min-h-[48px] flex-1 items-center gap-2 rounded-2xl border border-[#165DFC]/30 bg-[#EEF4FF] px-3.5 text-xs font-bold text-[#165DFC] active:scale-[0.98]"
                    >
                      <User className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{auth.student.nickname}</span>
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
                <Link
                  href="/app/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-[#0F172A] text-sm font-bold text-white transition-transform duration-150 active:scale-[0.98]"
                >
                  {messages.nav.login}
                </Link>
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
          className="no-print pointer-events-none fixed inset-x-0 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 px-3 md:hidden"
        >
          <div className="pointer-events-auto mx-auto flex max-w-sm items-center justify-between gap-1 rounded-full border border-white/12 bg-[#0B1A33] p-1.5 shadow-[0_14px_34px_rgba(11,26,51,0.34),0_4px_12px_rgba(11,26,51,0.18)]">
            {(
              [
                {
                  href: '/app',
                  label: lang === 'de' ? 'Start' : lang === 'en' ? 'Home' : 'Ruang',
                  icon: Home,
                  active: pathname === '/app',
                },
                {
                  href: auth.teacher
                    ? '/app/teacher'
                    : auth.student?.classCode
                      ? `/app/class/${encodeURIComponent(auth.student.classCode)}`
                      : '/app/join',
                  label: lang === 'de' ? 'Klasse' : lang === 'en' ? 'Class' : 'Kelas',
                  icon: auth.teacher ? LayoutDashboard : QrCode,
                  active:
                    Boolean(pathname?.startsWith('/app/teacher')) ||
                    Boolean(pathname?.startsWith('/app/join')) ||
                    Boolean(pathname?.startsWith('/app/student')),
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
                  href: '/app/mading',
                  label: lang === 'de' ? 'Wand' : lang === 'en' ? 'Wall' : 'Mading',
                  icon: Newspaper,
                  active: Boolean(pathname?.startsWith('/app/mading')),
                },
              ] as const
            ).map(({ href, label, icon: Icon, active }) => (
              <Link
                key={href}
                href={href}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[44px] items-center justify-center rounded-full transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.94] ${
                  active
                    ? 'gap-2 bg-white px-4 py-2 text-[#0B1A33] shadow-[0_2px_10px_rgba(0,0,0,0.16)]'
                    : 'w-[44px] shrink-0 text-slate-300/80 hover:bg-white/10 hover:text-white'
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
                  <span className="whitespace-nowrap text-xs font-extrabold tracking-tight text-[#0B1A33]">
                    {label}
                  </span>
                )}
              </Link>
            ))}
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
