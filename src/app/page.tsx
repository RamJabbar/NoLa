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
  Play,
  QrCode,
  Radio,
  ShieldCheck,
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
      {/* Editorial Asymmetric Hero + Live Studio Preview */}
      <section className="grid gap-8 py-4 lg:grid-cols-12 lg:items-center lg:gap-10 lg:py-8">
        <div className="lg:col-span-7">
          <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-[0.12em] text-[var(--nola-primary-ink)]">
            <span className="h-2 w-2 rounded-full bg-[var(--nola-primary)]" aria-hidden="true" />
            <span>{messages.landing.heroBadge}</span>
          </div>

          <h1 className="font-editorial mt-4 text-4xl font-normal leading-[1.08] tracking-[-0.025em] text-[var(--nola-ink)] sm:text-5xl lg:text-[3.25rem]">
            {messages.landing.heroTitle}
          </h1>

          <p className="mt-3 text-lg font-medium text-[var(--nola-ink-secondary)]">
            {messages.landing.heroSubtitle}
          </p>

          <p className="mt-3 max-w-xl text-base leading-relaxed text-[var(--nola-ink-muted)]">
            {messages.landing.heroDescription}
          </p>

          {/* Tactile CTA Row */}
          <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={() => void handleDemoTeacher()}
              disabled={demoLoading}
              className="nola-btn-primary"
            >
              {demoLoading ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{messages.landing.tryDemoTeacher}</span>
            </button>

            <Link href="/login" className="nola-btn-secondary">
              <GraduationCap className="h-5 w-5 text-[var(--nola-primary)]" aria-hidden="true" />
              <span>{messages.landing.startAsTeacher}</span>
            </Link>

            <Link href="/join" className="nola-btn-accent">
              <QrCode className="h-5 w-5" aria-hidden="true" />
              <span>{messages.landing.joinAsStudent}</span>
            </Link>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-[var(--nola-ink-muted)]">
            <span>{messages.auth.demoTeacherHint}</span>
            <span aria-hidden="true">·</span>
            <span>ID · EN · DE</span>
            <span aria-hidden="true">·</span>
            <span>Sync &lt; 1s</span>
          </div>

          {demoError && (
            <p
              role="alert"
              className="mt-3 inline-block rounded-lg border border-[var(--nola-danger)]/30 bg-[var(--nola-danger-soft)] px-3 py-2 text-sm font-semibold text-[var(--nola-danger)]"
            >
              {demoError}
            </p>
          )}
        </div>

        {/* Static Live Studio Architectural Preview Card */}
        <div className="lg:col-span-5" aria-hidden="true">
          <div className="overflow-hidden rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] shadow-sm">
            {/* Studio Window Bar */}
            <div className="flex items-center justify-between border-b border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-3.5 py-2">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--nola-border-strong)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--nola-border-strong)]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[var(--nola-border-strong)]" />
                <span className="ml-2 font-mono text-[11px] font-semibold tracking-wider text-[var(--nola-ink-secondary)]">
                  STUDIO · NOLA26
                </span>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--nola-success-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--nola-success)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--nola-success)]" />
                Sync &lt; 1s
              </span>
            </div>

            {/* Preview Canvas */}
            <div className="board-grid-bg space-y-3 p-4">
              {/* Vocab Card */}
              <div className="rounded-lg border border-[var(--nola-border)] border-l-4 border-l-[var(--nola-primary)] bg-white p-3">
                <div className="flex items-baseline gap-2">
                  <span className="rounded bg-[#eef3fc] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#1e3a8a]">
                    der
                  </span>
                  <span className="text-base font-bold text-[var(--nola-ink)]">Apfel</span>
                  <span className="text-xs text-[var(--nola-ink-muted)]">apel · apple</span>
                </div>
                <p className="mt-1.5 text-xs text-[var(--nola-ink-secondary)]">
                  Ich esse einen Apfel.
                </p>
              </div>

              {/* Bedah Kalimat */}
              <div className="rounded-lg border border-[var(--nola-border)] border-l-4 border-l-[var(--nola-accent)] bg-white p-3">
                <div className="mb-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--nola-accent-ink)]">
                  Satzanalyse · V2
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  <span className="rounded border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-2 py-0.5 font-semibold text-[var(--nola-ink)]">
                    <span className="mr-1 font-mono text-[10px] text-[var(--nola-primary-ink)]">[S]</span>
                    Ich
                  </span>
                  <span className="rounded border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-2 py-0.5 font-semibold text-[var(--nola-ink)]">
                    <span className="mr-1 font-mono text-[10px] text-[var(--nola-accent-ink)]">[V]</span>
                    lerne
                  </span>
                  <span className="rounded border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-2 py-0.5 font-semibold text-[var(--nola-ink)]">
                    <span className="mr-1 font-mono text-[10px] text-[var(--nola-success)]">[O]</span>
                    Deutsch
                  </span>
                  <span className="rounded border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-2 py-0.5 font-semibold text-[var(--nola-ink)]">
                    <span className="mr-1 font-mono text-[10px] text-[var(--nola-ink-muted)]">[K]</span>
                    heute
                  </span>
                </div>
              </div>
            </div>

            {/* Bottom Studio Command Bar */}
            <div className="flex items-center gap-2 border-t border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-3.5 py-2 font-mono text-[11px] text-[var(--nola-ink-secondary)]">
              <Mic className="h-3.5 w-3.5 shrink-0 text-[var(--nola-primary)]" />
              <span className="truncate">
                buat kartu kosakata tema makanan bahasa Jerman
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Numbered Two-Mode Index: 01 Classroom Mode & 02 Self-Study Mode */}
      <section
        aria-labelledby="modes-heading"
        className="mt-12 grid gap-8 border-t border-[var(--nola-border)] pt-10 lg:grid-cols-2"
      >
        <h2 id="modes-heading" className="sr-only">
          {messages.landing.featuresTitle}
        </h2>

        {/* 01 / Mode Kelas */}
        <div className="flex flex-col justify-between">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-[var(--nola-primary-ink)]">
                01 / {classroomModeLabel}
              </span>
              <span className="font-mono text-xs text-[var(--nola-ink-muted)]">
                {messages.roles.teacher} ↔ {messages.roles.student}
              </span>
            </div>

            <h2 className="font-editorial mt-2 text-2xl font-normal text-[var(--nola-ink)]">
              {classroomModeLabel}
            </h2>

            <div className="mt-5 divide-y divide-[var(--nola-border)] border-y border-[var(--nola-border)]">
              <div className="flex items-start gap-3 py-4">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] text-[var(--nola-primary-ink)]">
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

              <div className="flex items-start gap-3 py-4">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] text-[var(--nola-primary-ink)]">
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

              <div className="flex items-start gap-3 py-4">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] text-[var(--nola-primary-ink)]">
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

          <div className="mt-5 flex flex-wrap gap-4">
            <Link
              href="/teacher"
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-[var(--nola-primary)] underline-offset-4 hover:underline"
            >
              <span>{messages.classes.openWhiteboard}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/join"
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-[var(--nola-accent)] underline-offset-4 hover:underline"
            >
              <span>{messages.nav.joinClass}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* 02 / Mode Mandiri */}
        <div className="flex flex-col justify-between">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-[var(--nola-accent-ink)]">
                02 / {selfStudyModeLabel}
              </span>
              <span className="font-mono text-xs text-[var(--nola-ink-muted)]">
                ID · EN · DE
              </span>
            </div>

            <h2 className="font-editorial mt-2 text-2xl font-normal text-[var(--nola-ink)]">
              {selfStudyModeLabel}
            </h2>

            <div className="mt-5 grid gap-3">
              <Link
                href="/mading"
                className="nola-card group flex items-start justify-between gap-3 p-4 transition-colors hover:border-[var(--nola-ink-muted)] hover:bg-[var(--nola-surface-subtle)]/50"
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] text-[var(--nola-accent-ink)]">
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
                  className="mt-1 h-4 w-4 shrink-0 text-[var(--nola-ink-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--nola-accent)]"
                  aria-hidden="true"
                />
              </Link>

              <Link
                href="/speaking"
                className="nola-card group flex items-start justify-between gap-3 p-4 transition-colors hover:border-[var(--nola-ink-muted)] hover:bg-[var(--nola-surface-subtle)]/50"
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] text-[var(--nola-accent-ink)]">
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
                  className="mt-1 h-4 w-4 shrink-0 text-[var(--nola-ink-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--nola-accent)]"
                  aria-hidden="true"
                />
              </Link>

              <Link
                href="/dictionary"
                className="nola-card group flex items-start justify-between gap-3 p-4 transition-colors hover:border-[var(--nola-ink-muted)] hover:bg-[var(--nola-surface-subtle)]/50"
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] text-[var(--nola-accent-ink)]">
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
                  className="mt-1 h-4 w-4 shrink-0 text-[var(--nola-ink-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--nola-accent)]"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom Privacy & Honest Offline Ledger */}
      <section
        aria-label={messages.landing.honestOfflineTitle}
        className="mt-12 grid gap-6 border-t border-[var(--nola-border)] pt-8 md:grid-cols-2"
      >
        <div className="nola-card bg-[var(--nola-surface-subtle)]/50 p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--nola-success)]" aria-hidden="true" />
            <h2 className="font-editorial text-lg font-normal text-[var(--nola-ink)]">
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

        <div className="nola-card bg-[var(--nola-surface-subtle)]/50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <WifiOff className="h-5 w-5 text-[var(--nola-warning)]" aria-hidden="true" />
              <h2 className="font-editorial text-lg font-normal text-[var(--nola-ink)]">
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
