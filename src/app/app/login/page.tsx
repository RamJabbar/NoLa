'use client';

import { useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  LogIn,
  Play,
  QrCode,
  UserPlus,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';
import { useSlidingIndicator } from '@/components/MotionPrimitives';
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
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tabTrackRef = useRef<HTMLDivElement | null>(null);
  const tabPill = useSlidingIndicator(tabTrackRef, tab, [lang]);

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
      router.push('/app/teacher');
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
      router.push('/app/teacher');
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
        <div className="nola-float mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border-2 border-[#0B1A33] bg-[var(--nola-primary)] text-white shadow-[0_4px_0_#0B1A33]">
          <GraduationCap className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="mt-4 font-sans text-3xl font-extrabold tracking-tight text-[var(--nola-ink)]">
          {tab === 'login'
            ? messages.auth.teacherLoginTitle
            : messages.auth.teacherRegisterTitle}
        </h1>
        <p className="mt-1 text-sm text-[var(--nola-ink-secondary)]">
          {messages.common.appName} — {messages.common.appTagline}
        </p>
      </div>

      {/* Prominent 1-Click Demo Teacher Card */}
      <div className="nola-card mb-6 p-4">
        <button
          type="button"
          onClick={() => void handleDemoLogin()}
          disabled={demoLoading || submitting}
          className="nola-btn-primary w-full"
        >
          {demoLoading ? (
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{messages.auth.demoLoginButton} (guru@nola.edu)</span>
        </button>
        <p className="mt-2.5 text-center text-xs font-medium text-[var(--nola-ink-secondary)]">
          {messages.auth.demoTeacherHint}
        </p>
      </div>

      {/* Login / Register Tabs Card */}
      <div className="nola-card overflow-hidden">
        <div className="border-b border-[#E7DFD3] bg-[#FBF6EE]/70 p-2">
          <div
            ref={tabTrackRef}
            role="tablist"
            aria-label={messages.auth.teacherLoginTitle}
            className="relative grid grid-cols-2 rounded-full border border-[#E7DFD3] bg-[#F7F1E6] p-1"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-full bg-[#0B1A33] shadow-xs"
              style={{
                width: tabPill.width,
                transform: `translate3d(${tabPill.left}px, 0, 0)`,
                opacity: tabPill.ready ? 1 : 0,
                transition: tabPill.transition,
              }}
            />
            <button
              type="button"
              role="tab"
              id="tab-login"
              data-slide-key="login"
              aria-selected={tab === 'login'}
              aria-controls="panel-auth-form"
              onClick={() => {
                setTab('login');
                setError(null);
              }}
              className={`relative z-10 inline-flex min-h-10 items-center justify-center gap-2 rounded-full text-sm font-bold transition-colors ${
                tab === 'login'
                  ? tabPill.ready
                    ? 'text-white'
                    : 'bg-[#0B1A33] text-white'
                  : 'text-[#4A5568] hover:text-[#0B1A33]'
              }`}
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>{messages.auth.loginButton}</span>
            </button>

            <button
              type="button"
              role="tab"
              id="tab-register"
              data-slide-key="register"
              aria-selected={tab === 'register'}
              aria-controls="panel-auth-form"
              onClick={() => {
                setTab('register');
                setError(null);
              }}
              className={`relative z-10 inline-flex min-h-10 items-center justify-center gap-2 rounded-full text-sm font-bold transition-colors ${
                tab === 'register'
                  ? tabPill.ready
                    ? 'text-white'
                    : 'bg-[#0B1A33] text-white'
                  : 'text-[#4A5568] hover:text-[#0B1A33]'
              }`}
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{messages.auth.registerButton}</span>
            </button>
          </div>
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
            <div className="relative mt-1.5">
              <input
                id="teacher-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={tab === 'register' ? 6 : 1}
                maxLength={128}
                autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={messages.auth.passwordPlaceholder}
                className="block w-full rounded-xl border-2 border-[#E7DFD3] bg-[#FBF6EE]/60 py-2.5 pr-11 pl-3.5 text-[var(--nola-ink)] placeholder:text-[var(--nola-ink-muted)] focus:border-[#165DFC] focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? messages.common.close : 'Show password'}
                className="absolute top-1/2 right-2.5 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F7F1E6] hover:text-[#0B1A33]"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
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
          href="/app/join"
          className="nola-btn-secondary !min-h-10 !px-5 !text-sm"
        >
          <QrCode className="h-4 w-4 text-[var(--nola-accent)]" aria-hidden="true" />
          <span>{messages.landing.joinAsStudent}</span>
        </Link>
      </div>
    </div>
  );
}
