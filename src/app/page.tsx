'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  Loader2,
  Mic,
  Newspaper,
  QrCode,
  Radio,
  ShieldCheck,
  Sparkles,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';

export default function HomePage() {
  const router = useRouter();
  const { lang, messages } = useI18n();
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);

  const handleDemoTeacher = async () => {
    setDemoLoading(true);
    setDemoError(null);
    try {
      const res = await fetch('/api/auth/teacher/demo', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setDemoError(data.error ?? messages.common.error);
        return;
      }
      notifyAuthChanged();
      router.push('/teacher');
    } catch {
      setDemoError(messages.common.error);
    } finally {
      setDemoLoading(false);
    }
  };

  const classroomModeLabel =
    lang === 'de' ? 'Klassenmodus' : lang === 'en' ? 'Classroom Mode' : 'Mode Kelas';
  const selfStudyModeLabel =
    lang === 'de' ? 'Selbstlernmodus' : lang === 'en' ? 'Self-Study Mode' : 'Mode Mandiri';

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
      {/* Hero Section */}
      <section className="nola-card board-grid-bg relative overflow-hidden p-6 sm:p-10">
        <div className="nola-brand-bar absolute inset-x-0 top-0 h-1.5" aria-hidden="true" />
        <div
          className="pointer-events-none absolute -top-20 -right-16 h-72 w-72 rounded-full bg-gradient-to-br from-[#ff7a1a]/30 via-[#ff6b1a]/20 to-[#e62b1e]/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-gradient-to-tr from-[#0b6efd]/16 to-[#0842c2]/8 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative max-w-3xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#ff6b1a]/40 bg-gradient-to-r from-[#ffedd5] via-[#fff7ed] to-[#e0ecff] px-3.5 py-1 text-xs font-bold text-[var(--nola-primary-ink)] shadow-2xs">
            <Sparkles className="h-3.5 w-3.5 text-[#e0530a]" aria-hidden="true" />
            <span>{messages.landing.heroBadge}</span>
          </div>

          <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-[var(--nola-ink)] sm:text-5xl sm:leading-[1.15]">
            {messages.landing.heroTitle}
          </h1>

          <p className="mt-3 text-lg font-semibold text-[var(--nola-primary-ink)] sm:text-xl">
            {messages.landing.heroSubtitle}
          </p>

          <p className="mt-3 max-w-2xl text-base leading-relaxed text-[var(--nola-ink-secondary)]">
            {messages.landing.heroDescription}
          </p>

          {/* Primary Actions */}
          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={() => void handleDemoTeacher()}
              disabled={demoLoading}
              className="nola-btn-primary shadow-sm"
            >
              {demoLoading ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              )}
              <span>{messages.landing.tryDemoTeacher}</span>
            </button>

            <Link href="/login" className="nola-btn-secondary">
              <GraduationCap className="h-5 w-5 text-[var(--nola-primary)]" aria-hidden="true" />
              <span>{messages.landing.startAsTeacher}</span>
            </Link>

            <Link
              href="/join"
              className="nola-btn-accent"
            >
              <QrCode className="h-5 w-5" aria-hidden="true" />
              <span>{messages.landing.joinAsStudent}</span>
            </Link>
          </div>

          <p className="mt-3 text-xs font-medium text-[var(--nola-ink-muted)]">
            {messages.auth.demoTeacherHint}
          </p>

          {demoError && (
            <p
              role="alert"
              className="mt-3 inline-block rounded-lg border border-[var(--nola-danger)]/30 bg-[var(--nola-danger-soft)] px-3 py-2 text-sm font-semibold text-[var(--nola-danger)]"
            >
              {demoError}
            </p>
          )}
        </div>
      </section>

      {/* Two Modes Section: Mode Kelas & Mode Mandiri */}
      <section aria-labelledby="modes-heading" className="mt-10 grid gap-6 lg:grid-cols-2">
        <h2 id="modes-heading" className="sr-only">
          {messages.landing.featuresTitle}
        </h2>

        {/* Mode Kelas */}
        <div className="nola-card flex flex-col justify-between border-t-4 border-t-[#ff6b1a] p-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#ff7a1a] to-[#e62b1e] px-3 py-1 text-xs font-bold text-white shadow-2xs">
                <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{classroomModeLabel}</span>
              </span>
              <span className="text-xs font-semibold text-[var(--nola-ink-muted)]">
                {messages.roles.teacher} ↔ {messages.roles.student}
              </span>
            </div>

            <div className="mt-5 space-y-4">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]">
                  <Mic className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-[var(--nola-ink)]">
                    {messages.landing.featureWhiteboardTitle}
                  </h3>
                  <p className="mt-0.5 text-sm text-[var(--nola-ink-secondary)]">
                    {messages.landing.featureWhiteboardDesc}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]">
                  <Radio className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-[var(--nola-ink)]">
                    {messages.landing.featureSyncTitle}
                  </h3>
                  <p className="mt-0.5 text-sm text-[var(--nola-ink-secondary)]">
                    {messages.landing.featureSyncDesc}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]">
                  <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-[var(--nola-ink)]">
                    {messages.landing.featureQuizTitle}
                  </h3>
                  <p className="mt-0.5 text-sm text-[var(--nola-ink-secondary)]">
                    {messages.landing.featureQuizDesc}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap gap-3 border-t border-[var(--nola-border)] pt-4">
            <Link
              href="/teacher"
              className="inline-flex min-h-10 items-center gap-1.5 text-sm font-bold text-[var(--nola-primary)] hover:underline"
            >
              <span>{messages.classes.openWhiteboard}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/join"
              className="inline-flex min-h-10 items-center gap-1.5 text-sm font-bold text-[var(--nola-accent)] hover:underline"
            >
              <span>{messages.nav.joinClass}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* Mode Mandiri */}
        <div className="nola-card flex flex-col justify-between border-t-4 border-t-[#0b5ef5] p-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#0b6efd] to-[#0842c2] px-3 py-1 text-xs font-bold text-white shadow-2xs">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{selfStudyModeLabel}</span>
              </span>
              <span className="text-xs font-semibold text-[var(--nola-ink-muted)]">
                ID · EN · DE
              </span>
            </div>

            <div className="mt-5 grid gap-3">
              <Link
                href="/mading"
                className="group flex items-start justify-between gap-3 rounded-xl border border-[#0b5ef5]/20 bg-[#f5f9ff] p-4 transition-colors hover:border-[#0b5ef5] hover:bg-[var(--nola-surface)]"
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nola-accent-soft)] text-[var(--nola-accent)] shadow-2xs">
                    <Newspaper className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-[var(--nola-ink)] group-hover:text-[var(--nola-accent)]">
                      {messages.nav.mading}
                    </h3>
                    <p className="mt-0.5 text-sm text-[var(--nola-ink-secondary)]">
                      {messages.landing.featureMadingDesc}
                    </p>
                  </div>
                </div>
                <ArrowRight
                  className="mt-1 h-4 w-4 shrink-0 text-[var(--nola-accent)] transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>

              <Link
                href="/speaking"
                className="group flex items-start justify-between gap-3 rounded-xl border border-[#0b5ef5]/20 bg-[#f5f9ff] p-4 transition-colors hover:border-[#0b5ef5] hover:bg-[var(--nola-surface)]"
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nola-accent-soft)] text-[var(--nola-accent)] shadow-2xs">
                    <Mic className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-[var(--nola-ink)] group-hover:text-[var(--nola-accent)]">
                      {messages.landing.featureSpeakingTitle}
                    </h3>
                    <p className="mt-0.5 text-sm text-[var(--nola-ink-secondary)]">
                      {messages.landing.featureSpeakingDesc}
                    </p>
                  </div>
                </div>
                <ArrowRight
                  className="mt-1 h-4 w-4 shrink-0 text-[var(--nola-accent)] transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>

              <Link
                href="/dictionary"
                className="group flex items-start justify-between gap-3 rounded-xl border border-[#0b5ef5]/20 bg-[#f5f9ff] p-4 transition-colors hover:border-[#0b5ef5] hover:bg-[var(--nola-surface)]"
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nola-accent-soft)] text-[var(--nola-accent)] shadow-2xs">
                    <BookOpen className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-[var(--nola-ink)] group-hover:text-[var(--nola-accent)]">
                      {messages.landing.featureDictionaryTitle}
                    </h3>
                    <p className="mt-0.5 text-sm text-[var(--nola-ink-secondary)]">
                      {messages.landing.featureDictionaryDesc}
                    </p>
                  </div>
                </div>
                <ArrowRight
                  className="mt-1 h-4 w-4 shrink-0 text-[var(--nola-accent)] transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Privacy & Honest Offline Summary Strip */}
      <section
        aria-label={messages.landing.honestOfflineTitle}
        className="mt-8 grid gap-4 md:grid-cols-2"
      >
        <div className="nola-card p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--nola-success)]" aria-hidden="true" />
            <h2 className="text-base font-bold text-[var(--nola-ink)]">
              {messages.landing.privacyHighlightTitle}
            </h2>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[var(--nola-ink-secondary)]">
            {messages.landing.privacyHighlightDesc}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-xs font-semibold">
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--nola-success-soft)] px-2.5 py-1 text-[var(--nola-success)]">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {messages.privacy.noAudioStored}
            </span>
            <Link
              href="/privacy"
              className="text-[var(--nola-primary)] underline-offset-4 hover:underline"
            >
              {messages.nav.privacy} →
            </Link>
          </div>
        </div>

        <div className="nola-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <WifiOff className="h-5 w-5 text-[var(--nola-warning)]" aria-hidden="true" />
              <h2 className="text-base font-bold text-[var(--nola-ink)]">
                {messages.landing.honestOfflineTitle}
              </h2>
            </div>
            <span className="rounded-full bg-[var(--nola-warning-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--nola-warning)]">
              {messages.landing.honestOfflineBadge}
            </span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[var(--nola-ink-secondary)]">
            {messages.landing.honestOfflineSupported}
          </p>
          <p className="mt-1.5 flex items-start gap-1.5 text-xs leading-relaxed text-[var(--nola-ink-muted)]">
            <Wifi className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--nola-primary)]" aria-hidden="true" />
            <span>{messages.landing.honestOfflineRequiresNetwork}</span>
          </p>
        </div>
      </section>
    </div>
  );
}
