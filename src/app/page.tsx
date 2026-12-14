'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Globe2,
  GraduationCap,
  Layers,
  Lock,
  LogOut,
  Menu,
  Mic,
  Newspaper,
  QrCode,
  ShieldCheck,
  Sparkles,
  User,
  Users,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  notifyAuthChanged,
  useI18n,
  type FontScale,
} from '@/components/I18nProvider';
import { ScrollReveal } from '@/components/MotionPrimitives';
import { NolaLogo } from '@/components/NolaLogo';
import { isSupportedLanguage, SUPPORTED_LANGUAGES } from '@/lib/i18n';
import type { StudentSessionUser, TeacherSessionUser } from '@/types';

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

export default function HomePage() {
  const { lang, setLang, messages: m, fontScale, setFontScale, isOnline } = useI18n();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [quizChoice, setQuizChoice] = useState<string>('Evaporasi');
  const [auth, setAuth] = useState<AuthMeResponse>({ teacher: null, student: null });
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Register Service Worker (same as AppShell)
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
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
      });
    } catch {
      // Offline or unreachable server — preserve existing UI state quietly
    }
  }, []);

  useEffect(() => {
    void fetchAuth();
  }, [fetchAuth]);

  useEffect(() => {
    const onAuthChange = () => {
      void fetchAuth();
    };
    window.addEventListener('nola-auth-changed', onAuthChange);
    return () => {
      window.removeEventListener('nola-auth-changed', onAuthChange);
    };
  }, [fetchAuth]);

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
    } catch {
      // Ignore network errors during offline logout attempt
    } finally {
      setLoggingOut(false);
    }
  };

  const copy = {
    id: {
      navHow: 'Cara kerja',
      navBoard: 'Papan',
      navFeatures: 'Fitur',
      navLang: 'Bahasa',
      navProgress: 'Progres',
      badge: 'Papan tulis pintar untuk kelas bahasa',
      heroAccent: 'Satu suara, papan langsung jadi.',
      microNote: 'Tanpa instal · Masuk lewat QR · Suara tidak direkam',
      joinDemo: 'Gabung Kelas (NOLA26)',
      workspaceDesc: 'Akses cepat ruang kelas dan alat belajar mandiri langsung dari beranda.',
    },
    en: {
      navHow: 'How it works',
      navBoard: 'Board',
      navFeatures: 'Features',
      navLang: 'Languages',
      navProgress: 'Progress',
      badge: 'Smart whiteboard for language classes',
      heroAccent: 'One voice, instant whiteboard.',
      microNote: 'No install · Join via QR · Voice is never recorded',
      joinDemo: 'Join Class (NOLA26)',
      workspaceDesc: 'Quick access to your live classroom and self-study tools directly from home.',
    },
    de: {
      navHow: 'So geht’s',
      navBoard: 'Tafel',
      navFeatures: 'Funktionen',
      navLang: 'Sprachen',
      navProgress: 'Fortschritt',
      badge: 'Intelligente Tafel für den Sprachunterricht',
      heroAccent: 'Eine Stimme, sofortige Tafel.',
      microNote: 'Keine Installation · Per QR beitreten · Keine Audioaufnahme',
      joinDemo: 'Klasse beitreten (NOLA26)',
      workspaceDesc: 'Direkter Zugriff auf Klassenraum und Selbstlernwerkzeuge von der Startseite.',
    },
  }[lang];

  const appNavLinks = [
    { href: '#ruang-belajar', label: m.landing.workspace },
    { href: '/app/teacher', label: m.roles.teacher },
    { href: '/app/join', label: m.nav.joinClass },
    { href: '/app/mading', label: m.nav.mading },
    { href: '/app/speaking', label: m.nav.speaking },
    { href: '/app/dictionary', label: m.nav.dictionary },
  ];

  const selfStudyLinks = [
    {
      href: '/app/dictionary',
      label: m.nav.dictionary,
      desc: '186+ entri trilingual ID / EN / DE',
      icon: BookOpen,
    },
    {
      href: '/app/speaking',
      label: m.nav.speaking,
      desc: 'Koreksi per kata tanpa simpan audio',
      icon: Mic,
    },
    {
      href: '/app/mading',
      label: m.nav.mading,
      desc: 'Arsip materi baca-saja dari guru',
      icon: Newspaper,
    },
  ];

  return (
    <div id="top" className="nola-page-enter min-h-dvh bg-[#FBF6EE] text-[#0B1A33]">
      {/* 1. NAVBAR (Scroll-aware Pill + Full AppShell/Navbar Functions) */}
      <header
        className={`no-print pointer-events-none sticky z-40 px-4 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-8 ${
          scrolled ? 'top-2.5' : 'top-4'
        }`}
      >
        <div
          className={`pointer-events-auto mx-auto flex max-w-6xl items-center justify-between gap-3 rounded-full border px-4 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-6 ${
            scrolled
              ? 'min-h-[60px] border-[#D5CBBF] bg-white/98 py-2 shadow-[0_14px_38px_rgba(11,26,51,0.12)] backdrop-blur-lg'
              : 'min-h-[66px] border-[#E7DFD3] bg-white/95 py-2.5 shadow-[0_8px_30px_rgba(11,26,51,0.06)] backdrop-blur-md'
          }`}
        >
          <Link href="#top" className="shrink-0">
            <NolaLogo />
          </Link>

          {/* Desktop Navigation: Section links + Direct App links */}
          <nav
            aria-label="Primary Navigation"
            className="hidden min-w-0 items-center gap-3 text-[13px] font-semibold text-[#4A5568] lg:flex xl:gap-5 xl:text-sm"
          >
            <a href="#ruang-belajar" className="whitespace-nowrap transition hover:text-[#0B1A33]">
              {m.landing.workspace}
            </a>
            <Link href="/app/teacher" className="whitespace-nowrap transition hover:text-[#0B1A33]">
              {m.roles.teacher}
            </Link>
            <Link href="/app/join" className="whitespace-nowrap transition hover:text-[#0B1A33]">
              {m.nav.joinClass}
            </Link>
            <Link href="/app/mading" className="whitespace-nowrap transition hover:text-[#0B1A33]">
              {m.nav.mading}
            </Link>
            <Link href="/app/speaking" className="whitespace-nowrap transition hover:text-[#0B1A33]">
              {m.nav.speaking}
            </Link>
            <Link href="/app/dictionary" className="whitespace-nowrap transition hover:text-[#0B1A33]">
              {m.nav.dictionary}
            </Link>
          </nav>

          {/* Right Utilities: Offline pill, ID/EN/DE, A/A+/A++, Auth Session Badge, Mobile Menu */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {!isOnline && (
              <span
                className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800"
                title={m.common.offline}
              >
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{m.common.offline}</span>
              </span>
            )}

            {/* Language Switcher */}
            <div
              role="group"
              aria-label={m.nav.languageSwitcher}
              className="hidden items-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] p-0.5 sm:inline-flex"
            >
              {SUPPORTED_LANGUAGES.map(({ code, nativeLabel }) => {
                const active = lang === code;
                return (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={active}
                    aria-label={`${m.nav.languageSwitcher}: ${nativeLabel}`}
                    onClick={() => {
                      if (isSupportedLanguage(code)) setLang(code);
                    }}
                    className={`rounded-full px-2.5 py-1 text-xs font-bold uppercase transition ${
                      active
                        ? 'bg-[#0B1A33] text-white shadow-xs'
                        : 'text-[#5A6577] hover:text-[#0B1A33]'
                    }`}
                  >
                    {code}
                  </button>
                );
              })}
            </div>

            {/* Font Size Switcher (A / A+ / A++) */}
            <div
              role="group"
              aria-label={m.whiteboard.fontSizeLabel}
              className="hidden items-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] p-0.5 md:inline-flex"
            >
              {FONT_SCALE_OPTIONS.map((opt) => {
                const selected = fontScale === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFontScale(opt.value)}
                    aria-pressed={selected}
                    aria-label={`${m.whiteboard.fontSizeLabel}: ${opt.aria}`}
                    title={`${m.whiteboard.fontSizeLabel} (${opt.aria})`}
                    className={`rounded-full px-2 py-1 text-xs font-bold transition ${
                      selected
                        ? 'bg-[#0B1A33] text-white shadow-xs'
                        : 'text-[#5A6577] hover:text-[#0B1A33]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Active Teacher / Student Session Badge OR Login CTA */}
            {auth.teacher || auth.student ? (
              <div className="hidden items-center gap-1.5 sm:flex">
                {auth.teacher && (
                  <Link
                    href="/app/teacher"
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#FF6B1A]/30 bg-[#FFF3EB] px-3 py-1.5 text-xs font-bold text-[#B94100] transition hover:bg-[#FF6B1A] hover:text-white"
                    title={`${m.roles.teacher}: ${auth.teacher.name}`}
                  >
                    <GraduationCap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="max-w-28 truncate">{auth.teacher.name}</span>
                  </Link>
                )}
                {auth.student && (
                  <Link
                    href={`/app/class/${encodeURIComponent(auth.student.classCode)}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#165DFC]/30 bg-[#EEF4FF] px-3 py-1.5 text-xs font-bold text-[#165DFC] transition hover:bg-[#165DFC] hover:text-white"
                    title={`${m.roles.student}: ${auth.student.nickname} (${auth.student.classCode})`}
                  >
                    <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="max-w-24 truncate">{auth.student.nickname}</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void handleLogout('all')}
                  disabled={loggingOut}
                  aria-label={m.nav.logout}
                  title={m.nav.logout}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E7DFD3] bg-white text-[#4A5568] transition hover:border-red-300 hover:bg-red-50 hover:text-red-600"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <Link
                href="/app/login"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0B1A33] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#162D54] sm:text-sm"
              >
                {m.nav.login}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}

            {/* Mobile Menu Toggle */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? m.common.close : 'Menu'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] text-[#0B1A33] lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Drawer */}
        {mobileMenuOpen && (
          <div className="nola-dropdown-in pointer-events-auto mx-auto mt-2 max-w-6xl rounded-3xl border border-[#E7DFD3] bg-white p-4 shadow-xl lg:hidden">
            <nav className="grid grid-cols-2 gap-2 text-sm font-semibold">
              {appNavLinks.map((item) =>
                item.href.startsWith('#') ? (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="rounded-xl border border-[#E7DFD3] bg-[#FBF6EE] px-3 py-2.5 text-[#0B1A33]"
                  >
                    {item.label}
                  </a>
                ) : (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="rounded-xl border border-[#E7DFD3] bg-[#FBF6EE] px-3 py-2.5 text-[#0B1A33]"
                  >
                    {item.label}
                  </Link>
                )
              )}
            </nav>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E7DFD3] pt-3">
              <div className="inline-flex items-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] p-0.5">
                {SUPPORTED_LANGUAGES.map(({ code }) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      if (isSupportedLanguage(code)) setLang(code);
                    }}
                    className={`rounded-full px-2.5 py-1 text-xs font-bold uppercase ${
                      lang === code ? 'bg-[#0B1A33] text-white' : 'text-[#5A6577]'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] p-0.5">
                {FONT_SCALE_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setFontScale(opt.value)}
                    className={`rounded-full px-2 py-1 text-xs font-bold ${
                      fontScale === opt.value ? 'bg-[#0B1A33] text-white' : 'text-[#5A6577]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {(auth.teacher || auth.student) && (
                <button
                  type="button"
                  onClick={() => void handleLogout('all')}
                  disabled={loggingOut}
                  className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-bold text-red-600"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {m.nav.logout}
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      <main>
        {/* 2. HERO */}
        <section className="mx-auto max-w-6xl px-4 pb-12 pt-10 sm:px-8 sm:pt-14 lg:pb-16 lg:pt-16">
          <div className="grid items-center gap-12 lg:grid-cols-[1.05fr_1fr]">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-[#E7DFD3] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#4A5568] shadow-xs">
                <span className="h-2 w-2 rounded-full bg-[#FF6B1A]" />
                {copy.badge}
              </div>

              <h1 className="mt-6 font-sans text-5xl font-black leading-[0.98] tracking-tight sm:text-6xl lg:text-[4.5rem]">
                <span className="block text-[#0B1A33]">Bicara.</span>
                <span className="block text-[#FF6B1A]">Speak.</span>
                <span className="block text-[#165DFC]">Sprich.</span>
              </h1>

              <p className="mt-4 font-serif text-2xl italic text-[#0B1A33]/90 sm:text-3xl">
                {copy.heroAccent}
              </p>

              <p className="mt-4 max-w-lg text-base leading-relaxed text-[#4A5568] sm:text-lg">
                {m.landing.heroSubtitle}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  href="/app/teacher"
                  className="nola-btn-primary group !px-7 !py-3.5 !text-sm"
                >
                  <GraduationCap className="h-4 w-4" />
                  {m.landing.startAsTeacher}
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                </Link>
                <Link
                  href="/app/join"
                  className="nola-btn-secondary group !px-7 !py-3.5 !text-sm"
                >
                  <QrCode className="h-4 w-4 text-[#165DFC]" />
                  {m.landing.joinAsStudent}
                </Link>
              </div>

              <p className="mt-5 text-xs font-medium text-[#64748B]">{copy.microNote}</p>
            </div>

            {/* Hero Visual */}
            <div className="relative mx-auto w-full max-w-[540px]">
              <div className="relative rounded-[2rem] bg-[#165DFC] p-6 pb-16 pt-10 text-white shadow-[0_24px_60px_rgba(22,93,252,0.28)]">
                <div className="nola-float absolute -right-4 -top-4 flex h-16 w-16 items-center justify-center rounded-full bg-[#FF6B1A] text-white shadow-lg">
                  <Sparkles className="h-7 w-7" />
                </div>

                {/* Board Mock */}
                <div className="rounded-2xl bg-white p-4 text-[#0B1A33] shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#FF6B1A]" />
                      <span className="h-2.5 w-2.5 rounded-full bg-[#FACC15]" />
                      <span className="h-2.5 w-2.5 rounded-full bg-[#22C55E]" />
                    </div>
                    <span className="text-xs font-semibold text-slate-500">
                      Kelas 8B · Bahasa Inggris
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                      <span className="relative flex h-2 w-2">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                      </span>
                      LIVE
                    </span>
                  </div>

                  <div className="relative mt-4 grid grid-cols-2 gap-3 rounded-xl bg-[#F8FAFC] p-4">
                    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold shadow-2xs transition-transform duration-200 hover:-translate-y-0.5">
                      <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#165DFC]" />
                      Evaporation
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold shadow-2xs transition-transform duration-200 hover:-translate-y-0.5">
                      <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#FF6B1A]" />
                      Condensation
                    </div>
                    <div className="col-span-2 mx-auto rounded-xl bg-[#0B1A33] px-5 py-2.5 text-sm font-bold text-white shadow-sm">
                      Water Cycle
                    </div>
                    <div className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold text-[#165DFC]">
                      <span className="rounded bg-[#165DFC] px-1 py-0.5 text-[9px] text-white">
                        DE
                      </span>
                      Wasserkreislauf
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold shadow-2xs transition-transform duration-200 hover:-translate-y-0.5">
                      <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-emerald-500" />
                      Precipitation
                    </div>
                  </div>
                </div>

                {/* Overlapping Interactive Phone Mock */}
                <div className="mt-4 ml-auto w-56 rounded-2xl border-4 border-[#0B1A33] bg-white p-3.5 text-[#0B1A33] shadow-2xl transition-transform duration-300 hover:-translate-y-1 sm:-mt-10 sm:mr-2">
                  <div className="flex items-center justify-between text-[10px] font-bold text-slate-500">
                    <span>KUIS · 2/5</span>
                    <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[#FF6B1A]">
                      0:18
                    </span>
                  </div>
                  <p className="mt-2 text-xs font-bold leading-snug">
                    Proses air berubah menjadi uap disebut…
                  </p>
                  <div className="mt-2.5 space-y-1.5 text-[11px] font-semibold">
                    {['Evaporasi', 'Kondensasi', 'Presipitasi'].map((option) => {
                      const selected = quizChoice === option;
                      return (
                        <button
                          key={option}
                          type="button"
                          onClick={() => setQuizChoice(option)}
                          className={`w-full rounded-lg border px-2.5 py-1.5 text-left transition-all duration-150 ${
                            selected
                              ? 'border-[#165DFC] bg-blue-50 text-[#165DFC] shadow-2xs'
                              : 'border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {option}
                        </button>
                      );
                    })}
                  </div>
                  <Link
                    href="/app/join?code=NOLA26"
                    className="mt-3 block rounded-full bg-[#FF6B1A] py-1.5 text-center text-[11px] font-bold text-white transition hover:bg-[#EA580C]"
                  >
                    Kirim jawaban
                  </Link>
                </div>
              </div>

              {/* Floating Voice Command */}
              <div className="mx-auto -mt-8 flex w-[92%] items-center gap-3 rounded-2xl border border-[#E7DFD3] bg-white px-4 py-3 shadow-xl">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FF6B1A] text-white shadow-sm">
                  <Mic className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-[#0B1A33]">
                    &ldquo;Buat kartu kosakata tema makanan, bahasa Jerman&rdquo;
                  </p>
                  <p className="text-[11px] text-slate-500">Fast-path AI · &lt; 50 ms</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2B. RUANG BELAJAR / WORKSPACE LAUNCHER */}
        <section id="ruang-belajar" className="mx-auto max-w-6xl px-4 pb-12 sm:px-8">
          <ScrollReveal>
            <div className="nola-card p-6 sm:p-10">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-[#FF6B1A]">
                  {m.landing.workspace}
                </p>
                <h2 className="mt-1 font-sans text-3xl font-black tracking-tight text-[#0B1A33] sm:text-4xl">
                  {m.landing.workspace}
                </h2>
                <p className="mt-1.5 text-sm text-[#4A5568]">{copy.workspaceDesc}</p>
              </div>

              {(auth.teacher || auth.student) && (
                <div className="flex flex-wrap items-center gap-2">
                  {auth.teacher && (
                    <Link
                      href="/app/teacher"
                      className="inline-flex items-center gap-2 rounded-full bg-[#FFF3EB] px-4 py-2 text-xs font-bold text-[#B94100] ring-1 ring-[#FF6B1A]/30"
                    >
                      <GraduationCap className="h-4 w-4" />
                      {auth.teacher.name}
                    </Link>
                  )}
                  {auth.student && (
                    <Link
                      href={`/app/class/${encodeURIComponent(auth.student.classCode)}`}
                      className="inline-flex items-center gap-2 rounded-full bg-[#EEF4FF] px-4 py-2 text-xs font-bold text-[#165DFC] ring-1 ring-[#165DFC]/30"
                    >
                      <User className="h-4 w-4" />
                      {auth.student.nickname} ({auth.student.classCode})
                    </Link>
                  )}
                </div>
              )}
            </div>

            {/* Primary Role Actions (Masuk sebagai Guru & Gabung sebagai Siswa) */}
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <Link
                href="/app/teacher"
                className="group flex items-center gap-4 rounded-2xl bg-[#FF6B1A] px-6 py-5 text-white shadow-md transition hover:bg-[#EA580C]"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20">
                  <GraduationCap className="h-6 w-6" aria-hidden="true" />
                </span>
                <span className="text-base font-extrabold sm:text-lg">
                  {m.landing.startAsTeacher}
                </span>
                <ArrowRight
                  className="ml-auto h-5 w-5 shrink-0 transition-transform group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </Link>

              <Link
                href="/app/join"
                className="group flex items-center gap-4 rounded-2xl border-2 border-[#0B1A33]/15 bg-[#FBF6EE] px-6 py-5 text-[#0B1A33] transition hover:border-[#165DFC] hover:bg-[#EEF4FF]"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B1A33] text-white group-hover:bg-[#165DFC]">
                  <QrCode className="h-6 w-6" aria-hidden="true" />
                </span>
                <span className="text-base font-extrabold sm:text-lg">
                  {m.landing.joinAsStudent}
                </span>
                <ArrowRight
                  className="ml-auto h-5 w-5 shrink-0 transition-transform group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </Link>
            </div>

            {/* Belajar Mandiri (Kamus Offline, Latihan Bicara, Mading Kelas) */}
            <div className="mt-8">
              <span className="inline-block rounded-lg bg-[#FFF3EB] px-3 py-1 font-serif text-lg font-semibold italic text-[#FF6B1A]">
                {m.landing.selfStudy}
              </span>

              <div className="mt-3 divide-y divide-[#E7DFD3] rounded-2xl border border-[#E7DFD3] bg-[#FBF6EE]/60">
                {selfStudyLinks.map(({ href, label, desc, icon: Icon }) => (
                  <Link
                    key={href}
                    href={href}
                    className="group flex items-center gap-4 px-5 py-4 transition hover:bg-white first:rounded-t-2xl last:rounded-b-2xl"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#165DFC] shadow-2xs ring-1 ring-[#E7DFD3]">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-[#0B1A33] group-hover:text-[#165DFC]">
                        {label}
                      </p>
                      <p className="text-xs text-[#64748B]">{desc}</p>
                    </div>
                    <ArrowRight
                      className="h-4 w-4 shrink-0 text-[#64748B] transition-transform group-hover:translate-x-1 group-hover:text-[#165DFC]"
                      aria-hidden="true"
                    />
                  </Link>
                ))}
              </div>
            </div>
            </div>
          </ScrollReveal>
        </section>

        {/* 3. COMMAND TICKER (Smooth 60fps Marquee) */}
        <section className="overflow-hidden border-y border-[#1E293B] bg-[#0B1A33] py-4 text-white">
          <div className="nola-ticker-track items-center gap-10 text-xs font-semibold sm:text-sm">
            {[0, 1].map((dup) => (
              <div key={dup} className="flex shrink-0 items-center gap-10 pr-10">
                <span className="inline-flex items-center gap-2 text-slate-200">
                  <Mic className="h-4 w-4 text-[#FF6B1A]" />
                  &ldquo;Buat kartu kosakata tema makanan&rdquo;
                </span>
                <span className="inline-flex items-center gap-2 text-slate-200">
                  <Mic className="h-4 w-4 text-[#165DFC]" />
                  &ldquo;Bedah kalimat: Adik membaca buku&rdquo;
                </span>
                <span className="inline-flex items-center gap-2 text-slate-200">
                  <Mic className="h-4 w-4 text-[#FF6B1A]" />
                  &ldquo;Terjemahkan ke Bahasa Jerman&rdquo;
                </span>
                <span className="inline-flex items-center gap-2 text-slate-200">
                  <Mic className="h-4 w-4 text-[#165DFC]" />
                  &ldquo;Buat kuis dari papan sekarang&rdquo;
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* 4. STATS */}
        <section className="mx-auto max-w-6xl px-4 py-14 sm:px-8">
          <ScrollReveal>
            <div className="grid grid-cols-2 gap-8 border-b border-[#E7DFD3] pb-12 sm:grid-cols-4">
              <div>
                <p className="font-sans text-4xl font-black text-[#165DFC] sm:text-5xl">3</p>
                <p className="mt-1 text-sm font-bold text-[#0B1A33]">Bahasa aktif</p>
                <p className="text-xs text-[#64748B]">Indonesia, Inggris, Jerman</p>
              </div>
              <div>
                <p className="font-sans text-4xl font-black text-[#FF6B1A] sm:text-5xl">&lt;1</p>
                <p className="mt-1 text-sm font-bold text-[#0B1A33]">detik sinkronisasi</p>
                <p className="text-xs text-[#64748B]">Real-time ke layar siswa</p>
              </div>
              <div>
                <p className="font-sans text-4xl font-black text-[#165DFC] sm:text-5xl">0</p>
                <p className="mt-1 text-sm font-bold text-[#0B1A33]">instalasi</p>
                <p className="text-xs text-[#64748B]">Langsung di browser &amp; HP</p>
              </div>
              <div>
                <p className="font-sans text-4xl font-black text-[#FF6B1A] sm:text-5xl">0</p>
                <p className="mt-1 text-sm font-bold text-[#0B1A33]">rekaman disimpan</p>
                <p className="text-xs text-[#64748B]">Audio diproses di perangkat</p>
              </div>
            </div>
          </ScrollReveal>
        </section>

        {/* 5. 01 CARA KERJA */}
        <section id="cara-kerja" className="mx-auto max-w-6xl px-4 py-12 sm:px-8 lg:py-16">
          <ScrollReveal>
            <p className="text-xs font-bold uppercase tracking-widest text-[#165DFC]">
              01 · CARA KERJA
            </p>
            <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
              Dari satu kalimat{' '}
              <span className="font-serif font-normal italic text-[#0B1A33]">
                jadi satu kelas penuh.
              </span>
            </h2>
          </ScrollReveal>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            <ScrollReveal delay={0}>
              <Link
                href="/app/teacher"
                className="nola-card-interactive group block h-full p-6"
              >
                <div className="flex h-24 items-center justify-center rounded-xl bg-[#FBF6EE] transition-colors group-hover:bg-[#FFF3EB]">
                  <Mic className="h-9 w-9 text-[#FF6B1A] transition-transform duration-200 group-hover:scale-110" />
                </div>
                <h3 className="mt-5 text-lg font-bold text-[#0B1A33] group-hover:text-[#165DFC]">
                  1. Ucapkan
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4A5568]">
                  Guru menekan mikrofon atau mengetik perintah singkat di papan tulis.
                </p>
              </Link>
            </ScrollReveal>

            <ScrollReveal delay={80}>
              <Link
                href="/app/teacher"
                className="nola-card-interactive group block h-full p-6"
              >
                <div className="flex h-24 items-center justify-center rounded-xl bg-[#FBF6EE] transition-colors group-hover:bg-[#EEF4FF]">
                  <Sparkles className="h-9 w-9 text-[#165DFC] transition-transform duration-200 group-hover:scale-110" />
                </div>
                <h3 className="mt-5 text-lg font-bold text-[#0B1A33] group-hover:text-[#165DFC]">
                  2. Susun
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4A5568]">
                  AI membentuk kartu kosakata, bedah kalimat berwarna, atau perbandingan bahasa.
                </p>
              </Link>
            </ScrollReveal>

            <ScrollReveal delay={160}>
              <Link
                href="/app/join"
                className="nola-card-interactive group block h-full p-6"
              >
                <div className="flex h-24 items-center justify-center rounded-xl bg-[#FBF6EE] transition-colors group-hover:bg-[#EEF4FF]">
                  <QrCode className="h-9 w-9 text-[#0B1A33] transition-transform duration-200 group-hover:scale-110" />
                </div>
                <h3 className="mt-5 text-lg font-bold text-[#0B1A33] group-hover:text-[#165DFC]">
                  3. Bagikan
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4A5568]">
                  Siswa scan QR atau masukkan kode kelas tanpa perlu membuat akun email.
                </p>
              </Link>
            </ScrollReveal>

            <ScrollReveal delay={240}>
              <Link
                href="/app/teacher/dashboard"
                className="nola-card-interactive group block h-full p-6"
              >
                <div className="flex h-24 items-center justify-center rounded-xl bg-[#FBF6EE] transition-colors group-hover:bg-[#FFF3EB]">
                  <Award className="h-9 w-9 text-[#FF6B1A] transition-transform duration-200 group-hover:scale-110" />
                </div>
                <h3 className="mt-5 text-lg font-bold text-[#0B1A33] group-hover:text-[#165DFC]">
                  4. Evaluasi
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#4A5568]">
                  Jalankan kuis live, latihan bicara, dan pantau progres siswa secara langsung.
                </p>
              </Link>
            </ScrollReveal>
          </div>
        </section>

        {/* 6. 02 PAPAN */}
        <section id="papan" className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
          <ScrollReveal>
            <div className="rounded-[2.25rem] bg-[#165DFC] px-6 py-12 text-white shadow-[0_24px_60px_rgba(22,93,252,0.22)] sm:px-12 sm:py-16">
              <p className="text-xs font-bold uppercase tracking-widest text-blue-200">
                02 · PAPAN LIVE
              </p>
              <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
                Satu papan.{' '}
                <span className="font-serif font-normal italic">Semua terhubung.</span>
              </h2>
              <p className="mt-3 max-w-2xl text-sm text-blue-100 sm:text-base">
                Papan guru tersinkronisasi real-time ke seluruh perangkat siswa. Edit, terjemahkan,
                atau jadikan kuis hanya dengan satu klik.
              </p>

              <div className="mt-8 rounded-2xl bg-white p-4 text-[#0B1A33] shadow-2xl sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <NolaLogo />
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                    <span>Kelas 10A · Bahasa Jerman &amp; Inggris</span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      LIVE
                    </span>
                  </div>
                  <Link
                    href="/app/teacher"
                    className="nola-btn-accent !min-h-9 !px-4 !py-1.5 !text-xs"
                  >
                    Buka Papan Guru
                  </Link>
                </div>

                <div className="mt-5 grid gap-5 lg:grid-cols-[1.5fr_1fr]">
                  <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-bold text-[#165DFC]">
                        {m.landing.boardExample}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                        <Volume2 className="h-3.5 w-3.5" /> TTS Aktif
                      </span>
                    </div>
                    <p lang="de" className="mt-3 font-sans text-2xl font-extrabold text-[#0B1A33]">
                      Heute lerne ich <span className="text-[#FF6B1A]">Deutsch.</span>
                    </p>
                    <p className="mt-1 text-sm text-slate-600">{m.landing.boardTranslation}</p>
                    <div className="mt-4 flex flex-wrap gap-3 border-t border-slate-200 pt-3 text-xs">
                      <div>
                        <span className="text-slate-400">{m.landing.boardArticle}: </span>
                        <strong lang="de" className="font-sans text-sm font-extrabold text-[#0B1A33]">
                          die
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-400">{m.landing.boardWord}: </span>
                        <strong lang="de" className="font-sans text-sm font-extrabold text-[#0B1A33]">
                          Sprache
                        </strong>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Panel Kelas Live
                    </p>
                    <div className="mt-3 space-y-2.5 text-sm">
                      <div className="flex items-center justify-between rounded-lg bg-[#FBF6EE] px-3 py-2">
                        <span className="font-semibold">Presensi Hadir</span>
                        <span className="font-bold text-[#165DFC]">24 / 25</span>
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-[#FBF6EE] px-3 py-2">
                        <span className="font-semibold">Kuis Berjalan</span>
                        <span className="font-bold text-[#FF6B1A]">86% benar</span>
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-[#FBF6EE] px-3 py-2">
                        <span className="font-semibold">Izin Edit Siswa</span>
                        <span className="font-bold text-emerald-700">Terkendali</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </ScrollReveal>
        </section>

        {/* 7. 03 FITUR */}
        <section id="fitur" className="mx-auto max-w-6xl px-4 py-14 sm:px-8 lg:py-20">
          <ScrollReveal>
            <p className="text-xs font-bold uppercase tracking-widest text-[#165DFC]">
              03 · FITUR
            </p>
            <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
              Semua yang dibutuhkan{' '}
              <span className="font-serif font-normal italic">kelas bahasa.</span>
            </h2>
          </ScrollReveal>

          <div className="mt-10 grid gap-5 lg:grid-cols-6">
            <Link
              href="/app/teacher"
              className="nola-card-interactive p-6 lg:col-span-3"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-[#165DFC]">
                <Mic className="h-4 w-4" /> {m.landing.featureWhiteboardTitle}
              </span>
              <h3 className="mt-2 text-xl font-bold">Perintah suara &amp; edit instan</h3>
              <p className="mt-1.5 text-sm text-[#4A5568]">{m.landing.featureWhiteboardDesc}</p>
            </Link>

            <Link
              href="/app/teacher"
              className="rounded-3xl bg-[#165DFC] p-6 text-white shadow-md transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 hover:shadow-xl lg:col-span-3"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-blue-200">
                <Users className="h-4 w-4" /> {m.landing.featureSyncTitle}
              </span>
              <h3 className="mt-2 text-xl font-bold">Pilih siswa &amp; bagi kelompok adil</h3>
              <p className="mt-1.5 text-sm text-blue-100">{m.landing.featureSyncDesc}</p>
            </Link>

            <Link
              href="/app/teacher"
              className="rounded-3xl bg-[#FF6B1A] p-6 text-white shadow-md transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 hover:shadow-xl lg:col-span-2"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-orange-100">
                <Layers className="h-4 w-4" /> Kuis Papan Live
              </span>
              <h3 className="mt-2 text-xl font-bold">Kuis instan dari isi papan</h3>
              <p className="mt-1.5 text-sm text-orange-50">
                Pilihan ganda &amp; isian rumpang, anti-duplikat jawaban, dan ringkasan persentase
                benar.
              </p>
            </Link>

            <Link
              href="/app/mading"
              className="rounded-3xl bg-[#0B1A33] p-6 text-white shadow-md transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 hover:shadow-xl lg:col-span-2"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-slate-300">
                <BookOpen className="h-4 w-4" /> {m.nav.mading}
              </span>
              <h3 className="mt-2 text-xl font-bold">Arsip materi baca-saja</h3>
              <p className="mt-1.5 text-sm text-slate-300">
                Guru mempublikasikan materi terbaik ke mading digital agar siswa dapat mengulang
                kapan saja.
              </p>
            </Link>

            <Link
              href="/app/speaking"
              className="nola-card-interactive p-6 lg:col-span-2"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-[#FF6B1A]">
                <Volume2 className="h-4 w-4" /> {m.nav.speaking}
              </span>
              <h3 className="mt-2 text-xl font-bold">Koreksi per kata tanpa skor aksen</h3>
              <p className="mt-1.5 text-sm text-[#4A5568]">
                Umpan balik jujur (benar, salah, terlewat) untuk ID, EN, dan DE tanpa menyimpan
                rekaman audio.
              </p>
            </Link>
          </div>
        </section>

        {/* 8. 04 DUA MODE */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-8">
          <ScrollReveal>
            <p className="text-xs font-bold uppercase tracking-widest text-[#165DFC]">
              04 · DUA MODE
            </p>
            <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
              Di dalam kelas.{' '}
              <span className="font-serif font-normal italic">Di luar kelas.</span>
            </h2>
          </ScrollReveal>

          <div className="mt-10 grid gap-6 lg:grid-cols-2">
            <ScrollReveal delay={0}>
              <div className="flex h-full flex-col justify-between rounded-3xl bg-[#165DFC] p-8 text-white shadow-lg transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1">
              <div>
                <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-bold">
                  MODE KELAS (LIVE)
                </span>
                <h3 className="mt-4 text-2xl font-extrabold">
                  Sinkronisasi papan &amp; interaksi langsung
                </h3>
                <ul className="mt-4 space-y-2.5 text-sm text-blue-100">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-white" />
                    Papan suara real-time &amp; izin edit terkendali (1 siswa)
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-white" />
                    Presensi QR tanpa email &amp; roda putar
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-white" />
                    Kuis live &amp; terjemahan langsung di papan
                  </li>
                </ul>
              </div>
              <div className="mt-8">
                <Link
                  href="/app/teacher"
                  className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-[#165DFC] transition-all duration-200 hover:-translate-y-0.5 hover:bg-blue-50 hover:shadow-md"
                >
                  {m.landing.startAsTeacher}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
              </div>
            </ScrollReveal>

            <ScrollReveal delay={100}>
              <div className="flex h-full flex-col justify-between rounded-3xl bg-[#FF6B1A] p-8 text-white shadow-lg transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1">
                <div>
                  <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-bold">
                    MODE MANDIRI
                  </span>
                  <h3 className="mt-4 text-2xl font-extrabold">
                    Belajar mandiri dengan challenge &amp; kamus
                  </h3>
                  <ul className="mt-4 space-y-2.5 text-sm text-orange-50">
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-white" />
                      Challenge pilihan ganda, isian rumpang, dan soal berbicara
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-white" />
                      {m.landing.featureDictionaryDesc}
                    </li>
                    <li className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-white" />
                      Poin &amp; level pribadi siswa yang aman
                    </li>
                  </ul>
                </div>
                <div className="mt-8">
                  <Link
                    href="/app/student/challenges"
                    className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-bold text-[#FF6B1A] transition-all duration-200 hover:-translate-y-0.5 hover:bg-orange-50 hover:shadow-md"
                  >
                    Buka Challenge Siswa
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            </ScrollReveal>
          </div>
        </section>

        {/* 9. 05 TIGA BAHASA */}
        <section id="bahasa" className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
          <ScrollReveal>
            <div className="rounded-[2.25rem] bg-[#0B1A33] px-6 py-12 text-white shadow-xl sm:px-12 sm:py-16">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-[#FF6B1A]">
                  05 · TIGA BAHASA
                </p>
                <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
                  Tiga bahasa.{' '}
                  <span className="font-serif font-normal italic">Satu papan.</span>
                </h2>
              </div>
              <Link
                href="/app/dictionary"
                className="inline-flex items-center gap-2 rounded-full border border-white/25 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/10"
              >
                <Globe2 className="h-4 w-4" />
                {m.nav.dictionary}
              </Link>
            </div>

            <div className="mt-10 grid gap-5 lg:grid-cols-3">
              <div className="rounded-2xl bg-white p-6 text-[#0B1A33]">
                <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-bold text-[#FF6B1A]">
                  Bahasa Indonesia
                </span>
                <h3 className="mt-3 text-lg font-bold">Struktur SPOK</h3>
                <p className="mt-1 text-sm text-[#4A5568]">
                  Bedah kalimat otomatis menandai Subjek, Predikat, Objek, dan Keterangan.
                </p>
                <div className="mt-4 rounded-xl bg-[#0B1A33] p-3 text-xs text-white">
                  <span className="text-blue-300">Adik</span>{' '}
                  <span className="text-orange-300">membaca</span>{' '}
                  <span className="text-emerald-300">buku</span> di perpustakaan.
                </div>
              </div>

              <div className="rounded-2xl bg-white p-6 text-[#0B1A33]">
                <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-bold text-[#165DFC]">
                  English
                </span>
                <h3 className="mt-3 text-lg font-bold">SVO &amp; Tenses</h3>
                <p className="mt-1 text-sm text-[#4A5568]">
                  Penandaan Subject, Verb, Object beserta contoh kalimat dan pelafalan TTS.
                </p>
                <div className="mt-4 rounded-xl bg-[#0B1A33] p-3 text-xs text-white">
                  <span className="text-blue-300">She</span>{' '}
                  <span className="text-orange-300">reads</span>{' '}
                  <span className="text-emerald-300">a book</span> every morning.
                </div>
              </div>

              <div className="rounded-2xl bg-white p-6 text-[#0B1A33]">
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-[#0B1A33]">
                  Deutsch
                </span>
                <h3 className="mt-3 text-lg font-bold">V2 &amp; Artikel der/die/das</h3>
                <p className="mt-1 text-sm text-[#4A5568]">
                  Akurat menjaga umlaut (ä, ö, ü) dan ß serta artikel kata benda Jerman.
                </p>
                <div className="mt-4 rounded-xl bg-[#0B1A33] p-3 text-xs text-white">
                  <span className="text-blue-300">Heute</span>{' '}
                  <span className="text-orange-300">lerne</span> ich{' '}
                  <span className="text-emerald-300">Deutsch</span>.
                </div>
              </div>
            </div>
            </div>
          </ScrollReveal>
        </section>

        {/* 10. 06 PROGRES */}
        <section id="progres" className="mx-auto max-w-6xl px-4 py-14 sm:px-8 lg:py-20">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <ScrollReveal>
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-[#165DFC]">
                  06 · PROGRES
                </p>
                <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
                  Progres yang{' '}
                  <span className="font-serif font-normal italic">terlihat.</span>
                </h2>
                <p className="mt-4 text-base leading-relaxed text-[#4A5568]">
                  Dasbor guru merangkum rata-rata skor kelas, keaktifan siswa, serta kata-kata yang
                  paling sering salah saat latihan berbicara.
                </p>
                <div className="mt-6 space-y-2.5 text-sm font-semibold text-[#0B1A33]">
                  <p className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#165DFC]" />
                    Grafik skor rata-rata per kelas
                  </p>
                  <p className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#165DFC]" />
                    Daftar kata yang perlu dilatih ulang
                  </p>
                  <p className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#165DFC]" />
                    Poin &amp; level pribadi siswa (leaderboard opsional)
                  </p>
                </div>
                <div className="mt-7">
                  <Link
                    href="/app/teacher/dashboard"
                    className="nola-btn-accent group"
                  >
                    Lihat Dasbor Progres
                    <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                  </Link>
                </div>
              </div>
            </ScrollReveal>

            <ScrollReveal delay={100}>
              <div className="nola-card p-6">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <span className="text-sm font-bold text-[#0B1A33]">Ringkasan Kelas 10A</span>
                  <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-[#165DFC]">
                    24 Siswa Aktif
                  </span>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-3">
                  <div className="rounded-xl bg-[#FBF6EE] p-3">
                    <p className="text-[11px] text-slate-500">Rata-rata</p>
                    <p className="text-xl font-black text-[#0B1A33]">84%</p>
                  </div>
                  <div className="rounded-xl bg-[#FBF6EE] p-3">
                    <p className="text-[11px] text-slate-500">Challenge</p>
                    <p className="text-xl font-black text-[#165DFC]">12</p>
                  </div>
                  <div className="rounded-xl bg-[#FBF6EE] p-3">
                    <p className="text-[11px] text-slate-500">Latihan</p>
                    <p className="text-xl font-black text-[#FF6B1A]">148</p>
                  </div>
                </div>
                <div className="mt-5 flex h-28 items-end gap-2 rounded-xl bg-[#F8FAFC] p-4">
                  {[48, 62, 58, 76, 72, 84, 88].map((h, idx) => (
                    <div
                      key={idx}
                      style={{ height: `${h}%` }}
                      title={`Minggu ${idx + 1}: ${h}%`}
                      className={`flex-1 rounded-t-md transition-all duration-300 hover:opacity-85 ${
                        idx === 6 ? 'bg-[#FF6B1A]' : 'bg-[#165DFC]'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </ScrollReveal>
          </div>
        </section>

        {/* 11. 07 INKLUSIF DAN PRIVAT */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-8">
          <ScrollReveal>
            <p className="text-xs font-bold uppercase tracking-widest text-[#165DFC]">
              07 · INKLUSIF &amp; PRIVAT
            </p>
            <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
              Dibuat untuk{' '}
              <span className="font-serif font-normal italic">kelas nyata.</span>
            </h2>
          </ScrollReveal>

          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <ScrollReveal delay={0}>
              <Link
                href="/app/privacy"
                className="nola-card-interactive block h-full !bg-[#F7F1E6] p-5"
              >
                <ShieldCheck className="h-6 w-6 text-[#165DFC]" />
                <h3 className="mt-3 text-base font-bold">Tanpa Email Siswa</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#4A5568]">
                  Siswa cukup memasukkan nama panggilan dan kode kelas.
                </p>
              </Link>
            </ScrollReveal>

            <ScrollReveal delay={70}>
              <Link
                href="/app/privacy"
                className="nola-card-interactive block h-full !bg-[#F7F1E6] p-5"
              >
                <Lock className="h-6 w-6 text-[#FF6B1A]" />
                <h3 className="mt-3 text-base font-bold">Audio Tidak Disimpan</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#4A5568]">
                  Pengenalan suara berjalan di browser tanpa unggah rekaman.
                </p>
              </Link>
            </ScrollReveal>

            <ScrollReveal delay={140}>
              <Link
                href="/app/dictionary"
                className="nola-card-interactive block h-full !bg-[#F7F1E6] p-5"
              >
                <BookOpen className="h-6 w-6 text-[#165DFC]" />
                <h3 className="mt-3 text-base font-bold">{m.nav.dictionary}</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#4A5568]">
                  {m.landing.featureDictionaryDesc}
                </p>
              </Link>
            </ScrollReveal>

            <ScrollReveal delay={210}>
              <Link
                href="/app/speaking"
                className="nola-card-interactive block h-full !bg-[#F7F1E6] p-5"
              >
                <Mic className="h-6 w-6 text-[#FF6B1A]" />
                <h3 className="mt-3 text-base font-bold">Fallback Teks</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#4A5568]">
                  Tetap bisa digunakan lewat ketik manual jika mikrofon tidak tersedia.
                </p>
              </Link>
            </ScrollReveal>
          </div>
        </section>

        {/* 12. 08 CTA */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-8">
          <ScrollReveal>
            <div className="flex flex-col items-center justify-between gap-8 rounded-[2.25rem] bg-[#165DFC] px-8 py-12 text-white shadow-[0_24px_60px_rgba(22,93,252,0.25)] lg:flex-row lg:px-14">
              <div className="max-w-xl">
                <h2 className="font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
                  Mulai kelas pertamamu{' '}
                  <span className="font-serif font-normal italic">hari ini.</span>
                </h2>
                <p className="mt-3 text-sm text-blue-100 sm:text-base">
                  Coba demo guru 1-klik atau bergabung sebagai siswa menggunakan kode kelas{' '}
                  <strong className="text-white">NOLA26</strong>.
                </p>
                <div className="mt-7 flex flex-wrap gap-3">
                  <Link
                    href="/app/teacher"
                    className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-bold text-[#165DFC] transition-all duration-200 hover:-translate-y-0.5 hover:bg-blue-50 hover:shadow-lg"
                  >
                    {m.landing.startAsTeacher}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <Link
                    href="/app/join?code=NOLA26"
                    className="inline-flex items-center gap-2 rounded-full border border-white/40 px-6 py-3 text-sm font-bold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/10"
                  >
                    {copy.joinDemo}
                  </Link>
                </div>
              </div>

              <Link
                href="/app/join?code=NOLA26"
                className="flex flex-col items-center rounded-2xl bg-white p-5 text-[#0B1A33] shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 hover:scale-[1.03]"
              >
                <QrCode className="h-28 w-28 text-[#0B1A33]" strokeWidth={1.5} />
                <span className="mt-2 rounded-full bg-[#FBF6EE] px-3 py-1 text-xs font-black tracking-widest text-[#0B1A33]">
                  NOLA26
                </span>
              </Link>
            </div>
          </ScrollReveal>
        </section>
      </main>

      {/* 13. FOOTER */}
      <footer className="no-print mt-10 bg-[#0B1A33] text-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-8">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <NolaLogo light />
              <p className="mt-4 text-xs leading-relaxed text-slate-400">
                Papan tulis pintar berbasis AI untuk pembelajaran Bahasa Indonesia, Inggris, dan
                Jerman.
              </p>
            </div>

            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Produk</p>
              <ul className="mt-3 space-y-2 text-sm text-slate-200">
                <li>
                  <Link href="/app/teacher" className="hover:text-white">
                    {m.roles.teacher}
                  </Link>
                </li>
                <li>
                  <Link href="/app/join" className="hover:text-white">
                    {m.nav.joinClass}
                  </Link>
                </li>
                <li>
                  <Link href="/app/student/challenges" className="hover:text-white">
                    Challenge Siswa
                  </Link>
                </li>
                <li>
                  <Link href="/app/speaking" className="hover:text-white">
                    {m.nav.speaking}
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Sumber</p>
              <ul className="mt-3 space-y-2 text-sm text-slate-200">
                <li>
                  <Link href="/app/mading" className="hover:text-white">
                    {m.nav.mading}
                  </Link>
                </li>
                <li>
                  <Link href="/app/dictionary" className="hover:text-white">
                    {m.nav.dictionary}
                  </Link>
                </li>
                <li>
                  <Link href="/app/teacher/dashboard" className="hover:text-white">
                    Dasbor Progres Guru
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Privasi &amp; Info
              </p>
              <ul className="mt-3 space-y-2 text-sm text-slate-200">
                <li>
                  <Link href="/app/privacy" className="hover:text-white">
                    {m.nav.privacy}
                  </Link>
                </li>
                <li>
                  <Link href="/app/credits" className="hover:text-white">
                    {m.nav.credits}
                  </Link>
                </li>
                <li>
                  <Link href="/app/login" className="hover:text-white">
                    {m.nav.login}
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <p className="mt-12 select-none text-center font-sans text-3xl font-black tracking-tight text-white/10 sm:text-6xl">
            Bicara. Speak. Sprich.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-slate-400">
            <p>© {new Date().getFullYear()} NoLa — Interactive Language Whiteboard</p>
            <p>ID · EN · DE</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
