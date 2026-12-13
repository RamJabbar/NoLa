'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  GraduationCap,
  KeyRound,
  Loader2,
  QrCode,
  ShieldCheck,
  User,
} from 'lucide-react';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';

function JoinClassForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { messages } = useI18n();

  const initialCode = (searchParams.get('code') ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);

  const [classCode, setClassCode] = useState(initialCode);
  const [nickname, setNickname] = useState('');
  const [pin, setPin] = useState('');
  const [pinRequired, setPinRequired] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const queryCode = (searchParams.get('code') ?? '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 12);
    if (queryCode) {
      setClassCode(queryCode);
    }
  }, [searchParams]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const cleanCode = classCode.trim().toUpperCase();
      const res = await fetch('/api/auth/student/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          classCode: cleanCode,
          nickname: nickname.trim(),
          pin: pin.trim() || undefined,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        requiresPin?: boolean;
        classCode?: string;
      };

      if (!res.ok) {
        if (data.requiresPin) {
          setPinRequired(true);
        }
        setError(data.error ?? messages.auth.invalidClassCode);
        return;
      }

      notifyAuthChanged();
      const targetCode = data.classCode || cleanCode;
      router.push(`/app/class/${encodeURIComponent(targetCode)}`);
    } catch {
      setError(messages.common.error);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-10 sm:px-6">
      {/* Header */}
      <div className="mb-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--nola-ink)] text-white shadow-xs">
          <QrCode className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="font-editorial mt-3 text-3xl font-normal tracking-tight text-[var(--nola-ink)]">
          {messages.auth.joinClassTitle}
        </h1>
        <p className="mt-1 text-sm text-[var(--nola-ink-secondary)]">
          {messages.auth.joinClassSubtitle}
        </p>
      </div>

      {/* Explicit Privacy-First Banner */}
      <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-[var(--nola-success)]/30 bg-[var(--nola-success-soft)]/70 p-3.5 text-sm text-[var(--nola-ink)]">
        <ShieldCheck
          className="mt-0.5 h-5 w-5 shrink-0 text-[var(--nola-success)]"
          aria-hidden="true"
        />
        <div>
          <p className="font-bold text-[var(--nola-ink)]">{messages.auth.noEmailNotice}</p>
          <p className="mt-0.5 text-xs text-[var(--nola-ink-secondary)]">
            {messages.privacy.noEmailCollected}
          </p>
        </div>
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="nola-card space-y-5 p-6"
      >
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[var(--nola-danger)]/35 bg-[var(--nola-danger-soft)] p-3 text-sm font-semibold text-[var(--nola-danger)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Class Code */}
        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="join-class-code"
              className="block text-sm font-bold text-[var(--nola-ink)]"
            >
              {messages.auth.classCodeLabel}
            </label>
            <button
              type="button"
              onClick={() => setClassCode('NOLA26')}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--nola-border-strong)] bg-[var(--nola-surface-subtle)] px-2.5 py-0.5 text-xs font-bold text-[var(--nola-ink)] transition-colors hover:border-[var(--nola-primary)] hover:bg-[var(--nola-primary-soft)] hover:text-[var(--nola-primary-ink)]"
            >
              <span>{messages.common.demo}: NOLA26</span>
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
          <input
            id="join-class-code"
            name="classCode"
            type="text"
            required
            minLength={4}
            maxLength={12}
            autoCapitalize="characters"
            autoComplete="off"
            value={classCode}
            onChange={(e) =>
              setClassCode(
                e.target.value
                  .toUpperCase()
                  .replace(/[^A-Z0-9]/g, '')
                  .slice(0, 12)
              )
            }
            placeholder={messages.auth.classCodePlaceholder}
            className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 font-mono text-lg font-extrabold tracking-widest text-[var(--nola-ink)] uppercase placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:tracking-normal placeholder:text-[var(--nola-ink-muted)]"
          />
          <p className="mt-1 text-xs text-[var(--nola-ink-muted)]">
            {messages.auth.scanQrHint}
          </p>
        </div>

        {/* Nickname */}
        <div>
          <label
            htmlFor="join-nickname"
            className="block text-sm font-bold text-[var(--nola-ink)]"
          >
            {messages.auth.nicknameLabel}
          </label>
          <div className="relative mt-1.5">
            <User
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--nola-ink-muted)]"
              aria-hidden="true"
            />
            <input
              id="join-nickname"
              name="nickname"
              type="text"
              required
              minLength={1}
              maxLength={40}
              autoComplete="nickname"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder={messages.auth.nicknamePlaceholder}
              className="block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] py-2.5 pr-3.5 pl-10 text-[var(--nola-ink)] placeholder:text-[var(--nola-ink-muted)]"
            />
          </div>
        </div>

        {/* Optional 4-digit PIN */}
        <div>
          <label
            htmlFor="join-pin"
            className="block text-sm font-bold text-[var(--nola-ink)]"
          >
            {messages.auth.pinLabel}
          </label>
          <div className="relative mt-1.5">
            <KeyRound
              className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--nola-ink-muted)]"
              aria-hidden="true"
            />
            <input
              id="join-pin"
              name="pin"
              type="password"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              required={pinRequired}
              autoComplete="off"
              value={pin}
              onChange={(e) =>
                setPin(e.target.value.replace(/\D/g, '').slice(0, 4))
              }
              placeholder={messages.auth.pinPlaceholder}
              className={`block w-full rounded-xl border bg-[var(--nola-surface)] py-2.5 pr-3.5 pl-10 font-mono tracking-widest text-[var(--nola-ink)] placeholder:font-sans placeholder:tracking-normal placeholder:text-[var(--nola-ink-muted)] ${
                pinRequired
                  ? 'border-[var(--nola-danger)] ring-2 ring-[var(--nola-danger-soft)]'
                  : 'border-[var(--nola-border-strong)]'
              }`}
            />
          </div>
          <p className="mt-1 text-xs text-[var(--nola-ink-muted)]">
            {messages.auth.pinHelper}
          </p>
        </div>

        <button
          type="submit"
          disabled={submitting || !classCode.trim() || !nickname.trim()}
          className="nola-btn-primary w-full"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          <span>{messages.auth.joinButton}</span>
        </button>
      </form>

      {/* Teacher Login Cross-link */}
      <div className="mt-6 text-center">
        <Link
          href="/app/login"
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface)] px-4 py-2 text-sm font-semibold text-[var(--nola-ink-secondary)] hover:border-[var(--nola-primary)] hover:text-[var(--nola-ink)]"
        >
          <GraduationCap className="h-4 w-4 text-[var(--nola-primary)]" aria-hidden="true" />
          <span>{messages.landing.startAsTeacher}</span>
        </Link>
      </div>
    </div>
  );
}

export default function StudentJoinPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex max-w-lg items-center justify-center px-4 py-16">
          <Loader2
            className="h-6 w-6 animate-spin text-[var(--nola-primary)]"
            aria-hidden="true"
          />
        </div>
      }
    >
      <JoinClassForm />
    </Suspense>
  );
}
