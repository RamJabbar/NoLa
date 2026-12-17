'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  ListMusic,
  Loader2,
  LogIn,
  Mic,
  SlidersHorizontal,
  WifiOff,
  X,
} from 'lucide-react';
import builtinSentencesRaw from '@/data/speaking-sentences.json';
import { useI18n } from '@/components/I18nProvider';
import { useSlidingIndicator } from '@/components/MotionPrimitives';
import { SpeakingPracticeWidget } from '@/components/speaking/SpeakingPracticeWidget';
import type {
  Difficulty,
  LanguageCode,
  SpeakingEvaluation,
  SpeakingSentence,
} from '@/types';

interface PracticeSentenceItem extends SpeakingSentence {
  source: 'teacher_material' | 'builtin';
  materialTitle?: string;
}

type DifficultyFilter = 'all' | Difficulty;
type SourceFilter = 'all' | 'teacher_material' | 'builtin';

const BUILTIN_SENTENCES: PracticeSentenceItem[] = (
  builtinSentencesRaw as SpeakingSentence[]
).map((item) => ({
  ...item,
  source: 'builtin',
}));

const LANG_TABS: Array<{ code: LanguageCode; labelKey: string; badge: string }> = [
  { code: 'id', labelKey: 'common.indonesian', badge: 'ID' },
  { code: 'en', labelKey: 'common.english', badge: 'EN' },
  { code: 'de', labelKey: 'common.german', badge: 'DE' },
];

const DIFFICULTY_STYLES: Record<Difficulty, string> = {
  easy: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  medium: 'bg-orange-100 text-orange-900 border-orange-300',
  hard: 'bg-red-100 text-red-900 border-red-300',
};

