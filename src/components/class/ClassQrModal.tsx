'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, QrCode, Users, X } from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';

export interface ClassQrModalProps {
  open: boolean;
  onClose: () => void;
  className: string;
  classCode: string;
  qrDataUrl?: string;
  presentCount?: number;
}

export function ClassQrModal({
  open,
  onClose,
  className,
  classCode,
  qrDataUrl,
  presentCount,
}: ClassQrModalProps) {
  const { messages, t } = useI18n();
  const [joinUrl, setJoinUrl] = useState('');
  const [generatedQr, setGeneratedQr] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const url = `${window.location.origin}/app/join?code=${encodeURIComponent(classCode)}`;
    setJoinUrl(url);

    if (!qrDataUrl) {
      QRCode.toDataURL(url, {
        width: 260,
        margin: 2,
        color: { dark: '#0f172a', light: '#ffffff' },
      })
        .then((dataUrl) => setGeneratedQr(dataUrl))
        .catch(() => setGeneratedQr(null));
    } else {
      setGeneratedQr(null);
    }
  }, [open, classCode, qrDataUrl]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const displayQr = qrDataUrl || generatedQr;

  const copyText = async (text: string, type: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2000);
      } else {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      }
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="class-qr-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="nola-card relative w-full max-w-md p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]">
              <QrCode className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="class-qr-modal-title"
                className="text-lg font-extrabold text-[var(--nola-ink)]"
              >
                {className}
              </h2>
              <p className="text-xs text-[var(--nola-ink-muted)]">
                {messages.auth.joinClassSubtitle}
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

        {/* Large Class Code */}
        <div className="mt-5 rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-4 text-center">
          <p className="text-xs font-bold tracking-wider text-[var(--nola-ink-muted)] uppercase">
            {messages.classes.classCode}
          </p>
          <div className="mt-1 flex items-center justify-center gap-2">
            <span className="font-mono text-3xl font-extrabold tracking-[0.2em] text-[var(--nola-primary-ink)] sm:text-4xl">
              {classCode}
            </span>
            <button
              type="button"
              onClick={() => void copyText(classCode, 'code')}
              aria-label={messages.classes.copyCode}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface)] text-[var(--nola-ink-secondary)] hover:border-[var(--nola-primary)] hover:text-[var(--nola-primary)]"
            >
              {copiedCode ? (
                <Check className="h-4 w-4 text-[var(--nola-success)]" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* QR Code */}
        <div className="mt-4 flex flex-col items-center">
          {displayQr ? (
            <div className="rounded-2xl border border-[var(--nola-border)] bg-white p-3 shadow-xs">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={displayQr}
                alt={`QR ${classCode}`}
                width={220}
                height={220}
                className="h-52 w-52"
              />
            </div>
          ) : (
            <div className="flex h-52 w-52 items-center justify-center rounded-2xl border border-dashed border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] text-xs text-[var(--nola-ink-muted)]">
              {messages.common.loading}
            </div>
          )}

          {typeof presentCount === 'number' && (
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--nola-success-soft)] px-3 py-1 text-xs font-bold text-[var(--nola-success)]">
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t('attendance.presentCount', { count: presentCount })}</span>
            </div>
          )}
        </div>

        {/* Join Link Copy */}
        {joinUrl && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-2">
            <input
              type="text"
              readOnly
              value={joinUrl}
              aria-label={messages.auth.scanQrHint}
              className="w-full bg-transparent px-2 font-mono text-xs text-[var(--nola-ink-secondary)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void copyText(joinUrl, 'link')}
              className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--nola-primary)] px-3 py-1.5 text-xs font-bold text-white hover:bg-[var(--nola-primary-hover)]"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{messages.common.copied}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{messages.common.copy}</span>
                </>
              )}
            </button>
          </div>
        )}

        <p className="mt-3 text-center text-xs text-[var(--nola-ink-muted)]">
          {messages.auth.noEmailNotice}
        </p>
      </div>
    </div>
  );
}
