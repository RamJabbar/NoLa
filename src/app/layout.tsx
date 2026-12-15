import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Instrument_Serif, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import { I18nProvider } from '@/components/I18nProvider';
import { NolaBackdrop } from '@/components/NolaBackdrop';
import './globals.css';

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});

const instrumentSerif = Instrument_Serif({
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
  variable: '--font-instrument-serif',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '600', '700'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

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
  themeColor: '#165DFC',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html
      lang="id"
      suppressHydrationWarning
      className={`${plusJakartaSans.variable} ${instrumentSerif.variable} ${jetbrainsMono.variable}`}
    >
      <body className="isolate min-h-dvh bg-[var(--nola-bg)] text-[var(--nola-ink)] antialiased selection:bg-[var(--nola-primary-soft)] selection:text-[var(--nola-primary-ink)]">
        <NolaBackdrop />
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