export default function SpeakingPracticePage() {
  const { lang: uiLang, fontScale, t, isOnline } = useI18n();

  const [practiceLang, setPracticeLang] = useState<LanguageCode>('de');
  const [boardDirectSentence, setBoardDirectSentence] = useState<PracticeSentenceItem | null>(null);
  const [difficultyFilter, setDifficultyFilter] =
    useState<DifficultyFilter>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [sentences, setSentences] = useState<PracticeSentenceItem[]>(() =>
    BUILTIN_SENTENCES.filter((s) => s.language === 'de')
  );
  const [loading, setLoading] = useState<boolean>(false);
  const [usingOfflineFallback, setUsingOfflineFallback] =
    useState<boolean>(false);
  const [selectedId, setSelectedId] = useState<string>('');
  const [studentClassId, setStudentClassId] = useState<string | undefined>(
    undefined
  );
  const [authChecked, setAuthChecked] = useState<boolean>(false);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [practicedMap, setPracticedMap] = useState<Record<string, number>>({});
  const [filterSheetOpen, setFilterSheetOpen] = useState<boolean>(false);
  const [listSheetOpen, setListSheetOpen] = useState<boolean>(false);

  useEffect(() => {
    if (!filterSheetOpen && !listSheetOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFilterSheetOpen(false);
        setListSheetOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [filterSheetOpen, listSheetOpen]);

  // Read optional direct sentence sent from a 5.1a whiteboard element (?sentence=...&lang=...&title=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const rawSentence = sp.get('sentence')?.trim();
    const rawLang = sp.get('lang')?.trim();
    const rawTitle = sp.get('title')?.trim() || 'Dari Papan Guru';
    const rawHint = sp.get('hint')?.trim() || '';
    if (!rawSentence) return;

    const targetLang: LanguageCode =
      rawLang === 'id' || rawLang === 'en' || rawLang === 'de' ? rawLang : 'de';
    const directItem: PracticeSentenceItem = {
      id: 'board-direct-sentence',
      language: targetLang,
      text: rawSentence,
      difficulty: rawSentence.split(/\s+/).length <= 5 ? 'easy' : 'medium',
      topic: rawTitle,
      translationId: rawHint || rawTitle,
      translationEn: rawHint || rawTitle,
      translationDe: rawHint || rawTitle,
      source: 'teacher_material',
      materialTitle: rawTitle,
    };
    setPracticeLang(targetLang);
    setBoardDirectSentence(directItem);
    setSelectedId(directItem.id);
  }, []);

  // Require signed-in session (student, teacher, or admin) — block guests from /app/speaking
  useEffect(() => {
    let active = true;
    const syncAuth = () => {
      fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              student?: { classId?: string } | null;
              teacher?: { id?: string } | null;
              admin?: { id?: string } | null;
            } | null
          ) => {
            if (!active) return;
            const authed = Boolean(data?.student || data?.teacher || data?.admin);
            setIsAuthenticated(authed);
            setStudentClassId(data?.student?.classId || undefined);
            setAuthChecked(true);
          }
        )
        .catch(() => {
          if (!active) return;
          setIsAuthenticated(false);
          setAuthChecked(true);
        });
    };

    syncAuth();
    window.addEventListener('nola-auth-changed', syncAuth);
    return () => {
      active = false;
      window.removeEventListener('nola-auth-changed', syncAuth);
    };
  }, [isOnline]);

  // Load sentences from API when online, gracefully falling back to bundled speaking-sentences.json offline
  useEffect(() => {
    let active = true;
    const localForLang = BUILTIN_SENTENCES.filter(
      (s) => s.language === practiceLang
    );

    if (!isOnline) {
      setSentences(localForLang);
      setUsingOfflineFallback(true);
      setLoading(false);
      return;
    }

    setLoading(true);
    setUsingOfflineFallback(false);

    const params = new URLSearchParams({ language: practiceLang });
    if (studentClassId) {
      params.set('classId', studentClassId);
    }

    fetch(`/api/speaking/sentences?${params.toString()}`)
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load sentences');
        return res.json();
      })
      .then((data: { sentences?: PracticeSentenceItem[] }) => {
        if (!active) return;
        const fetched = Array.isArray(data.sentences) ? data.sentences : [];
        if (fetched.length > 0) {
          setSentences(fetched);
        } else {
          setSentences(localForLang);
        }
      })
      .catch(() => {
        if (!active) return;
        setSentences(localForLang);
        setUsingOfflineFallback(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [practiceLang, studentClassId, isOnline]);

  const teacherMaterialCount = useMemo(
    () => sentences.filter((s) => s.source === 'teacher_material').length,
    [sentences]
  );

  const filteredSentences = useMemo(() => {
    const combined =
      boardDirectSentence && boardDirectSentence.language === practiceLang
        ? [boardDirectSentence, ...sentences.filter((s) => s.text.toLowerCase() !== boardDirectSentence.text.toLowerCase())]
        : sentences;
    return combined.filter((item) => {
      if (difficultyFilter !== 'all' && item.difficulty !== difficultyFilter) {
        return false;
      }
      if (sourceFilter !== 'all' && item.source !== sourceFilter) {
        return false;
      }
      return true;
    });
  }, [boardDirectSentence, practiceLang, sentences, difficultyFilter, sourceFilter]);

  const currentIndex = useMemo(() => {
    if (filteredSentences.length === 0) return -1;
    const found = filteredSentences.findIndex((s) => s.id === selectedId);
    return found >= 0 ? found : 0;
  }, [filteredSentences, selectedId]);

  const currentSentence =
    currentIndex >= 0 ? filteredSentences[currentIndex] : null;

  // Keep selectedId synchronized when filters change
  useEffect(() => {
    if (currentSentence && currentSentence.id !== selectedId) {
      setSelectedId(currentSentence.id);
    }
  }, [currentSentence, selectedId]);

  const handlePrev = () => {
    if (filteredSentences.length === 0) return;
    const prevIdx =
      (currentIndex - 1 + filteredSentences.length) % filteredSentences.length;
    setSelectedId(filteredSentences[prevIdx].id);
  };

  const handleNext = () => {
    if (filteredSentences.length === 0) return;
    const nextIdx = (currentIndex + 1) % filteredSentences.length;
    setSelectedId(filteredSentences[nextIdx].id);
  };

  const handleEvaluated = useCallback(
    (evaluation: SpeakingEvaluation) => {
      if (!currentSentence || evaluation.feedbackKey === 'no_speech') return;
      const pct = Math.round(evaluation.accuracy * 100);
      setPracticedMap((prev) => ({
        ...prev,
        [currentSentence.id]: Math.max(prev[currentSentence.id] ?? 0, pct),
      }));
    },
    [currentSentence]
  );

  const getTranslationHint = (item: PracticeSentenceItem): string | undefined => {
    if (uiLang === item.language) {
      // Show another language translation as helpful context
      return item.language === 'id' ? item.translationEn : item.translationId;
    }
    if (uiLang === 'en') return item.translationEn;
    if (uiLang === 'de') return item.translationDe;
    return item.translationId;
  };

  const getDifficultyLabel = (diff: Difficulty): string => {
    if (diff === 'easy') return t('challenges.difficultyEasy');
    if (diff === 'medium') return t('challenges.difficultyMedium');
    return t('challenges.difficultyHard');
  };

  const practicedCount = Object.keys(practicedMap).length;
  const activeFilterCount =
    (difficultyFilter !== 'all' ? 1 : 0) + (sourceFilter !== 'all' ? 1 : 0);
  const langTabsRef = useRef<HTMLDivElement | null>(null);
  const langTabPill = useSlidingIndicator(langTabsRef, practiceLang, [uiLang, fontScale]);

  const sourceOptions = [
    { value: 'all' as const, label: t('common.all') },
    {
      value: 'teacher_material' as const,
      label:
        uiLang === 'en'
          ? `Teacher Materials (${teacherMaterialCount})`
          : uiLang === 'de'
            ? `Lehrmaterial (${teacherMaterialCount})`
            : `Materi Guru (${teacherMaterialCount})`,
    },
    {
      value: 'builtin' as const,
      label:
        uiLang === 'en'
          ? 'Built-in List'
          : uiLang === 'de'
            ? 'Standardliste'
            : 'Daftar Bawaan',
    },
  ];

  const difficultyOptions = [
    { value: 'all' as const, label: t('common.all') },
    { value: 'easy' as const, label: t('challenges.difficultyEasy') },
    { value: 'medium' as const, label: t('challenges.difficultyMedium') },
    { value: 'hard' as const, label: t('challenges.difficultyHard') },
  ];

  if (!authChecked) {
    return (
      <div className="mx-auto flex max-w-md items-center justify-center gap-2 px-4 py-20 text-sm font-semibold text-[#4A5568]">
        <Loader2 className="h-5 w-5 animate-spin text-[#FF6B1A]" aria-hidden="true" />
        <span>{t('common.loading')}</span>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-md px-4 py-14 pb-24 sm:px-6 lg:pb-14">
        <div className="nola-card p-6 text-center sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border-2 border-[#0B1A33] bg-[#FF6B1A] text-white shadow-[0_4px_0_#0B1A33]">
            <Mic className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="font-editorial mt-5 text-2xl font-normal text-[#0B1A33]">
            {uiLang === 'de'
              ? 'Anmeldung für Sprechübung erforderlich'
              : uiLang === 'en'
                ? 'Sign In to Access Speaking Practice'
                : 'Masuk untuk Menggunakan Latihan Bicara'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#4A5568]">
            {uiLang === 'de'
              ? 'Gäste können Startseite, Wörterbuch und Wand nutzen. Melde dich als Schüler oder Lehrkraft an, um Sprechübungen zu starten.'
              : uiLang === 'en'
                ? 'Guests can browse Home, Dictionary, and Mading. Sign in as a student or teacher to access Speaking Practice.'
                : 'Tamu hanya dapat mengakses Beranda, Kamus, dan Mading. Masuk sebagai siswa atau guru untuk membuka Latihan Bicara.'}
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <Link href="/app/login?role=student" className="nola-btn-primary min-h-[44px] w-full">
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>
                {uiLang === 'de'
                  ? 'Als Schüler anmelden'
                  : uiLang === 'en'
                    ? 'Sign In as Student'
                    : 'Masuk sebagai Siswa'}
              </span>
            </Link>
            <Link href="/app/login?role=teacher" className="nola-btn-secondary min-h-[44px] w-full">
              <GraduationCap className="h-4 w-4 text-[#FF6B1A]" aria-hidden="true" />
              <span>
                {uiLang === 'de'
                  ? 'Als Lehrkraft anmelden'
                  : uiLang === 'en'
                    ? 'Sign In as Teacher'
                    : 'Masuk sebagai Guru'}
              </span>
            </Link>
            <Link
              href="/app"
              className="mt-1 inline-flex min-h-10 items-center justify-center text-xs font-bold text-[#64748B] hover:text-[#0B1A33] hover:underline"
            >
              {uiLang === 'de'
                ? 'Zurück zur Startseite'
                : uiLang === 'en'
                  ? 'Back to Home'
                  : 'Kembali ke Beranda'}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-3.5 py-4 sm:px-6 md:py-8">
      {/* Mobile-First Compact Header (< 768px) — Keeps practice card visible above the fold */}
      <div className="mb-3.5 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="font-editorial text-xl font-black leading-tight tracking-tight text-[var(--nola-ink)]">
                {t('speaking.title')}
              </h1>
              {(usingOfflineFallback || !isOnline) && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-orange-300 bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-900">
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  <span>{t('common.offline')}</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span
              aria-label={`${t('speaking.practiceAgain')}: ${practicedCount} / ${sentences.length}`}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-white px-3 text-xs font-extrabold tabular-nums text-[#0B1A33] shadow-2xs"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              <span>
                {practicedCount}/{sentences.length}
              </span>
            </span>

            <button
              type="button"
              onClick={() => setFilterSheetOpen(true)}
              aria-label={
                uiLang === 'en'
                  ? 'Open filters'
                  : uiLang === 'de'
                    ? 'Filter öffnen'
                    : 'Buka filter latihan'
              }
              className={`relative inline-flex h-11 w-11 items-center justify-center rounded-full border transition-transform duration-150 active:scale-[0.96] ${
                activeFilterCount > 0
                  ? 'border-[#165DFC] bg-[#EEF4FF] text-[#165DFC]'
                  : 'border-[#E7DFD3] bg-white text-[#0B1A33]'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              {activeFilterCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF6B1A] px-1 text-[10px] font-extrabold text-white">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-[var(--nola-ink-secondary)]">
          {t('speaking.subtitle')}
        </p>
      </div>

      {/* Desktop Page Header (>= 768px — preserved identically) */}
      <div className="mb-6 hidden flex-wrap items-start justify-between gap-4 md:flex">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FF6B1A]/25 bg-[var(--nola-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--nola-primary-ink)]">
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              <span>ID · EN · DE</span>
            </span>
            {(usingOfflineFallback || !isOnline) && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-300 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-900">
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('common.offline')}</span>
              </span>
            )}
          </div>
          <h1 className="font-editorial text-2xl font-normal tracking-tight text-[var(--nola-ink)] sm:text-3xl">
            {t('speaking.title')}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--nola-ink-secondary)] sm:text-base">
            {t('speaking.subtitle')}
          </p>
        </div>

        {/* Session Practice Counter */}
        <div className="nola-card flex items-center gap-2.5 px-4 py-3">
          <CheckCircle2 className="h-5 w-5 text-emerald-700" aria-hidden="true" />
          <div>
            <p className="text-xs font-medium text-[var(--nola-ink-muted)]">
              {t('speaking.practiceAgain')}
            </p>
            <p className="text-base font-bold text-[var(--nola-ink)]">
              {practicedCount} / {sentences.length}
            </p>
          </div>
        </div>
      </div>

      {/* Language Tabs + Difficulty & Source Filters (Clean flat mobile tray; original card on md+) */}
      <div className="mb-4 space-y-2.5 md:mb-6 md:space-y-3.5 md:rounded-[1.5rem] md:border-2 md:border-[var(--nola-border)] md:bg-[var(--nola-surface)] md:p-5 md:shadow-[0_5px_0_rgba(11,26,51,0.07),0_12px_28px_rgba(11,26,51,0.05)]">
        {/* Language Tabs with Single-Row Sliding Navy Pill (stacked on mobile so zero right-edge clipping) */}
        <div
          ref={langTabsRef}
          role="tablist"
          aria-label={t('speaking.filterByLanguage')}
          className="relative isolate grid w-full grid-cols-3 items-center gap-1 rounded-2xl border border-[#E7DFD3] bg-[#F7F1E6] p-1 md:inline-flex md:w-auto md:rounded-full"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1 bottom-1 left-0 z-0 rounded-xl bg-[#0B1A33] shadow-xs md:rounded-full"
            style={{
              width: langTabPill.width,
              transform: `translate3d(${langTabPill.left}px, 0, 0)`,
              opacity: langTabPill.ready && langTabPill.width > 0 ? 1 : 0,
              transition: langTabPill.transition,
            }}
          />
          {LANG_TABS.map((tab) => {
            const active = practiceLang === tab.code;
            const shortMobileLabel =
              tab.code === 'id' ? 'Indonesia' : tab.code === 'en' ? 'English' : 'Deutsch';
            return (
              <button
                key={tab.code}
                type="button"
                role="tab"
                data-slide-key={tab.code}
                aria-selected={active}
                onClick={() => {
                  setPracticeLang(tab.code);
                  setSourceFilter('all');
                }}
                className={`relative z-10 flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 py-1.5 text-center font-bold transition-colors md:min-h-10 md:flex-row md:gap-2 md:rounded-full md:px-4 md:py-2 md:text-sm ${
                  active
                    ? langTabPill.ready
                      ? 'text-white'
                      : 'bg-[#0B1A33] text-white'
                    : 'text-[#4A5568] hover:text-[#0B1A33]'
                }`}
              >
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none md:px-2 md:text-[11px] ${
                    active
                      ? 'bg-[#FF6B1A] text-white'
                      : 'bg-white text-[#0B1A33] shadow-2xs'
                  }`}
                >
                  {tab.badge}
                </span>
                <span className="max-w-full truncate text-[11px] leading-tight md:hidden">
                  {shortMobileLabel}
                </span>
                <span className="hidden md:inline">{t(tab.labelKey)}</span>
              </button>
            );
          })}
        </div>

        {/* Mobile-Only Single-Row 4-Column Difficulty Quick Bar (zero orphan wrapping) */}
        <div className="space-y-2 md:hidden">
          <div
            role="group"
            aria-label={t('speaking.filterByDifficulty')}
            className="grid w-full grid-cols-4 gap-1 rounded-2xl border border-[#E7DFD3] bg-white/90 p-1 shadow-2xs"
          >
            {difficultyOptions.map((opt) => {
              const selected = difficultyFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setDifficultyFilter(opt.value)}
                  className={`min-h-[42px] min-w-0 rounded-xl px-1 text-[11px] font-bold leading-tight transition-colors active:scale-[0.97] ${
                    selected
                      ? 'bg-[#0B1A33] text-white shadow-xs'
                      : 'text-[#4A5568] hover:bg-[#F7F1E6] hover:text-[#0B1A33]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {sourceFilter !== 'all' && (
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#165DFC]/25 bg-[#EEF4FF] px-3 py-1 text-xs font-bold text-[#165DFC]">
                <span>
                  {sourceOptions.find((o) => o.value === sourceFilter)?.label}
                </span>
                <button
                  type="button"
                  onClick={() => setSourceFilter('all')}
                  aria-label={t('common.close')}
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full hover:bg-[#165DFC]/15"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            </div>
          )}
        </div>

        {/* Desktop Secondary Filter Bar: Difficulty + Source (>= 768px — preserved identically) */}
        <div className="hidden flex-wrap items-center justify-between gap-3 border-t border-[var(--nola-border)] pt-3.5 md:flex">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-bold uppercase tracking-wider text-[var(--nola-ink-muted)]">
              {t('speaking.filterByDifficulty')}:
            </span>
            <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-[#E7DFD3] bg-[#F7F1E6] p-1 sm:rounded-full">
              {difficultyOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDifficultyFilter(opt.value)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${
                    difficultyFilter === opt.value
                      ? 'bg-[#0B1A33] text-white shadow-xs'
                      : 'text-[#4A5568] hover:bg-white/80 hover:text-[#0B1A33]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-[#E7DFD3] bg-[#F7F1E6] p-1 sm:rounded-full">
            {sourceOptions.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setSourceFilter(opt.value)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-all ${
                  sourceFilter === opt.value
                    ? 'bg-[#165DFC] text-white shadow-xs'
                    : 'text-[#4A5568] hover:bg-white/80 hover:text-[#0B1A33]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content Split: Practice Area + Sentence Picker */}
      <div className="grid grid-cols-1 gap-5 md:gap-6 lg:grid-cols-12">
        {/* Active Speaking Practice Widget */}
        <div className="space-y-3 md:space-y-4 lg:col-span-7">
          {loading ? (
            <div className="nola-card p-8 text-center text-sm text-[var(--nola-ink-muted)]">
              {t('common.loading')}
            </div>
          ) : currentSentence ? (
            <>
              {/* Metadata & Sentence Switcher Bar */}
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${DIFFICULTY_STYLES[currentSentence.difficulty]}`}
                  >
                    {getDifficultyLabel(currentSentence.difficulty)}
                  </span>
                  <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-[var(--nola-surface-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--nola-ink-secondary)]">
                    <BookOpen className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="truncate">{currentSentence.topic}</span>
                  </span>
                  {currentSentence.source === 'teacher_material' && (
                    <span className="hidden items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-900 sm:inline-flex">
                      <Mic className="h-3 w-3" aria-hidden="true" />
                      {currentSentence.materialTitle || 'Materi Guru'}
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={handlePrev}
                    disabled={filteredSentences.length <= 1}
                    aria-label={t('common.back')}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#0B1A33]/15 bg-white text-[#0B1A33] shadow-[0_3px_0_rgba(11,26,51,0.12)] hover:border-[#165DFC] hover:bg-[#EEF4FF] hover:text-[#165DFC] active:scale-[0.95] disabled:opacity-40 md:h-10 md:w-10"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </button>

                  {/* On mobile, tapping the counter opens the native Sentence Picker Bottom Sheet */}
                  <button
                    type="button"
                    onClick={() => setListSheetOpen(true)}
                    aria-label={t('speaking.selectSentence')}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-white px-3 text-xs font-extrabold tabular-nums text-[#0B1A33] shadow-2xs active:scale-[0.96] md:hidden"
                  >
                    <ListMusic className="h-3.5 w-3.5 text-[#FF6B1A]" aria-hidden="true" />
                    <span>
                      {currentIndex + 1}/{filteredSentences.length}
                    </span>
                  </button>
                  <span className="hidden min-w-[4rem] text-center text-xs font-bold tabular-nums text-[var(--nola-ink-secondary)] md:inline">
                    {currentIndex + 1} / {filteredSentences.length}
                  </span>

                  <button
                    type="button"
                    onClick={handleNext}
                    disabled={filteredSentences.length <= 1}
                    aria-label={t('speaking.nextSentence')}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#0B1A33]/15 bg-white text-[#0B1A33] shadow-[0_3px_0_rgba(11,26,51,0.12)] hover:border-[#165DFC] hover:bg-[#EEF4FF] hover:text-[#165DFC] active:scale-[0.95] disabled:opacity-40 md:h-10 md:w-10"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <SpeakingPracticeWidget
                sentence={currentSentence.text}
                language={currentSentence.language}
                translationHint={getTranslationHint(currentSentence)}
                autoSaveAttempt={true}
                classId={studentClassId}
                onEvaluated={handleEvaluated}
              />

              {/* Next Sentence Quick CTA */}
              {filteredSentences.length > 1 && (
                <div className="flex items-center gap-2.5 md:justify-end">
                  <button
                    type="button"
                    onClick={() => setListSheetOpen(true)}
                    className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-full border-2 border-[#E7DFD3] bg-white px-4 text-sm font-bold text-[#0B1A33] transition active:scale-[0.97] md:hidden"
                  >
                    <ListMusic className="h-4 w-4 text-[#FF6B1A]" aria-hidden="true" />
                    <span>
                      {uiLang === 'en'
                        ? `All (${filteredSentences.length})`
                        : uiLang === 'de'
                          ? `Liste (${filteredSentences.length})`
                          : `Daftar (${filteredSentences.length})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    className="nola-btn-secondary flex-1 md:flex-none"
                  >
                    <span>{t('speaking.nextSentence')}</span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="nola-card p-8 text-center">
              <p className="text-sm font-medium text-[var(--nola-ink-muted)]">
                {t('common.noData')}
              </p>
              <button
                type="button"
                onClick={() => {
                  setDifficultyFilter('all');
                  setSourceFilter('all');
                }}
                className="nola-btn-primary mt-4"
              >
                {t('common.all')}
              </button>
            </div>
          )}
        </div>

        {/* Sentence Selector List (Always visible on desktop; accessible via bottom sheet + compact list on mobile) */}
        <aside className="hidden md:block lg:col-span-5">
          <div className="nola-card p-4 sm:p-5">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-[var(--nola-ink-secondary)]">
              {t('speaking.selectSentence')} ({filteredSentences.length})
            </h2>

            <div className="max-h-[34rem] space-y-2.5 overflow-y-auto pr-1">
              {filteredSentences.map((item, idx) => {
                const isSelected = currentSentence?.id === item.id;
                const bestPct = practicedMap[item.id];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full rounded-2xl border-2 p-3.5 text-left transition ${
                      isSelected
                        ? 'border-[#FF6B1A] bg-[#FFF3EB]/80 shadow-[0_4px_0_rgba(255,107,26,0.2)]'
                        : 'border-[#E7DFD3] bg-[#FBF6EE]/80 hover:border-[#165DFC]/45 hover:bg-white'
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--nola-ink-muted)]">
                        #{idx + 1} · {item.topic}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {bestPct !== undefined && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            {bestPct}%
                          </span>
                        )}
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${DIFFICULTY_STYLES[item.difficulty]}`}
                        >
                          {getDifficultyLabel(item.difficulty)}
                        </span>
                      </div>
                    </div>
                    <p
                      lang={item.language}
                      className="text-sm font-medium leading-snug text-[var(--nola-ink)]"
                    >
                      {item.text}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </div>

      {/* Mobile Native Bottom Sheet: Filter Difficulty & Source */}
      {filterSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('speaking.filterByDifficulty')}
          onClick={(e) => {
            if (e.target === e.currentTarget) setFilterSheetOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-end bg-[#0B1A33]/45 backdrop-blur-xs md:hidden"
        >
          <div className="nola-sheet-up max-h-[82dvh] w-full overflow-y-auto rounded-t-3xl border-t border-[#E7DFD3] bg-white px-4 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#D5CBBF]" aria-hidden="true" />
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[#0B1A33]">
                {uiLang === 'en'
                  ? 'Practice Filters'
                  : uiLang === 'de'
                    ? 'Übungsfilter'
                    : 'Filter Latihan'}
              </h2>
              <button
                type="button"
                onClick={() => setFilterSheetOpen(false)}
                aria-label={t('common.close')}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#F7F1E6] text-[#0B1A33] active:scale-[0.95]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-5">
              <div>
                <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[#64748B]">
                  {t('speaking.filterByDifficulty')}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {difficultyOptions.map((opt) => {
                    const selected = difficultyFilter === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setDifficultyFilter(opt.value)}
                        className={`min-h-[46px] rounded-2xl border-2 px-3 text-sm font-bold transition active:scale-[0.97] ${
                          selected
                            ? 'border-[#0B1A33] bg-[#0B1A33] text-white'
                            : 'border-[#E7DFD3] bg-[#FBF6EE] text-[#0B1A33]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-extrabold uppercase tracking-wider text-[#64748B]">
                  {uiLang === 'en'
                    ? 'Sentence Source'
                    : uiLang === 'de'
                      ? 'Satzquelle'
                      : 'Sumber Kalimat'}
                </p>
                <div className="space-y-2">
                  {sourceOptions.map((opt) => {
                    const selected = sourceFilter === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSourceFilter(opt.value)}
                        className={`flex min-h-[48px] w-full items-center justify-between rounded-2xl border-2 px-4 text-left text-sm font-bold transition active:scale-[0.98] ${
                          selected
                            ? 'border-[#165DFC] bg-[#EEF4FF] text-[#165DFC]'
                            : 'border-[#E7DFD3] bg-[#FBF6EE] text-[#0B1A33]'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {selected && <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex gap-2.5 pt-1">
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDifficultyFilter('all');
                      setSourceFilter('all');
                    }}
                    className="nola-btn-secondary flex-1"
                  >
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFilterSheetOpen(false)}
                  className="nola-btn-primary flex-1"
                >
                  {uiLang === 'en'
                    ? `Show (${filteredSentences.length})`
                    : uiLang === 'de'
                      ? `Anzeigen (${filteredSentences.length})`
                      : `Terapkan (${filteredSentences.length})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Native Bottom Sheet: Sentence Picker */}
      {listSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('speaking.selectSentence')}
          onClick={(e) => {
            if (e.target === e.currentTarget) setListSheetOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-end bg-[#0B1A33]/45 backdrop-blur-xs md:hidden"
        >
          <div className="nola-sheet-up flex max-h-[82dvh] w-full flex-col rounded-t-3xl border-t border-[#E7DFD3] bg-white px-4 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-[#D5CBBF]" aria-hidden="true" />
            <div className="mb-3 flex shrink-0 items-center justify-between">
              <h2 className="text-base font-extrabold text-[#0B1A33]">
                {t('speaking.selectSentence')} ({filteredSentences.length})
              </h2>
              <button
                type="button"
                onClick={() => setListSheetOpen(false)}
                aria-label={t('common.close')}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#F7F1E6] text-[#0B1A33] active:scale-[0.95]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2.5 overflow-y-auto pr-0.5 pb-2">
              {filteredSentences.map((item, idx) => {
                const isSelected = currentSentence?.id === item.id;
                const bestPct = practicedMap[item.id];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setListSheetOpen(false);
                    }}
                    className={`w-full rounded-2xl border-2 p-3.5 text-left transition active:scale-[0.98] ${
                      isSelected
                        ? 'border-[#FF6B1A] bg-[#FFF3EB]/90'
                        : 'border-[#E7DFD3] bg-[#FBF6EE]/80'
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--nola-ink-muted)]">
                        #{idx + 1} · {item.topic}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {bestPct !== undefined && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            {bestPct}%
                          </span>
                        )}
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${DIFFICULTY_STYLES[item.difficulty]}`}
                        >
                          {getDifficultyLabel(item.difficulty)}
                        </span>
                      </div>
                    </div>
                    <p
                      lang={item.language}
                      className="text-sm font-semibold leading-snug text-[var(--nola-ink)]"
                    >
                      {item.text}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
