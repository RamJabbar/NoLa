'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  GraduationCap,
  Loader2,
  LogIn,
  Plus,
  QrCode,
  Radio,
  Sparkles,
} from 'lucide-react';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';
import { ScrollReveal } from '@/components/MotionPrimitives';
import { OfflineModePanel } from '@/components/offline/OfflineModePanel';
import { ensureOfflineSession } from '@/lib/offline/session-sync';
import type { LanguageCode } from '@/types';

interface EnrolledClassItem {
  studentRecordId: string;
  classId: string;
  className: string;
  classCode: string;
  description: string;
  language: LanguageCode;
  nickname: string;
  activeSessionId: string | null;
  activeSessionTitle: string | null;
  isCurrent: boolean;
  updatedAt: string;
}

export default function StudentClassesPage() {
  const router = useRouter();
  const { lang, messages } = useI18n();

  const [loading, setLoading] = useState(true);
  const [offlineFallback, setOfflineFallback] = useState(false);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [hasAccount, setHasAccount] = useState(false);
  const [classes, setClasses] = useState<EnrolledClassItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [switchingClassId, setSwitchingClassId] = useState<string | null>(null);

  // Quick join form (for enrolled student accounts to add another class in 1 click)
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const copy = {
    id: {
      title: 'Kelasku',
      subtitle: 'Pilih kelas aktif untuk masuk ke papan tulis live, atau tambahkan kelas baru dengan kode dari gurumu.',
      joinNewTitle: 'Gabung Kelas Baru',
      joinNewPlaceholder: 'Masukkan kode kelas (mis. NOLA26)',
      joinNewBtn: 'Gabung',
      scanQrBtn: 'Scan QR / Form Lengkap',
      setActiveBtn: 'Jadikan Aktif',
      openLiveBtn: 'Masuk Kelas Live',
      openingBtn: 'Membuka kelas...',
      activeBadge: 'Kelas Aktif',
      liveNow: 'Sesi Live Aktif',
      noLiveSession: 'Belum ada sesi live',
      emptyTitle: 'Belum Ada Kelas Terdaftar',
      emptyDesc: 'Masukkan kode kelas di atas atau pindai QR dari gurumu untuk mulai belajar bersama.',
      guestTitle: 'Masuk untuk Melihat Daftar Kelasmu',
      guestDesc: 'Gabung kelas menggunakan kode/QR atau masuk memakai akun siswa agar semua kelasmu tersimpan.',
      guestJoinBtn: 'Gabung Kelas (Kode / QR)',
      guestLoginBtn: 'Masuk Akun Siswa',
      guestMultiHint:
        'Ingin menyimpan banyak kelas sekaligus dalam 1 akun? Masuk atau daftar akun siswa terlebih dahulu.',
      classCount: '{count} kelas terdaftar',
    },
    en: {
      title: 'My Classes',
      subtitle: 'Pick any enrolled class to open its live whiteboard, or add another class using your teacher’s code.',
      joinNewTitle: 'Join Another Class',
      joinNewPlaceholder: 'Enter class code (e.g. NOLA26)',
      joinNewBtn: 'Join',
      scanQrBtn: 'Scan QR / Full Form',
      setActiveBtn: 'Set Active',
      openLiveBtn: 'Open Live Class',
      openingBtn: 'Opening class...',
      activeBadge: 'Active Class',
      liveNow: 'Live Session Active',
      noLiveSession: 'No active session yet',
      emptyTitle: 'No Enrolled Classes Yet',
      emptyDesc: 'Enter a class code above or scan your teacher’s QR code to join your first classroom.',
      guestTitle: 'Sign In to View Your Classes',
      guestDesc: 'Join a class via code/QR or sign in with your student account to keep multiple classes saved.',
      guestJoinBtn: 'Join Class (Code / QR)',
      guestLoginBtn: 'Student Sign In',
      guestMultiHint:
        'Want to save multiple classes under one account? Sign in or create a student account.',
      classCount: '{count} enrolled classes',
    },
    de: {
      title: 'Meine Klassen',
      subtitle: 'Wähle eine deiner Klassen für die Live-Tafel oder tritt mit einem Code einer weiteren Klasse bei.',
      joinNewTitle: 'Weiterer Klasse beitreten',
      joinNewPlaceholder: 'Klassencode eingeben (z. B. NOLA26)',
      joinNewBtn: 'Beitreten',
      scanQrBtn: 'QR scannen / Vollformular',
      setActiveBtn: 'Aktivieren',
      openLiveBtn: 'Live-Klasse öffnen',
      openingBtn: 'Klasse wird geöffnet...',
      activeBadge: 'Aktive Klasse',
      liveNow: 'Live-Sitzung aktiv',
      noLiveSession: 'Noch keine Live-Sitzung',
      emptyTitle: 'Noch keine Klassen',
      emptyDesc: 'Gib oben einen Klassencode ein oder scanne den QR-Code deiner Lehrkraft.',
      guestTitle: 'Anmelden für deine Klassenliste',
      guestDesc: 'Tritt per Code/QR bei oder melde dich mit deinem Schülerkonto an, um mehrere Klassen zu speichern.',
      guestJoinBtn: 'Klasse beitreten (Code / QR)',
      guestLoginBtn: 'Schüler-Login',
      guestMultiHint:
        'Möchtest du mehrere Klassen in einem Konto speichern? Melde dich mit einem Schülerkonto an.',
      classCount: '{count} Klassen',
    },
  }[lang];

  const loadClasses = useCallback(async () => {
    setLoading(true);
    setError(null);
    setUnauthenticated(false);
    setOfflineFallback(false);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const off = await ensureOfflineSession();
        if (off.status === 'ready' && off.session.role === 'student') {
          setOfflineFallback(true);
          return;
        }
      }

      const res = await fetch('/api/student/classes', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        setUnauthenticated(true);
        setClasses([]);
        return;
      }
      if (!res.ok) {
        const off = await ensureOfflineSession();
        if (off.status === 'ready' && off.session.role === 'student') {
          setOfflineFallback(true);
          return;
        }
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errData.error ?? messages.common.error);
        return;
      }
      const data = (await res.json()) as {
        hasAccount?: boolean;
        classes?: EnrolledClassItem[];
      };
      setHasAccount(Boolean(data.hasAccount));
      setClasses(Array.isArray(data.classes) ? data.classes : []);
    } catch {
      const off = await ensureOfflineSession();
      if (off.status === 'ready' && off.session.role === 'student') {
        setOfflineFallback(true);
        return;
      }
      setError(messages.common.error);
    } finally {
      setLoading(false);
    }
  }, [messages.common.error]);

  useEffect(() => {
    void loadClasses();
  }, [loadClasses]);

  useEffect(() => {
    const onAuthChanged = () => void loadClasses();
    window.addEventListener('nola-auth-changed', onAuthChanged);
    return () => window.removeEventListener('nola-auth-changed', onAuthChanged);
  }, [loadClasses]);

  const handleSwitchActiveOnly = async (item: EnrolledClassItem) => {
    if (item.isCurrent) return;
    setSwitchingClassId(item.classId);
    setError(null);
    try {
      const res = await fetch('/api/student/classes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ classId: item.classId }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errData.error ?? messages.common.error);
        return;
      }
      notifyAuthChanged();
      await loadClasses();
    } catch {
      setError(messages.common.error);
    } finally {
      setSwitchingClassId(null);
    }
  };

  const handleOpenClass = async (item: EnrolledClassItem) => {
    setSwitchingClassId(item.classId);
    setError(null);
    try {
      if (!item.isCurrent) {
        const res = await fetch('/api/student/classes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ classId: item.classId }),
        });
        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          setError(errData.error ?? messages.common.error);
          return;
        }
        notifyAuthChanged();
      }
      router.push(`/app/class/${encodeURIComponent(item.classId)}`);
    } catch {
      setError(messages.common.error);
    } finally {
      setSwitchingClassId(null);
    }
  };

  const handleQuickJoin = async (event: FormEvent) => {
    event.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length < 4) return;

    if (!hasAccount) {
      router.push(`/app/join?code=${encodeURIComponent(cleaned)}`);
      return;
    }

    setJoining(true);
    setJoinError(null);
    try {
      const res = await fetch('/api/auth/student/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ classCode: cleaned }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        classId?: string;
        error?: string;
      };
      if (!res.ok || !data.classId) {
        setJoinError(data.error ?? messages.common.error);
        return;
      }
      setJoinCode('');
      notifyAuthChanged();
      await loadClasses();
    } catch {
      setJoinError(messages.common.error);
    } finally {
      setJoining(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-5 px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:pb-10">
        <div className="h-9 w-48 animate-pulse rounded-xl bg-[#EFE7DA]" />
        <div className="nola-card h-24 animate-pulse p-5" />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="nola-card h-44 animate-pulse p-5" />
          <div className="nola-card h-44 animate-pulse p-5" />
        </div>
      </div>
    );
  }

  if (offlineFallback) {
    return <OfflineModePanel role="student" variant="fallback" />;
  }

  if (unauthenticated) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12 pb-24 sm:px-6 lg:pb-12">
        <ScrollReveal>
          <div className="nola-card p-6 text-center sm:p-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border-2 border-[#0B1A33] bg-[#165DFC] text-white shadow-[0_4px_0_#0B1A33]">
              <GraduationCap className="h-7 w-7" aria-hidden="true" />
            </div>
            <h1 className="font-editorial mt-5 text-2xl font-normal text-[#0B1A33] sm:text-3xl">
              {copy.guestTitle}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#4A5568]">
              {copy.guestDesc}
            </p>
            <div className="mt-6 flex flex-col gap-3">
              <Link href="/app/join" className="nola-btn-primary min-h-[44px] w-full">
                <QrCode className="h-4 w-4" aria-hidden="true" />
                <span>{copy.guestJoinBtn}</span>
              </Link>
              <Link
                href="/app/login?role=student"
                className="nola-btn-secondary min-h-[44px] w-full"
              >
                <LogIn className="h-4 w-4 text-[#165DFC]" aria-hidden="true" />
                <span>{copy.guestLoginBtn}</span>
              </Link>
            </div>
          </div>
        </ScrollReveal>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:pb-10">
      <ScrollReveal>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-[#FFF3EB] px-3 py-1 text-xs font-extrabold text-[#B94100]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{copy.classCount.replace('{count}', String(classes.length))}</span>
            </div>
            <h1 className="font-editorial mt-2 text-3xl font-normal text-[#0B1A33] sm:text-4xl">
              {copy.title}
            </h1>
            <p className="mt-1 text-sm text-[#4A5568]">{copy.subtitle}</p>
          </div>
          <Link
            href="/app/join"
            className="nola-btn-secondary min-h-[44px] shrink-0 text-xs"
          >
            <QrCode className="h-4 w-4 text-[#165DFC]" aria-hidden="true" />
            <span>{copy.scanQrBtn}</span>
          </Link>
        </div>
      </ScrollReveal>

      {/* Offline Mode (WebRTC Hotspot + QR pairing guide & quick launcher) */}
      <OfflineModePanel
        role="student"
        classes={classes.map((c) => ({
          id: c.classId,
          name: c.className,
          classCode: c.classCode,
          language: c.language,
          activeSessionId: c.activeSessionId,
        }))}
      />

      {/* Quick Join Another Class */}
      <ScrollReveal delay={40}>
        <form
          onSubmit={handleQuickJoin}
          className="nola-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:p-5"
        >
          <div className="flex-1">
            <label
              htmlFor="quick-join-code"
              className="block text-xs font-extrabold uppercase tracking-wider text-[#64748B]"
            >
              {copy.joinNewTitle}
            </label>
            <input
              id="quick-join-code"
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder={copy.joinNewPlaceholder}
              maxLength={12}
              className="mt-1.5 w-full rounded-xl border border-[#D5CBBF] bg-[#FBF6EE] px-3.5 py-2.5 font-mono text-sm font-bold uppercase tracking-wider text-[#0B1A33] placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-[#94A3B8] focus:border-[#165DFC] focus:bg-white focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={joining || joinCode.trim().length < 4}
            className="nola-btn-primary min-h-[44px] shrink-0 self-stretch sm:mt-5 sm:self-auto"
          >
            {joining ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{copy.joinNewBtn}</span>
          </button>
        </form>
        {joinError && (
          <div className="mt-2 flex items-center gap-2 rounded-xl border border-[var(--nola-danger)]/30 bg-[var(--nola-danger-soft)] px-3.5 py-2.5 text-xs font-semibold text-[var(--nola-danger)]">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{joinError}</span>
          </div>
        )}
        {!hasAccount && (
          <p className="mt-2 text-xs text-[#64748B]">
            {copy.guestMultiHint}{' '}
            <Link
              href="/app/login?role=student"
              className="font-bold text-[#165DFC] hover:underline"
            >
              {copy.guestLoginBtn} →
            </Link>
          </p>
        )}
      </ScrollReveal>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-[var(--nola-danger)]/30 bg-[var(--nola-danger-soft)] px-4 py-3 text-sm font-semibold text-[var(--nola-danger)]">
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Class Cards */}
      {classes.length === 0 ? (
        <ScrollReveal delay={80}>
          <div className="nola-card border-dashed p-8 text-center">
            <GraduationCap
              className="mx-auto h-10 w-10 text-[#94A3B8]"
              aria-hidden="true"
            />
            <h2 className="mt-3 text-base font-extrabold text-[#0B1A33]">
              {copy.emptyTitle}
            </h2>
            <p className="mt-1 text-sm text-[#64748B]">{copy.emptyDesc}</p>
          </div>
        </ScrollReveal>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {classes.map((cls, idx) => {
            const isOpening = switchingClassId === cls.classId;
            return (
              <ScrollReveal key={cls.classId} delay={60 + idx * 30}>
                <article
                  className={`nola-card flex h-full flex-col justify-between p-5 transition-colors ${
                    cls.isCurrent
                      ? 'border-[#165DFC]/50 bg-[#FDFEFF] ring-1 ring-[#165DFC]/20'
                      : ''
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-md bg-[#EEF4FF] px-2 py-0.5 font-mono text-[11px] font-extrabold uppercase text-[#165DFC]">
                        {cls.language}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {cls.activeSessionId ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-800">
                            <Radio className="h-3 w-3 animate-pulse" aria-hidden="true" />
                            <span>{copy.liveNow}</span>
                          </span>
                        ) : (
                          <span className="rounded-full bg-[#F7F1E6] px-2.5 py-0.5 text-[11px] font-semibold text-[#64748B]">
                            {copy.noLiveSession}
                          </span>
                        )}
                        {cls.isCurrent && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF3EB] px-2.5 py-0.5 text-[11px] font-extrabold text-[#B94100]">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            <span>{copy.activeBadge}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <h2 className="font-editorial mt-3 text-xl font-normal text-[#0B1A33]">
                      {cls.className}
                    </h2>
                    {cls.description && (
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#4A5568]">
                        {cls.description}
                      </p>
                    )}
                    {cls.activeSessionTitle && (
                      <p className="mt-2 truncate text-xs font-semibold text-[#165DFC]">
                        • {cls.activeSessionTitle}
                      </p>
                    )}
                  </div>

                  <div className="mt-5 flex flex-col gap-2.5 border-t border-[#E7DFD3] pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <span className="truncate text-xs font-semibold text-[#64748B]">
                      {cls.nickname}
                    </span>
                    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
                      {!cls.isCurrent && (
                        <button
                          type="button"
                          disabled={isOpening}
                          onClick={() => void handleSwitchActiveOnly(cls)}
                          className="nola-btn-secondary min-h-[40px] flex-1 justify-center px-3 text-xs sm:flex-none"
                        >
                          <span>{copy.setActiveBtn}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isOpening}
                        onClick={() => void handleOpenClass(cls)}
                        className="nola-btn-primary min-h-[40px] flex-1 justify-center px-4 text-xs sm:flex-none"
                      >
                        {isOpening ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            <span>{copy.openingBtn}</span>
                          </>
                        ) : (
                          <>
                            <span>{copy.openLiveBtn}</span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              </ScrollReveal>
            );
          })}
        </div>
      )}
    </div>
  );
}
