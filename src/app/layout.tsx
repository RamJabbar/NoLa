import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { I18nProvider } from '@/components/I18nProvider';
import './globals.css';

export const metadata: Metadata = {
  applicationName: 'NoLa',
  title: {
    default: 'NoLa — Papan Tulis Pintar untuk Pembelajaran Bahasa',
    template: '%s | NoLa',
  },
  description:
    'Papan tulis pintar interaktif dengan perintah suara, sinkronisasi kelas langsung, kuis otomatis, kamus offline, dan latihan pelafalan bahasa Indonesia, Inggris, dan Jerman.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'NoLa',
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: '#c2410c',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body className="min-h-dvh bg-[var(--nola-bg)] text-[var(--nola-ink)] antialiased selection:bg-[var(--nola-primary-soft)] selection:text-[var(--nola-primary-ink)]">
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
