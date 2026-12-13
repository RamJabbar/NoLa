'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  X,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n';
import { useI18n } from '@/components/I18nProvider';
import type { BoardElement, LanguageCode } from '@/types';

export interface SaveMaterialModalProps {
  open: boolean;
  onClose: () => void;
  classId: string;
  sessionId?: string | null;
  defaultLanguage: LanguageCode;
  boardElements: BoardElement[];
  onSaved?: (material: { id: string; shareToken: string; title: string }) => void;
}

export function SaveMaterialModal({
  open,
  onClose,
  classId,
  sessionId,
  defaultLanguage,
  boardElements,
  onSaved,
}: SaveMaterialModalProps) {
  const { messages } = useI18n();

  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [language, setLanguage] = useState<LanguageCode>(defaultLanguage);
  const [publishToMading, setPublishToMading] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMaterial, setSavedMaterial] = useState<{
    id: string;
    shareToken: string;
    title: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setLanguage(defaultLanguage);
      setError(null);
      setSavedMaterial(null);
      setCopied(false);
    }
  }, [open, defaultLanguage]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const shareUrl =
    savedMaterial && typeof window !== 'undefined'
      ? `${window.location.origin}/app/materials/${encodeURIComponent(savedMaterial.shareToken)}`
      : savedMaterial
        ? `/app/materials/${encodeURIComponent(savedMaterial.shareToken)}`
        : '';

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!title.trim()) return;

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/materials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          classId,
          sessionId: sessionId ?? undefined,
          title: title.trim(),
          summary: summary.trim(),
          language,
          boardElements,
          publishToMading,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        material?: { id: string; shareToken: string; title: string };
      };

      if (!res.ok || !data.material) {
        setError(data.error ?? messages.common.error);
        return;
      }

      setSavedMaterial(data.material);
      setTitle('');
      setSummary('');
      setPublishToMading(false);
      onSaved?.(data.material);
    } catch {
      setError(messages.common.error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-material-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="nola-card w-full max-w-lg p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]">
              <BookmarkPlus className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="save-material-title"
                className="text-lg font-extrabold text-[var(--nola-ink)]"
              >
                {messages.materials.saveMaterial}
              </h2>
              <p className="text-xs text-[var(--nola-ink-muted)]">
                {boardElements.length} {messages.whiteboard.title.toLowerCase()}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={messages.common.close}
            className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--nola-ink-secondary)] hover:bg-[var(--nola-surface-subtle)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {savedMaterial ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--nola-success)]/35 bg-[var(--nola-success-soft)] p-3.5 text-sm text-[var(--nola-ink)]">
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-[var(--nola-success)]"
                aria-hidden="true"
              />
              <div>
                <p className="font-bold text-[var(--nola-success)]">
                  {messages.materials.savedSuccess}
                </p>
                <p className="mt-0.5 font-semibold">{savedMaterial.title}</p>
              </div>
            </div>

            <div>
              <p className="text-xs font-bold text-[var(--nola-ink-secondary)]">
                {messages.materials.shareLinkTitle}
              </p>
              <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-2">
                <input
                  type="text"
                  readOnly
                  value={shareUrl}
                  aria-label={messages.materials.shareLinkTitle}
                  className="w-full bg-transparent px-2 font-mono text-xs text-[var(--nola-ink-secondary)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--nola-primary)] px-3 py-1.5 text-xs font-bold text-white hover:bg-[var(--nola-primary-hover)]"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{messages.common.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{messages.materials.copyReadOnlyLink}</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <Link
                href={`/app/materials/${encodeURIComponent(savedMaterial.shareToken)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="nola-btn-secondary"
              >
                <ExternalLink className="h-4 w-4" aria-hidden="true" />
                <span>{messages.materials.openMaterial}</span>
              </Link>
              <button type="button" onClick={onClose} className="nola-btn-primary">
                {messages.common.close}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[var(--nola-danger)]/35 bg-[var(--nola-danger-soft)] p-3 text-sm font-semibold text-[var(--nola-danger)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="material-title"
                className="block text-sm font-bold text-[var(--nola-ink)]"
              >
                {messages.materials.materialTitleLabel}
              </label>
              <input
                id="material-title"
                type="text"
                required
                minLength={2}
                maxLength={150}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Contoh: Siklus Air & Kosakata Alam"
                className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-sm text-[var(--nola-ink)]"
              />
            </div>

            <div>
              <label
                htmlFor="material-summary"
                className="block text-sm font-bold text-[var(--nola-ink)]"
              >
                {messages.materials.materialSummaryLabel}{' '}
                <span className="font-normal text-[var(--nola-ink-muted)]">
                  ({messages.common.optional})
                </span>
              </label>
              <textarea
                id="material-summary"
                rows={2}
                maxLength={1000}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2 text-sm text-[var(--nola-ink)]"
              />
            </div>

            <div>
              <label
                htmlFor="material-language"
                className="block text-sm font-bold text-[var(--nola-ink)]"
              >
                {messages.common.language}
              </label>
              <select
                id="material-language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-sm text-[var(--nola-ink)]"
              >
                {SUPPORTED_LANGUAGES.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.nativeLabel}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-3 text-sm font-semibold text-[var(--nola-ink)]">
              <input
                type="checkbox"
                checked={publishToMading}
                onChange={(e) => setPublishToMading(e.target.checked)}
                className="h-4 w-4 accent-[var(--nola-primary)]"
              />
              <span>{messages.materials.publishToMading}</span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} className="nola-btn-secondary">
                {messages.common.cancel}
              </button>
              <button
                type="submit"
                disabled={submitting || !title.trim()}
                className="nola-btn-primary"
              >
                {submitting && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                <span>{messages.common.save}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
