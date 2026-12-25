'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  ExternalLink,
  Newspaper,
  Pencil,
  Plus,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';
import { useSlidingIndicator } from '@/components/MotionPrimitives';
import type { LanguageCode } from '@/types';

interface MadingEntryCard {
  id: string;
  classId: string;
  materialId: string | null;
  title: string;
  summary: string;
  language: LanguageCode;
  publishedAt: string;
  shareToken: string | null;
  className: string;
  teacherName: string;
  teacherId?: string;
}

interface TeacherMaterialOption {
  id: string;
  title: string;
  summary: string;
  language: LanguageCode;
  classId: string;
  isPublished: boolean;
}

interface AuthTeacher {
  id: string;
  name: string;
  email: string;
}

const LANG_BADGE_CLASS: Record<LanguageCode, string> = {
  id: 'bg-blue-100 text-blue-900 border-blue-300',
  en: 'bg-sky-100 text-sky-900 border-sky-300',
  de: 'bg-orange-100 text-orange-900 border-orange-300',
};

const LANG_CODE_LABEL: Record<LanguageCode, string> = {
  id: 'ID',
  en: 'EN',
  de: 'DE',
};

export default function MadingPage() {
  const { lang, fontScale, t } = useI18n();

  const [entries, setEntries] = useState<MadingEntryCard[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [filterLang, setFilterLang] = useState<'all' | LanguageCode>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [teacher, setTeacher] = useState<AuthTeacher | null>(null);

  // Teacher Publish-from-Material modal state
  const [publishOpen, setPublishOpen] = useState<boolean>(false);
  const [materials, setMaterials] = useState<TeacherMaterialOption[]>([]);
  const [loadingMaterials, setLoadingMaterials] = useState<boolean>(false);
  const [selectedMaterialId, setSelectedMaterialId] = useState<string>('');
  const [pubTitle, setPubTitle] = useState<string>('');
  const [pubSummary, setPubSummary] = useState<string>('');
  const [pubLang, setPubLang] = useState<LanguageCode>('id');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  // Teacher Edit modal state
  const [editingEntry, setEditingEntry] = useState<MadingEntryCard | null>(null);
  const [editTitle, setEditTitle] = useState<string>('');
  const [editSummary, setEditSummary] = useState<string>('');
  const [editLang, setEditLang] = useState<LanguageCode>('id');

  // Check signed-in role
  useEffect(() => {
    let active = true;
    fetch('/api/auth/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { teacher?: AuthTeacher | null } | null) => {
        if (active) {
          setTeacher(data?.teacher ?? null);
        }
      })
      .catch(() => {
        // Ignore auth check error when offline
      });
    return () => {
      active = false;
    };
  }, []);

  const loadEntries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filterLang !== 'all') params.set('language', filterLang);
      if (searchQuery.trim()) params.set('q', searchQuery.trim());

      const qs = params.toString();
      const res = await fetch(`/api/mading${qs ? `?${qs}` : ''}`);
      if (!res.ok) throw new Error('Failed to load mading');
      const data = (await res.json()) as { entries?: MadingEntryCard[] };
      setEntries(Array.isArray(data.entries) ? data.entries : []);
    } catch {
      setError(t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [filterLang, searchQuery, t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadEntries();
    }, 150);
    return () => clearTimeout(timer);
  }, [loadEntries]);

  const openPublishModal = async () => {
    setPublishOpen(true);
    setActionFeedback(null);
    setLoadingMaterials(true);
    try {
      const res = await fetch('/api/materials');
      if (res.ok) {
        const data = (await res.json()) as {
          materials?: TeacherMaterialOption[];
        };
        const list = Array.isArray(data.materials) ? data.materials : [];
        setMaterials(list);
        if (list.length > 0) {
          const first = list[0];
          setSelectedMaterialId(first.id);
          setPubTitle(first.title);
          setPubSummary(first.summary || '');
          setPubLang(first.language);
        }
      }
    } catch {
      setMaterials([]);
    } finally {
      setLoadingMaterials(false);
    }
  };

  const handleMaterialSelect = (matId: string) => {
    setSelectedMaterialId(matId);
    const found = materials.find((m) => m.id === matId);
    if (found) {
      setPubTitle(found.title);
      setPubSummary(found.summary || '');
      setPubLang(found.language);
    }
  };

  const handlePublishSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedMaterialId) return;
    setSubmitting(true);
    setActionFeedback(null);
    try {
      const res = await fetch('/api/mading', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          materialId: selectedMaterialId,
          title: pubTitle.trim() || undefined,
          summary: pubSummary.trim() || undefined,
          language: pubLang,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setActionFeedback(errData?.error || t('common.error'));
        return;
      }
      setPublishOpen(false);
      await loadEntries();
    } catch {
      setActionFeedback(t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (entry: MadingEntryCard) => {
    setEditingEntry(entry);
    setEditTitle(entry.title);
    setEditSummary(entry.summary || '');
    setEditLang(entry.language);
    setActionFeedback(null);
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    setSubmitting(true);
    setActionFeedback(null);
    try {
      const res = await fetch(`/api/mading/${editingEntry.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editTitle.trim(),
          summary: editSummary.trim(),
          language: editLang,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        setActionFeedback(errData?.error || t('common.error'));
        return;
      }
      setEditingEntry(null);
      await loadEntries();
    } catch {
      setActionFeedback(t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteEntry = async (entry: MadingEntryCard) => {
    const confirmMsg =
      lang === 'en'
        ? `Remove "${entry.title}" from Digital Mading?`
        : lang === 'de'
          ? `"${entry.title}" von der digitalen Pinnwand entfernen?`
          : `Hapus "${entry.title}" dari Mading Digital?`;
    if (!window.confirm(confirmMsg)) return;

    try {
      const res = await fetch(`/api/mading/${entry.id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        await loadEntries();
      }
    } catch {
      setError(t('common.error'));
    }
  };

  useEffect(() => {
    if (!publishOpen && !editingEntry) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPublishOpen(false);
        setEditingEntry(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [publishOpen, editingEntry]);

  const formatDate = (iso: string): string => {
    try {
      const locale =
        lang === 'en' ? 'en-US' : lang === 'de' ? 'de-DE' : 'id-ID';
      return new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(new Date(iso));
    } catch {
      return iso.slice(0, 10);
    }
  };

  const langTabsRef = useRef<HTMLDivElement | null>(null);
  const langPill = useSlidingIndicator(langTabsRef, filterLang, [lang, fontScale]);

  const mobileSearchPlaceholder =
    lang === 'de'
      ? 'Mading durchsuchen...'
      : lang === 'en'
        ? 'Search class wall...'
        : 'Cari materi mading...';

  return (
    <div className="mx-auto max-w-6xl px-3.5 py-4 sm:px-6 md:py-8">
      {/* Mobile-First Compact Header (< 768px) */}
      <div className="mb-3.5 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="font-sans text-xl font-black leading-tight tracking-tight text-[#0B1A33]">
              {t('mading.title')}
            </h1>
          </div>
          {!teacher && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#E7DFD3] bg-white px-2.5 py-1 text-[11px] font-bold text-[#4A5568]">
              <BookOpen className="h-3 w-3 text-[#FF6B1A]" aria-hidden="true" />
              <span>{lang === 'de' ? 'Nur Lesen' : lang === 'en' ? 'Read-only' : 'Baca Saja'}</span>
            </span>
          )}
        </div>
        <p className="mt-1 text-xs leading-relaxed text-[var(--nola-ink-secondary)]">
          {t('mading.subtitle')}
        </p>
      </div>

      {/* Desktop Header (>= 768px — preserved identically) */}
      <div className="mb-6 hidden flex-wrap items-end justify-between gap-4 border-b border-[#E7DFD3] pb-6 md:flex">
        <div>
          <span className="mb-2.5 inline-flex items-center gap-1.5 rounded-full border border-[#165DFC]/25 bg-[#EEF4FF] px-3 py-1 text-xs font-bold text-[#165DFC]">
            <Newspaper className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('nav.mading')}</span>
          </span>
          <h1 className="font-sans text-3xl font-extrabold tracking-tight text-[#0B1A33] sm:text-4xl">
            {t('mading.title')}
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[var(--nola-ink-secondary)] sm:text-base">
            {t('mading.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!teacher && (
            <span className="inline-flex items-center gap-2 rounded-full border border-[#E7DFD3] bg-white/95 px-4 py-2 text-xs font-semibold text-[#4A5568] shadow-2xs">
              <BookOpen className="h-4 w-4 shrink-0 text-[#FF6B1A]" aria-hidden="true" />
              <span>{t('mading.readOnlyStudentNotice')}</span>
            </span>
          )}

          {teacher && (
            <button
              type="button"
              onClick={openPublishModal}
              className="nola-btn-primary"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t('mading.publishFromMaterial')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Search & Single-Row Language Filters */}
      <div className="mb-4 flex flex-col gap-2.5 md:mb-6 md:flex-row md:items-center md:justify-between md:gap-3 md:rounded-[1.5rem] md:border-2 md:border-[var(--nola-border)] md:bg-[var(--nola-surface)] md:p-5 md:shadow-[0_5px_0_rgba(11,26,51,0.07),0_12px_28px_rgba(11,26,51,0.05)]">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[var(--nola-ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={mobileSearchPlaceholder}
            aria-label={t('mading.searchPlaceholder')}
            className="min-h-[48px] w-full rounded-2xl border-2 border-[#E7DFD3] bg-white py-2.5 pr-11 pl-11 text-base text-[var(--nola-ink)] shadow-2xs focus:border-[#165DFC] focus:bg-white focus:outline-none md:min-h-[2.75rem] md:rounded-full md:bg-[#FBF6EE]/80 md:py-2 md:pr-10 md:pl-10 md:text-sm md:shadow-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={t('common.close')}
              className="absolute top-1/2 right-2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F7F1E6] hover:text-[#0B1A33]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Single-Row Language Filter Track (strictly grid-cols-4 on mobile: zero wrap / zero black-blob bug) */}
        <div
          ref={langTabsRef}
          role="group"
          aria-label={t('mading.filterLanguage')}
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
              { value: 'all', label: t('common.all') },
              { value: 'id', label: 'ID' },
              { value: 'en', label: 'EN' },
              { value: 'de', label: 'DE' },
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
                <span className="truncate">{pill.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Mobile Teacher Publish CTA (positioned below All | ID | EN | DE filters) */}
      {teacher && (
        <div className="mb-4 md:hidden">
          <button
            type="button"
            onClick={openPublishModal}
            className="nola-btn-primary w-full justify-center"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{t('mading.publishFromMaterial')}</span>
          </button>
        </div>
      )}

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="mb-6 flex items-center justify-between gap-3 rounded-2xl border-2 border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => void loadEntries()}
            className="rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-red-700"
          >
            {t('common.retry')}
          </button>
        </div>
      )}

      {/* Mading Cards Grid (strictly NO comments, NO student uploads) */}
      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="nola-card h-56 animate-pulse p-6"
            />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="nola-card p-12 text-center">
          <div className="mx-auto mb-3 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F7F1E6] text-[#64748B]">
            <Newspaper className="h-7 w-7" aria-hidden="true" />
          </div>
          <p className="text-base font-bold text-[#0B1A33]">
            {searchQuery.trim()
              ? t('mading.emptySearch')
              : t('mading.noEntries')}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {entries.map((entry) => {
            const canManage =
              Boolean(teacher) &&
              (!entry.teacherId || entry.teacherId === teacher?.id);
            return (
              <article
                key={entry.id}
                className="nola-card-interactive group flex flex-col justify-between p-5 sm:p-6"
              >
                <div>
                  <div className="mb-3.5 flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center rounded-full border px-3 py-0.5 text-xs font-extrabold ${LANG_BADGE_CLASS[entry.language]}`}
                    >
                      {LANG_CODE_LABEL[entry.language]}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FBF6EE] px-2.5 py-0.5 text-xs font-semibold text-[#64748B]">
                      <Calendar className="h-3.5 w-3.5 text-[#FF6B1A]" aria-hidden="true" />
                      {formatDate(entry.publishedAt)}
                    </span>
                  </div>

                  <h2 className="text-lg font-extrabold leading-snug text-[#0B1A33] transition-colors group-hover:text-[#165DFC]">
                    {entry.title}
                  </h2>

                  <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-[var(--nola-ink-secondary)]">
                    {entry.summary || entry.className}
                  </p>

                  <div className="mt-4 space-y-1 rounded-2xl border border-[#E7DFD3] bg-[#FBF6EE]/85 p-3 text-xs text-[var(--nola-ink-muted)]">
                    <p className="font-bold text-[#0B1A33]">
                      {entry.className}
                    </p>
                    <p className="inline-flex items-center gap-1.5 font-medium">
                      <User className="h-3.5 w-3.5 text-[#165DFC]" aria-hidden="true" />
                      <span>{entry.teacherName}</span>
                    </p>
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E7DFD3]/70 pt-3.5 sm:mt-5 sm:pt-4">
                  {entry.shareToken ? (
                    <Link
                      href={`/app/materials/${entry.shareToken}`}
                      className="nola-btn-primary !min-h-[44px] flex-1 !px-5 !text-xs sm:!min-h-10 sm:flex-none sm:!text-sm"
                    >
                      <span>{t('materials.openMaterial')}</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  ) : (
                    <span className="text-xs font-medium text-[var(--nola-ink-muted)]">
                      {t('materials.readOnlyBanner')}
                    </span>
                  )}

                  {canManage && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(entry)}
                        aria-label={t('mading.editEntry')}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#E7DFD3] bg-white text-[#4A5568] hover:border-[#165DFC] hover:bg-[#EEF4FF] hover:text-[#165DFC] sm:h-10 sm:w-10"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteEntry(entry)}
                        aria-label={t('mading.deleteEntry')}
                        className="inline-flex h-11 w-11 items-center justify-center rounded-full border-2 border-red-200 bg-red-50 text-red-700 hover:border-red-500 hover:bg-red-100 sm:h-10 sm:w-10"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Teacher Modal: Publish From Saved Material */}
      {publishOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="publish-mading-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPublishOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0B1A33]/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div className="nola-sheet-up max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl border-t-2 border-[var(--nola-border)] bg-[var(--nola-surface)] px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:max-w-lg sm:rounded-3xl sm:border-2 sm:p-6">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#D5CBBF] sm:hidden" aria-hidden="true" />
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="publish-mading-title"
                className="text-lg font-extrabold text-[var(--nola-ink)]"
              >
                {t('mading.publishFromMaterial')}
              </h2>
              <button
                type="button"
                onClick={() => setPublishOpen(false)}
                aria-label={t('common.close')}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] text-[#4A5568] hover:text-[#0B1A33] sm:h-9 sm:w-9"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {loadingMaterials ? (
              <p className="py-6 text-center text-sm text-[var(--nola-ink-muted)]">
                {t('common.loading')}
              </p>
            ) : materials.length === 0 ? (
              <div className="space-y-3 py-4 text-center">
                <p className="text-sm text-[var(--nola-ink-secondary)]">
                  {t('materials.noMaterials')}
                </p>
                <Link
                  href="/app/teacher"
                  className="nola-btn-primary"
                >
                  {t('classes.openWhiteboard')}
                </Link>
              </div>
            ) : (
              <form onSubmit={handlePublishSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="mading-source-mat"
                    className="mb-1 block text-xs font-bold text-[var(--nola-ink-secondary)]"
                  >
                    {t('materials.title')}
                  </label>
                  <select
                    id="mading-source-mat"
                    value={selectedMaterialId}
                    onChange={(e) => handleMaterialSelect(e.target.value)}
                    className="touch-target w-full rounded-xl border-2 border-[#E7DFD3] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                  >
                    {materials.map((m) => (
                      <option key={m.id} value={m.id}>
                        [{m.language.toUpperCase()}] {m.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="mading-pub-title"
                    className="mb-1 block text-xs font-bold text-[var(--nola-ink-secondary)]"
                  >
                    {t('materials.materialTitleLabel')}
                  </label>
                  <input
                    id="mading-pub-title"
                    type="text"
                    required
                    value={pubTitle}
                    onChange={(e) => setPubTitle(e.target.value)}
                    className="touch-target w-full rounded-xl border-2 border-[#E7DFD3] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mading-pub-summary"
                    className="mb-1 block text-xs font-bold text-[var(--nola-ink-secondary)]"
                  >
                    {t('materials.materialSummaryLabel')}
                  </label>
                  <textarea
                    id="mading-pub-summary"
                    rows={3}
                    value={pubSummary}
                    onChange={(e) => setPubSummary(e.target.value)}
                    className="w-full rounded-xl border-2 border-[#E7DFD3] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mading-pub-lang"
                    className="mb-1 block text-xs font-bold text-[var(--nola-ink-secondary)]"
                  >
                    {t('common.language')}
                  </label>
                  <select
                    id="mading-pub-lang"
                    value={pubLang}
                    onChange={(e) => setPubLang(e.target.value as LanguageCode)}
                    className="touch-target w-full rounded-xl border-2 border-[#E7DFD3] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                  >
                    <option value="id">{t('common.indonesian')}</option>
                    <option value="en">{t('common.english')}</option>
                    <option value="de">{t('common.german')}</option>
                  </select>
                </div>

                {actionFeedback && (
                  <p role="alert" className="text-sm font-medium text-red-700">
                    {actionFeedback}
                  </p>
                )}

                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setPublishOpen(false)}
                    className="nola-btn-secondary !min-h-10 !px-4 !text-sm"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="nola-btn-primary !min-h-10 !px-5 !text-sm"
                  >
                    {submitting ? t('common.loading') : t('materials.publishToMading')}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Teacher Modal: Edit Mading Entry */}
      {editingEntry && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-mading-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingEntry(null);
          }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#0B1A33]/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
        >
          <div className="nola-sheet-up max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl border-t-2 border-[var(--nola-border)] bg-[var(--nola-surface)] px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:max-w-lg sm:rounded-3xl sm:border-2 sm:p-6">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#D5CBBF] sm:hidden" aria-hidden="true" />
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="edit-mading-title"
                className="text-lg font-extrabold text-[var(--nola-ink)]"
              >
                {t('mading.editEntry')}
              </h2>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                aria-label={t('common.close')}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] text-[#4A5568] hover:text-[#0B1A33] sm:h-9 sm:w-9"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="edit-mading-input-title"
                  className="mb-1 block text-xs font-bold text-[var(--nola-ink-secondary)]"
                >
                  {t('materials.materialTitleLabel')}
                </label>
                <input
                  id="edit-mading-input-title"
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="touch-target w-full rounded-xl border-2 border-[#E7DFD3] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-mading-input-summary"
                  className="mb-1 block text-xs font-bold text-[var(--nola-ink-secondary)]"
                >
                  {t('materials.materialSummaryLabel')}
                </label>
                <textarea
                  id="edit-mading-input-summary"
                  rows={3}
                  value={editSummary}
                  onChange={(e) => setEditSummary(e.target.value)}
                  className="w-full rounded-xl border-2 border-[#E7DFD3] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-mading-input-lang"
                  className="mb-1 block text-xs font-bold text-[var(--nola-ink-secondary)]"
                >
                  {t('common.language')}
                </label>
                <select
                  id="edit-mading-input-lang"
                  value={editLang}
                  onChange={(e) => setEditLang(e.target.value as LanguageCode)}
                  className="touch-target w-full rounded-xl border-2 border-[#E7DFD3] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                >
                  <option value="id">{t('common.indonesian')}</option>
                  <option value="en">{t('common.english')}</option>
                  <option value="de">{t('common.german')}</option>
                </select>
              </div>

              {actionFeedback && (
                <p role="alert" className="text-sm font-medium text-red-700">
                  {actionFeedback}
                </p>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="nola-btn-secondary !min-h-10 !px-4 !text-sm"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="nola-btn-primary !min-h-10 !px-5 !text-sm"
                >
                  {submitting ? t('common.loading') : t('common.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
