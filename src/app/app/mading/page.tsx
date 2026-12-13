'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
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
  const { lang, t } = useI18n();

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

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <span className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-[var(--nola-accent-soft)] px-3 py-1 text-xs font-bold text-orange-950">
            <Newspaper className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('nav.mading')}</span>
          </span>
          <h1 className="font-editorial text-2xl font-normal tracking-tight text-[var(--nola-ink)] sm:text-3xl">
            {t('mading.title')}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--nola-ink-secondary)] sm:text-base">
            {t('mading.subtitle')}
          </p>
        </div>

        {teacher && (
          <button
            type="button"
            onClick={openPublishModal}
            className="touch-target inline-flex items-center gap-2 rounded-xl bg-[var(--nola-primary)] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[var(--nola-primary-hover)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{t('mading.publishFromMaterial')}</span>
          </button>
        )}
      </div>

      {/* Read-Only Notice for Students / Public */}
      {!teacher && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-4 py-2.5 text-xs font-medium text-[var(--nola-ink-secondary)]">
          <BookOpen className="h-4 w-4 shrink-0 text-[var(--nola-primary)]" aria-hidden="true" />
          <span>{t('mading.readOnlyStudentNotice')}</span>
        </div>
      )}

      {/* Search & Language Filters */}
      <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--nola-ink-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('mading.searchPlaceholder')}
            aria-label={t('mading.searchPlaceholder')}
            className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] py-2 pr-4 pl-10 text-sm text-[var(--nola-ink)]"
          />
        </div>

        <div
          role="group"
          aria-label={t('mading.filterLanguage')}
          className="flex flex-wrap gap-1.5"
        >
          {(
            [
              { value: 'all', label: t('common.all') },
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

      {/* Error State */}
      {error && (
        <div
          role="alert"
          className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => void loadEntries()}
            className="rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white"
          >
            {t('common.retry')}
          </button>
        </div>
      )}

      {/* Mading Cards Grid (strictly NO comments, NO student uploads) */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-52 animate-pulse rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-5"
            />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-10 text-center">
          <Newspaper
            className="mx-auto mb-3 h-10 w-10 text-[var(--nola-ink-muted)]"
            aria-hidden="true"
          />
          <p className="text-base font-semibold text-[var(--nola-ink)]">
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
                className="flex flex-col justify-between rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-5 shadow-sm transition hover:border-[var(--nola-primary)]/60"
              >
                <div>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${LANG_BADGE_CLASS[entry.language]}`}
                    >
                      {LANG_CODE_LABEL[entry.language]}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--nola-ink-muted)]">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      {formatDate(entry.publishedAt)}
                    </span>
                  </div>

                  <h2 className="text-lg font-bold leading-snug text-[var(--nola-ink)]">
                    {entry.title}
                  </h2>

                  <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-[var(--nola-ink-secondary)]">
                    {entry.summary || entry.className}
                  </p>

                  <div className="mt-4 space-y-1 border-t border-[var(--nola-border)] pt-3 text-xs text-[var(--nola-ink-muted)]">
                    <p className="font-semibold text-[var(--nola-ink-secondary)]">
                      {entry.className}
                    </p>
                    <p className="inline-flex items-center gap-1">
                      <User className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{entry.teacherName}</span>
                    </p>
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-2">
                  {entry.shareToken ? (
                    <Link
                      href={`/app/materials/${entry.shareToken}`}
                      className="touch-target inline-flex items-center gap-1.5 rounded-xl bg-[var(--nola-primary)] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[var(--nola-primary-hover)]"
                    >
                      <span>{t('materials.openMaterial')}</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  ) : (
                    <span className="text-xs text-[var(--nola-ink-muted)]">
                      {t('materials.readOnlyBanner')}
                    </span>
                  )}

                  {canManage && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(entry)}
                        aria-label={t('mading.editEntry')}
                        className="touch-target inline-flex items-center justify-center rounded-lg border border-[var(--nola-border)] bg-[var(--nola-bg)] p-2 text-[var(--nola-ink-secondary)] hover:bg-[var(--nola-surface-subtle)]"
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteEntry(entry)}
                        aria-label={t('mading.deleteEntry')}
                        className="touch-target inline-flex items-center justify-center rounded-lg border border-red-200 bg-red-50 p-2 text-red-700 hover:bg-red-100"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="publish-mading-title"
                className="text-lg font-bold text-[var(--nola-ink)]"
              >
                {t('mading.publishFromMaterial')}
              </h2>
              <button
                type="button"
                onClick={() => setPublishOpen(false)}
                aria-label={t('common.close')}
                className="rounded-lg p-1.5 text-[var(--nola-ink-muted)] hover:bg-[var(--nola-surface-subtle)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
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
                  className="inline-block rounded-xl bg-[var(--nola-primary)] px-4 py-2 text-sm font-semibold text-white"
                >
                  {t('classes.openWhiteboard')}
                </Link>
              </div>
            ) : (
              <form onSubmit={handlePublishSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="mading-source-mat"
                    className="mb-1 block text-xs font-semibold text-[var(--nola-ink-secondary)]"
                  >
                    {t('materials.title')}
                  </label>
                  <select
                    id="mading-source-mat"
                    value={selectedMaterialId}
                    onChange={(e) => handleMaterialSelect(e.target.value)}
                    className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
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
                    className="mb-1 block text-xs font-semibold text-[var(--nola-ink-secondary)]"
                  >
                    {t('materials.materialTitleLabel')}
                  </label>
                  <input
                    id="mading-pub-title"
                    type="text"
                    required
                    value={pubTitle}
                    onChange={(e) => setPubTitle(e.target.value)}
                    className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mading-pub-summary"
                    className="mb-1 block text-xs font-semibold text-[var(--nola-ink-secondary)]"
                  >
                    {t('materials.materialSummaryLabel')}
                  </label>
                  <textarea
                    id="mading-pub-summary"
                    rows={3}
                    value={pubSummary}
                    onChange={(e) => setPubSummary(e.target.value)}
                    className="w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mading-pub-lang"
                    className="mb-1 block text-xs font-semibold text-[var(--nola-ink-secondary)]"
                  >
                    {t('common.language')}
                  </label>
                  <select
                    id="mading-pub-lang"
                    value={pubLang}
                    onChange={(e) => setPubLang(e.target.value as LanguageCode)}
                    className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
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

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPublishOpen(false)}
                    className="touch-target rounded-xl border border-[var(--nola-border)] px-4 py-2 text-sm font-semibold text-[var(--nola-ink-secondary)]"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="touch-target rounded-xl bg-[var(--nola-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--nola-primary-hover)] disabled:opacity-50"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2
                id="edit-mading-title"
                className="text-lg font-bold text-[var(--nola-ink)]"
              >
                {t('mading.editEntry')}
              </h2>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                aria-label={t('common.close')}
                className="rounded-lg p-1.5 text-[var(--nola-ink-muted)] hover:bg-[var(--nola-surface-subtle)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="edit-mading-input-title"
                  className="mb-1 block text-xs font-semibold text-[var(--nola-ink-secondary)]"
                >
                  {t('materials.materialTitleLabel')}
                </label>
                <input
                  id="edit-mading-input-title"
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-mading-input-summary"
                  className="mb-1 block text-xs font-semibold text-[var(--nola-ink-secondary)]"
                >
                  {t('materials.materialSummaryLabel')}
                </label>
                <textarea
                  id="edit-mading-input-summary"
                  rows={3}
                  value={editSummary}
                  onChange={(e) => setEditSummary(e.target.value)}
                  className="w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-mading-input-lang"
                  className="mb-1 block text-xs font-semibold text-[var(--nola-ink-secondary)]"
                >
                  {t('common.language')}
                </label>
                <select
                  id="edit-mading-input-lang"
                  value={editLang}
                  onChange={(e) => setEditLang(e.target.value as LanguageCode)}
                  className="touch-target w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-bg)] px-3 py-2 text-sm text-[var(--nola-ink)]"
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

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingEntry(null)}
                  className="touch-target rounded-xl border border-[var(--nola-border)] px-4 py-2 text-sm font-semibold text-[var(--nola-ink-secondary)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="touch-target rounded-xl bg-[var(--nola-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--nola-primary-hover)] disabled:opacity-50"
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
