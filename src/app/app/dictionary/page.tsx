'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  BookMarked,
  CheckCircle2,
  Plus,
  Search,
  Volume2,
  X,
} from 'lucide-react';
import bundledDictionaryRaw from '@/data/dictionary.json';
import { getSpeechLocale } from '@/lib/i18n';
import { useI18n } from '@/components/I18nProvider';
import { useSlidingIndicator } from '@/components/MotionPrimitives';
import type { DictionaryEntry, LanguageCode } from '@/types';

interface DisplayDictionaryEntry extends DictionaryEntry {
  isCustom?: boolean;
  alternatives?: string[];
  relatedWords?: string[];
  machineTranslation?: string;
}

interface RawCustomApiEntry {
  id: string;
  word: string;
  language: LanguageCode;
  article?: 'der' | 'die' | 'das' | null;
  partOfSpeech?: string;
  meaningId?: string;
  meaningEn?: string;
  meaningDe?: string;
  translations?: Record<LanguageCode, string>;
  definition?: Record<LanguageCode, string>;
  example?: string | { sentence: string; translations?: Record<LanguageCode, string> };
  exampleSentence?: string;
  exampleTranslations?: Record<LanguageCode, string>;
}

interface AuthTeacher {
  id: string;
  name: string;
}

const BUNDLED_ENTRIES: DisplayDictionaryEntry[] =
  bundledDictionaryRaw as DictionaryEntry[];

const ARTICLE_STYLES: Record<'der' | 'die' | 'das', string> = {
  der: 'bg-blue-100 text-blue-950 border-blue-300',
  die: 'bg-red-100 text-red-950 border-red-300',
  das: 'bg-orange-100 text-orange-950 border-orange-300',
};

const LANG_BADGE_STYLES: Record<LanguageCode, string> = {
  id: 'bg-blue-100 text-blue-900',
  en: 'bg-sky-100 text-sky-900',
  de: 'bg-orange-100 text-orange-900',
};

function mapCustomEntry(raw: RawCustomApiEntry): DisplayDictionaryEntry {
  const translations: Record<LanguageCode, string> = {
    id: raw.translations?.id ?? raw.meaningId ?? raw.word,
    en: raw.translations?.en ?? raw.meaningEn ?? raw.word,
    de: raw.translations?.de ?? raw.meaningDe ?? raw.word,
  };
  const definition: Record<LanguageCode, string> = {
    id: raw.definition?.id ?? translations.id,
    en: raw.definition?.en ?? translations.en,
    de: raw.definition?.de ?? translations.de,
  };
  const exampleSentence =
    typeof raw.example === 'string'
      ? raw.example
      : raw.example?.sentence ?? raw.exampleSentence ?? '';
  const exampleTranslations: Record<LanguageCode, string> = {
    id:
      (typeof raw.example === 'object' ? raw.example?.translations?.id : undefined) ??
      raw.exampleTranslations?.id ??
      '',
    en:
      (typeof raw.example === 'object' ? raw.example?.translations?.en : undefined) ??
      raw.exampleTranslations?.en ??
      '',
    de:
      (typeof raw.example === 'object' ? raw.example?.translations?.de : undefined) ??
      raw.exampleTranslations?.de ??
      '',
  };

  return {
    id: raw.id,
    word: raw.word,
    language: raw.language,
    article: raw.article ?? undefined,
    partOfSpeech: raw.partOfSpeech || 'noun',
    translations,
    definition,
    example: {
      sentence: exampleSentence,
      translations: exampleTranslations,
    },
    source: 'Custom Class Lexicon',
    isCustom: true,
  };
}

