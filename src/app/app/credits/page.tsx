'use client';

import Link from 'next/link';
import {
  ArrowLeft,
  Award,
  BookOpen,
  Code2,
  Compass,
  Cpu,
  ExternalLink,
  Mic,
} from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';

interface OpenSourceLib {
  name: string;
  role: string;
  license: string;
}

const OPEN_SOURCE_STACK: readonly OpenSourceLib[] = [
  { name: 'Next.js 15', role: 'App Router & Server Framework', license: 'MIT' },
  { name: 'React 19', role: 'UI Component Architecture', license: 'MIT' },
  { name: 'TypeScript', role: 'Static Type Safety', license: 'Apache-2.0' },
  { name: 'Tailwind CSS v4', role: 'Accessible Utility Styling', license: 'MIT' },
  { name: 'Socket.IO', role: 'Real-Time Classroom Sync', license: 'MIT' },
  { name: 'better-sqlite3', role: 'Zero-Setup Local SQLite Database', license: 'MIT' },
  { name: 'Zod', role: 'Schema & Request Validation', license: 'MIT' },
  { name: 'Lucide Icons', role: 'Crisp Accessible Iconography', license: 'ISC' },
  { name: 'qrcode', role: 'Classroom QR Code Generation', license: 'MIT' },
  { name: 'Vitest', role: 'Automated Unit & Engine Testing', license: 'MIT' },
];

