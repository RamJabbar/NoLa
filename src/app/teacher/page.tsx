'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  Globe,
  GraduationCap,
  Loader2,
  Megaphone,
  Play,
  Plus,
  Presentation,
  QrCode,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';
import { ClassQrModal } from '@/components/class/ClassQrModal';
import type { LanguageCode, Material, TeacherSessionUser } from '@/types';

interface TeacherClassSummary {
  id: string;
  name: string;
  description: string;
  language: LanguageCode;
  classCode: string;
  studentCount: number;
  materialCount: number;
  challengeCount: number;
  activeSessionId: string | null;
  activeSessionTitle: string | null;
  createdAt: string;
}

interface SavedMaterialItem extends Material {
  shareUrl?: string;
}

export default function TeacherHubPage() {
  const { lang, messages, t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [teacher, setTeacher] = useState<TeacherSessionUser | null>(null);
  const [classes, setClasses] = useState<TeacherClassSummary[]>([]);
  const [materials, setMaterials] = useState<SavedMaterialItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Demo login state when unauthenticated
  const [demoLoading, setDemoLoading] = useState(false);

  // Create Class Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newClassDesc, setNewClassDesc] = useState('');
  const [newClassLang, setNewClassLang] = useState<LanguageCode>(lang);
  const [creatingClass, setCreatingClass] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // QR Modal state
  const [qrClass, setQrClass] = useState<{
    name: string;
    code: string;
    qrDataUrl?: string;
    studentCount?: number;
  } | null>(null);

  // Materials actions state
  const [copiedMatId, setCopiedMatId] = useState<string | null>(null);
  const [busyMatId, setBusyMatId] = useState<string | null>(null);

  const loadHub = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const meRes = await fetch('/api/auth/me', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const meData = (await meRes.json().catch(() => ({}))) as {
        teacher?: TeacherSessionUser | null;
      };

      if (!meData.teacher) {
        setTeacher(null);
        setClasses([]);
        setMaterials([]);
        return;
      }

      setTeacher(meData.teacher);

      const [clsRes, matRes] = await Promise.all([
        fetch('/api/classes', { credentials: 'same-origin', cache: 'no-store' }),
        fetch('/api/materials', { credentials: 'same-origin', cache: 'no-store' }),
      ]);

      if (clsRes.ok) {
        const clsData = (await clsRes.json()) as {
          classes?: TeacherClassSummary[];
        };
        setClasses(Array.isArray(clsData.classes) ? clsData.classes : []);
      }

      if (matRes.ok) {
        const matData = (await matRes.json()) as {
          materials?: SavedMaterialItem[];
        };
        setMaterials(Array.isArray(matData.materials) ? matData.materials : []);
      }
    } catch {
      setError(messages.common.error);
    } finally {
      setLoading(false);
    }
  }, [messages.common.error]);

  useEffect(() => {
    void loadHub();
  }, [loadHub]);

  const handleDemoTeacherLogin = async () => {
    setDemoLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/teacher/demo', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? messages.common.error);
        return;
      }
      notifyAuthChanged();
      await loadHub();
    } catch {
      setError(messages.common.error);
    } finally {
      setDemoLoading(false);
    }
  };

  const handleCreateClass = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (newClassName.trim().length < 2) return;

    setCreatingClass(true);
    setCreateError(null);
    try {
      const res = await fetch('/api/classes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          name: newClassName.trim(),
          description: newClassDesc.trim(),
          language: newClassLang,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        classRoom?: { id: string; name: string; classCode: string };
        qrDataUrl?: string;
      };
      if (!res.ok || !data.classRoom) {
        setCreateError(data.error ?? messages.common.error);
        return;
      }

      setCreateOpen(false);
      setNewClassName('');
      setNewClassDesc('');
      await loadHub();
      setQrClass({
        name: data.classRoom.name,
        code: data.classRoom.classCode,
        qrDataUrl: data.qrDataUrl,
      });
    } catch {
      setCreateError(messages.common.error);
    } finally {
      setCreatingClass(false);
    }
  };

  const handleCopyShareLink = async (mat: SavedMaterialItem) => {
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}/materials/${encodeURIComponent(mat.shareToken)}`
        : `/materials/${encodeURIComponent(mat.shareToken)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedMatId(mat.id);
      setTimeout(() => setCopiedMatId(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleTogglePublishMaterial = async (mat: SavedMaterialItem) => {
    setBusyMatId(mat.id);
    setError(null);
    try {
      const res = await fetch(`/api/materials/${encodeURIComponent(mat.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ isPublished: !mat.isPublished }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        material?: SavedMaterialItem;
        error?: string;
      };
      if (!res.ok || !data.material) {
        setError(data.error ?? messages.common.error);
        return;
      }
      setMaterials((prev) =>
        prev.map((item) =>
          item.id === mat.id
            ? { ...item, isPublished: data.material!.isPublished }
            : item
        )
      );
    } catch {
      setError(messages.common.error);
    } finally {
      setBusyMatId(null);
    }
  };

  const handleDeleteMaterial = async (mat: SavedMaterialItem) => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`${messages.common.delete} "${mat.title}"?`)
    ) {
      return;
    }
    setBusyMatId(mat.id);
    setError(null);
    try {
      const res = await fetch(`/api/materials/${encodeURIComponent(mat.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? messages.common.error);
        return;
      }
      setMaterials((prev) => prev.filter((item) => item.id !== mat.id));
    } catch {
      setError(messages.common.error);
    } finally {
      setBusyMatId(null);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto flex max-w-6xl items-center justify-center gap-2 px-4 py-20 text-sm font-semibold text-[var(--nola-ink-secondary)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--nola-primary)]" aria-hidden="true" />
        <span>{messages.common.loading}</span>
      </div>
    );
  }

  // Unauthenticated Teacher Prompt
  if (!teacher) {
    return (
      <div className="mx-auto max-w-lg px-4 py-14 sm:px-6">
        <div className="nola-card p-6 text-center sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]">
            <GraduationCap className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="font-editorial mt-4 text-2xl font-normal text-[var(--nola-ink)]">
            {messages.auth.teacherLoginTitle}
          </h1>
          <p className="mt-2 text-sm text-[var(--nola-ink-secondary)]">
            {messages.auth.demoTeacherHint}
          </p>

          {error && (
            <p
              role="alert"
              className="mt-4 rounded-xl border border-[var(--nola-danger)]/30 bg-[var(--nola-danger-soft)] p-3 text-sm font-semibold text-[var(--nola-danger)]"
            >
              {error}
            </p>
          )}

          <div className="mt-6 flex flex-col gap-3">
            <button
              type="button"
              onClick={() => void handleDemoTeacherLogin()}
              disabled={demoLoading}
              className="nola-btn-primary w-full"
            >
              {demoLoading ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{messages.auth.demoLoginButton}</span>
            </button>

            <Link href="/login" className="nola-btn-secondary w-full">
              {messages.auth.loginButton} / {messages.auth.registerButton}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6">
      {/* Header */}
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--nola-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--nola-primary-ink)]">
            <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {messages.roles.teacher}: {teacher.name}
            </span>
          </span>
          <h1 className="font-editorial mt-2 text-2xl font-normal tracking-tight text-[var(--nola-ink)] sm:text-3xl">
            {messages.classes.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--nola-ink-secondary)]">
            {teacher.email}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setNewClassLang(lang);
            setCreateError(null);
            setCreateOpen(true);
          }}
          className="nola-btn-primary shrink-0"
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
          <span>{messages.classes.createClass}</span>
        </button>
      </header>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[var(--nola-danger)]/30 bg-[var(--nola-danger-soft)] p-3 text-sm font-semibold text-[var(--nola-danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Classes Grid */}
      <section aria-labelledby="teacher-classes-heading">
        <h2 id="teacher-classes-heading" className="sr-only">
          {messages.classes.title}
        </h2>

        {classes.length === 0 ? (
          <div className="nola-card p-8 text-center">
            <p className="text-sm text-[var(--nola-ink-secondary)]">
              {messages.common.noData}
            </p>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="nola-btn-primary mt-4"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{messages.classes.createClass}</span>
            </button>
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {classes.map((cls) => (
              <article
                key={cls.id}
                className="nola-card flex flex-col justify-between p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-lg font-extrabold text-[var(--nola-ink)]">
                        {cls.name}
                      </h3>
                      {cls.description && (
                        <p className="mt-1 line-clamp-2 text-xs text-[var(--nola-ink-secondary)]">
                          {cls.description}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 rounded-lg border border-[var(--nola-primary)]/30 bg-[var(--nola-primary-soft)] px-2.5 py-1 font-mono text-xs font-extrabold tracking-wider text-[var(--nola-primary-ink)]">
                      {cls.classCode}
                    </span>
                  </div>

                  {/* Badges */}
                  <div className="mt-4 flex flex-wrap items-center gap-1.5 text-xs font-bold">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--nola-surface-subtle)] px-2.5 py-1 text-[var(--nola-ink-secondary)] uppercase">
                      <Globe className="h-3.5 w-3.5 text-[var(--nola-primary)]" aria-hidden="true" />
                      {cls.language}
                    </span>
                    <span aria-hidden="true" className="whitespace-pre text-[var(--nola-border-strong)]"> · </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--nola-surface-subtle)] px-2.5 py-1 text-[var(--nola-ink-secondary)] tabular-nums">
                      <Users className="h-3.5 w-3.5 text-[var(--nola-primary)]" aria-hidden="true" />
                      {t('classes.studentsCount', { count: cls.studentCount })}
                    </span>
                    {cls.activeSessionId && (
                      <>
                        <span aria-hidden="true" className="whitespace-pre text-[var(--nola-border-strong)]"> · </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--nola-success-soft)] px-2.5 py-1 text-[var(--nola-success)]">
                          {messages.classes.activeSession}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Class Actions */}
                <div className="mt-5 space-y-2 border-t border-[var(--nola-border)] pt-4">
                  <div className="flex gap-2">
                    <Link
                      href={`/teacher/class/${encodeURIComponent(cls.id)}`}
                      className="nola-btn-primary flex-1 text-xs sm:text-sm"
                    >
                      <Presentation className="h-4 w-4" aria-hidden="true" />
                      <span>{messages.classes.openWhiteboard}</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() =>
                        setQrClass({
                          name: cls.name,
                          code: cls.classCode,
                          studentCount: cls.studentCount,
                        })
                      }
                      aria-label={`${messages.classes.showQr}: ${cls.name}`}
                      className="nola-btn-secondary shrink-0 px-3 text-xs"
                    >
                      <QrCode className="h-4 w-4" aria-hidden="true" />
                      <span>QR</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Link
                      href={`/teacher/dashboard?classId=${encodeURIComponent(cls.id)}`}
                      className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-3 py-1.5 text-xs font-bold text-[var(--nola-ink-secondary)] transition-colors hover:border-[var(--nola-primary)] hover:text-[var(--nola-primary-ink)]"
                    >
                      <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{messages.nav.dashboard}</span>
                    </Link>
                    <Link
                      href={`/teacher/challenges?classId=${encodeURIComponent(cls.id)}`}
                      className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-3 py-1.5 text-xs font-bold text-[var(--nola-ink-secondary)] transition-colors hover:border-[var(--nola-primary)] hover:text-[var(--nola-primary-ink)]"
                    >
                      <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{messages.nav.challenges}</span>
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Saved Materials List */}
      <section aria-labelledby="saved-materials-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-[var(--nola-primary)]" aria-hidden="true" />
            <h2
              id="saved-materials-heading"
              className="font-editorial text-xl font-normal text-[var(--nola-ink)]"
            >
              {messages.materials.title}
            </h2>
          </div>
          <span className="rounded-full bg-[var(--nola-surface-subtle)] px-3 py-1 text-xs font-bold text-[var(--nola-ink-secondary)] tabular-nums">
            {materials.length}
          </span>
        </div>

        {materials.length === 0 ? (
          <div className="nola-card p-6 text-center text-sm text-[var(--nola-ink-muted)]">
            {messages.materials.noMaterials}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {materials.map((mat) => {
              const isBusy = busyMatId === mat.id;
              return (
                <article
                  key={mat.id}
                  className="nola-card flex flex-col justify-between p-4 sm:p-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-extrabold text-[var(--nola-ink)]">
                        {mat.title}
                      </h3>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[0.7rem] font-bold ${
                          mat.isPublished
                            ? 'bg-[var(--nola-success-soft)] text-[var(--nola-success)]'
                            : 'bg-[var(--nola-surface-subtle)] text-[var(--nola-ink-muted)]'
                        }`}
                      >
                        {mat.isPublished
                          ? messages.materials.publishedBadge
                          : messages.materials.draftBadge}
                      </span>
                    </div>

                    {mat.summary && (
                      <p className="mt-1 line-clamp-2 text-xs text-[var(--nola-ink-secondary)]">
                        {mat.summary}
                      </p>
                    )}

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--nola-ink-muted)]">
                      <span className="rounded bg-[var(--nola-surface-subtle)] px-2 py-0.5 font-bold uppercase text-[var(--nola-ink-secondary)]">
                        {mat.language}
                      </span>
                      <span aria-hidden="true" className="whitespace-pre text-[var(--nola-border-strong)]"> · </span>
                      <span className="tabular-nums">
                        {new Date(mat.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--nola-border)] pt-3">
                    <Link
                      href={`/materials/${encodeURIComponent(mat.shareToken)}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--nola-primary-soft)] px-3 py-1.5 text-xs font-bold text-[var(--nola-primary-ink)] hover:bg-[var(--nola-primary)] hover:text-white"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{messages.materials.openMaterial}</span>
                    </Link>

                    <button
                      type="button"
                      onClick={() => void handleCopyShareLink(mat)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-1.5 text-xs font-bold text-[var(--nola-ink)] hover:border-[var(--nola-primary)]"
                    >
                      {copiedMatId === mat.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[var(--nola-success)]" aria-hidden="true" />
                          <span>{messages.common.copied}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{messages.materials.copyReadOnlyLink}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleTogglePublishMaterial(mat)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-3 py-1.5 text-xs font-bold text-[var(--nola-ink-secondary)] hover:border-[var(--nola-primary)] hover:text-[var(--nola-ink)] disabled:opacity-50"
                    >
                      <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {mat.isPublished
                          ? messages.materials.unpublishFromMading
                          : messages.materials.publishToMading}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDeleteMaterial(mat)}
                      aria-label={`${messages.common.delete}: ${mat.title}`}
                      className="ml-auto inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-[var(--nola-danger)] hover:bg-[var(--nola-danger-soft)] disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Create New Class Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-class-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="nola-card w-full max-w-md p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="create-class-title"
                className="text-lg font-extrabold text-[var(--nola-ink)]"
              >
                {messages.classes.createClass}
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label={messages.common.close}
                className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--nola-ink-secondary)] hover:bg-[var(--nola-surface-subtle)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleCreateClass(e)}
              className="mt-4 space-y-4"
            >
              {createError && (
                <p
                  role="alert"
                  className="rounded-xl border border-[var(--nola-danger)]/30 bg-[var(--nola-danger-soft)] p-2.5 text-xs font-semibold text-[var(--nola-danger)]"
                >
                  {createError}
                </p>
              )}

              <div>
                <label
                  htmlFor="new-class-name"
                  className="block text-sm font-bold text-[var(--nola-ink)]"
                >
                  {messages.classes.className}
                </label>
                <input
                  id="new-class-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  placeholder="Contoh: Bahasa Jerman 11B"
                  className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-sm text-[var(--nola-ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="new-class-desc"
                  className="block text-sm font-bold text-[var(--nola-ink)]"
                >
                  {messages.classes.classDescription}{' '}
                  <span className="font-normal text-[var(--nola-ink-muted)]">
                    ({messages.common.optional})
                  </span>
                </label>
                <textarea
                  id="new-class-desc"
                  rows={2}
                  maxLength={400}
                  value={newClassDesc}
                  onChange={(e) => setNewClassDesc(e.target.value)}
                  className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2 text-sm text-[var(--nola-ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="new-class-lang"
                  className="block text-sm font-bold text-[var(--nola-ink)]"
                >
                  {messages.classes.targetLanguage}
                </label>
                <select
                  id="new-class-lang"
                  value={newClassLang}
                  onChange={(e) => setNewClassLang(e.target.value as LanguageCode)}
                  className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-sm text-[var(--nola-ink)]"
                >
                  {SUPPORTED_LANGUAGES.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.nativeLabel}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="nola-btn-secondary"
                >
                  {messages.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={creatingClass || newClassName.trim().length < 2}
                  className="nola-btn-primary"
                >
                  {creatingClass && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  <span>{messages.classes.createClass}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QR Code Modal */}
      {qrClass && (
        <ClassQrModal
          open={Boolean(qrClass)}
          onClose={() => setQrClass(null)}
          className={qrClass.name}
          classCode={qrClass.code}
          qrDataUrl={qrClass.qrDataUrl}
          presentCount={qrClass.studentCount}
        />
      )}
    </div>
  );
}