export default function DictionaryPage() {
  const { lang, fontScale, t, isOnline } = useI18n();

  const [query, setQuery] = useState<string>('');
  const [filterLang, setFilterLang] = useState<'all' | LanguageCode>('all');
  const [customEntries, setCustomEntries] = useState<DisplayDictionaryEntry[]>(
    []
  );
  const [additionalEntries, setAdditionalEntries] = useState<DisplayDictionaryEntry[]>([]);
  const [visibleCount, setVisibleCount] = useState(60);
  const [additionalStatus, setAdditionalStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [teacher, setTeacher] = useState<AuthTeacher | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [ttsAvailable, setTtsAvailable] = useState<boolean>(false);

  // Add Custom Word modal state (Teacher only)
  const [addOpen, setAddOpen] = useState<boolean>(false);
  const [newWord, setNewWord] = useState<string>('');
  const [newLang, setNewLang] = useState<LanguageCode>('de');
  const [newArticle, setNewArticle] = useState<'' | 'der' | 'die' | 'das'>('');
  const [meaningId, setMeaningId] = useState<string>('');
  const [meaningEn, setMeaningEn] = useState<string>('');
  const [meaningDe, setMeaningDe] = useState<string>('');
  const [exampleText, setExampleText] = useState<string>('');
  const [savingWord, setSavingWord] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  useEffect(() => {
    setTtsAvailable(
      typeof window !== 'undefined' && 'speechSynthesis' in window
    );
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore TTS cleanup
        }
      }
    };
  }, []);

  // Load teacher auth & optional custom dictionary entries when online
  const fetchCustomWords = useCallback(async () => {
    if (!isOnline) return;
    try {
      const res = await fetch('/api/dictionary');
      if (!res.ok) return;
      const data = (await res.json()) as { customEntries?: RawCustomApiEntry[] };
      if (Array.isArray(data.customEntries)) {
        setCustomEntries(data.customEntries.map(mapCustomEntry));
      }
    } catch {
      // Offline-first: silently use bundled entries
    }
  }, [isOnline]);

  useEffect(() => {
    void fetchCustomWords();
  }, [fetchCustomWords]);

  useEffect(() => {
    if (!isOnline) return;
    let active = true;
    fetch('/api/auth/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { teacher?: AuthTeacher | null } | null) => {
        if (active) setTeacher(data?.teacher ?? null);
      })
      .catch(() => {
        // Ignore offline
      });
    return () => {
      active = false;
    };
  }, [isOnline]);

  useEffect(() => {
    let active = true;
    fetch('/data/langle.json')
      .then((response) => {
        if (!response.ok) throw new Error('Dictionary unavailable');
        return response.json() as Promise<Array<[LanguageCode, string, string, string, string, string[], string[], string?]>>;
      })
      .then((rows) => {
        if (!active) return;
        setAdditionalStatus('ready');
        setAdditionalEntries(rows.map(([language, word, partOfSpeech, meaning, otherTranslation, alternatives, relatedWords, machineTranslation], index) => ({
          id: `langle-${index}`,
          word,
          language,
          partOfSpeech,
          alternatives,
          relatedWords,
          machineTranslation,
          translations: { id: meaning, en: language === 'en' ? word : otherTranslation, de: language === 'de' ? word : otherTranslation },
          definition: { id: '', en: '', de: '' },
          example: { sentence: '', translations: { id: '', en: '', de: '' } },
          source: 'Langle / Wiktionary (CC BY-SA 4.0)',
        })));
      })
      .catch(() => { if (active) setAdditionalStatus('error'); });
    return () => { active = false; };
  }, []);

  useEffect(() => { setVisibleCount(60); }, [query, filterLang]);

  // All entries (custom words first + 186 bundled offline entries)
  const allEntries = useMemo(
    () => [...customEntries, ...BUNDLED_ENTRIES, ...additionalEntries],
    [customEntries, additionalEntries]
  );

  // Instant (<10ms) completely client-side offline search across word, translations, and definitions
  const filteredEntries = useMemo(() => {
    const q = query.normalize('NFC').trim().toLowerCase();
    return allEntries.filter((entry) => {
      if (filterLang !== 'all' && entry.language !== filterLang) {
        return false;
      }
      if (!q) return true;

      const withArticle = entry.article
        ? `${entry.article} ${entry.word}`.toLowerCase()
        : '';
      const haystack = [
        entry.word,
        withArticle,
        entry.translations.id,
        entry.translations.en,
        entry.translations.de,
        entry.definition.id,
        entry.definition.en,
        entry.definition.de,
        ...(entry.alternatives ?? []),
        ...(entry.relatedWords ?? []),
        entry.machineTranslation ?? '',
      ]
        .join(' ')
        .normalize('NFC')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [allEntries, filterLang, query]);

  const handleSpeakWord = (entry: DisplayDictionaryEntry) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    synth.cancel();

    const textToSpeak =
      entry.language === 'de' && entry.article
        ? `${entry.article} ${entry.word}`
        : entry.word;
    const locale = getSpeechLocale(entry.language);
    const utterance = new SpeechSynthesisUtterance(textToSpeak);
    utterance.lang = locale;
    utterance.rate = 0.92;

    const voices = synth.getVoices();
    const match =
      voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ??
      voices.find((v) =>
        v.lang.toLowerCase().startsWith(entry.language.toLowerCase())
      );
    if (match) utterance.voice = match;

    utterance.onstart = () => setSpeakingId(entry.id);
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);

    setSpeakingId(entry.id);
    synth.speak(utterance);
  };

  const handleAddCustomWord = async (e: FormEvent) => {
    e.preventDefault();
    setSavingWord(true);
    setModalError(null);
    try {
      const res = await fetch('/api/dictionary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          word: newWord.normalize('NFC').trim(),
          language: newLang,
          ...(newLang === 'de' && newArticle ? { article: newArticle } : {}),
          meaningId: meaningId.normalize('NFC').trim(),
          meaningEn: meaningEn.normalize('NFC').trim(),
          meaningDe: meaningDe.normalize('NFC').trim(),
          ...(exampleText.trim()
            ? { example: exampleText.normalize('NFC').trim() }
            : {}),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setModalError(err?.error || t('common.error'));
        return;
      }
      setAddOpen(false);
      setNewWord('');
      setNewArticle('');
      setMeaningId('');
      setMeaningEn('');
      setMeaningDe('');
      setExampleText('');
      setSavedToast(t('dictionary.customWordSaved'));
      await fetchCustomWords();
    } catch {
      setModalError(t('common.error'));
    } finally {
      setSavingWord(false);
    }
  };

  useEffect(() => {
    if (!addOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [addOpen]);

  const insertGermanChar = (char: string) => {
    setNewWord((prev) => prev + char);
  };

  const langTabsRef = useRef<HTMLDivElement | null>(null);
  const langPill = useSlidingIndicator(langTabsRef, filterLang, [lang, fontScale]);

  const mobileSearchPlaceholder =
    lang === 'de'
      ? 'Wort suchen (ID, EN, DE)...'
      : lang === 'en'
        ? 'Search word (ID, EN, DE)...'
        : 'Cari kata (ID, EN, DE)...';

  const shortAllLabel =
    lang === 'de' ? 'Alle' : lang === 'en' ? 'All' : 'Semua';

  return (
    <div className="mx-auto max-w-6xl px-3.5 py-4 sm:px-6 md:py-8">
      {/* Mobile-First Compact Header (< 768px) — Puts Search & Results immediately above the fold */}
      <div className="mb-3.5 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="font-sans text-xl font-black leading-tight tracking-tight text-[#0B1A33]">
              {t('dictionary.title')}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span className="inline-flex min-h-9 items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 text-[11px] font-extrabold tabular-nums text-emerald-900">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
              <span>{allEntries.length.toLocaleString()}</span>
            </span>
            {teacher && (
              <button
                type="button"
                onClick={() => {
                  setAddOpen(true);
                  setModalError(null);
                }}
                aria-label={t('dictionary.addCustomWord')}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#0B1A33] bg-[#FF6B1A] text-white shadow-[0_3px_0_#0B1A33] active:scale-[0.95]"
              >
                <Plus className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-[var(--nola-ink-secondary)]">
          {t('dictionary.subtitle')}
        </p>
      </div>

      {/* Desktop Header (>= 768px — preserved identically) */}
      <div className="mb-6 hidden flex-wrap items-end justify-between gap-4 border-b border-[#E7DFD3] pb-6 md:flex">
        <div>
          <div className="mb-2.5 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-900">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              <span>{t('dictionary.offlineBadge')}</span>
            </span>
            <span className="rounded-full border border-[#E7DFD3] bg-[#F7F1E6] px-3 py-1 text-xs font-bold text-[#0B1A33] tabular-nums">
              {allEntries.length} {t('dictionary.wordLabel')}
            </span>
          </div>
          <h1 className="font-sans text-3xl font-extrabold tracking-tight text-[#0B1A33] sm:text-4xl">
            {t('dictionary.title')}
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[var(--nola-ink-secondary)] sm:text-base">
            {t('dictionary.subtitle')}
          </p>
        </div>

        {teacher && (
          <button
            type="button"
            onClick={() => {
              setAddOpen(true);
              setModalError(null);
            }}
            className="nola-btn-primary"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{t('dictionary.addCustomWord')}</span>
          </button>
        )}
      </div>

      {/* Confirmation Toast */}
      {savedToast && (
        <div
          role="status"
          className="nola-dropdown-in mb-4 flex items-center justify-between gap-2 rounded-2xl border-2 border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-950 md:mb-5"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            {savedToast}
          </span>
          <button
            type="button"
            onClick={() => setSavedToast(null)}
            aria-label={t('common.close')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-emerald-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Search Bar & Single-Row Language Filters */}
      <div className="mb-3.5 flex flex-col gap-2.5 md:mb-6 md:flex-row md:items-center md:justify-between md:gap-3 md:rounded-[1.5rem] md:border-2 md:border-[var(--nola-border)] md:bg-[var(--nola-surface)] md:p-5 md:shadow-[0_5px_0_rgba(11,26,51,0.07),0_12px_28px_rgba(11,26,51,0.05)]">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[var(--nola-ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={mobileSearchPlaceholder}
            aria-label={t('dictionary.searchPlaceholder')}
            className="min-h-[48px] w-full rounded-2xl border-2 border-[#E7DFD3] bg-white py-2.5 pr-11 pl-11 text-base text-[var(--nola-ink)] shadow-2xs focus:border-[#165DFC] focus:bg-white focus:outline-none md:min-h-[2.75rem] md:rounded-full md:bg-[#FBF6EE]/80 md:py-2 md:pr-10 md:pl-10 md:text-sm md:shadow-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label={t('common.close')}
              className="absolute top-1/2 right-2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F7F1E6] hover:text-[#0B1A33]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Single-Row Language Segmented Control (strictly grid-cols-4 on mobile: zero wrap / zero black-blob bug) */}
        <div
          ref={langTabsRef}
          role="group"
          aria-label={t('dictionary.filterLanguage')}
          className="relative isolate grid w-full grid-cols-4 items-center gap-1 rounded-2xl border border-[#E7DFD3] bg-[#F7F1E6] p-1 md:inline-flex md:w-auto md:flex-nowrap md:rounded-full"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1 bottom-1 left-0 z-0 rounded-xl bg-[#0B1A33] shadow-xs md:rounded-full"
            style={{
              width: langPill.width,
              transform: `translate3d(${langPill.left}px, 0, 0)`,
              opacity: langPill.ready && langPill.width > 0 ? 1 : 0,
              transition: langPill.transition,
            }}
          />
          {(
            [
              { value: 'all', mobileLabel: shortAllLabel, desktopLabel: t('dictionary.allLanguages') },
              { value: 'id', mobileLabel: 'ID', desktopLabel: 'ID' },
              { value: 'en', mobileLabel: 'EN', desktopLabel: 'EN' },
              { value: 'de', mobileLabel: 'DE', desktopLabel: 'DE' },
            ] as const
          ).map((pill) => {
            const active = filterLang === pill.value;
            return (
              <button
                key={pill.value}
                type="button"
                data-slide-key={pill.value}
                aria-pressed={active}
                onClick={() => setFilterLang(pill.value)}
                className={`relative z-10 flex min-h-[44px] min-w-0 items-center justify-center whitespace-nowrap rounded-xl px-2 py-1.5 text-xs font-bold transition-colors md:min-h-9 md:rounded-full md:px-4 ${
                  active
                    ? langPill.ready
                      ? 'text-white'
                      : 'bg-[#0B1A33] text-white'
                    : 'text-[#4A5568] hover:text-[#0B1A33]'
                }`}
              >
                <span className="truncate md:hidden">{pill.mobileLabel}</span>
                <span className="hidden md:inline">{pill.desktopLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Mobile Quick German Umlaut Chips when DE filter is active */}
        {filterLang === 'de' && (
          <div className="flex items-center gap-1.5 md:hidden">
            <span className="text-[11px] font-bold text-[#64748B]">DE:</span>
            {['ä', 'ö', 'ü', 'ß'].map((ch) => (
              <button
                key={ch}
                type="button"
                onClick={() => setQuery((prev) => prev + ch)}
                className="inline-flex min-h-[38px] min-w-[40px] items-center justify-center rounded-xl border border-[#E7DFD3] bg-white text-sm font-extrabold text-[#0B1A33] shadow-2xs active:scale-[0.95] active:bg-[#EEF4FF]"
              >
                {ch}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Results Count + License Attribution Link */}
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--nola-ink-muted)] md:mb-4">
        <p className="font-bold text-[#0B1A33] tabular-nums">
          {filteredEntries.length.toLocaleString()} / {allEntries.length.toLocaleString()}
        </p>
        <p>
          <span className="hidden sm:inline">{t('dictionary.sourceLabel')}: </span>
          <Link
            href="/app/credits"
            className="font-bold text-[#165DFC] underline underline-offset-2 hover:text-[#FF6B1A]"
          >
            <span className="sm:hidden">NoLa CC0 · Wiktionary</span>
            <span className="hidden sm:inline">NoLa CC0 · Langle / Wiktionary CC BY-SA 4.0</span>
          </Link>
        </p>
      </div>

      {additionalStatus !== 'ready' && (
        <p role="status" className="mb-4 text-sm text-nola-ink-secondary">
          {additionalStatus === 'loading'
            ? (lang === 'de' ? 'Wörterbuch wird geladen…' : lang === 'en' ? 'Loading dictionary…' : 'Memuat kamus tambahan…')
            : (lang === 'de' ? 'Zusätzliche Wörter sind nicht verfügbar.' : lang === 'en' ? 'Additional words are unavailable.' : 'Kamus tambahan belum tersedia. Hubungkan internet untuk mengunduhnya.')}
        </p>
      )}
      {/* Dictionary Cards Grid */}
      {filteredEntries.length === 0 ? (
        <div className="nola-card p-12 text-center">
          <div className="mx-auto mb-3 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F7F1E6] text-[#64748B]">
            <BookMarked className="h-7 w-7" aria-hidden="true" />
          </div>
          <p className="text-base font-bold text-[#0B1A33]">
            {t('dictionary.noResults')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filteredEntries.slice(0, visibleCount).map((entry) => {
            const defText =
              entry.definition[lang] ||
              entry.definition.id ||
              entry.definition.en;
            const exTrans =
              entry.example.translations[lang] ||
              entry.example.translations.id ||
              entry.example.translations.en;

            return (
              <article
                key={entry.id}
                className="nola-card-interactive group flex min-w-0 flex-col justify-between p-4 sm:p-6"
              >
                <div className="min-w-0">
                  {/* Word Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {entry.article && (
                        <span
                          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-extrabold ${ARTICLE_STYLES[entry.article]}`}
                        >
                          {entry.article}
                        </span>
                      )}
                      <h2
                        lang={entry.language}
                        className="break-words text-lg font-extrabold text-[#0B1A33] transition-colors group-hover:text-[#165DFC] sm:text-xl"
                      >
                        {entry.word}
                      </h2>
                    </div>

                    {ttsAvailable && (
                      <button
                        type="button"
                        onClick={() => handleSpeakWord(entry)}
                        aria-label={`${t('speaking.listenExample')}: ${entry.word}`}
                        className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 transition active:scale-[0.94] sm:h-10 sm:w-10 ${
                          speakingId === entry.id
                            ? 'border-[#FF6B1A] bg-[#FFF3EB] text-[#FF6B1A] shadow-[0_3px_0_rgba(255,107,26,0.22)]'
                            : 'border-[#E7DFD3] bg-white text-[#4A5568] hover:border-[#165DFC] hover:bg-[#EEF4FF] hover:text-[#165DFC]'
                        }`}
                      >
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {/* Badges */}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 sm:mt-2.5">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase ${LANG_BADGE_STYLES[entry.language]}`}
                    >
                      {entry.language}
                    </span>
                    <span className="rounded-full bg-[#F7F1E6] px-2.5 py-0.5 text-[11px] font-semibold text-[#4A5568]">
                      {entry.partOfSpeech}
                    </span>
                    {entry.isCustom && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-bold text-blue-900">
                        <BookMarked className="h-3 w-3" aria-hidden="true" />
                        {t('dictionary.customWordBadge')}
                      </span>
                    )}
                  </div>

                  {/* Trilingual Translations */}
                  <dl className="mt-3 grid grid-cols-3 gap-2 rounded-2xl border border-[#E7DFD3]/80 bg-[#FBF6EE]/90 p-2.5 text-xs sm:mt-3.5 sm:p-3">
                    <div className="min-w-0">
                      <dt className="font-extrabold text-[#64748B]">ID</dt>
                      <dd className="mt-0.5 break-words font-bold text-[#0B1A33]">
                        {entry.translations.id || '—'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="font-extrabold text-[#64748B]">EN</dt>
                      <dd className="mt-0.5 break-words font-bold text-[#0B1A33]">
                        {entry.translations.en || '—'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="font-extrabold text-[#64748B]">DE</dt>
                      <dd lang="de" className="mt-0.5 break-words font-bold text-[#0B1A33]">
                        {entry.translations.de || entry.machineTranslation || '—'}
                      </dd>
                    </div>
                  </dl>

                  {Boolean(entry.alternatives?.length) && (
                    <div className="mt-3 text-sm text-[var(--nola-ink-secondary)]">
                      <p className="font-semibold">{lang === 'de' ? 'Weitere mögliche Bedeutungen' : lang === 'en' ? 'Other possible meanings' : 'Kemungkinan arti lain'}</p>
                      <p>{lang === 'de' ? 'Diese Bedeutungen können sich auf andere Wortsinne oder Wortarten beziehen.' : lang === 'en' ? 'These may refer to other senses or parts of speech.' : 'Arti berikut bisa merujuk pada makna atau kelas kata yang berbeda.'}</p>
                      <ul className="mt-1 list-disc pl-5">{entry.alternatives?.map((alternative) => <li key={alternative}>{alternative}</li>)}</ul>
                    </div>
                  )}

                  {Boolean(entry.relatedWords?.length) && (
                    <div className="mt-3 text-sm text-[var(--nola-ink-secondary)]">
                      <p className="font-semibold">{lang === 'de' ? 'Wörter mit ähnlicher indonesischer Bedeutung' : lang === 'en' ? 'Words with a related Indonesian meaning' : 'Kata dengan arti Indonesia yang berkaitan'}</p>
                      <p>{lang === 'de' ? 'Der Kontext kann abweichen.' : lang === 'en' ? 'Usage and context may differ.' : 'Penggunaan dan konteksnya bisa berbeda.'}</p>
                      <p>{entry.relatedWords?.join(', ')}</p>
                    </div>
                  )}

                  {entry.machineTranslation && (
                    <p className="mt-2 text-xs text-[var(--nola-ink-secondary)]">
                      {lang === 'de' ? 'DE: maschinell übersetzt, Kontext kann abweichen.' : lang === 'en' ? 'DE: machine translation; context may differ.' : 'DE: terjemahan mesin, konteks dapat berbeda.'}
                    </p>
                  )}

                  {/* Definition */}
                  {defText && (
                    <p className="mt-3 text-sm leading-relaxed text-[var(--nola-ink-secondary)]">
                      {defText}
                    </p>
                  )}

                  {/* Example Sentence */}
                  {entry.example.sentence && (
                    <div className="mt-3 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)]/60 p-3 text-xs">
                      <p
                        lang={entry.language}
                        className="font-semibold text-[var(--nola-ink)]"
                      >
                        &ldquo;{entry.example.sentence}&rdquo;
                      </p>
                      {exTrans && exTrans !== entry.example.sentence && (
                        <p className="mt-1 text-[var(--nola-ink-muted)]">
                          {exTrans}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="mt-3 border-t border-[var(--nola-border)] pt-2 text-[11px] text-[var(--nola-ink-muted)]">
                  <Link href="/app/credits" className="hover:underline">
                    {entry.source}
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {visibleCount < filteredEntries.length && (
        <div className="mt-8 flex justify-center">
          <button type="button" className="nola-btn-secondary" onClick={() => setVisibleCount((count) => count + 60)}>
            {lang === 'de' ? 'Mehr anzeigen' : lang === 'en' ? 'Show more' : 'Tampilkan lebih banyak'}
          </button>
        </div>
      )}

      {/* Teacher Modal: Add Custom Vocabulary Word (Bottom Sheet on mobile, centered dialog on sm+) */}
      {addOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-custom-word-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setAddOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0B1A33]/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div className="nola-sheet-up max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl border-t-2 border-[var(--nola-border)] bg-[var(--nola-surface)] px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:max-w-lg sm:rounded-3xl sm:border-2 sm:p-6">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#D5CBBF] sm:hidden" aria-hidden="true" />
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="add-custom-word-title"
                className="text-lg font-extrabold text-[var(--nola-ink)]"
              >
                {t('dictionary.addCustomWord')}
              </h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                aria-label={t('common.close')}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] text-[#4A5568] hover:text-[#0B1A33] sm:h-9 sm:w-9"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleAddCustomWord} className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="dict-word-lang"
                    className="mb-1 block text-xs font-semibold text-[var(--nola-ink-secondary)]"
                  >
                    {t('common.language')}
                  </label>
                  <select
                    id="dict-word-lang"
                    value={newLang}
                    onChange={(e) => setNewLang(e.target.value as LanguageCode)}
                    className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                  >
                    <option value="de">{t('common.german')}</option>
                    <option value="en">{t('common.english')}</option>
                    <option value="id">{t('common.indonesian')}</option>
                  </select>
                </div>

                {newLang === 'de' && (
                  <div>
                    <label
                      htmlFor="dict-word-article"
                      className="mb-1 block text-xs font-semibold text-[var(--nola-ink-secondary)]"
                    >
                      {t('dictionary.articleLabel')} ({t('common.optional')})
                    </label>
                    <select
                      id="dict-word-article"
                      value={newArticle}
                      onChange={(e) =>
                        setNewArticle(
                          e.target.value as '' | 'der' | 'die' | 'das'
                        )
                      }
                      className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                    >
                      <option value="">—</option>
                      <option value="der">der</option>
                      <option value="die">die</option>
                      <option value="das">das</option>
                    </select>
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label
                    htmlFor="dict-word-input"
                    className="text-xs font-semibold text-[var(--nola-ink-secondary)]"
                  >
                    {t('dictionary.wordLabel')}
                  </label>
                  {newLang === 'de' && (
                    <div className="flex gap-1">
                      {['ä', 'ö', 'ü', 'ß'].map((ch) => (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => insertGermanChar(ch)}
                          className="rounded-full border border-[#E7DFD3] bg-[#F7F1E6] px-2.5 py-0.5 text-xs font-bold text-[#0B1A33] hover:border-[#165DFC] hover:bg-[#EEF4FF] hover:text-[#165DFC]"
                        >
                          {ch}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <input
                  id="dict-word-input"
                  type="text"
                  required
                  value={newWord}
                  onChange={(e) => setNewWord(e.target.value)}
                  className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="dict-meaning-id"
                    className="mb-1 block text-xs font-semibold text-[var(--nola-ink-secondary)]"
                  >
                    ID
                  </label>
                  <input
                    id="dict-meaning-id"
                    type="text"
                    required
                    value={meaningId}
                    onChange={(e) => setMeaningId(e.target.value)}
                    className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="dict-meaning-en"
                    className="mb-1 block text-xs font-semibold text-[var(--nola-ink-secondary)]"
                  >
                    EN
                  </label>
                  <input
                    id="dict-meaning-en"
                    type="text"
                    required
                    value={meaningEn}
                    onChange={(e) => setMeaningEn(e.target.value)}
                    className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="dict-meaning-de"
                    className="mb-1 block text-xs font-semibold text-[var(--nola-ink-secondary)]"
                  >
                    DE
                  </label>
                  <input
                    id="dict-meaning-de"
                    type="text"
                    required
                    value={meaningDe}
                    onChange={(e) => setMeaningDe(e.target.value)}
                    className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="dict-example-input"
                  className="mb-1 block text-xs font-semibold text-[var(--nola-ink-secondary)]"
                >
                  {t('dictionary.exampleLabel')} ({t('common.optional')})
                </label>
                <input
                  id="dict-example-input"
                  type="text"
                  value={exampleText}
                  onChange={(e) => setExampleText(e.target.value)}
                  className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                />
              </div>

              {modalError && (
                <p role="alert" className="text-sm font-medium text-red-700">
                  {modalError}
                </p>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="nola-btn-secondary !min-h-10 !px-4 !text-sm"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingWord}
                  className="nola-btn-primary !min-h-10 !px-5 !text-sm"
                >
                  {savingWord ? t('common.loading') : t('common.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
