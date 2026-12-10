'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Mic,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import builtinSentencesRaw from '@/data/speaking-sentences.json';
import { useI18n } from '@/components/I18nProvider';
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
  const { lang: uiLang, t, isOnline } = useI18n();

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
  const [practicedMap, setPracticedMap] = useState<Record<string, number>>({});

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

  // Resolve optional signed-in student classId so teacher materials & speaking analytics attach automatically
  useEffect(() => {
    if (!isOnline) return;
    let active = true;
    fetch('/api/auth/me')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            student?: { classId?: string } | null;
          } | null
        ) => {
          if (active && data?.student?.classId) {
            setStudentClassId(data.student.classId);
          }
        }
      )
      .catch(() => {
        // Ignore when offline
      });
    return () => {
      active = false;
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

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Page Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--nola-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--nola-primary-ink)]">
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
          <h1 className="text-2xl font-bold tracking-tight text-[var(--nola-ink)] sm:text-3xl">
            {t('speaking.title')}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--nola-ink-secondary)] sm:text-base">
            {t('speaking.subtitle')}
          </p>
        </div>

        {/* Session Practice Counter */}
        <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] px-4 py-3 shadow-sm">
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

      {/* Language Tabs + Difficulty & Source Filters */}
      <div className="mb-6 space-y-3 rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-4 shadow-sm">
        {/* Language Tabs */}
        <div
          role="tablist"
          aria-label={t('speaking.filterByLanguage')}
          className="flex flex-wrap gap-2"
        >
          {LANG_TABS.map((tab) => {
            const active = practiceLang === tab.code;
            return (
              <button
                key={tab.code}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setPracticeLang(tab.code);
                  setSourceFilter('all');
                }}
                className={`touch-target inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${
                  active
                    ? 'border-[var(--nola-primary)] bg-[var(--nola-primary)] text-white shadow-sm'
                    : 'border-[var(--nola-border)] bg-[var(--nola-bg)] text-[var(--nola-ink)] hover:bg-[var(--nola-surface-subtle)]'
                }`}
              >
                <span className="rounded bg-black/15 px-1.5 py-0.5 text-xs font-bold">
                  {tab.badge}
                </span>
                <span>{t(tab.labelKey)}</span>
              </button>
            );
          })}
        </div>

        {/* Secondary Filter Bar: Difficulty + Source */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nola-border)] pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-semibold text-[var(--nola-ink-muted)]">
              {t('speaking.filterByDifficulty')}:
            </span>
            {(
              [
                { value: 'all', label: t('common.all') },
                { value: 'easy', label: t('challenges.difficultyEasy') },
                { value: 'medium', label: t('challenges.difficultyMedium') },
                { value: 'hard', label: t('challenges.difficultyHard') },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDifficultyFilter(opt.value)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  difficultyFilter === opt.value
                    ? 'border-[var(--nola-primary)] bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]'
                    : 'border-[var(--nola-border)] bg-[var(--nola-surface)] text-[var(--nola-ink-secondary)] hover:bg-[var(--nola-surface-subtle)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { value: 'all', label: t('common.all') },
                {
                  value: 'teacher_material',
                  label:
                    uiLang === 'en'
                      ? `Teacher Materials (${teacherMaterialCount})`
                      : uiLang === 'de'
                        ? `Lehrmaterial (${teacherMaterialCount})`
                        : `Materi Guru (${teacherMaterialCount})`,
                },
                {
                  value: 'builtin',
                  label:
                    uiLang === 'en'
                      ? 'Built-in List'
                      : uiLang === 'de'
                        ? 'Standardliste'
                        : 'Daftar Bawaan',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setSourceFilter(opt.value)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  sourceFilter === opt.value
                    ? 'border-orange-600 bg-orange-100 text-orange-950'
                    : 'border-[var(--nola-border)] bg-[var(--nola-surface)] text-[var(--nola-ink-secondary)] hover:bg-[var(--nola-surface-subtle)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content Split: Practice Area + Sentence Picker */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Active Speaking Practice Widget */}
        <div className="space-y-4 lg:col-span-7">
          {loading ? (
            <div className="rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-8 text-center text-sm text-[var(--nola-ink-muted)]">
              {t('common.loading')}
            </div>
          ) : currentSentence ? (
            <>
              {/* Metadata bar above widget */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${DIFFICULTY_STYLES[currentSentence.difficulty]}`}
                  >
                    {getDifficultyLabel(currentSentence.difficulty)}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[var(--nola-surface-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--nola-ink-secondary)]">
                    <BookOpen className="h-3 w-3" aria-hidden="true" />
                    {currentSentence.topic}
                  </span>
                  {currentSentence.source === 'teacher_material' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-900">
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      {currentSentence.materialTitle || 'Materi Guru'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handlePrev}
                    disabled={filteredSentences.length <= 1}
                    aria-label={t('common.back')}
                    className="touch-target inline-flex items-center justify-center rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface)] px-3 py-1.5 text-sm font-medium text-[var(--nola-ink)] hover:bg-[var(--nola-surface-subtle)] disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <span className="min-w-[4rem] text-center text-xs font-semibold text-[var(--nola-ink-secondary)]">
                    {currentIndex + 1} / {filteredSentences.length}
                  </span>
                  <button
                    type="button"
                    onClick={handleNext}
                    disabled={filteredSentences.length <= 1}
                    aria-label={t('speaking.nextSentence')}
                    className="touch-target inline-flex items-center justify-center rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface)] px-3 py-1.5 text-sm font-medium text-[var(--nola-ink)] hover:bg-[var(--nola-surface-subtle)] disabled:opacity-40"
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
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleNext}
                    className="touch-target inline-flex items-center gap-1.5 rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-4 py-2 text-sm font-semibold text-[var(--nola-ink)] transition hover:bg-[var(--nola-surface-subtle)]"
                  >
                    <span>{t('speaking.nextSentence')}</span>
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-8 text-center">
              <p className="text-sm font-medium text-[var(--nola-ink-muted)]">
                {t('common.noData')}
              </p>
              <button
                type="button"
                onClick={() => {
                  setDifficultyFilter('all');
                  setSourceFilter('all');
                }}
                className="mt-3 rounded-xl bg-[var(--nola-primary)] px-4 py-2 text-sm font-semibold text-white"
              >
                {t('common.all')}
              </button>
            </div>
          )}
        </div>

        {/* Sentence Selector List */}
        <aside className="lg:col-span-5">
          <div className="rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-4 shadow-sm">
            <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-[var(--nola-ink-secondary)]">
              {t('speaking.selectSentence')} ({filteredSentences.length})
            </h2>

            <div className="max-h-[34rem] space-y-2 overflow-y-auto pr-1">
              {filteredSentences.map((item, idx) => {
                const isSelected = currentSentence?.id === item.id;
                const bestPct = practicedMap[item.id];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-[var(--nola-primary)] bg-[var(--nola-primary-soft)]/50 ring-1 ring-[var(--nola-primary)]'
                        : 'border-[var(--nola-border)] bg-[var(--nola-bg)] hover:bg-[var(--nola-surface-subtle)]'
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
    </div>
  );
}
