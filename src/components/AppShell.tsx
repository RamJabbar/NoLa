'use client';

import { useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useI18n } from '@/components/I18nProvider';
import { PageTransition } from '@/components/MotionPrimitives';
import { Navbar } from '@/components/Navbar';
import { NolaLogo } from '@/components/NolaLogo';
import { OfflineAuthSync } from '@/components/offline/OfflineAuthSync';

export function AppShell({ children }: { children: ReactNode }) {
  const { lang, messages } = useI18n();
  const pathname = usePathname();
  const isLearningSession =
    Boolean(pathname?.startsWith('/app/teacher/class/')) ||
    Boolean(pathname?.startsWith('/app/class/')) ||
    Boolean(pathname?.startsWith('/app/offline/board'));
  const isManajemenConsole =
    Boolean(pathname?.startsWith('/app/manajemen')) &&
    pathname !== '/app/manajemen/login';

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  return (
    <div className="flex min-h-dvh flex-col text-[#0B1A33]">
      <Navbar />
      <OfflineAuthSync />
      <main id="main-content" className="min-w-0 flex-1">
        <PageTransition>{children}</PageTransition>
      </main>
      {!isLearningSession && !isManajemenConsole && (
        <footer className="no-print mt-10 bg-[#0B1A33] pb-[calc(5.75rem+env(safe-area-inset-bottom))] text-white md:pb-0">
          <nav className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-5 text-sm text-slate-300 sm:px-6">
            <Link href="/" className="inline-flex items-center">
              <NolaLogo light />
            </Link>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <Link href="/" className="py-1.5 font-semibold text-white hover:underline">
                {messages.common.appName}
              </Link>
              <Link href="/app/privacy" className="py-1.5 hover:text-white hover:underline">
                {messages.nav.privacy}
              </Link>
              <Link href="/app/credits" className="py-1.5 hover:text-white hover:underline">
                {messages.nav.credits}
              </Link>
              <Link href="/app/manajemen/login" className="py-1.5 text-slate-400 hover:text-white hover:underline">
                {lang === 'de' ? 'Verwaltung' : lang === 'en' ? 'Management' : 'Portal Manajemen'}
              </Link>
            </div>
          </nav>
        </footer>
      )}
    </div>
  );
}
