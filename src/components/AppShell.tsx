'use client';

import { useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { useI18n } from '@/components/I18nProvider';
import { Navbar } from '@/components/Navbar';

export function AppShell({ children }: { children: ReactNode }) {
  const { messages } = useI18n();

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  return (
    <div className="flex min-h-dvh flex-col text-[var(--nola-ink)]">
      <Navbar />
      <main id="main-content" className="min-w-0 flex-1">
        {children}
      </main>
      <footer className="no-print border-t border-nola-border">
        <nav className="mx-auto flex max-w-7xl flex-wrap gap-x-6 px-4 py-3 text-sm text-nola-ink-secondary sm:px-6">
          <Link href="/" className="py-2 hover:underline">{messages.common.appName}</Link>
          <Link href="/app/privacy" className="py-2 hover:underline">{messages.nav.privacy}</Link>
          <Link href="/app/credits" className="py-2 hover:underline">{messages.nav.credits}</Link>
        </nav>
      </footer>
    </div>
  );
}
