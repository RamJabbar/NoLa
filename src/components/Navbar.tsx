'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BookOpen,
  GraduationCap,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Mic,
  Newspaper,
  QrCode,
  User,
  WifiOff,
  X,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n';
import {
  notifyAuthChanged,
  useI18n,
  type FontScale,
} from '@/components/I18nProvider';
import type { LanguageCode, StudentSessionUser, TeacherSessionUser } from '@/types';

interface AuthMeResponse {
  teacher: TeacherSessionUser | null;
  student:
  | (StudentSessionUser & {
    className?: string;
    level?: number;
    totalPoints?: number;
  })
  | null;
}

const FONT_SCALE_OPTIONS: Array<{ value: FontScale; label: string; aria: string }> = [
  { value: 'normal', label: 'A', aria: '100%' },
  { value: 'large', label: 'A+', aria: '112.5%' },
  { value: 'xlarge', label: 'A++', aria: '125%' },
];

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { lang, setLang, messages, fontScale, setFontScale, isOnline } = useI18n();
  const isXLarge = fontScale === 'xlarge';

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [auth, setAuth] = useState<AuthMeResponse>({ teacher: null, student: null });
  const [loggingOut, setLoggingOut] = useState(false);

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
      setAuth((prev) => ({
        teacher: role === 'teacher' || role === 'all' ? null : prev.teacher,
        student: role === 'student' || role === 'all' ? null : prev.student,
      }));
      notifyAuthChanged();
      if (pathname?.startsWith('/teacher') && (role === 'teacher' || role === 'all')) {
        router.push('/');
      }
    } catch {
      // Ignore network errors during offline logout attempt
    } finally {
      setLoggingOut(false);
    }
  };

  const navLinks = [
    { href: '/', label: messages.nav.home, icon: Home },
    { href: '/teacher', label: messages.roles.teacher, icon: LayoutDashboard },
    { href: '/join', label: messages.nav.joinClass, icon: QrCode },
    { href: '/mading', label: messages.nav.mading, icon: Newspaper },
    { href: '/speaking', label: messages.nav.speaking, icon: Mic },
    { href: '/dictionary', label: messages.nav.dictionary, icon: BookOpen },
  ];

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/';
    return pathname === href || pathname?.startsWith(`${href}/`);
  };

  return (
    <>
      <a href="#main-content" className="skip-link">
        {lang === 'de'
          ? 'Direkt zum Hauptinhalt springen'
          : lang === 'en'
            ? 'Skip to main content'
            : 'Langsung ke konten utama'}
      </a>

      <header className="no-print sticky top-0 z-40 overflow-x-clip border-b border-[var(--nola-border)] bg-[var(--nola-surface)]/95 backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-1.5 px-3 sm:gap-2 sm:px-6">
          {/* Brand */}
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2 rounded-lg py-1 pr-1 font-bold text-[var(--nola-ink)] transition-colors hover:text-[var(--nola-primary)]"
            aria-label={`${messages.common.appName} — ${messages.common.appTagline}`}
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-md bg-[var(--nola-primary)] font-editorial text-sm font-bold text-white">
              NL
            </span>
            <span className="flex flex-col leading-tight">
              <span className="text-base font-bold tracking-tight text-[var(--nola-ink)]">
                {messages.common.appName}
              </span>
              <span className="hidden 2xl:inline text-[0.65rem] font-mono uppercase tracking-wider text-[var(--nola-ink-muted)]">
                kNOwledge LAnguage
              </span>
            </span>
          </Link>

          {/* Desktop Navigation */}
          <nav
            aria-label="Primary Navigation"
            className={`${isXLarge ? 'hidden 2xl:flex' : 'hidden xl:flex'} min-w-0 shrink overflow-hidden items-center gap-0.5`}
          >
            {navLinks.map(({ href, label, icon: Icon }) => {
              const active = isActive(href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-9 items-center gap-1 rounded-md px-1.5 2xl:px-2 py-1.5 text-[0.8125rem] font-semibold transition-colors ${active
                      ? 'border border-[var(--nola-border-strong)] bg-[var(--nola-surface-subtle)] text-[var(--nola-ink)]'
                      : 'border border-transparent text-[var(--nola-ink-secondary)] hover:bg-[var(--nola-surface-subtle)] hover:text-[var(--nola-ink)]'
                    }`}
                >
                  <Icon className="hidden h-3.5 w-3.5 shrink-0 2xl:inline" aria-hidden="true" />
                  <span className="whitespace-nowrap">{label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Right Utilities: Language, Font Size, Auth Badge, Mobile Menu Button */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {/* Language Switcher */}
            <div
              role="group"
              aria-label={messages.nav.languageSwitcher}
              className="hidden items-center rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-0.5 sm:inline-flex"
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
                    className={`min-h-8 rounded-md px-1.5 py-1 text-xs font-bold uppercase transition-colors ${selected
                        ? 'bg-[var(--nola-ink)] text-white'
                        : 'text-[var(--nola-ink-secondary)] hover:text-[var(--nola-ink)]'
                      }`}
                  >
                    {item.flagCode ?? item.code.toUpperCase()}
                  </button>
                );
              })}
            </div>

            {/* Font Size Switcher (PRD 8 Accessibility) */}
            <div
              role="group"
              aria-label={messages.whiteboard.fontSizeLabel}
              className="hidden items-center rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-0.5 md:inline-flex"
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
                    className={`min-h-8 rounded-md px-1.5 py-1 text-xs font-bold transition-colors ${selected
                        ? 'bg-[var(--nola-ink)] text-white'
                        : 'text-[var(--nola-ink-secondary)] hover:text-[var(--nola-ink)]'
                      }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Signed-in Teacher / Student Badge (Desktop) */}
            {(auth.teacher || auth.student) && (
              <div className="hidden items-center gap-1 sm:flex">
                {auth.teacher && (
                  <Link
                    href="/teacher"
                    className="inline-flex min-h-9 items-center gap-1 rounded-full border border-[var(--nola-primary)]/30 bg-[var(--nola-primary-soft)] px-2 py-1 text-xs font-bold text-[var(--nola-primary-ink)] transition-colors hover:bg-[var(--nola-primary)] hover:text-white"
                    title={`${messages.roles.teacher}: ${auth.teacher.name}`}
                  >
                    <GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="max-w-16 xl:max-w-24 truncate">{auth.teacher.name}</span>
                  </Link>
                )}
                {auth.student && (
                  <Link
                    href={`/class/${encodeURIComponent(auth.student.classCode)}`}
                    className="inline-flex min-h-9 items-center gap-1 rounded-full border border-[var(--nola-accent)]/30 bg-[var(--nola-accent-soft)] px-2 py-1 text-xs font-bold text-[var(--nola-ink)] transition-colors hover:border-[var(--nola-accent)]"
                    title={`${messages.roles.student}: ${auth.student.nickname} (${auth.student.classCode})`}
                  >
                    <User className="h-3.5 w-3.5 shrink-0 text-[var(--nola-accent)]" aria-hidden="true" />
                    <span className="max-w-16 xl:max-w-24 truncate">{auth.student.nickname}</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void handleLogout('all')}
                  disabled={loggingOut}
                  aria-label={messages.nav.logout}
                  title={messages.nav.logout}
                  className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface)] px-2 text-xs font-semibold text-[var(--nola-ink-secondary)] transition-colors hover:border-[var(--nola-danger)] hover:bg-[var(--nola-danger-soft)] hover:text-[var(--nola-danger)]"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Mobile Hamburger Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-menu"
              aria-label={mobileMenuOpen ? messages.common.close : 'Menu'}
              className={`touch-target inline-flex items-center justify-center rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface)] text-[var(--nola-ink)] hover:bg-[var(--nola-surface-subtle)] ${isXLarge ? '2xl:hidden' : 'xl:hidden'}`}
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div
            id="mobile-nav-menu"
            className={`border-t border-[var(--nola-border)] bg-[var(--nola-surface)] px-4 py-4 shadow-md ${isXLarge ? '2xl:hidden' : 'xl:hidden'}`}
          >
            <nav aria-label="Mobile Navigation" className="grid grid-cols-2 gap-2">
              {navLinks.map(({ href, label, icon: Icon }) => {
                const active = isActive(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    className={`touch-target flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${active
                        ? 'border-[var(--nola-primary)] bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]'
                        : 'border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] text-[var(--nola-ink)]'
                      }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{label}</span>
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

            {/* Mobile Signed-in Badges & Logout */}
            {(auth.teacher || auth.student) && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nola-border)] pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  {auth.teacher && (
                    <Link
                      href="/teacher"
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[var(--nola-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--nola-primary-ink)]"
                    >
                      <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {messages.roles.teacher}: {auth.teacher.name}
                      </span>
                    </Link>
                  )}
                  {auth.student && (
                    <Link
                      href={`/class/${encodeURIComponent(auth.student.classCode)}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[var(--nola-accent-soft)] px-3 py-1 text-xs font-bold text-[var(--nola-ink)]"
                    >
                      <User className="h-3.5 w-3.5 text-[var(--nola-accent)]" aria-hidden="true" />
                      <span>
                        {messages.roles.student}: {auth.student.nickname}
                      </span>
                    </Link>
                  )}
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
