'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  ListMusic,
  Loader2,
  LogIn,
  Mic,
  WifiOff,
  X,
} from 'lucide-react';
import builtinSentencesRaw from '@/data/speaking-sentences.json';
import { useI18n } from '@/components/I18nProvider';
import { LivePronunciationStudio } from '@/components/pronunciation/LivePronunciationStudio';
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

const BUILTIN_SENTENCES: PracticeSentenceItem[] = (
  builtinSentencesRaw as SpeakingSentence[]
).map((item) => ({
  ...item,
  source: 'builtin',
}));

const LANG_TABS: Array<{ code: LanguageCode; badge: string; name: string }> = [
  { code: 'id', badge: 'ID', name: 'Indonesia' },
  { code: 'en', badge: 'EN', name: 'English' },
  { code: 'de', badge: 'DE', name: 'Deutsch' },
];

const DIFF_DOT: Record<Difficulty, string> = {
  easy: 'bg-emerald-500',
  medium: 'bg-amber-500',
  hard: 'bg-red-500',
};

const DIFF_BADGE: Record<Difficulty, string> = {
  easy: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  medium: 'bg-amber-50 text-amber-800 border-amber-200',
  hard: 'bg-red-50 text-red-800 border-red-200',
};

export default function SpeakingPracticePage() {
  const { lang: uiLang, t, isOnline } = useI18n();

  const [practiceLang, setPracticeLang] = useState<LanguageCode>('de');
  const [boardDirectSentence, setBoardDirectSentence] = useState<PracticeSentenceItem | null>(null);
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyFilter>('all');
  const [sentences, setSentences] = useState<PracticeSentenceItem[]>(() =>
    BUILTIN_SENTENCES.filter((s) => s.language === 'de')
  );
  const [loading, setLoading] = useState(false);
  const [usingOfflineFallback, setUsingOfflineFallback] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [studentClassId, setStudentClassId] = useState<string | undefined>(undefined);
  const [authChecked, setAuthChecked] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [practicedMap, setPracticedMap] = useState<Record<string, number>>({});
  const [listSheetOpen, setListSheetOpen] = useState(false);
  const [practiceMode, setPracticeMode] = useState<'live' | 'classic'>('live');
  const [liveSessionId, setLiveSessionId] = useState<string | null>(null);

  // Check optional ?sentence=... handoff from teacher whiteboard
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const rawSentence = sp.get('sentence')?.trim();
    if (!rawSentence) return;
    const rawLang = sp.get('lang')?.trim();
    const rawTitle = sp.get('title')?.trim() || 'Dari Papan Guru';
    const rawHint = sp.get('hint')?.trim() || '';
    const rawSessionId = sp.get('sessionId')?.trim() || '';
    if (rawSessionId) setLiveSessionId(rawSessionId);
    if (rawSentence) setPracticeMode('classic');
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

  // Auth gate (guests cannot access /app/speaking)
  useEffect(() => {
    let active = true;
    fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active) return;
        const ok = Boolean(data?.teacher || data?.student || data?.admin);
        setIsAuthenticated(ok);
        if (data?.student?.classId) {
          setStudentClassId(data.student.classId as string);
        }
      })
      .catch(() => {
        if (active) setIsAuthenticated(false);
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Fetch sentences for active language (merges teacher material when online, falls back to built-in)
  useEffect(() => {
    let cancelled = false;
    const fallbackBuiltins = BUILTIN_SENTENCES.filter((s) => s.language === practiceLang);
    setLoading(true);
    setUsingOfflineFallback(false);

    const mergeDirect = (items: PracticeSentenceItem[]) =>
      boardDirectSentence && boardDirectSentence.language === practiceLang
        ? [boardDirectSentence, ...items.filter((i) => i.id !== boardDirectSentence.id)]
        : items;

    fetch(`/api/speaking/sentences?language=${encodeURIComponent(practiceLang)}`, {
      credentials: 'same-origin',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { sentences?: PracticeSentenceItem[] } | null) => {
        if (cancelled) return;
        const apiList = Array.isArray(data?.sentences) ? data!.sentences : [];
        const finalList = mergeDirect(apiList.length > 0 ? apiList : fallbackBuiltins);
        setSentences(finalList);
        setUsingOfflineFallback(apiList.length === 0);
      })
      .catch(() => {
        if (cancelled) return;
        setSentences(mergeDirect(fallbackBuiltins));
        setUsingOfflineFallback(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [practiceLang, boardDirectSentence]);

  const filteredSentences = useMemo(() => {
    if (difficultyFilter === 'all') return sentences;
    return sentences.filter((s) => s.difficulty === difficultyFilter);
  }, [sentences, difficultyFilter]);

  useEffect(() => {
    if (filteredSentences.length === 0) return;
    if (!filteredSentences.some((s) => s.id === selectedId)) {
      setSelectedId(filteredSentences[0].id);
    }
  }, [filteredSentences, selectedId]);

  const currentIndex = Math.max(
    0,
    filteredSentences.findIndex((s) => s.id === selectedId)
  );
  const currentSentence = filteredSentences[currentIndex] ?? null;

  const handlePrev = () => {
    if (filteredSentences.length <= 1) return;
    const prevIdx = (currentIndex - 1 + filteredSentences.length) % filteredSentences.length;
    setSelectedId(filteredSentences[prevIdx].id);
  };

  const handleNext = () => {
    if (filteredSentences.length <= 1) return;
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

  const practicedCount = filteredSentences.filter((s) => practicedMap[s.id] !== undefined).length;
  const progressPct =
    filteredSentences.length > 0 ? Math.round((practicedCount / filteredSentences.length) * 100) : 0;

  if (!authChecked) {
    return (
      <div className="mx-auto flex max-w-md items-center justify-center gap-2 px-4 py-24 text-sm font-semibold text-[#64748B]">
        <Loader2 className="h-5 w-5 animate-spin text-[#FF6B1A]" aria-hidden="true" />
        <span>{t('common.loading')}</span>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-md px-4 py-14 pb-28 sm:px-6">
        <div className="nola-card p-6 text-center sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border-2 border-[#0B1A33] bg-[#FF6B1A] text-white shadow-[0_4px_0_#0B1A33]">
            <Mic className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="mt-5 font-sans text-2xl font-black text-[#0B1A33]">
            {uiLang === 'de'
              ? 'Anmeldung erforderlich'
              : uiLang === 'en'
                ? 'Sign In Required'
                : 'Masuk untuk Latihan Bicara'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#64748B]">
            {uiLang === 'de'
              ? 'Melde dich als Schüler oder Lehrkraft an, um Sprechübungen zu starten.'
              : uiLang === 'en'
                ? 'Sign in as a student or teacher to access Speaking Practice.'
                : 'Tamu hanya dapat mengakses Beranda, Kamus, dan Mading. Masuk sebagai siswa atau guru untuk membuka fitur ini.'}
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <Link href="/app/login?role=student" className="nola-btn-primary min-h-[44px] w-full">
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Masuk sebagai Siswa</span>
            </Link>
            <Link href="/app/login?role=teacher" className="nola-btn-secondary min-h-[44px] w-full">
              <GraduationCap className="h-4 w-4 text-[#FF6B1A]" aria-hidden="true" />
              <span>Masuk sebagai Guru</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-5 pb-28 sm:px-6 md:py-8 md:pb-12">
      {/* Compact Clean Header */}
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="mb-1.5 flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF3EB] px-2.5 py-0.5 text-[11px] font-extrabold text-[#B94100]">
              <Mic className="h-3 w-3" aria-hidden="true" />
              Latihan Bicara
            </span>
            {(usingOfflineFallback || !isOnline) && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                <WifiOff className="h-3 w-3" aria-hidden="true" />
                {t('common.offline')}
              </span>
            )}
          </div>
          <h1 className="font-sans text-2xl font-black tracking-tight text-[#0B1A33] sm:text-3xl">
            {t('speaking.title')}
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Dengar contoh, tekan <strong className="text-[#0B1A33]">Mulai Bicara</strong>, dan lihat posisi lidah &amp; bibir secara langsung.
          </p>
        </div>

        {/* Sleek Session Progress Pill (shown for classic playlist mode) */}
        {practiceMode === 'classic' && (
          <div className="flex items-center gap-3 rounded-2xl border border-[#E7DFD3] bg-white px-4 py-2 shadow-2xs">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                Progres
              </p>
              <p className="text-sm font-black tabular-nums text-[#0B1A33]">
                {practicedCount}/{filteredSentences.length} selesai
              </p>
            </div>
            <div className="h-2 w-16 overflow-hidden rounded-full bg-[#EFE7DA]">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </header>

      {/* Single Slim Toolbar: Language Switcher + Difficulty Chips */}
      <div className="mb-5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        {/* Slim Mode + Language Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-full border border-[#0B1A33] bg-white p-0.5 shadow-2xs">
            <button
              type="button"
              onClick={() => setPracticeMode('live')}
              className={`h-8 rounded-full px-3 text-xs font-extrabold transition ${
                practiceMode === 'live' ? 'bg-[#FF6B1A] text-white' : 'text-[#0B1A33]'
              }`}
            >
              Otomatis
            </button>
            <button
              type="button"
              onClick={() => setPracticeMode('classic')}
              className={`h-8 rounded-full px-3 text-xs font-extrabold transition ${
                practiceMode === 'classic' ? 'bg-[#0B1A33] text-white' : 'text-[#64748B]'
              }`}
            >
              Daftar Kalimat
            </button>
          </div>

          <div
            role="tablist"
            aria-label={t('speaking.filterByLanguage')}
            className="grid grid-cols-3 gap-1 rounded-full border border-[#E7DFD3] bg-white p-1 shadow-2xs sm:inline-flex"
          >
            {LANG_TABS.map((tab) => {
              const active = practiceLang === tab.code;
              return (
                <button
                  key={tab.code}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setPracticeLang(tab.code)}
                  className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-extrabold transition ${
                    active
                      ? 'bg-[#0B1A33] text-white shadow-xs'
                      : 'text-[#64748B] hover:text-[#0B1A33]'
                  }`}
                >
                  <span
                    className={`rounded px-1 text-[10px] font-black ${
                      active ? 'bg-[#FF6B1A] text-white' : 'bg-[#F7F1E6] text-[#0B1A33]'
                    }`}
                  >
                    {tab.badge}
                  </span>
                  <span>{tab.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {practiceMode === 'classic' && (
          <div
            role="group"
            aria-label={t('speaking.filterByDifficulty')}
            className="flex items-center gap-1 overflow-x-auto rounded-full border border-[#E7DFD3] bg-white p-1 shadow-2xs"
          >
          {(['all', 'easy', 'medium', 'hard'] as const).map((level) => {
            const active = difficultyFilter === level;
            const label =
              level === 'all' ? t('common.all') : getDifficultyLabel(level);
            return (
              <button
                key={level}
                type="button"
                onClick={() => setDifficultyFilter(level)}
                className={`h-8 shrink-0 rounded-full px-3 text-xs font-bold transition ${
                  active
                    ? 'bg-[#165DFC] text-white shadow-2xs'
                    : 'text-[#64748B] hover:bg-[#FBF6EE] hover:text-[#0B1A33]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
        )}
      </div>

      {practiceMode === 'live' ? (
        <LivePronunciationStudio
          language={practiceLang}
          uiLang={uiLang}
          sessionId={liveSessionId}
        />
      ) : (
      /* Main Split: Focused Practice Stage + Clean Playlist */
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-7">
          {loading ? (
            <div className="flex h-64 items-center justify-center rounded-3xl border border-[#E7DFD3] bg-white text-sm font-semibold text-[#64748B]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#FF6B1A]" />
              {t('common.loading')}
            </div>
          ) : currentSentence ? (
            <>
              {/* Compact Step Bar */}
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${DIFF_BADGE[currentSentence.difficulty]}`}
                  >
                    {getDifficultyLabel(currentSentence.difficulty)}
                  </span>
                  <span className="truncate text-xs font-semibold text-[#64748B]">
                    {currentSentence.topic}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handlePrev}
                    disabled={filteredSentences.length <= 1}
                    aria-label="Sebelumnya"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E7DFD3] bg-white text-[#0B1A33] hover:bg-[#FBF6EE] disabled:opacity-35"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setListSheetOpen(true)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-white px-3 text-xs font-extrabold tabular-nums text-[#0B1A33] lg:pointer-events-none"
                  >
                    <ListMusic className="h-3.5 w-3.5 text-[#FF6B1A] lg:hidden" />
                    <span>
                      {currentIndex + 1} / {filteredSentences.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    disabled={filteredSentences.length <= 1}
                    aria-label="Berikutnya"
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E7DFD3] bg-white text-[#0B1A33] hover:bg-[#FBF6EE] disabled:opacity-35"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <SpeakingPracticeWidget
                sentenceId={currentSentence.source === 'builtin' ? currentSentence.id : undefined}
                sentence={currentSentence.text}
                language={currentSentence.language}
                translationHint={getTranslationHint(currentSentence)}
                autoSaveAttempt={true}
                classId={studentClassId}
                onEvaluated={handleEvaluated}
              />

              {filteredSentences.length > 1 && (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setListSheetOpen(true)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-white px-4 text-xs font-bold text-[#0B1A33] lg:hidden"
                  >
                    <ListMusic className="h-4 w-4 text-[#FF6B1A]" />
                    Daftar Kalimat ({filteredSentences.length})
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    className="ml-auto inline-flex h-10 items-center gap-1.5 rounded-full border border-[#0B1A33] bg-white px-4 text-xs font-extrabold text-[#0B1A33] hover:bg-[#0B1A33] hover:text-white transition"
                  >
                    <span>Kalimat Berikutnya</span>
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-3xl border border-[#E7DFD3] bg-white p-8 text-center">
              <p className="text-sm font-medium text-[#64748B]">{t('common.noData')}</p>
              <button
                type="button"
                onClick={() => setDifficultyFilter('all')}
                className="nola-btn-primary mt-4"
              >
                {t('common.all')}
              </button>
            </div>
          )}
        </div>

        {/* Clean Desktop Playlist */}
        <aside className="hidden lg:col-span-5 lg:block">
          <div className="overflow-hidden rounded-3xl border border-[#E7DFD3] bg-white shadow-[0_8px_24px_rgba(11,26,51,0.04)]">
            <div className="flex items-center justify-between border-b border-[#EFE7DA] px-5 py-3.5">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#64748B]">
                Daftar Kalimat ({filteredSentences.length})
              </h2>
              <span className="text-[11px] font-bold text-emerald-700">
                Supertonic 3 INT8
              </span>
            </div>

            <div className="max-h-[34rem] divide-y divide-[#F4EDE3] overflow-y-auto">
              {filteredSentences.map((item, idx) => {
                const isSelected = currentSentence?.id === item.id;
                const bestPct = practicedMap[item.id];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`flex w-full items-start gap-3 px-4 py-3 text-left transition ${
                      isSelected ? 'bg-[#FFF3EB]/70' : 'hover:bg-[#FBF6EE]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold tabular-nums ${
                        isSelected
                          ? 'bg-[#FF6B1A] text-white'
                          : bestPct !== undefined
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-[#F4EDE3] text-[#64748B]'
                      }`}
                    >
                      {bestPct !== undefined ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        lang={item.language}
                        className={`text-sm leading-snug ${
                          isSelected ? 'font-bold text-[#0B1A33]' : 'font-medium text-[#1E293B]'
                        }`}
                      >
                        {item.text}
                      </p>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-[#64748B]">
                        <span className={`h-1.5 w-1.5 rounded-full ${DIFF_DOT[item.difficulty]}`} />
                        <span className="truncate">{item.topic}</span>
                        {bestPct !== undefined && (
                          <span className="ml-auto font-bold text-emerald-700">{bestPct}%</span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </div>
      )}

      {/* Mobile Bottom Sheet Sentence Picker */}
      {listSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setListSheetOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-end bg-[#0B1A33]/45 backdrop-blur-xs lg:hidden"
        >
          <div className="flex max-h-[80dvh] w-full flex-col rounded-t-3xl bg-white pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-slate-300" />
            <div className="flex items-center justify-between border-b border-[#EFE7DA] px-4 py-3">
              <h2 className="text-sm font-extrabold text-[#0B1A33]">
                Pilih Kalimat ({filteredSentences.length})
              </h2>
              <button
                type="button"
                onClick={() => setListSheetOpen(false)}
                aria-label="Tutup"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#F7F1E6] text-[#0B1A33]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="divide-y divide-[#F4EDE3] overflow-y-auto">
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
                    className={`flex w-full items-start gap-3 px-4 py-3 text-left ${
                      isSelected ? 'bg-[#FFF3EB]/80' : ''
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold ${
                        isSelected
                          ? 'bg-[#FF6B1A] text-white'
                          : bestPct !== undefined
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-[#F4EDE3] text-[#64748B]'
                      }`}
                    >
                      {bestPct !== undefined ? <CheckCircle2 className="h-3.5 w-3.5" /> : idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p lang={item.language} className="text-sm font-semibold text-[#0B1A33]">
                        {item.text}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#64748B]">
                        <span className={`h-1.5 w-1.5 rounded-full ${DIFF_DOT[item.difficulty]}`} />
                        <span>{item.topic}</span>
                        {bestPct !== undefined && (
                          <span className="ml-auto font-bold text-emerald-700">{bestPct}%</span>
                        )}
                      </p>
                    </div>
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
