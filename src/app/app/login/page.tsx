'use client';

import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Loader2,
  LogIn,
  Play,
  User,
  UserPlus,
} from 'lucide-react';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';
import { useSlidingIndicator } from '@/components/MotionPrimitives';
import type { MapelCode } from '@/types';

type AuthTab = 'login' | 'register' | 'reset';
type RoleMode = 'teacher' | 'student';

const MAPEL_OPTIONS: Array<{ code: MapelCode; label: string }> = [
  { code: 'ID', label: 'ID — Bahasa Indonesia' },
  { code: 'EN', label: 'EN — English' },
  { code: 'DE', label: 'DE — Deutsch' },
];

function UnifiedAuthContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { lang, setLang, messages } = useI18n();

  const queryRole = searchParams.get('role');
  const hasLockedRole = queryRole === 'student' || queryRole === 'teacher';
  const initialRole: RoleMode =
    queryRole === 'student' ? 'student' : 'teacher';
  const initialTab: AuthTab =
    searchParams.get('tab') === 'register'
      ? 'register'
      : searchParams.get('tab') === 'reset'
        ? 'reset'
        : 'login';

  const [roleMode, setRoleMode] = useState<RoleMode>(initialRole);
  const [tab, setTab] = useState<AuthTab>(initialTab);

  // Shared fields
  const [nama, setNama] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Teacher-specific field
  const defaultMapel: MapelCode =
    lang === 'en' ? 'EN' : lang === 'id' ? 'ID' : 'DE';
  const [mapel, setMapel] = useState<MapelCode>(defaultMapel);

  // Student-specific fields
  const [kelas, setKelas] = useState('');
  const [nis, setNis] = useState('');
  const [loginIdentifier, setLoginIdentifier] = useState('');

  // Reset password state
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetSentNotice, setResetSentNotice] = useState<string | null>(null);
  const [resetCooldown, setResetCooldown] = useState(0);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const roleTrackRef = useRef<HTMLDivElement | null>(null);
  const tabTrackRef = useRef<HTMLDivElement | null>(null);
  const rolePill = useSlidingIndicator(roleTrackRef, tab === 'reset' ? null : roleMode, [lang, tab]);
  const tabPill = useSlidingIndicator(tabTrackRef, tab === 'reset' ? null : tab, [lang, roleMode, tab]);

  useEffect(() => {
    const qRole = searchParams.get('role');
    const qTab = searchParams.get('tab');
    if (qRole === 'student' || qRole === 'teacher') {
      setRoleMode(qRole);
    }
    if (qTab === 'register' || qTab === 'login' || qTab === 'reset') {
      setTab(qTab);
    }
  }, [searchParams]);

  useEffect(() => {
    if (resetCooldown <= 0) return;
    const timer = setTimeout(() => setResetCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resetCooldown]);

  useEffect(() => {
    if (tab === 'reset' && resetStep === 'confirm') {
      setTimeout(() => otpRefs.current[0]?.focus(), 80);
    }
  }, [tab, resetStep]);

  const isGuru = roleMode === 'teacher';

  const copy = {
    id: {
      studentRole: 'Siswa',
      teacherRole: 'Guru',
      singleSessionNote: 'Satu akun aktif per sesi browser untuk keamanan & kejelasan peran.',
      nisLabel: 'NIS (Nomor Induk Siswa)',
      nisPlaceholder: 'Contoh: 20260012',
      kelasLabel: 'Kelas / Kode Kelas',
      kelasPlaceholder: 'Contoh: 10A atau NOLA26',
      emailOptionalLabel: 'Email (Opsional — untuk reset password)',
      emailOptionalPlaceholder: 'nama@sekolah.sch.id (boleh dikosongkan)',
      mapelLabel: 'Mata Pelajaran (Mapel)',
      passwordMinHint: 'Minimal 8 karakter',
      studentIdentifierLabel: 'NIS atau Email',
      studentIdentifierPlaceholder: 'Contoh: 20260001 atau email',
      studentTitleLogin: 'Masuk Akun Siswa',
      studentTitleRegister: 'Daftar Akun Siswa',
      studentNameLabel: 'Nama Lengkap Siswa',
      studentNamePlaceholder: 'Contoh: Budi Santoso',
      studentLoginBtn: 'Masuk Siswa',
      studentRegisterBtn: 'Buat Akun Siswa',
      switchToRegisterStudent: 'Belum punya akun siswa? Daftar di sini',
      switchToLoginStudent: 'Sudah punya akun siswa? Masuk di sini',
      forgotPw: 'Lupa password?',
      resetTitle: 'Reset Password',
      resetSubtitleRequest: 'Masukkan email akun Guru atau Siswa untuk menerima kode OTP 6 digit.',
      resetSubtitleConfirm: 'Masukkan kode OTP 6 digit yang dikirim ke email Anda lalu buat password baru.',
      resetEmailLabel: 'Email Akun (Guru / Siswa)',
      resetEmailPlaceholder: 'nama@email.com',
      resetStep1: 'Email Akun',
      resetStep2: 'OTP & Password Baru',
      resetRequestBtn: 'Kirim Kode OTP',
      resetTokenLabel: 'Kode Verifikasi OTP (6 Digit)',
      resetSentPrefix: 'Kode OTP dikirim ke',
      resetSentSuffix: 'Berlaku 10 menit — periksa juga folder Spam.',
      resetResendBtn: 'Kirim Ulang OTP',
      resetResendCountdown: 'Kirim ulang dalam',
      resetChangeEmail: 'Ganti email',
      resetNewPwLabel: 'Password Baru',
      resetConfirmBtn: 'Simpan Password Baru',
      backToLogin: 'Kembali ke halaman Masuk',
      demoStudentBtn: 'Masuk Cepat Siswa Demo (Raka · NIS 20260001)',
      resetSuccessMsg: 'Password berhasil diperbarui. Silakan login kembali.',
      showPasswordLabel: 'Tampilkan password',
      hidePasswordLabel: 'Sembunyikan password',
      invalidOtpMsg: 'Masukkan tepat 6 digit kode OTP dari email Anda.',
      switchRoleLink: 'Ganti peran di Beranda',
    },
    en: {
      studentRole: 'Student',
      teacherRole: 'Teacher',
      singleSessionNote: 'Strict single-account session per browser for clear role separation.',
      nisLabel: 'Student ID (NIS)',
      nisPlaceholder: 'e.g., 20260012',
      kelasLabel: 'Class / Class Code',
      kelasPlaceholder: 'e.g., 10A or NOLA26',
      emailOptionalLabel: 'Email (Optional — for password reset)',
      emailOptionalPlaceholder: 'name@school.edu (optional)',
      mapelLabel: 'Subject (Mapel)',
      passwordMinHint: 'Minimum 8 characters',
      studentIdentifierLabel: 'Student ID (NIS) or Email',
      studentIdentifierPlaceholder: 'e.g., 20260001 or email',
      studentTitleLogin: 'Student Sign In',
      studentTitleRegister: 'Student Registration',
      studentNameLabel: 'Student Full Name',
      studentNamePlaceholder: 'e.g., Budi Santoso',
      studentLoginBtn: 'Sign In as Student',
      studentRegisterBtn: 'Create Student Account',
      switchToRegisterStudent: 'No student account yet? Register here',
      switchToLoginStudent: 'Already have a student account? Sign in',
      forgotPw: 'Forgot password?',
      resetTitle: 'Reset Password',
      resetSubtitleRequest: 'Enter your Teacher or Student account email to receive a 6-digit OTP.',
      resetSubtitleConfirm: 'Enter the 6-digit OTP sent to your email and create a new password.',
      resetEmailLabel: 'Account Email (Teacher / Student)',
      resetEmailPlaceholder: 'name@email.com',
      resetStep1: 'Account Email',
      resetStep2: 'OTP & New Password',
      resetRequestBtn: 'Send OTP Code',
      resetTokenLabel: '6-Digit Verification Code',
      resetSentPrefix: 'OTP code sent to',
      resetSentSuffix: 'Valid for 10 minutes — check your Spam folder too.',
      resetResendBtn: 'Resend OTP',
      resetResendCountdown: 'Resend in',
      resetChangeEmail: 'Change email',
      resetNewPwLabel: 'New Password',
      resetConfirmBtn: 'Update Password',
      backToLogin: 'Back to Sign In',
      demoStudentBtn: 'Quick Demo Student Login (Raka · NIS 20260001)',
      resetSuccessMsg: 'Password updated successfully. Please sign in again.',
      showPasswordLabel: 'Show password',
      hidePasswordLabel: 'Hide password',
      invalidOtpMsg: 'Please enter the exact 6-digit OTP code from your email.',
      switchRoleLink: 'Switch role on Home',
    },
    de: {
      studentRole: 'Schüler',
      teacherRole: 'Lehrkraft',
      singleSessionNote: 'Strikte Ein-Konto-Sitzung pro Browser für klare Rollentrennung.',
      nisLabel: 'Schüler-ID (NIS)',
      nisPlaceholder: 'z. B. 20260012',
      kelasLabel: 'Klasse / Klassencode',
      kelasPlaceholder: 'z. B. 10A oder NOLA26',
      emailOptionalLabel: 'E-Mail (Optional — für Passwort-Reset)',
      emailOptionalPlaceholder: 'name@schule.de (optional)',
      mapelLabel: 'Unterrichtsfach (Mapel)',
      passwordMinHint: 'Mindestens 8 Zeichen',
      studentIdentifierLabel: 'NIS oder E-Mail',
      studentIdentifierPlaceholder: 'z. B. 20260001 oder E-Mail',
      studentTitleLogin: 'Schüler-Anmeldung',
      studentTitleRegister: 'Schüler-Registrierung',
      studentNameLabel: 'Vollständiger Name (Schüler)',
      studentNamePlaceholder: 'z. B. Lukas Weber',
      studentLoginBtn: 'Als Schüler anmelden',
      studentRegisterBtn: 'Schülerkonto erstellen',
      switchToRegisterStudent: 'Noch kein Schülerkonto? Jetzt registrieren',
      switchToLoginStudent: 'Bereits ein Schülerkonto? Hier anmelden',
      forgotPw: 'Passwort vergessen?',
      resetTitle: 'Passwort zurücksetzen',
      resetSubtitleRequest: 'Gib die E-Mail deines Lehrkraft- oder Schülerkontos für einen 6-stelligen OTP ein.',
      resetSubtitleConfirm: 'Gib den 6-stelligen Code aus der E-Mail ein und wähle ein neues Passwort.',
      resetEmailLabel: 'Konto-E-Mail (Lehrkraft / Schüler)',
      resetEmailPlaceholder: 'name@email.de',
      resetStep1: 'Konto-E-Mail',
      resetStep2: 'OTP & Passwort',
      resetRequestBtn: 'OTP-Code senden',
      resetTokenLabel: '6-stelliger Bestätigungscode',
      resetSentPrefix: 'OTP-Code gesendet an',
      resetSentSuffix: '10 Minuten gültig — prüfe auch den Spam-Ordner.',
      resetResendBtn: 'OTP erneut senden',
      resetResendCountdown: 'Erneut senden in',
      resetChangeEmail: 'E-Mail ändern',
      resetNewPwLabel: 'Neues Passwort',
      resetConfirmBtn: 'Passwort speichern',
      backToLogin: 'Zurück zur Anmeldung',
      demoStudentBtn: 'Demo-Schüler Schnell-Login (Raka · NIS 20260001)',
      resetSuccessMsg: 'Passwort erfolgreich aktualisiert. Bitte melde dich erneut an.',
      showPasswordLabel: 'Passwort anzeigen',
      hidePasswordLabel: 'Passwort verbergen',
      invalidOtpMsg: 'Bitte gib genau den 6-stelligen OTP-Code aus deiner E-Mail ein.',
      switchRoleLink: 'Rolle auf der Startseite wechseln',
    },
  }[lang];

  const persistJwt = (token?: string) => {
    if (!token) return;
    try {
      window.sessionStorage.setItem('nola_jwt', token);
    } catch {
      // Ignore storage access limitations
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setResetSuccess(null);

    if (tab === 'register' && password.length < 8) {
      setError(copy.passwordMinHint);
      return;
    }

    setSubmitting(true);

    try {
      if (tab === 'register') {
        const payload = isGuru
          ? {
              isGuru: true,
              nama: nama.trim(),
              email: email.trim(),
              mapel,
              password,
            }
          : {
              isGuru: false,
              nama: nama.trim(),
              kelas: kelas.trim(),
              nis: nis.trim(),
              email: email.trim() || undefined,
              pw: password,
            };

        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload),
        });

        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          token?: string;
          isGuru?: boolean;
          teacher?: { preferredLanguage?: 'id' | 'en' | 'de' };
          student?: { classId?: string; classCode?: string };
        };

        if (!res.ok) {
          setError(data.error ?? messages.common.error);
          return;
        }

        persistJwt(data.token);
        if (data.teacher?.preferredLanguage) {
          setLang(data.teacher.preferredLanguage);
        }
        notifyAuthChanged();

        if (isGuru) {
          router.push('/app/teacher');
        } else {
          router.push('/app/student/classes');
        }
        return;
      }

      // Login branch
      const loginPayload = isGuru
        ? { isGuru: true, email: email.trim(), password }
        : { isGuru: false, identifier: loginIdentifier.trim(), pw: password };

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(loginPayload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        token?: string;
        teacher?: { preferredLanguage?: 'id' | 'en' | 'de' };
        redirectTo?: string;
      };

      if (!res.ok) {
        setError(data.error ?? messages.auth.invalidCredentials);
        return;
      }

      persistJwt(data.token);
      if (data.teacher?.preferredLanguage) {
        setLang(data.teacher.preferredLanguage);
      }
      notifyAuthChanged();
      router.push(data.redirectTo ?? (isGuru ? '/app/teacher' : '/app/student/classes'));
    } catch {
      setError(messages.common.error);
    } finally {
      setSubmitting(false);
    }
  };

  const sendResetOtpRequest = async () => {
    setError(null);
    setResetSuccess(null);
    const cleanedEmail = resetEmail.trim();
    if (!cleanedEmail) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request', email: cleanedEmail }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? messages.common.error);
        return;
      }
      setResetToken('');
      setResetStep('confirm');
      setResetSentNotice(`${copy.resetSentPrefix} ${cleanedEmail}. ${copy.resetSentSuffix}`);
      setResetCooldown(60);
    } catch {
      setError(messages.common.error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setResetSuccess(null);

    if (resetStep === 'request') {
      await sendResetOtpRequest();
      return;
    }

    const cleanCode = resetToken.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError(copy.invalidOtpMsg);
      return;
    }
    if (resetNewPassword.length < 8) {
      setError(copy.passwordMinHint);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'confirm',
          email: resetEmail.trim(),
          token: cleanCode,
          password: resetNewPassword,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? messages.common.error);
        return;
      }
      setResetSuccess(copy.resetSuccessMsg);
      setResetSentNotice(null);
      setResetStep('request');
      setResetToken('');
      setResetNewPassword('');
      setResetCooldown(0);
      setTab('login');
    } catch {
      setError(messages.common.error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpChange = (index: number, raw: string) => {
    const digits = raw.replace(/\D/g, '');
    const chars = Array.from({ length: 6 }, (_, i) => resetToken[i] ?? '');
    if (digits.length === 0) {
      chars[index] = '';
      setResetToken(chars.join(''));
      return;
    }
    if (digits.length > 1) {
      const next = Array.from({ length: 6 }, (_, i) => digits[i] ?? '');
      setResetToken(next.join(''));
      const focusIdx = Math.min(digits.length, 5);
      otpRefs.current[focusIdx]?.focus();
      return;
    }
    chars[index] = digits;
    setResetToken(chars.join(''));
    if (index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !resetToken[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      e.preventDefault();
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    setResetToken(pasted.padEnd(6, '').slice(0, 6));
    otpRefs.current[Math.min(pasted.length, 5)]?.focus();
  };

  const handleDemoTeacherLogin = async () => {
    setError(null);
    setDemoLoading(true);
    try {
      const res = await fetch('/api/auth/teacher/demo', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        token?: string;
      };
      if (!res.ok) {
        setError(data.error ?? messages.common.error);
        return;
      }
      persistJwt(data.token);
      notifyAuthChanged();
      router.push('/app/teacher');
    } catch {
      setError(messages.common.error);
    } finally {
      setDemoLoading(false);
    }
  };

  const handleDemoStudentLogin = async () => {
    setError(null);
    setDemoLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          isGuru: false,
          nis: '20260001',
          pw: 'siswa2026',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        token?: string;
        redirectTo?: string;
      };
      if (!res.ok) {
        setError(data.error ?? messages.common.error);
        return;
      }
      persistJwt(data.token);
      notifyAuthChanged();
      router.push(data.redirectTo ?? '/app/student/classes');
    } catch {
      setError(messages.common.error);
    } finally {
      setDemoLoading(false);
    }
  };

  const headingTitle =
    tab === 'reset'
      ? copy.resetTitle
      : isGuru
        ? tab === 'login'
          ? messages.auth.teacherLoginTitle
          : messages.auth.teacherRegisterTitle
        : tab === 'login'
          ? copy.studentTitleLogin
          : copy.studentTitleRegister;

  return (
    <div className="mx-auto max-w-lg px-4 py-6 sm:px-6 sm:py-10">
      {/* Header */}
      <div className="mb-5 text-center sm:mb-6">
        <div
          className={`nola-float mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border-2 border-[#0B1A33] text-white shadow-[0_4px_0_#0B1A33] ${
            tab === 'reset'
              ? 'bg-[#165DFC]'
              : isGuru
                ? 'bg-[var(--nola-primary)]'
                : 'bg-[#165DFC]'
          }`}
        >
          {tab === 'reset' ? (
            <KeyRound className="h-7 w-7" aria-hidden="true" />
          ) : isGuru ? (
            <GraduationCap className="h-7 w-7" aria-hidden="true" />
          ) : (
            <User className="h-7 w-7" aria-hidden="true" />
          )}
        </div>
        <h1 className="mt-4 font-sans text-3xl font-extrabold tracking-tight text-[var(--nola-ink)]">
          {headingTitle}
        </h1>
        <p className="mx-auto mt-1.5 max-w-sm text-xs font-medium leading-relaxed text-[var(--nola-ink-secondary)]">
          {tab === 'reset'
            ? resetStep === 'request'
              ? copy.resetSubtitleRequest
              : copy.resetSubtitleConfirm
            : copy.singleSessionNote}
        </p>
      </div>

      {/* Role Switcher Pill: shown ONLY when user opens /app/login without an explicit ?role= query */}
      {tab !== 'reset' && !hasLockedRole && (
        <div className="mb-4 rounded-2xl border border-[#EBE3D9] bg-white p-1.5 shadow-xs">
          <div
            ref={roleTrackRef}
            role="group"
            aria-label="Pilih peran akun"
            className="relative grid grid-cols-2 rounded-xl bg-[#F7F1E6] p-1"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-lg bg-[#0B1A33] shadow-xs"
              style={{
                width: rolePill.width,
                transform: `translate3d(${rolePill.left}px, 0, 0)`,
                opacity: rolePill.ready ? 1 : 0,
                transition: rolePill.transition,
              }}
            />
            <button
              type="button"
              data-slide-key="student"
              onClick={() => {
                setRoleMode('student');
                setError(null);
              }}
              className={`relative z-10 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg text-sm font-bold transition-colors ${
                roleMode === 'student'
                  ? rolePill.ready
                    ? 'text-white'
                    : 'bg-[#0B1A33] text-white'
                  : 'text-[#4A5568] hover:text-[#0B1A33]'
              }`}
            >
              <User className="h-4 w-4" aria-hidden="true" />
              <span>{copy.studentRole}</span>
            </button>
            <button
              type="button"
              data-slide-key="teacher"
              onClick={() => {
                setRoleMode('teacher');
                setError(null);
              }}
              className={`relative z-10 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg text-sm font-bold transition-colors ${
                roleMode === 'teacher'
                  ? rolePill.ready
                    ? 'text-white'
                    : 'bg-[#0B1A33] text-white'
                  : 'text-[#4A5568] hover:text-[#0B1A33]'
              }`}
            >
              <GraduationCap className="h-4 w-4" aria-hidden="true" />
              <span>{copy.teacherRole}</span>
            </button>
          </div>
        </div>
      )}

      {/* 1-Click Demo Quick Access Card matching selected role */}
      {tab !== 'reset' && (
        <div className="nola-card mb-5 p-4">
          {isGuru ? (
            <>
              <button
                type="button"
                onClick={() => void handleDemoTeacherLogin()}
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
              <p className="mt-2 text-center text-xs font-medium text-[var(--nola-ink-secondary)]">
                {messages.auth.demoTeacherHint}
              </p>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void handleDemoStudentLogin()}
              disabled={demoLoading || submitting}
              className="nola-btn-secondary w-full border-[#165DFC]/35 bg-[#EEF4FF] text-[#165DFC] hover:bg-[#165DFC] hover:text-white"
            >
              {demoLoading ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{copy.demoStudentBtn}</span>
            </button>
          )}
        </div>
      )}

      {/* Main Card */}
      <div className="nola-card overflow-hidden">
        {tab !== 'reset' && (
          <div className="border-b border-[#E7DFD3] bg-[#FBF6EE]/70 p-2">
            <div
              ref={tabTrackRef}
              role="tablist"
              aria-label={headingTitle}
              className="relative grid grid-cols-2 rounded-2xl border border-[#E7DFD3] bg-[#F7F1E6] p-1 sm:rounded-full"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-xl bg-[#0B1A33] shadow-xs sm:rounded-full"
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
                data-slide-key="login"
                aria-selected={tab === 'login'}
                onClick={() => {
                  setTab('login');
                  setError(null);
                }}
                className={`relative z-10 inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-center text-xs font-bold leading-tight transition-colors sm:min-h-10 sm:gap-2 sm:rounded-full sm:px-3 sm:text-sm ${
                  tab === 'login'
                    ? tabPill.ready
                      ? 'text-white'
                      : 'bg-[#0B1A33] text-white'
                    : 'text-[#4A5568] hover:text-[#0B1A33]'
                }`}
              >
                <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{isGuru ? messages.auth.loginButton : copy.studentLoginBtn}</span>
              </button>

              <button
                type="button"
                role="tab"
                data-slide-key="register"
                aria-selected={tab === 'register'}
                onClick={() => {
                  setTab('register');
                  setError(null);
                }}
                className={`relative z-10 inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-center text-xs font-bold leading-tight transition-colors sm:min-h-10 sm:gap-2 sm:rounded-full sm:px-3 sm:text-sm ${
                  tab === 'register'
                    ? tabPill.ready
                      ? 'text-white'
                      : 'bg-[#0B1A33] text-white'
                    : 'text-[#4A5568] hover:text-[#0B1A33]'
                }`}
              >
                <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{isGuru ? messages.auth.registerButton : copy.studentRegisterBtn}</span>
              </button>
            </div>
          </div>
        )}

        {tab === 'reset' ? (
          <form onSubmit={(e) => void handleResetSubmit(e)} className="space-y-5 p-5 sm:p-6">
            {/* Step Progress Indicator */}
            <div className="flex items-center gap-2 text-[11px] font-bold">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${
                  resetStep === 'request'
                    ? 'bg-[#0B1A33] text-white'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white/20 text-[10px]">
                  {resetStep === 'confirm' ? '✓' : '1'}
                </span>
                {copy.resetStep1}
              </span>
              <span className="h-px flex-1 bg-[#E7DFD3]" aria-hidden="true" />
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${
                  resetStep === 'confirm'
                    ? 'bg-[#0B1A33] text-white'
                    : 'bg-[#F7F1E6] text-[#64748B]'
                }`}
              >
                <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-current/15 text-[10px]">
                  2
                </span>
                {copy.resetStep2}
              </span>
            </div>

            {resetSentNotice && resetStep === 'confirm' && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold leading-relaxed text-emerald-800"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                <span>{resetSentNotice}</span>
              </div>
            )}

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
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="reset-email" className="block text-sm font-bold text-[var(--nola-ink)]">
                  {copy.resetEmailLabel}
                </label>
                {resetStep === 'confirm' && (
                  <button
                    type="button"
                    onClick={() => {
                      setResetStep('request');
                      setResetSentNotice(null);
                      setResetToken('');
                      setError(null);
                    }}
                    className="text-xs font-semibold text-[#165DFC] hover:underline"
                  >
                    {copy.resetChangeEmail}
                  </button>
                )}
              </div>
              <input
                id="reset-email"
                type="email"
                required
                readOnly={resetStep === 'confirm'}
                autoComplete="email"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder={copy.resetEmailPlaceholder}
                className={`mt-1.5 block w-full rounded-xl border-2 px-3.5 py-2.5 text-sm text-[var(--nola-ink)] placeholder:text-[var(--nola-ink-muted)] transition focus:outline-none ${
                  resetStep === 'confirm'
                    ? 'border-[#E7DFD3] bg-[#F7F1E6]/70 font-medium text-[#475569]'
                    : 'border-[#E7DFD3] bg-white focus:border-[#165DFC]'
                }`}
              />
            </div>

            {resetStep === 'confirm' && (
              <>
                <div>
                  <label className="block text-sm font-bold text-[var(--nola-ink)]">
                    {copy.resetTokenLabel}
                  </label>
                  <div
                    className="mt-2 grid grid-cols-6 gap-2 sm:gap-2.5"
                    role="group"
                    aria-label={copy.resetTokenLabel}
                  >
                    {Array.from({ length: 6 }).map((_, idx) => {
                      const digit = resetToken[idx] ?? '';
                      return (
                        <input
                          key={idx}
                          ref={(el) => {
                            otpRefs.current[idx] = el;
                          }}
                          type="text"
                          inputMode="numeric"
                          autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                          maxLength={6}
                          aria-label={`Digit OTP ${idx + 1}`}
                          value={digit}
                          onChange={(e) => handleOtpChange(idx, e.target.value)}
                          onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                          onPaste={handleOtpPaste}
                          className={`h-13 w-full rounded-xl border-2 text-center font-mono text-2xl font-extrabold transition focus:outline-none sm:h-14 ${
                            digit
                              ? 'border-[#16A34A] bg-[#F0FDF4] text-[#15803D]'
                              : 'border-[#D5CBBF] bg-white text-[#0B1A33] focus:border-[#165DFC] focus:ring-4 focus:ring-[#165DFC]/15'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <div className="mt-2 flex items-center justify-end">
                    <button
                      type="button"
                      disabled={submitting || resetCooldown > 0}
                      onClick={() => void sendResetOtpRequest()}
                      className="text-xs font-semibold text-[#165DFC] hover:underline disabled:cursor-not-allowed disabled:text-[#64748B] disabled:no-underline"
                    >
                      {resetCooldown > 0
                        ? `${copy.resetResendCountdown} ${resetCooldown}s`
                        : copy.resetResendBtn}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="reset-new-pw" className="block text-sm font-bold text-[var(--nola-ink)]">
                      {copy.resetNewPwLabel}
                    </label>
                    <span
                      className={`text-xs font-bold ${
                        resetNewPassword.length >= 8
                          ? 'text-emerald-700'
                          : 'text-[var(--nola-ink-muted)]'
                      }`}
                    >
                      {copy.passwordMinHint} {resetNewPassword.length >= 8 ? '✓' : ''}
                    </span>
                  </div>
                  <div className="relative mt-1.5">
                    <input
                      id="reset-new-pw"
                      type={showResetPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder={messages.auth.passwordPlaceholder}
                      className="block w-full rounded-xl border-2 border-[#E7DFD3] bg-white py-2.5 pr-11 pl-3.5 text-sm text-[var(--nola-ink)] placeholder:text-[var(--nola-ink-muted)] focus:border-[#165DFC] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPassword((prev) => !prev)}
                      aria-label={showResetPassword ? copy.hidePasswordLabel : copy.showPasswordLabel}
                      className="absolute top-1/2 right-2.5 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F7F1E6] hover:text-[#0B1A33]"
                    >
                      {showResetPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              </>
            )}

            <button type="submit" disabled={submitting} className="nola-btn-primary w-full">
              {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>{resetStep === 'request' ? copy.resetRequestBtn : copy.resetConfirmBtn}</span>
            </button>

            <div className="text-center">
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setResetSentNotice(null);
                  setError(null);
                }}
                className="text-sm font-semibold text-[var(--nola-primary)] hover:underline"
              >
                {copy.backToLogin}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-4 sm:p-6">
            {resetSuccess && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{resetSuccess}</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[var(--nola-danger)]/35 bg-[var(--nola-danger-soft)] p-3 text-sm font-semibold text-[var(--nola-danger)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {/* REGISTER FIELDS */}
            {tab === 'register' && (
              <>
                <div>
                  <label htmlFor="auth-nama" className="block text-sm font-bold text-[var(--nola-ink)]">
                    {isGuru ? messages.auth.nameLabel : copy.studentNameLabel}
                  </label>
                  <input
                    id="auth-nama"
                    name="nama"
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    autoComplete="name"
                    value={nama}
                    onChange={(e) => setNama(e.target.value)}
                    placeholder={isGuru ? messages.auth.namePlaceholder : copy.studentNamePlaceholder}
                    className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-[var(--nola-ink)] placeholder:text-[var(--nola-ink-muted)]"
                  />
                </div>

                {!isGuru && (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label htmlFor="student-kelas" className="block text-sm font-bold text-[var(--nola-ink)]">
                          {copy.kelasLabel}
                        </label>
                        <input
                          id="student-kelas"
                          name="kelas"
                          type="text"
                          required
                          minLength={1}
                          maxLength={60}
                          value={kelas}
                          onChange={(e) => setKelas(e.target.value)}
                          placeholder={copy.kelasPlaceholder}
                          className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-[var(--nola-ink)]"
                        />
                      </div>

                      <div>
                        <label htmlFor="student-nis" className="block text-sm font-bold text-[var(--nola-ink)]">
                          {copy.nisLabel}
                        </label>
                        <input
                          id="student-nis"
                          name="nis"
                          type="text"
                          required
                          minLength={3}
                          maxLength={40}
                          value={nis}
                          onChange={(e) => setNis(e.target.value.replace(/\s+/g, ''))}
                          placeholder={copy.nisPlaceholder}
                          className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 font-mono text-[var(--nola-ink)]"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="student-email-opt" className="block text-sm font-bold text-[var(--nola-ink)]">
                        {copy.emailOptionalLabel}
                      </label>
                      <input
                        id="student-email-opt"
                        name="email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={copy.emailOptionalPlaceholder}
                        className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-[var(--nola-ink)] placeholder:text-[var(--nola-ink-muted)]"
                      />
                    </div>
                  </>
                )}

                {isGuru && (
                  <>
                    <div>
                      <label htmlFor="teacher-email" className="block text-sm font-bold text-[var(--nola-ink)]">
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
                        className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-[var(--nola-ink)]"
                      />
                    </div>

                    <div>
                      <label htmlFor="teacher-mapel" className="block text-sm font-bold text-[var(--nola-ink)]">
                        {copy.mapelLabel}
                      </label>
                      <select
                        id="teacher-mapel"
                        name="mapel"
                        required
                        value={mapel}
                        onChange={(e) => setMapel(e.target.value as MapelCode)}
                        className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 font-semibold text-[var(--nola-ink)]"
                      >
                        {MAPEL_OPTIONS.map((item) => (
                          <option key={item.code} value={item.code}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </>
            )}

            {/* LOGIN IDENTIFIER FIELD */}
            {tab === 'login' && (
              <div>
                <label
                  htmlFor="login-identifier"
                  className="block text-sm font-bold text-[var(--nola-ink)]"
                >
                  {isGuru ? messages.auth.emailLabel : copy.studentIdentifierLabel}
                </label>
                <input
                  id="login-identifier"
                  name={isGuru ? 'email' : 'identifier'}
                  type={isGuru ? 'email' : 'text'}
                  required
                  autoComplete={isGuru ? 'email' : 'username'}
                  value={isGuru ? email : loginIdentifier}
                  onChange={(e) =>
                    isGuru ? setEmail(e.target.value) : setLoginIdentifier(e.target.value)
                  }
                  placeholder={isGuru ? messages.auth.emailPlaceholder : copy.studentIdentifierPlaceholder}
                  className="mt-1.5 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-[var(--nola-ink)] placeholder:text-[var(--nola-ink-muted)]"
                />
              </div>
            )}

            {/* PASSWORD FIELD (Min 8 chars on register) */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="auth-password"
                  className="block text-sm font-bold text-[var(--nola-ink)]"
                >
                  {messages.auth.passwordLabel}
                </label>
                {tab === 'register' && (
                  <span
                    className={`text-xs font-bold ${
                      password.length >= 8 ? 'text-emerald-700' : 'text-[var(--nola-ink-muted)]'
                    }`}
                  >
                    {copy.passwordMinHint} {password.length >= 8 ? '✓' : ''}
                  </span>
                )}
              </div>
              <div className="relative mt-1.5">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={tab === 'register' ? 8 : 1}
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
                  aria-label={showPassword ? copy.hidePasswordLabel : copy.showPasswordLabel}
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
              disabled={submitting || demoLoading}
              className="nola-btn-primary w-full"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>
                {tab === 'login'
                  ? isGuru
                    ? messages.auth.loginButton
                    : copy.studentLoginBtn
                  : isGuru
                    ? messages.auth.registerButton
                    : copy.studentRegisterBtn}
              </span>
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setTab(tab === 'login' ? 'register' : 'login');
                  setError(null);
                }}
                className="font-semibold text-[var(--nola-primary)] underline-offset-4 hover:underline"
              >
                {tab === 'login'
                  ? isGuru
                    ? messages.auth.switchToRegister
                    : copy.switchToRegisterStudent
                  : isGuru
                    ? messages.auth.switchToLogin
                    : copy.switchToLoginStudent}
              </button>

              {tab === 'login' && (
                <button
                  type="button"
                  onClick={() => {
                    setTab('reset');
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1 font-semibold text-[#64748B] hover:text-[#0B1A33] hover:underline"
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{copy.forgotPw}</span>
                </button>
              )}
            </div>
          </form>
        )}
      </div>

      {/* Subtle Management Portal Link */}
      <div className="mt-6 text-center">
        <Link
          href="/app/manajemen/login"
          className="inline-flex min-h-9 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold text-[#64748B] transition-colors hover:text-[#0B1A33] hover:underline"
        >
          {lang === 'de'
            ? 'Admin / Superadmin? Verwaltungsportal →'
            : lang === 'en'
              ? 'Admin / Superadmin? Management Portal →'
              : 'Admin / Superadmin? Portal Manajemen →'}
        </Link>
      </div>
    </div>
  );
}

export default function TeacherLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex max-w-lg items-center justify-center gap-2 px-4 py-20 text-sm font-semibold text-[var(--nola-ink-secondary)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--nola-primary)]" aria-hidden="true" />
          <span>Loading...</span>
        </div>
      }
    >
      <UnifiedAuthContent />
    </Suspense>
  );
}