export default function CreditsPage() {
  const { messages } = useI18n();

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      <div className="mb-6">
        <Link
          href="/"
          className="nola-btn-secondary !min-h-10 !px-4 !text-sm"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{messages.common.back}</span>
        </Link>
      </div>

      {/* Header */}
      <header className="nola-card p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]">
            <Award className="h-6 w-6" aria-hidden="true" />
          </span>
          <div>
            <h1 className="font-editorial text-2xl font-normal tracking-tight text-[var(--nola-ink)] sm:text-3xl">
              {messages.credits.title}
            </h1>
            <p className="mt-1 text-base text-[var(--nola-ink-secondary)]">
              {messages.credits.subtitle}
            </p>
          </div>
        </div>
      </header>

      <div className="mt-6 space-y-5">
        {/* Lexicon & Speaking Sentences */}
        <section className="nola-card p-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nola-accent-soft)] text-[var(--nola-accent)]">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="flex-1">
              <h2 className="text-lg font-bold text-[var(--nola-ink)]">
                {messages.credits.lexiconTitle}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--nola-ink-secondary)] sm:text-base">
                {messages.credits.lexiconBody}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-bold">
                <span className="rounded-full bg-[var(--nola-success-soft)] px-3 py-1 text-[var(--nola-success)]">
                  {messages.credits.lexiconLicense}
                </span>
                <span className="rounded-full bg-[var(--nola-surface-subtle)] px-3 py-1 text-[var(--nola-ink-secondary)]">
                  NoLa Open Classroom Lexicon · 186
                </span>
                <span className="rounded-full bg-[var(--nola-surface-subtle)] px-3 py-1 text-[var(--nola-ink-secondary)]">
                  48 Curated Speaking Sentences
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className="nola-card p-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EEF4FF] text-[#165DFC]">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-[#0B1A33]">Langle · Wiktionary</h2>
                <span className="rounded-full bg-[#F7F1E6] px-2.5 py-0.5 text-[11px] font-bold text-[#4A5568]">
                  CC BY-SA 4.0
                </span>
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--nola-ink-secondary)]">
                @langle/en-id, @langle/de-id, @langle/en-de (2026.1208.0) and @langle/de-en (2026.1206.1). Data compiled from Wiktionary contributors and other sources, including AI-generated meanings. NoLa extracts word senses, reformats them, and matches entries by headword and part of speech, uses reverse lookup, links words with related Indonesian meanings, and includes other parts of speech where a direct match is unavailable, and labels other senses as possible alternatives. Licensed under CC BY-SA 4.0.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                {[
                  { href: 'https://www.npmjs.com/package/@langle/en-id', label: 'EN–ID source' },
                  { href: 'https://www.npmjs.com/package/@langle/de-id', label: 'DE–ID source' },
                  { href: 'https://www.npmjs.com/package/@langle/en-de', label: 'EN–DE source' },
                  { href: 'https://www.npmjs.com/package/@langle/de-en', label: 'DE–EN source' },
                  { href: 'https://creativecommons.org/licenses/by-sa/4.0/', label: 'CC BY-SA 4.0' },
                  { href: '/data/licenses/langle-en-de.txt', label: 'EN–DE license' },
                  { href: '/data/licenses/langle-de-en.txt', label: 'DE–EN license' },
                  { href: '/data/licenses/langle-en-id.txt', label: 'EN license' },
                  { href: '/data/licenses/langle-de-id.txt', label: 'DE license' },
                ].map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    className="inline-flex items-center gap-1 rounded-full border border-[#E7DFD3] bg-[#FBF6EE] px-3 py-1 font-semibold text-[#0B1A33] hover:border-[#165DFC] hover:bg-[#EEF4FF] hover:text-[#165DFC]"
                  >
                    <span>{item.label}</span>
                    <ExternalLink className="h-3 w-3 opacity-60" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="nola-card p-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FFF3EB] text-[#FF6B1A]">
              <Cpu className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-[#0B1A33]">OPUS-MT English–German</h2>
                <span className="rounded-full bg-[#F7F1E6] px-2.5 py-0.5 text-[11px] font-bold text-[#4A5568]">
                  CC BY 4.0
                </span>
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--nola-ink-secondary)]">
                Machine translations generated with OPUS-MT by the University of Helsinki Language Technology Research Group, converted to CTranslate2 by cstr. Model license CC BY 4.0. The data includes machine-generated translations and was reformatted for NoLa.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                {[
                  { href: 'https://huggingface.co/Helsinki-NLP/opus-mt-en-de', label: 'OPUS-MT model' },
                  { href: 'https://huggingface.co/cstr/opus-mt-en-de-ct2-int8', label: 'CTranslate2 model' },
                  { href: 'https://creativecommons.org/licenses/by/4.0/', label: 'CC BY 4.0' },
                ].map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    className="inline-flex items-center gap-1 rounded-full border border-[#E7DFD3] bg-[#FBF6EE] px-3 py-1 font-semibold text-[#0B1A33] hover:border-[#FF6B1A] hover:bg-[#FFF3EB] hover:text-[#B94100]"
                  >
                    <span>{item.label}</span>
                    <ExternalLink className="h-3 w-3 opacity-60" aria-hidden="true" />
                  </a>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Open-Source Libraries Grid */}
        <section className="nola-card p-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]">
              <Code2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="flex-1">
              <h2 className="text-lg font-bold text-[var(--nola-ink)]">
                {messages.credits.librariesTitle}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--nola-ink-secondary)]">
                {messages.credits.librariesBody}
              </p>

              <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                {OPEN_SOURCE_STACK.map((lib) => (
                  <div
                    key={lib.name}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-3.5 py-2.5"
                  >
                    <div>
                      <p className="text-sm font-bold text-[var(--nola-ink)]">{lib.name}</p>
                      <p className="text-xs text-[var(--nola-ink-muted)]">{lib.role}</p>
                    </div>
                    <span className="shrink-0 rounded-md border border-[var(--nola-border)] bg-[var(--nola-surface)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--nola-ink-secondary)]">
                      {lib.license}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Browser Speech Standards */}
        <section className="nola-card p-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nola-surface-subtle)] text-[var(--nola-primary)]">
              <Mic className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-[var(--nola-ink)]">
                {messages.credits.speechTechTitle}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--nola-ink-secondary)] sm:text-base">
                {messages.credits.speechTechBody}
              </p>
            </div>
          </div>
        </section>

        {/* About NoLa */}
        <section className="nola-card p-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]">
              <Compass className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-bold text-[var(--nola-ink)]">
                {messages.credits.projectNoteTitle}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--nola-ink-secondary)] sm:text-base">
                {messages.credits.projectNoteBody}
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Footer link to Privacy */}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-4 text-sm">
        <span className="text-[var(--nola-ink-secondary)]">
          {messages.privacy.subtitle}
        </span>
        <Link
          href="/app/privacy"
          className="font-bold text-[var(--nola-primary)] hover:underline"
        >
          {messages.nav.privacy} →
        </Link>
      </div>
    </div>
  );
}
