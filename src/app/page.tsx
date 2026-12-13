'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';
import { isSupportedLanguage, SUPPORTED_LANGUAGES } from '@/lib/i18n';

export default function HomePage() {
  const { lang, setLang, messages: m } = useI18n();
  const features = [
    [m.landing.featureWhiteboardTitle, m.landing.featureWhiteboardDesc],
    [m.landing.featureSyncTitle, m.landing.featureSyncDesc],
    [m.landing.featureDictionaryTitle, m.landing.featureDictionaryDesc],
  ];

  return (
    <div className="mx-auto flex min-h-dvh max-w-7xl flex-col px-5 sm:px-10">
      <header className="flex min-h-20 flex-wrap items-center justify-between gap-3 border-b border-nola-border">
        <span className="font-editorial text-3xl">NoLa<span className="text-nola-primary">.</span></span>
        <select
          aria-label={m.nav.languageSwitcher}
          value={lang}
          onChange={(event) => {
            const locale = event.target.value;
            if (isSupportedLanguage(locale)) setLang(locale);
          }}
          className="touch-target max-w-full rounded-md border border-nola-border-strong bg-nola-bg px-2 text-nola-ink"
        >
          {SUPPORTED_LANGUAGES.map(({ code, nativeLabel }) => (
            <option key={code} value={code}>{nativeLabel}</option>
          ))}
        </select>
      </header>

      <main className="flex-1">
        <section className="grid items-center gap-8 py-9 sm:py-14 lg:grid-cols-[1fr_1.12fr] lg:gap-12 lg:py-20">
          <div>
            <h1 className="font-editorial max-w-[16ch] [overflow-wrap:anywhere] text-[clamp(2.65rem,6.5vw,5.4rem)] leading-[0.99]">
              {m.landing.heroTitle}
            </h1>
            <p className="mt-5 max-w-[36ch] text-lg leading-relaxed text-nola-ink-secondary">
              {m.landing.heroSubtitle}
            </p>
            <Link href="/app" className="nola-btn-primary mt-6">
              {m.landing.openApp}
              <ArrowRight aria-hidden="true" size={18} />
            </Link>
          </div>

          <figure className="min-w-0 rounded-lg bg-nola-ink p-5 text-nola-surface sm:p-9">
            <figcaption className="border-b border-white/25 pb-4 text-sm text-[#ded7cb]">
              {m.landing.boardExample}
            </figcaption>
            <div className="py-7 sm:py-10">
              <p lang="de" className="font-editorial text-[clamp(2rem,4.8vw,4rem)] leading-[1.1]">
                Heute lerne ich <span className="text-[#f2bd9e]">Deutsch.</span>
              </p>
              <p lang={lang} className="mt-3 text-base text-[#ded7cb]">{m.landing.boardTranslation}</p>
            </div>
            <dl className="grid grid-cols-2 border-t border-white/25 pt-5">
              <div>
                <dt className="text-sm text-[#ded7cb]">{m.landing.boardArticle}</dt>
                <dd lang="de" className="font-editorial text-2xl">die</dd>
              </div>
              <div>
                <dt className="text-sm text-[#ded7cb]">{m.landing.boardWord}</dt>
                <dd lang="de" className="font-editorial text-2xl">Sprache</dd>
              </div>
            </dl>
          </figure>
        </section>

        <section aria-label={m.landing.featuresTitle} className="grid border-t border-nola-border-strong pb-10 sm:grid-cols-3 sm:gap-8">
          {features.map(([title, description]) => (
            <div key={title} className="border-b border-nola-border py-5 sm:border-b-0">
              <h2 className="font-editorial text-xl">{title}</h2>
              <p className="mt-1 max-w-[38ch] text-sm leading-relaxed text-nola-ink-secondary">{description}</p>
            </div>
          ))}
        </section>
      </main>

      <footer className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-nola-border py-5 text-sm text-nola-ink-secondary">
        <Link href="/app/privacy" className="underline underline-offset-4">{m.nav.privacy}</Link>
        <Link href="/app/credits" className="underline underline-offset-4">{m.nav.credits}</Link>
      </footer>
    </div>
  );
}
