'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';

export default function ManagementLoginPage() {
  const router = useRouter();
  const { lang, messages } = useI18n();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const copy = {
    id: {
      title: 'Masuk Manajemen',
      subtitle: 'Portal Superadmin & Admin NoLa (Wajib login kredensial terverifikasi)',
      emailLabel: 'Email',
      emailPlaceholder: 'superadmin@nola.edu / admin@nola.edu',
      passwordLabel: 'Password',
      passwordPlaceholder: 'Masukkan password akun manajemen',
      submitBtn: 'Masuk ke Dasbor Manajemen',
      adminRule: 'Akun Admin hanya dapat dibuat oleh Superadmin (maks. 2 akun Superadmin).',
      backHome: 'Kembali ke Ruang Belajar',
    },
    en: {
      title: 'Management Sign In',
      subtitle: 'NoLa Superadmin & Admin Portal (Verified login required)',
      emailLabel: 'Email',
      emailPlaceholder: 'superadmin@nola.edu / admin@nola.edu',
      passwordLabel: 'Password',
      passwordPlaceholder: 'Enter management password',
      submitBtn: 'Sign In to Management Dashboard',
      adminRule: 'Admin accounts can only be created by Superadmin (max 2 Superadmin accounts).',
      backHome: 'Back to Workspace',
    },
    de: {
      title: 'Management-Anmeldung',
      subtitle: 'NoLa Superadmin- & Admin-Portal (Anmeldung erforderlich)',
      emailLabel: 'E-Mail',
      emailPlaceholder: 'superadmin@nola.edu / admin@nola.edu',
      passwordLabel: 'Passwort',
      passwordPlaceholder: 'Passwort eingeben',
      submitBtn: 'Zum Management-Dashboard',
      adminRule: 'Admin-Konten können nur vom Superadmin erstellt werden (max. 2 Superadmins).',
      backHome: 'Zurück zum Lernbereich',
    },
  }[lang];

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          role: 'management',
          email: email.trim(),
          password,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        token?: string;
        redirectTo?: string;
      };

      if (!res.ok) {
        setError(data.error ?? messages.auth.invalidCredentials);
        return;
      }

      if (data.token) {
        try {
          window.sessionStorage.setItem('nola_jwt', data.token);
        } catch {
          // Ignore storage limitations
        }
      }

      notifyAuthChanged();
      router.push(data.redirectTo ?? '/app/manajemen');
    } catch {
      setError(messages.common.error);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6">
      {/* Header */}
      <div className="mb-6 text-center">
        <div className="nola-float mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border-2 border-[#0B1A33] bg-[#0B1A33] text-[#FF6B1A] shadow-[0_4px_0_#FF6B1A]">
          <ShieldCheck className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="mt-4 font-sans text-3xl font-extrabold tracking-tight text-[var(--nola-ink)]">
          {copy.title}
        </h1>
        <p className="mt-1.5 text-xs font-medium text-[var(--nola-ink-secondary)]">
          {copy.subtitle}
        </p>
      </div>

      {/* Email & Password Only Form */}
      <div className="nola-card p-6">
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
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
            <label htmlFor="mgmt-email" className="block text-sm font-bold text-[var(--nola-ink)]">
              {copy.emailLabel}
            </label>
            <input
              id="mgmt-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={copy.emailPlaceholder}
              className="mt-1.5 block w-full rounded-xl border-2 border-[#E7DFD3] bg-[#FBF6EE]/60 px-3.5 py-2.5 text-[var(--nola-ink)] placeholder:text-[var(--nola-ink-muted)] focus:border-[#165DFC] focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="mgmt-password" className="block text-sm font-bold text-[var(--nola-ink)]">
              {copy.passwordLabel}
            </label>
            <div className="relative mt-1.5">
              <input
                id="mgmt-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                maxLength={128}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={copy.passwordPlaceholder}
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

          <button
            type="submit"
            disabled={submitting}
            className="nola-btn-primary w-full"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Lock className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{copy.submitBtn}</span>
          </button>
        </form>

        <p className="mt-4 rounded-xl border border-[#EBE3D9] bg-[#FBF6EE] px-3 py-2 text-center text-[11px] font-medium text-[#64748B]">
          {copy.adminRule}
        </p>
      </div>

      <div className="mt-6 text-center">
        <Link href="/app" className="nola-btn-secondary !min-h-10 !px-5 !text-sm">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{copy.backHome}</span>
        </Link>
      </div>
    </div>
  );
}
