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
  Search,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';
import { ClassQrModal } from '@/components/class/ClassQrModal';
import { OfflineModePanel } from '@/components/offline/OfflineModePanel';
import { ensureOfflineSession } from '@/lib/offline/session-sync';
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
  const [offlineFallback, setOfflineFallback] = useState(false);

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
  const [copiedClassId, setCopiedClassId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [busyMatId, setBusyMatId] = useState<string | null>(null);

  // Delete class modal state
  const [deleteTarget, setDeleteTarget] = useState<TeacherClassSummary | null>(null);
  const [deleteConfirmCode, setDeleteConfirmCode] = useState('');
  const [deletingClass, setDeletingClass] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadHub = useCallback(async () => {
    setLoading(true);
    setError(null);
    setOfflineFallback(false);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const off = await ensureOfflineSession();
        if (off.status === 'ready' && off.session.role === 'teacher') {
          setOfflineFallback(true);
          return;
        }
      }

      const meRes = await fetch('/api/auth/me', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!meRes.ok) {
        // Transient 5xx / Firebase hiccup — never kick a signed-in teacher to the login screen
        const off = await ensureOfflineSession();
        if (off.status === 'ready' && off.session.role === 'teacher') {
          setOfflineFallback(true);
          return;
        }
        setError(messages.common.error);
        return;
      }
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
      const off = await ensureOfflineSession();
      if (off.status === 'ready' && off.session.role === 'teacher') {
        setOfflineFallback(true);
        return;
      }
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
        ? `${window.location.origin}/app/materials/${encodeURIComponent(mat.shareToken)}`
        : `/app/materials/${encodeURIComponent(mat.shareToken)}`;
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

  const handleDeleteClass = async (event: FormEvent) => {
    event.preventDefault();
    if (!deleteTarget) return;
    if (deleteConfirmCode.trim().toUpperCase() !== deleteTarget.classCode.toUpperCase()) {
      setDeleteError('Kode kelas yang diketik belum sesuai.');
      return;
    }
    setDeletingClass(true);
    setDeleteError(null);
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(deleteTarget.id)}?confirmCode=${encodeURIComponent(
          deleteConfirmCode.trim().toUpperCase()
        )}`,
        {
          method: 'DELETE',
          credentials: 'same-origin',
        }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setDeleteError(data.error ?? 'Gagal menghapus kelas.');
        return;
      }
      setDeleteTarget(null);
      setDeleteConfirmCode('');
      await loadHub();
    } catch {
      setDeleteError('Gagal terhubung ke server.');
    } finally {
      setDeletingClass(false);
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

  if (offlineFallback) {
    return <OfflineModePanel role="teacher" variant="fallback" />;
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

            <Link href="/app/login" className="nola-btn-secondary w-full">
              {messages.auth.loginButton} / {messages.auth.registerButton}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const totalStudents = classes.reduce((sum, c) => sum + c.studentCount, 0);
  const activeSessionsCount = classes.filter((c) => Boolean(c.activeSessionId)).length;
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredClasses = normalizedQuery
    ? classes.filter(
        (c) =>
          c.name.toLowerCase().includes(normalizedQuery) ||
          c.classCode.toLowerCase().includes(normalizedQuery) ||
          c.description.toLowerCase().includes(normalizedQuery)
      )
    : classes;

  const handleCopyClassCode = async (cls: TeacherClassSummary) => {
    try {
      await navigator.clipboard.writeText(cls.classCode);
      setCopiedClassId(cls.id);
      setTimeout(() => {
        setCopiedClassId((prev) => (prev === cls.id ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard errors in restricted browsers
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6">
      {/* Header + Primary CTA */}
      <header className="flex flex-col justify-between gap-5 border-b border-[#E7DFD3] pb-6 sm:flex-row sm:items-end">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#FF6B1A] shadow-2xs">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            Portal Pengajar
          </span>
          <h1 className="mt-3 font-sans text-3xl font-black tracking-tight text-[#0B1A33] sm:text-4xl">
            {messages.classes.title}
          </h1>
          <p className="mt-1.5 inline-flex items-center gap-1.5 text-sm font-medium text-[#4A5568]">
            <GraduationCap className="h-4 w-4 text-[#165DFC]" aria-hidden="true" />
            <span>{teacher.name}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/app/teacher/students"
            className="nola-btn-secondary shrink-0 !px-5 !py-3 text-sm"
          >
            <Users className="h-4 w-4 text-[#165DFC]" aria-hidden="true" />
            <span>Profil Siswa</span>
          </Link>
          <button
            type="button"
            onClick={() => {
              setNewClassLang(lang);
              setCreateError(null);
              setCreateOpen(true);
            }}
            className="nola-btn-primary shrink-0 !px-6 !py-3"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{messages.classes.createClass}</span>
          </button>
        </div>
      </header>

      {/* Offline Mode (WebRTC Hotspot + QR pairing guide & quick launcher) */}
      <OfflineModePanel
        role="teacher"
        classes={classes.map((c) => ({
          id: c.id,
          name: c.name,
          classCode: c.classCode,
          language: c.language,
          activeSessionId: c.activeSessionId,
        }))}
      />

      {/* Summary KPI Strip + Quick Search */}
      {classes.length > 0 && (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-[#E7DFD3] bg-white px-4 py-3 shadow-2xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Total Kelas
              </p>
              <p className="mt-0.5 text-2xl font-black text-[#0B1A33] tabular-nums">
                {classes.length}
              </p>
            </div>
            <div className="rounded-2xl border border-[#E7DFD3] bg-white px-4 py-3 shadow-2xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Sesi Aktif
              </p>
              <p className="mt-0.5 text-2xl font-black text-emerald-700 tabular-nums">
                {activeSessionsCount}
              </p>
            </div>
            <div className="rounded-2xl border border-[#E7DFD3] bg-white px-4 py-3 shadow-2xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Total Siswa
              </p>
              <p className="mt-0.5 text-2xl font-black text-[#165DFC] tabular-nums">
                {totalStudents}
              </p>
            </div>
            <div className="rounded-2xl border border-[#E7DFD3] bg-white px-4 py-3 shadow-2xs">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                Materi
              </p>
              <p className="mt-0.5 text-2xl font-black text-[#FF6B1A] tabular-nums">
                {materials.length}
              </p>
            </div>
          </div>

          <div className="relative w-full lg:w-72">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari kelas atau kode..."
              aria-label="Cari kelas atau kode"
              className="h-11 w-full rounded-full border border-[#E7DFD3] bg-white pl-10 pr-4 text-sm text-[#0B1A33] placeholder:text-[#64748B] shadow-2xs focus:border-[#165DFC] focus:outline-none"
            />
          </div>
        </div>
      )}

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
          <div className="nola-card p-10 text-center">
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
        ) : filteredClasses.length === 0 ? (
          <div className="nola-card p-8 text-center">
            <p className="text-sm text-[#4A5568]">
              Tidak ada kelas yang cocok dengan pencarian “{searchQuery}”.
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="nola-btn-secondary mt-3 !text-xs"
            >
              Reset pencarian
            </button>
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
            {filteredClasses.map((cls) => {
              const isCodeCopied = copiedClassId === cls.id;
              return (
                <article
                  key={cls.id}
                  className="nola-card-interactive relative flex flex-col justify-between overflow-hidden p-6"
                >
                  {/* Subtle top accent bar */}
                  <div
                    className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#FF6B1A] via-[#FF6B1A]/70 to-[#165DFC]"
                    aria-hidden="true"
                  />

                  <div>
                    {/* Top Metadata Row: Status + Lang + Quick-Copy Code */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        {cls.activeSessionId ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200/70">
                            <span className="relative flex h-2 w-2">
                              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                            </span>
                            {messages.classes.activeSession}
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-[#F7F1E6] px-2.5 py-1 text-[11px] font-semibold text-[#64748B]">
                            Siap Dimulai
                          </span>
                        )}

                        <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF4FF] px-2.5 py-1 text-[11px] font-bold uppercase text-[#165DFC]">
                          <Globe className="h-3 w-3" aria-hidden="true" />
                          {cls.language}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleCopyClassCode(cls)}
                        title="Salin kode kelas"
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#FF6B1A]/30 bg-[#FFF3EB] px-3 py-1 font-mono text-xs font-extrabold tracking-wider text-[#B94100] transition hover:bg-[#FF6B1A] hover:text-white"
                      >
                        <span>{cls.classCode}</span>
                        {isCodeCopied ? (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3 w-3 opacity-75" aria-hidden="true" />
                        )}
                      </button>
                    </div>

                    {/* Class Title & Description */}
                    <h3 className="mt-4 font-sans text-xl font-extrabold leading-snug tracking-tight text-[#0B1A33] [overflow-wrap:anywhere]">
                      {cls.name}
                    </h3>
                    {cls.description && (
                      <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-[#4A5568]">
                        {cls.description}
                      </p>
                    )}

                    {/* Student Count & Active Session Title */}
                    <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-semibold text-[#64748B]">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FBF6EE] px-2.5 py-1 text-[#0B1A33] tabular-nums">
                        <Users className="h-3.5 w-3.5 text-[#FF6B1A]" aria-hidden="true" />
                        {t('classes.studentsCount', { count: cls.studentCount })}
                      </span>
                      {cls.activeSessionTitle && (
                        <span className="truncate text-[#64748B]">
                          <span className="hidden sm:inline" aria-hidden="true">· </span>
                          {cls.activeSessionTitle}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Class Actions */}
                  <div className="mt-6 space-y-2.5 border-t border-[#E7DFD3] pt-4">
                    <div className="flex gap-2">
                      <Link
                        href={`/app/teacher/class/${encodeURIComponent(cls.id)}`}
                        className="nola-btn-primary flex-1 !text-xs sm:!text-sm"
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
                        className="nola-btn-secondary shrink-0 !px-3.5 !text-xs"
                      >
                        <QrCode className="h-4 w-4 text-[#FF6B1A]" aria-hidden="true" />
                        <span>QR</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <Link
                        href={`/app/teacher/dashboard?classId=${encodeURIComponent(cls.id)}`}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#E7DFD3] bg-[#FBF6EE]/80 px-3 text-xs font-bold text-[#4A5568] transition hover:border-[#165DFC]/40 hover:bg-[#EEF4FF] hover:text-[#165DFC] sm:min-h-0 sm:h-9"
                      >
                        <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{messages.nav.dashboard}</span>
                      </Link>
                      <Link
                        href={`/app/teacher/challenges?classId=${encodeURIComponent(cls.id)}`}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#E7DFD3] bg-[#FBF6EE]/80 px-3 text-xs font-bold text-[#4A5568] transition hover:border-[#FF6B1A]/40 hover:bg-[#FFF3EB] hover:text-[#B94100] sm:min-h-0 sm:h-9"
                      >
                        <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{messages.nav.challenges}</span>
                      </Link>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setDeleteTarget(cls);
                        setDeleteConfirmCode('');
                        setDeleteError(null);
                      }}
                      className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-full border border-red-200/80 bg-red-50/50 px-3 text-[11px] font-bold text-red-700 transition hover:border-red-300 hover:bg-red-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Hapus Kelas</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Saved Materials List */}
      <section aria-labelledby="saved-materials-heading" className="space-y-4 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DFD3] pb-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FFF3EB] text-[#FF6B1A]">
              <BookOpen className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2
              id="saved-materials-heading"
              className="font-sans text-xl font-extrabold tracking-tight text-[#0B1A33]"
            >
              {messages.materials.title}
            </h2>
          </div>
          <span className="rounded-full border border-[#E7DFD3] bg-white px-3 py-1 text-xs font-extrabold text-[#0B1A33] tabular-nums shadow-2xs">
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
                  className="nola-card-interactive flex flex-col justify-between p-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-extrabold text-[#0B1A33]">
                        {mat.title}
                      </h3>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          mat.isPublished
                            ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70'
                            : 'bg-[#F7F1E6] text-[#64748B]'
                        }`}
                      >
                        {mat.isPublished
                          ? messages.materials.publishedBadge
                          : messages.materials.draftBadge}
                      </span>
                    </div>

                    {mat.summary && (
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#4A5568]">
                        {mat.summary}
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                      <span className="rounded-full bg-[#EEF4FF] px-2.5 py-0.5 text-[11px] font-bold uppercase text-[#165DFC]">
                        {mat.language}
                      </span>
                      <span className="tabular-nums">
                        {new Date(mat.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#E7DFD3] pt-3.5">
                    <Link
                      href={`/app/materials/${encodeURIComponent(mat.shareToken)}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#FFF3EB] px-3.5 text-xs font-bold text-[#B94100] transition hover:bg-[#FF6B1A] hover:text-white"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{messages.materials.openMaterial}</span>
                    </Link>

                    <button
                      type="button"
                      onClick={() => void handleCopyShareLink(mat)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-white px-3.5 text-xs font-bold text-[#0B1A33] transition hover:border-[#165DFC]/40 hover:bg-[#EEF4FF] hover:text-[#165DFC]"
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
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-[#FBF6EE] px-3.5 text-xs font-bold text-[#4A5568] transition hover:border-[#0B1A33]/30 hover:text-[#0B1A33] disabled:opacity-50"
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
                      className="ml-auto inline-flex h-9 w-9 items-center justify-center rounded-full text-red-600 transition hover:bg-red-50 disabled:opacity-50"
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
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="nola-sheet-up max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl border-t-2 border-[var(--nola-border)] bg-[var(--nola-surface)] px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:max-w-md sm:rounded-3xl sm:border-2 sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#D5CBBF] sm:hidden" aria-hidden="true" />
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

      {/* Delete Class Confirmation Modal */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-class-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
        >
          <div className="nola-card w-full max-w-md space-y-4 p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="delete-class-title"
                  className="font-sans text-lg font-extrabold text-red-700"
                >
                  Hapus Kelas Permanen
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#4A5568]">
                  Tindakan ini akan menghapus kelas{' '}
                  <strong className="text-[#0B1A33]">{deleteTarget.name}</strong> beserta{' '}
                  <strong>{deleteTarget.studentCount} siswa di kelas ini</strong>, semua sesi
                  papan tulis, kuis, tantangan, presensi, dan materi kelas. Akun siswa global
                  tetap aman.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg p-1 text-[#64748B] hover:bg-[#F7F1E6] hover:text-[#0B1A33]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleDeleteClass(e)} className="space-y-4">
              <div>
                <label
                  htmlFor="confirm-delete-code"
                  className="block text-xs font-bold text-[#0B1A33]"
                >
                  Ketik kode kelas{' '}
                  <span className="rounded bg-red-50 px-1.5 py-0.5 font-mono text-red-700">
                    {deleteTarget.classCode}
                  </span>{' '}
                  untuk konfirmasi:
                </label>
                <input
                  id="confirm-delete-code"
                  type="text"
                  autoFocus
                  value={deleteConfirmCode}
                  onChange={(e) => setDeleteConfirmCode(e.target.value.toUpperCase())}
                  placeholder={deleteTarget.classCode}
                  className="mt-1.5 block w-full rounded-xl border border-red-200 bg-white px-3.5 py-2.5 font-mono text-sm font-bold uppercase tracking-wider text-[#0B1A33] focus:border-red-500 focus:outline-none"
                />
              </div>

              {deleteError && (
                <p role="alert" className="text-xs font-semibold text-red-700">
                  {deleteError}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={deletingClass}
                  onClick={() => setDeleteTarget(null)}
                  className="nola-btn-secondary"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    deletingClass ||
                    deleteConfirmCode.trim().toUpperCase() !==
                      deleteTarget.classCode.toUpperCase()
                  }
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-red-600 px-5 text-sm font-extrabold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {deletingClass ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  <span>Hapus Permanen</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
