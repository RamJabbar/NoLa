'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Calendar,
  Check,
  Copy,
  Download,
  Eye,
  FileDown,
  GraduationCap,
  Home,
  RefreshCw,
  User,
} from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';
import { WhiteboardCanvas } from '@/components/whiteboard/WhiteboardCanvas';
import { exportBoardToPdf, exportBoardToPng } from '@/lib/export-board';
import type { BoardElement, LanguageCode } from '@/types';

interface SharedMaterialData {
  id: string;
  title: string;
  summary: string;
  language: LanguageCode;
  boardElements: BoardElement[];
  className: string;
  teacherName: string;
  createdAt: string;
  updatedAt: string;
}

const LANG_LABEL: Record<LanguageCode, string> = {
  id: 'ID • Indonesia',
  en: 'EN • English',
  de: 'DE • Deutsch',
};

const DATE_LOCALE: Record<LanguageCode, string> = {
  id: 'id-ID',
  en: 'en-US',
  de: 'de-DE',
};

export default function SharedMaterialPage() {
  const params = useParams<{ token: string }>();
  const token = typeof params?.token === 'string' ? params.token : '';
  const { lang, messages } = useI18n();

  const [material, setMaterial] = useState<SharedMaterialData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const loadMaterial = useCallback(async () => {
    if (!token) {
      setError('Tautan materi tidak valid.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/materials/share/${encodeURIComponent(token)}`, {
        method: 'GET',
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as {
        material?: SharedMaterialData;
        error?: string;
      };

      if (!res.ok || !data.material) {
        throw new Error(
          data.error || 'Materi tidak ditemukan atau tautan sudah tidak berlaku.'
        );
      }

      setMaterial(data.material);
    } catch (err) {
      setMaterial(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat materi. Periksa koneksi internet Anda.'
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadMaterial();
  }, [loadMaterial]);

  const handleCopyLink = async () => {
    if (typeof window === 'undefined') return;
    const url = window.location.href;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  const handleExportPng = () => {
    if (!material) return;
    setExportError(null);
    try {
      exportBoardToPng(material.boardElements, material.title);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Gagal mengekspor PNG.'
      );
    }
  };

  const handleExportPdf = () => {
    if (!material) return;
    setExportError(null);
    try {
      exportBoardToPdf(material.boardElements, material.title);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Gagal mengekspor PDF.'
      );
    }
  };

  const formattedDate = material?.createdAt
    ? new Date(material.createdAt).toLocaleDateString(DATE_LOCALE[lang] ?? 'id-ID', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : '';

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
      {/* Top breadcrumb / quick links */}
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface)] px-3 py-1.5 text-sm font-semibold text-[var(--nola-ink)] hover:border-[var(--nola-primary)] hover:text-[var(--nola-primary)]"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            <span>{messages.nav.home}</span>
          </Link>
          <Link
            href="/app/mading"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface)] px-3 py-1.5 text-sm font-semibold text-[var(--nola-ink)] hover:border-[var(--nola-primary)] hover:text-[var(--nola-primary)]"
          >
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            <span>{messages.nav.mading}</span>
          </Link>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nola-border-strong)] bg-[var(--nola-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--nola-primary-ink)]">
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Baca Saja / Read-Only</span>
        </span>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div
          className="space-y-4"
          role="status"
          aria-live="polite"
          aria-label={messages.common.loading}
        >
          <div className="nola-card p-5 animate-pulse space-y-3">
            <div className="h-6 w-48 rounded bg-[var(--nola-surface-subtle)]" />
            <div className="h-8 w-2/3 rounded bg-[var(--nola-surface-subtle)]" />
            <div className="flex gap-3">
              <div className="h-4 w-32 rounded bg-[var(--nola-surface-subtle)]" />
              <div className="h-4 w-32 rounded bg-[var(--nola-surface-subtle)]" />
            </div>
          </div>
          <div className="h-[60vh] min-h-[400px] rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] animate-pulse" />
        </div>
      )}

      {/* Error / Not Found State */}
      {!loading && error && (
        <section
          role="alert"
          className="nola-card mx-auto max-w-xl p-6 text-center space-y-4"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--nola-danger-soft)] text-[var(--nola-danger)]">
            <AlertCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold text-[var(--nola-ink)]">
            {messages.common.error}
          </h1>
          <p className="text-sm text-[var(--nola-ink-secondary)]">{error}</p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => void loadMaterial()}
              className="nola-btn-primary"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>{messages.common.retry}</span>
            </button>
            <Link href="/app/mading" className="nola-btn-secondary">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>{messages.nav.mading}</span>
            </Link>
          </div>
        </section>
      )}

      {/* Loaded Material */}
      {!loading && material && (
        <div className="space-y-4">
          <header className="nola-card p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-md bg-[var(--nola-ink)] px-2.5 py-0.5 text-xs font-bold uppercase text-white">
                    {LANG_LABEL[material.language] ?? material.language.toUpperCase()}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--nola-accent-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--nola-accent)]">
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{messages.materials.readOnlyBanner}</span>
                  </span>
                </div>

                <h1 className="font-editorial text-2xl font-normal tracking-tight text-[var(--nola-ink)] sm:text-3xl break-words">
                  {material.title}
                </h1>

                {material.summary && (
                  <p className="max-w-3xl text-sm leading-relaxed text-[var(--nola-ink-secondary)]">
                    {material.summary}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-1 text-xs font-medium text-[var(--nola-ink-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <GraduationCap
                      className="h-4 w-4 text-[var(--nola-primary)]"
                      aria-hidden="true"
                    />
                    <span>{material.className}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <User
                      className="h-4 w-4 text-[var(--nola-primary)]"
                      aria-hidden="true"
                    />
                    <span>{material.teacherName}</span>
                  </span>
                  {formattedDate && (
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar
                        className="h-4 w-4 text-[var(--nola-primary)]"
                        aria-hidden="true"
                      />
                      <time dateTime={material.createdAt}>{formattedDate}</time>
                    </span>
                  )}
                </div>
              </div>

              {/* Action Buttons: Export PNG, Export PDF, Copy Link */}
              <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleExportPng}
                  className="nola-btn-primary"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>{messages.materials.exportPng}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  className="nola-btn-secondary"
                >
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  <span>{messages.materials.exportPdf}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="nola-btn-secondary"
                  aria-live="polite"
                >
                  {copied ? (
                    <>
                      <Check
                        className="h-4 w-4 text-[var(--nola-success)]"
                        aria-hidden="true"
                      />
                      <span className="text-[var(--nola-success)]">
                        {messages.materials.linkCopied}
                      </span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      <span>{messages.materials.copyReadOnlyLink}</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {exportError && (
              <p
                role="alert"
                className="mt-3 rounded-lg bg-[var(--nola-danger-soft)] px-3 py-2 text-xs font-medium text-[var(--nola-danger)]"
              >
                {exportError}
              </p>
            )}
          </header>

          {/* Interactive Read-Only Pan/Zoom Whiteboard Canvas */}
          <section aria-label={material.title}>
            <WhiteboardCanvas
              elements={material.boardElements}
              editable={false}
              heightClass="h-[68vh] min-h-[440px]"
            />
          </section>
        </div>
      )}
    </div>
  );
}
