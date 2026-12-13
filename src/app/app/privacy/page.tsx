'use client';

import Link from 'next/link';
import {
  ArrowLeft,
  Cpu,
  Database,
  Lock,
  MicOff,
  ShieldCheck,
  UserCheck,
  WifiOff,
} from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';

export default function PrivacyPolicyPage() {
  const { messages } = useI18n();

  const sections = [
    {
      icon: UserCheck,
      title: messages.privacy.studentDataTitle,
      body: messages.privacy.studentDataBody,
      highlight: messages.privacy.noEmailCollected,
      highlightTone: 'success' as const,
    },
    {
      icon: MicOff,
      title: messages.privacy.voiceAudioTitle,
      body: messages.privacy.voiceAudioBody,
      highlight: messages.privacy.noAudioStored,
      highlightTone: 'success' as const,
    },
    {
      icon: Cpu,
      title: messages.privacy.aiProcessingTitle,
      body: messages.privacy.aiProcessingBody,
    },
    {
      icon: Database,
      title: messages.privacy.localStorageTitle,
      body: messages.privacy.localStorageBody,
    },
    {
      icon: Lock,
      title: messages.privacy.teacherControlTitle,
      body: messages.privacy.teacherControlBody,
    },
    {
      icon: WifiOff,
      title: messages.privacy.offlineScopeTitle,
      body: messages.privacy.offlineScopeBody,
      highlight: messages.landing.honestOfflineBadge,
      highlightTone: 'warning' as const,
    },
  ];

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-6">
        <Link
          href="/"
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-[var(--nola-primary)] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{messages.common.back}</span>
        </Link>
      </div>

      {/* Header */}
      <header className="nola-card p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--nola-success-soft)] text-[var(--nola-success)]">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="font-editorial text-2xl font-normal tracking-tight text-[var(--nola-ink)] sm:text-3xl">
              {messages.privacy.title}
            </h1>
            <p className="mt-1 text-base text-[var(--nola-ink-secondary)]">
              {messages.privacy.subtitle}
            </p>
            <p className="mt-2 text-xs font-semibold text-[var(--nola-ink-muted)]">
              {messages.privacy.lastUpdated}
            </p>
          </div>
        </div>

        {/* Summary Badges */}
        <div className="mt-5 flex flex-wrap gap-2 border-t border-[var(--nola-border)] pt-4 text-xs font-bold">
          <span className="rounded-full bg-[var(--nola-success-soft)] px-3 py-1 text-[var(--nola-success)]">
            {messages.privacy.noEmailCollected}
          </span>
          <span className="rounded-full bg-[var(--nola-primary-soft)] px-3 py-1 text-[var(--nola-primary-ink)]">
            {messages.privacy.noAudioStored}
          </span>
        </div>
      </header>

      {/* Policy Sections */}
      <div className="mt-6 grid gap-4">
        {sections.map(({ icon: Icon, title, body, highlight, highlightTone }) => (
          <section key={title} className="nola-card p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nola-surface-subtle)] text-[var(--nola-primary)]">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="flex-1">
                <h2 className="text-lg font-bold text-[var(--nola-ink)]">{title}</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[var(--nola-ink-secondary)] sm:text-base">
                  {body}
                </p>
                {highlight && (
                  <p
                    className={`mt-3 inline-block rounded-lg px-3 py-1.5 text-xs font-bold ${
                      highlightTone === 'warning'
                        ? 'bg-[var(--nola-warning-soft)] text-[var(--nola-warning)]'
                        : 'bg-[var(--nola-success-soft)] text-[var(--nola-success)]'
                    }`}
                  >
                    {highlight}
                  </p>
                )}
              </div>
            </div>
          </section>
        ))}
      </div>

      {/* Footer link to Credits */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-4 text-sm">
        <span className="text-[var(--nola-ink-secondary)]">
          {messages.credits.subtitle}
        </span>
        <Link
          href="/app/credits"
          className="font-bold text-[var(--nola-primary)] hover:underline"
        >
          {messages.nav.credits} →
        </Link>
      </div>
    </div>
  );
}
