'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Award, ShieldCheck } from 'lucide-react';
import { I18nProvider, useI18n } from '@/components/I18nProvider';
import { Navbar } from '@/components/Navbar';

function AppShellInner({ children }: { children: ReactNode }) {
  const { messages } = useI18n();

  return (
    <div className="flex min-h-dvh flex-col text-[var(--nola-ink)]">
      <Navbar />
      <main id="main-content" className="min-h-[calc(100vh-4rem)] flex-1">
        {children}
      </main>
      <footer className="no-print border-t border-[var(--nola-border)] bg-[var(--nola-surface)]">
        <div className="nola-brand-bar h-0.5 w-full opacity-85" aria-hidden="true" />
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-3 px-4 py-5 text-sm text-[var(--nola-ink-secondary)] sm:flex-row sm:items-center sm:px-6">
          <div className="flex flex-col gap-0.5">
            <span className="font-bold text-[var(--nola-ink)]">
              {messages.common.appName} — {messages.common.appTagline}
            </span>
            <span className="text-xs text-[var(--nola-ink-muted)]">
              {messages.privacy.noEmailCollected}
            </span>
          </div>
          <nav
            aria-label="Footer Navigation"
            className="flex flex-wrap items-center gap-4 text-sm font-semibold"
          >
            <Link
              href="/privacy"
              className="inline-flex min-h-9 items-center gap-1.5 text-[var(--nola-ink-secondary)] underline-offset-4 hover:text-[var(--nola-primary)] hover:underline"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{messages.nav.privacy}</span>
            </Link>
            <Link
              href="/credits"
              className="inline-flex min-h-9 items-center gap-1.5 text-[var(--nola-ink-secondary)] underline-offset-4 hover:text-[var(--nola-primary)] hover:underline"
            >
              <Award className="h-4 w-4" aria-hidden="true" />
              <span>{messages.nav.credits}</span>
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <I18nProvider>
      <AppShellInner>{children}</AppShellInner>
    </I18nProvider>
  );
}
