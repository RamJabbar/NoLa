'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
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
  const { lang, t, isOnline } = useI18n();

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

  const insertGermanChar = (char: string) => {
    setNewWord((prev) => prev + char);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-900">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              <span>{t('dictionary.offlineBadge')}</span>
            </span>
            <span className="rounded-full bg-[var(--nola-surface-subtle)] px-3 py-1 text-xs font-semibold text-[var(--nola-ink-secondary)]">
              {allEntries.length} {t('dictionary.wordLabel')}
            </span>
          </div>
          <h1 className="font-editorial text-2xl font-normal tracking-tight text-[var(--nola-ink)] sm:text-3xl">
            {t('dictionary.title')}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--nola-ink-secondary)] sm:text-base">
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
            className="touch-target inline-flex items-center gap-2 rounded-xl bg-[var(--nola-primary)] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[var(--nola-primary-hover)]"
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
          className="mb-5 flex items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-950"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            {savedToast}
          </span>
          <button
            type="button"
            onClick={() => setSavedToast(null)}
            aria-label={t('common.close')}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Search Bar & Language Filters */}
      <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--nola-ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('dictionary.searchPlaceholder')}
            aria-label={t('dictionary.searchPlaceholder')}
            className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] py-2 pr-4 pl-10 text-sm text-[var(--nola-ink)]"
          />
        </div>

        <div
          role="group"
          aria-label={t('dictionary.filterLanguage')}
          className="flex flex-wrap gap-1.5"
        >
          {(
            [
              { value: 'all', label: t('dictionary.allLanguages') },
              { value: 'id', label: 'ID' },
              { value: 'en', label: 'EN' },
              { value: 'de', label: 'DE' },
            ] as const
          ).map((pill) => (
            <button
              key={pill.value}
              type="button"
              onClick={() => setFilterLang(pill.value)}
              className={`touch-target rounded-xl border px-3.5 py-1.5 text-sm font-semibold transition ${
                filterLang === pill.value
                  ? 'border-[var(--nola-primary)] bg-[var(--nola-primary)] text-white'
                  : 'border-[var(--nola-border)] bg-[var(--nola-bg)] text-[var(--nola-ink-secondary)] hover:bg-[var(--nola-surface-subtle)]'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {/* Results Count + License Attribution Link */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--nola-ink-muted)]">
        <p className="font-medium">
          {filteredEntries.length} / {allEntries.length}
        </p>
        <p>
          {t('dictionary.sourceLabel')}:{' '}
          <Link
            href="/app/credits"
            className="font-semibold text-[var(--nola-primary)] underline underline-offset-2"
          >
            NoLa CC0 · Langle / Wiktionary CC BY-SA 4.0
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
        <div className="rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-10 text-center">
          <BookMarked
            className="mx-auto mb-3 h-10 w-10 text-[var(--nola-ink-muted)]"
            aria-hidden="true"
          />
          <p className="text-base font-semibold text-[var(--nola-ink)]">
            {t('dictionary.noResults')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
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
                className="flex flex-col justify-between rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-5 shadow-sm transition hover:border-[var(--nola-primary)]/50"
              >
                <div>
                  {/* Word Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {entry.article && (
                        <span
                          className={`rounded-lg border px-2 py-0.5 text-xs font-bold ${ARTICLE_STYLES[entry.article]}`}
                        >
                          {entry.article}
                        </span>
                      )}
                      <h2
                        lang={entry.language}
                        className="text-xl font-bold text-[var(--nola-ink)]"
                      >
                        {entry.word}
                      </h2>
                    </div>

                    {ttsAvailable && (
                      <button
                        type="button"
                        onClick={() => handleSpeakWord(entry)}
                        aria-label={`${t('speaking.listenExample')}: ${entry.word}`}
                        className={`touch-target inline-flex shrink-0 items-center justify-center rounded-xl border p-2 transition ${
                          speakingId === entry.id
                            ? 'border-[var(--nola-primary)] bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]'
                            : 'border-[var(--nola-border)] bg-[var(--nola-bg)] text-[var(--nola-ink-secondary)] hover:bg-[var(--nola-surface-subtle)]'
                        }`}
                      >
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {/* Badges */}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase ${LANG_BADGE_STYLES[entry.language]}`}
                    >
                      {entry.language}
                    </span>
                    <span className="rounded-full bg-[var(--nola-surface-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nola-ink-secondary)]">
                      {entry.partOfSpeech}
                    </span>
                    {entry.isCustom && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-900">
                        <BookMarked className="h-3 w-3" aria-hidden="true" />
                        {t('dictionary.customWordBadge')}
                      </span>
                    )}
                  </div>

                  {/* Trilingual Translations */}
                  <dl className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--nola-bg)] p-2.5 text-xs">
                    <div>
                      <dt className="font-bold text-[var(--nola-ink-muted)]">ID</dt>
                      <dd className="mt-0.5 font-medium text-[var(--nola-ink)]">
                        {entry.translations.id || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-bold text-[var(--nola-ink-muted)]">EN</dt>
                      <dd className="mt-0.5 font-medium text-[var(--nola-ink)]">
                        {entry.translations.en || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-bold text-[var(--nola-ink-muted)]">DE</dt>
                      <dd lang="de" className="mt-0.5 font-medium text-[var(--nola-ink)]">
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
        <button type="button" className="nola-btn-secondary mt-6" onClick={() => setVisibleCount((count) => count + 60)}>
          {lang === 'de' ? 'Mehr anzeigen' : lang === 'en' ? 'Show more' : 'Tampilkan lebih banyak'}
        </button>
      )}

      {/* Teacher Modal: Add Custom Vocabulary Word */}
      {addOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-custom-word-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="add-custom-word-title"
                className="text-lg font-bold text-[var(--nola-ink)]"
              >
                {t('dictionary.addCustomWord')}
              </h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                aria-label={t('common.close')}
                className="rounded-lg p-1.5 text-[var(--nola-ink-muted)] hover:bg-[var(--nola-surface-subtle)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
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
                          className="rounded border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-2 py-0.5 text-xs font-bold text-[var(--nola-ink)] hover:bg-blue-100"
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

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="touch-target rounded-xl border border-[var(--nola-border)] px-4 py-2 text-sm font-semibold text-[var(--nola-ink-secondary)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingWord}
                  className="touch-target rounded-xl bg-[var(--nola-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--nola-primary-hover)] disabled:opacity-50"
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
