'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  GraduationCap,
  Loader2,
  LogIn,
  QrCode,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';
import type { LanguageCode } from '@/types';

type AuthTab = 'login' | 'register';

export default function TeacherLoginPage() {
  const router = useRouter();
  const { lang, setLang, messages } = useI18n();

  const [tab, setTab] = useState<AuthTab>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<LanguageCode>(lang);

  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const endpoint =
        tab === 'login' ? '/api/auth/teacher/login' : '/api/auth/teacher/register';
      const payload =
        tab === 'login'
          ? { email: email.trim(), password }
          : {
              name: name.trim(),
              email: email.trim(),
              password,
              preferredLanguage,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        teacher?: { preferredLanguage?: LanguageCode };
      };

      if (!res.ok) {
        setError(data.error ?? messages.auth.invalidCredentials);
        return;
      }

      if (data.teacher?.preferredLanguage) {
        setLang(data.teacher.preferredLanguage);
      }

      notifyAuthChanged();
      router.push('/teacher');
    } catch {
      setError(messages.common.error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoLogin = async () => {
    setError(null);
    setDemoLoading(true);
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
      router.push('/teacher');
    } catch {
      setError(messages.common.error);
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-10 sm:px-6">
      {/* Header */}
      <div className="mb-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#ff7a1a] via-[#e62b1e] to-[#0b5ef5] text-white shadow-sm">
          <GraduationCap className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[var(--nola-ink)] sm:text-3xl">
          {tab === 'login'
            ? messages.auth.teacherLoginTitle
            : messages.auth.teacherRegisterTitle}
        </h1>
        <p className="mt-1 text-sm text-[var(--nola-ink-secondary)]">
          {messages.common.appName} — {messages.common.appTagline}
        </p>
      </div>

      {/* Prominent 1-Click Demo Teacher Card */}
      <div className="mb-6 rounded-2xl border-2 border-[#ff6b1a]/45 bg-gradient-to-r from-[#ffedd5]/80 via-[#ffffff] to-[#e0ecff]/55 p-4">
        <button
          type="button"
          onClick={() => void handleDemoLogin()}
          disabled={demoLoading || submitting}
          className="nola-btn-primary w-full"
        >
          {demoLoading ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          )}
          <span>{messages.auth.demoLoginButton} (guru@nola.edu)</span>
        </button>
        <p className="mt-2 text-center text-xs font-medium text-[var(--nola-primary-ink)]">
          {messages.auth.demoTeacherHint}
        </p>
      </div>

      {/* Login / Register Tabs Card */}
      <div className="nola-card overflow-hidden">
        <div
          role="tablist"
          aria-label={messages.auth.teacherLoginTitle}
          className="grid grid-cols-2 border-b border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-1.5"
        >
          <button
            type="button"
            role="tab"
            id="tab-login"
            aria-selected={tab === 'login'}
            aria-controls="panel-auth-form"
            onClick={() => {
              setTab('login');
              setError(null);
            }}
            className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg text-sm font-bold transition-colors ${
              tab === 'login'
                ? 'bg-[var(--nola-surface)] text-[var(--nola-primary-ink)] shadow-xs'
                : 'text-[var(--nola-ink-secondary)] hover:text-[var(--nola-ink)]'
            }`}
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            <span>{messages.auth.loginButton}</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-register"
            aria-selected={tab === 'register'}
            aria-controls="panel-auth-form"
            onClick={() => {
              setTab('register');
              setError(null);
            }}
            className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-lg text-sm font-bold transition-colors ${
              tab === 'register'
                ? 'bg-[var(--nola-surface)] text-[var(--nola-primary-ink)] shadow-xs'
                : 'text-[var(--nola-ink-secondary)] hover:text-[var(--nola-ink)]'
            }`}
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>{messages.auth.registerButton}</span>
          </button>
        </div>

        <form
          id="panel-auth-form"
          role="tabpanel"
          aria-labelledby={tab === 'login' ? 'tab-login' : 'tab-register'}
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4 p-6"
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

          {tab === 'register' && (
            <div>
              <label
                htmlFor="teacher-name"
                className="block text-sm font-bold text-[var(--nola-ink)]"
              >
                {messages.auth.nameLabel}
              </label>
              <input
                id="teacher-name"
                name="name"
                type="text"
                required
                minLength={2}
                maxLength={80}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={messages.auth.namePlaceholder}
                className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-[var(--nola-ink)] placeholder:text-[var(--nola-ink-muted)]"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="teacher-email"
              className="block text-sm font-bold text-[var(--nola-ink)]"
            >
              {messages.auth.emailLabel}
            </label>
            <input
              id="teacher-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={messages.auth.emailPlaceholder}
              className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-[var(--nola-ink)] placeholder:text-[var(--nola-ink-muted)]"
            />
          </div>

          <div>
            <label
              htmlFor="teacher-password"
              className="block text-sm font-bold text-[var(--nola-ink)]"
            >
              {messages.auth.passwordLabel}
            </label>
            <input
              id="teacher-password"
              name="password"
              type="password"
              required
              minLength={tab === 'register' ? 6 : 1}
              maxLength={128}
              autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={messages.auth.passwordPlaceholder}
              className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-[var(--nola-ink)] placeholder:text-[var(--nola-ink-muted)]"
            />
          </div>

          {tab === 'register' && (
            <div>
              <label
                htmlFor="teacher-language"
                className="block text-sm font-bold text-[var(--nola-ink)]"
              >
                {messages.auth.preferredLanguageLabel}
              </label>
              <select
                id="teacher-language"
                name="preferredLanguage"
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value as LanguageCode)}
                className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-[var(--nola-ink)]"
              >
                {SUPPORTED_LANGUAGES.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.nativeLabel} ({item.label})
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || demoLoading}
            className="nola-btn-primary w-full"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>
              {tab === 'login' ? messages.auth.loginButton : messages.auth.registerButton}
            </span>
          </button>

          <div className="pt-1 text-center">
            <button
              type="button"
              onClick={() => {
                setTab(tab === 'login' ? 'register' : 'login');
                setError(null);
              }}
              className="text-sm font-semibold text-[var(--nola-primary)] underline-offset-4 hover:underline"
            >
              {tab === 'login'
                ? messages.auth.switchToRegister
                : messages.auth.switchToLogin}
            </button>
          </div>
        </form>
      </div>

      {/* Student Join Cross-link */}
      <div className="mt-6 text-center">
        <Link
          href="/join"
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface)] px-4 py-2 text-sm font-semibold text-[var(--nola-ink-secondary)] hover:border-[var(--nola-accent)] hover:text-[var(--nola-ink)]"
        >
          <QrCode className="h-4 w-4 text-[var(--nola-accent)]" aria-hidden="true" />
          <span>{messages.landing.joinAsStudent}</span>
        </Link>
      </div>
    </div>
  );
}
