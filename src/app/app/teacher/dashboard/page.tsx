'use client';

import { Suspense, useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  Award,
  BarChart3,
  CheckCircle2,
  GraduationCap,
  Loader2,
  Mic,
  Save,
  Sliders,
  Trophy,
  Users,
} from 'lucide-react';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';
import type { LanguageCode, PointWeights, TeacherSessionUser } from '@/types';

interface ClassOption {
  id: string;
  name: string;
  classCode: string;
  language: LanguageCode;
}

interface MissedWordItem {
  word: string;
  language: LanguageCode;
  count: number;
}

interface DashboardStudentRow {
  studentId: string;
  nickname: string;
  account?: {
    linked: boolean;
    fullName: string;
    nis: string;
    kelas: string;
    email: string | null;
  };
  level: number;
  totalPoints: number;
  challengesCompleted: number;
  avgScore: number;
  totalAttempts: number;
  speakingAttemptsCount: number;
  frequentMissedWords: MissedWordItem[];
}

interface DashboardPayload {
  classInfo: {
    id: string;
    name: string;
    code: string;
    language: LanguageCode;
    leaderboardEnabled: boolean;
    pointWeights: PointWeights;
  };
  summary: {
    avgScore: number;
    activeStudentsCount: number;
    totalStudents: number;
    totalSubmissions: number;
    totalSpeakingAttempts: number;
    challengeCount: number;
  };
  students: DashboardStudentRow[];
  topMissedWords: MissedWordItem[];
}

function TeacherDashboardContent() {
  const searchParams = useSearchParams();
  const initialClassParam = searchParams.get('classId') ?? '';

  const { messages, t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [teacher, setTeacher] = useState<TeacherSessionUser | null>(null);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [selectedClassId, setSelectedClassId] = useState(initialClassParam);
  const [dashboard, setDashboard] = useState<DashboardPayload | null>(null);
  const [dashLoading, setDashLoading] = useState(false);

  // Point weights & optional leaderboard form state
  const [easyWeight, setEasyWeight] = useState(100);
  const [mediumWeight, setMediumWeight] = useState(200);
  const [hardWeight, setHardWeight] = useState(300);
  const [leaderboardEnabled, setLeaderboardEnabled] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const loadTeacherAndClasses = useCallback(async () => {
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
        setDashboard(null);
        return;
      }
      setTeacher(meData.teacher);

      const clsRes = await fetch('/api/classes', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (clsRes.ok) {
        const clsData = (await clsRes.json()) as { classes?: ClassOption[] };
        const list = Array.isArray(clsData.classes) ? clsData.classes : [];
        setClasses(list);
        setSelectedClassId((prev) => {
          if (prev && list.some((c) => c.id === prev)) return prev;
          if (initialClassParam && list.some((c) => c.id === initialClassParam)) {
            return initialClassParam;
          }
          return list[0]?.id ?? '';
        });
      }
    } catch {
      setError(messages.common.error);
    } finally {
      setLoading(false);
    }
  }, [initialClassParam, messages.common.error]);

  useEffect(() => {
    void loadTeacherAndClasses();
  }, [loadTeacherAndClasses]);

  const loadDashboard = useCallback(async () => {
    if (!teacher || !selectedClassId) return;
    setDashLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/dashboard?classId=${encodeURIComponent(selectedClassId)}`,
        { credentials: 'same-origin', cache: 'no-store' }
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? messages.common.error);
        return;
      }
      const data = (await res.json()) as DashboardPayload;
      setDashboard(data);
      setEasyWeight(data.classInfo.pointWeights?.easy ?? 100);
      setMediumWeight(data.classInfo.pointWeights?.medium ?? 200);
      setHardWeight(data.classInfo.pointWeights?.hard ?? 300);
      setLeaderboardEnabled(Boolean(data.classInfo.leaderboardEnabled));
    } catch {
      setError(messages.common.error);
    } finally {
      setDashLoading(false);
    }
  }, [teacher, selectedClassId, messages.common.error]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleDemoTeacherLogin = async () => {
    setDemoLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/teacher/demo', {
        method: 'POST',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        setError(messages.common.error);
        return;
      }
      notifyAuthChanged();
      await loadTeacherAndClasses();
    } catch {
      setError(messages.common.error);
    } finally {
      setDemoLoading(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedClassId) return;

    setSavingSettings(true);
    setError(null);
    setSavedNotice(null);

    const safeWeight = (val: number, fallback: number) =>
      Number.isFinite(val) ? Math.max(1, Math.min(10000, Math.round(val))) : fallback;

    try {
      const res = await fetch(`/api/classes/${encodeURIComponent(selectedClassId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          leaderboardEnabled,
          pointWeights: {
            easy: safeWeight(easyWeight, 100),
            medium: safeWeight(mediumWeight, 200),
            hard: safeWeight(hardWeight, 300),
          },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? messages.common.error);
        return;
      }
      setSavedNotice(messages.dashboard.weightsSaved);
      await loadDashboard();
    } catch {
      setError(messages.common.error);
    } finally {
      setSavingSettings(false);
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
          <div className="mt-6 flex flex-col gap-3">
            <button
              type="button"
              onClick={() => void handleDemoTeacherLogin()}
              disabled={demoLoading}
              className="nola-btn-primary w-full"
            >
              {demoLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Award className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{messages.auth.demoLoginButton}</span>
            </button>
            <Link href="/app/login" className="nola-btn-secondary w-full">
              {messages.auth.loginButton}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const students = dashboard?.students ?? [];
  const topMissedWords = (dashboard?.topMissedWords ?? []).slice(0, 8);
  const maxMissedCount = Math.max(
    1,
    ...topMissedWords.map((w) => w.count)
  );
  const chartStudents = students.slice(0, 10);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      {/* Header */}
      <header className="flex flex-col justify-between gap-4 border-b border-[#E7DFD3] pb-5 md:flex-row md:items-center">
        <div className="min-w-0">
          <Link
            href="/app/teacher"
            className="inline-flex items-center gap-1 rounded-full border border-[#E7DFD3] bg-white px-3 py-1 text-xs font-bold text-[#4A5568] hover:border-[#165DFC] hover:text-[#165DFC]"
          >
            ← {messages.classes.title}
          </Link>
          <h1 className="mt-2.5 flex items-center gap-2.5 font-sans text-2xl font-extrabold tracking-tight text-[var(--nola-ink)] sm:text-3xl">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FFF3EB] text-[#FF6B1A]">
              <BarChart3 className="h-5 w-5" aria-hidden="true" />
            </span>
            <span>{messages.dashboard.title}</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--nola-ink-secondary)]">
            {messages.dashboard.subtitle}
          </p>
        </div>

        {classes.length > 0 && (
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2.5 sm:w-auto">
            <select
              aria-label={messages.classes.className}
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="min-h-11 w-full min-w-0 max-w-full rounded-full border-2 border-[#E7DFD3] bg-[var(--nola-surface)] px-4 py-2 text-sm font-bold text-[var(--nola-ink)] focus:border-[#165DFC] focus:outline-none sm:w-auto sm:max-w-[320px]"
            >
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name} ({cls.classCode})
                </option>
              ))}
            </select>
            <Link
              href="/app/teacher/students"
              className="nola-btn-secondary !min-h-11 !px-4 text-xs sm:text-sm"
            >
              <Users className="h-4 w-4 text-[var(--nola-primary)]" aria-hidden="true" />
              <span>Semua Siswa</span>
            </Link>
            <Link
              href={`/app/teacher/challenges?classId=${encodeURIComponent(selectedClassId)}`}
              className="nola-btn-secondary !min-h-11 !px-4 text-xs sm:text-sm"
            >
              <Trophy className="h-4 w-4 text-[var(--nola-accent)]" aria-hidden="true" />
              <span>{messages.nav.challenges}</span>
            </Link>
          </div>
        )}
      </header>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[var(--nola-danger)]/35 bg-[var(--nola-danger-soft)] p-3 text-sm font-semibold text-[var(--nola-danger)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {dashLoading && !dashboard ? (
        <div className="flex items-center justify-center gap-2 py-14 text-sm text-[var(--nola-ink-muted)]">
          <Loader2 className="h-5 w-5 animate-spin text-[var(--nola-primary)]" aria-hidden="true" />
          <span>{messages.common.loading}</span>
        </div>
      ) : dashboard ? (
        <>
          {/* 4 Summary KPI Cards */}
          <section
            aria-label={messages.dashboard.classSummary}
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="nola-card-interactive p-5">
              <div className="flex items-center justify-between text-xs font-bold text-[var(--nola-ink-muted)]">
                <span>{messages.dashboard.averageScore}</span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#FFF3EB] text-[#FF6B1A]">
                  <Award className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-2 text-3xl font-extrabold text-[var(--nola-primary-ink)] tabular-nums">
                {Math.round(dashboard.summary.avgScore)}%
              </p>
            </div>

            <div className="nola-card-interactive p-5">
              <div className="flex items-center justify-between text-xs font-bold text-[var(--nola-ink-muted)]">
                <span>{messages.dashboard.activeStudents}</span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Users className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-2 text-3xl font-extrabold text-[var(--nola-ink)] tabular-nums">
                {dashboard.summary.activeStudentsCount}
                <span className="text-base font-semibold text-[var(--nola-ink-muted)]">
                  {' '}
                  / {dashboard.summary.totalStudents}
                </span>
              </p>
            </div>

            <div className="nola-card-interactive p-5">
              <div className="flex items-center justify-between text-xs font-bold text-[var(--nola-ink-muted)]">
                <span>{messages.dashboard.completedChallenges}</span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#EEF4FF] text-[#165DFC]">
                  <Trophy className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-2 text-3xl font-extrabold text-[var(--nola-ink)] tabular-nums">
                {dashboard.summary.totalSubmissions}
              </p>
              <p className="mt-0.5 text-xs text-[var(--nola-ink-muted)] tabular-nums">
                {dashboard.summary.challengeCount} {messages.nav.challenges.toLowerCase()}
              </p>
            </div>

            <div className="nola-card-interactive p-5">
              <div className="flex items-center justify-between text-xs font-bold text-[var(--nola-ink-muted)]">
                <span>{messages.dashboard.speakingAttemptsCount}</span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#FFF3EB] text-[#FF6B1A]">
                  <Mic className="h-4 w-4" aria-hidden="true" />
                </span>
              </div>
              <p className="mt-2 text-3xl font-extrabold text-[var(--nola-ink)] tabular-nums">
                {dashboard.summary.totalSpeakingAttempts}
              </p>
            </div>
          </section>

          {/* 2 Lightweight Pure-SVG Charts */}
          <section className="grid gap-6 lg:grid-cols-2">
            {/* Chart 1: Student Average Scores Vertical Bar Chart */}
            <div className="nola-card p-5">
              <h2 className="text-base font-extrabold text-[var(--nola-ink)]">
                {messages.dashboard.averageScore} — {messages.dashboard.perStudentTable}
              </h2>
              {chartStudents.length === 0 ? (
                <p className="py-10 text-center text-sm text-[var(--nola-ink-muted)]">
                  {messages.common.noData}
                </p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <svg
                    viewBox="0 0 560 220"
                    className="h-56 w-full min-w-[320px]"
                    role="img"
                    aria-label={messages.dashboard.averageScore}
                  >
                    {/* Gridlines 0%, 50%, 100% */}
                    {[0, 50, 100].map((val) => {
                      const y = 170 - (val / 100) * 140;
                      return (
                        <g key={val}>
                          <line
                            x1="40"
                            y1={y}
                            x2="545"
                            y2={y}
                            stroke="#f0d9c6"
                            strokeDasharray="3 3"
                          />
                          <text
                            x="32"
                            y={y + 4}
                            textAnchor="end"
                            fontSize="10"
                            fill="#52525b"
                            fontWeight="600"
                          >
                            {val}%
                          </text>
                        </g>
                      );
                    })}

                    {/* Bars */}
                    {chartStudents.map((st, idx) => {
                      const slotW = 500 / chartStudents.length;
                      const barW = Math.min(44, Math.max(18, slotW - 14));
                      const x = 44 + idx * slotW + (slotW - barW) / 2;
                      const pct = Math.max(0, Math.min(100, Math.round(st.avgScore)));
                      const barH = Math.max(4, (pct / 100) * 140);
                      const y = 170 - barH;

                      return (
                        <g key={st.studentId}>
                          <rect
                            x={x}
                            y={y}
                            width={barW}
                            height={barH}
                            rx="6"
                            fill="#c2410c"
                          />
                          <text
                            x={x + barW / 2}
                            y={y - 6}
                            textAnchor="middle"
                            fontSize="11"
                            fontWeight="700"
                            fill="#7c2d12"
                          >
                            {pct}%
                          </text>
                          <text
                            x={x + barW / 2}
                            y="194"
                            textAnchor="middle"
                            fontSize="11"
                            fontWeight="600"
                            fill="#18181b"
                          >
                            {st.nickname.slice(0, 9)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}
            </div>

            {/* Chart 2: Frequently Missed Speaking Words Horizontal Bar Chart */}
            <div className="nola-card p-5">
              <h2 className="text-base font-extrabold text-[var(--nola-ink)]">
                {messages.dashboard.frequentMissedWordsTitle}
              </h2>
              <p className="mt-0.5 text-xs text-[var(--nola-ink-secondary)]">
                {messages.dashboard.frequentMissedWordsSubtitle}
              </p>

              {topMissedWords.length === 0 ? (
                <p className="py-10 text-center text-sm text-[var(--nola-ink-muted)]">
                  {messages.dashboard.noMissedWords}
                </p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <svg
                    viewBox={`0 0 560 ${Math.max(120, topMissedWords.length * 34 + 12)}`}
                    className="w-full min-w-[320px]"
                    role="img"
                    aria-label={messages.dashboard.frequentMissedWordsTitle}
                  >
                    {topMissedWords.map((item, idx) => {
                      const y = 10 + idx * 34;
                      const barWidth = Math.max(
                        16,
                        (item.count / maxMissedCount) * 310
                      );
                      return (
                        <g key={`${item.language}-${item.word}`}>
                          <text
                            x="0"
                            y={y + 16}
                            fontSize="12"
                            fontWeight="700"
                            fill="#18181b"
                          >
                            {item.word.slice(0, 18)} [{item.language.toUpperCase()}]
                          </text>
                          <rect
                            x="175"
                            y={y + 3}
                            width="310"
                            height="18"
                            rx="6"
                            fill="#f4f0e8"
                          />
                          <rect
                            x="175"
                            y={y + 3}
                            width={barWidth}
                            height="18"
                            rx="6"
                            fill="#1e40af"
                          />
                          <text
                            x="495"
                            y={y + 16}
                            fontSize="12"
                            fontWeight="700"
                            fill="#1e3a8a"
                          >
                            {t('dashboard.missedCountLabel', { count: item.count })}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}
            </div>
          </section>

          {/* Per-Student Progress Table */}
          <section className="nola-card overflow-hidden">
            <div className="border-b border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-5 py-3.5">
              <h2 className="text-base font-extrabold text-[var(--nola-ink)]">
                {messages.dashboard.perStudentTable}
              </h2>
            </div>

            {students.length === 0 ? (
              <p className="p-6 text-center text-sm text-[var(--nola-ink-muted)]">
                {messages.attendance.noStudentsYet}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--nola-border)] bg-[var(--nola-surface)] text-xs font-bold text-[var(--nola-ink-muted)] uppercase">
                      <th className="px-4 py-3">{messages.dashboard.colStudent}</th>
                      <th className="px-4 py-3">Akun</th>
                      <th className="px-4 py-3">
                        {messages.dashboard.colLevel} &amp; {messages.dashboard.colPoints}
                      </th>
                      <th className="px-4 py-3">
                        {messages.dashboard.completedChallenges}
                      </th>
                      <th className="px-4 py-3">{messages.dashboard.colAvgScore}</th>
                      <th className="px-4 py-3">
                        {messages.dashboard.speakingAttemptsCount}
                      </th>
                      <th className="px-4 py-3">
                        {messages.dashboard.frequentMissedWordsTitle}
                      </th>
                      <th className="px-4 py-3 text-right">Profil</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--nola-border)]">
                    {students.map((st) => (
                      <tr key={st.studentId} className="hover:bg-[var(--nola-surface-subtle)]/50">
                        <td className="px-4 py-3 font-extrabold text-[var(--nola-ink)]">
                          <Link
                            href={`/app/teacher/students/${encodeURIComponent(st.studentId)}`}
                            className="hover:text-[#165DFC] hover:underline"
                          >
                            {st.nickname}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {st.account?.linked ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                Akun Terdaftar
                              </span>
                              <p className="font-semibold text-[var(--nola-ink)]">
                                {st.account.fullName}
                                {st.account.kelas ? ` · ${st.account.kelas}` : ''}
                              </p>
                              <p className="font-mono text-[11px] text-[var(--nola-ink-muted)]">
                                {st.account.nis ? `NIS ${st.account.nis}` : ''}
                                {st.account.nis && st.account.email ? ' · ' : ''}
                                {st.account.email ?? ''}
                              </p>
                            </div>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-[#F7F1E6] px-2 py-0.5 text-[10px] font-semibold text-[#64748B]">
                              Tamu (Kode Kelas)
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                            <span className="rounded-full bg-[var(--nola-primary-soft)] px-2 py-0.5 text-[var(--nola-primary-ink)]">
                              {t('profile.levelLabel', { level: st.level })}
                            </span>
                            <span className="text-[var(--nola-accent)]">
                              {st.totalPoints} {messages.profile.pointsUnit}
                            </span>
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold text-[var(--nola-ink-secondary)]">
                          {st.challengesCompleted} ({st.totalAttempts}x)
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-full bg-[var(--nola-success-soft)] px-2.5 py-0.5 text-xs font-extrabold text-[var(--nola-success)]">
                            {Math.round(st.avgScore)}%
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold text-[var(--nola-ink-secondary)]">
                          {st.speakingAttemptsCount}
                        </td>
                        <td className="px-4 py-3">
                          {st.frequentMissedWords.length === 0 ? (
                            <span className="text-xs text-[var(--nola-ink-muted)]">—</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {st.frequentMissedWords.slice(0, 4).map((mw) => (
                                <span
                                  key={`${mw.language}-${mw.word}`}
                                  className="rounded-md bg-[var(--nola-warning-soft)] px-2 py-0.5 text-xs font-bold text-[var(--nola-warning)]"
                                >
                                  {mw.word} ({mw.count}×)
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/app/teacher/students/${encodeURIComponent(st.studentId)}`}
                            className="inline-flex min-h-9 items-center gap-1 rounded-full border border-[#165DFC]/30 bg-[#EEF4FF] px-3 py-1 text-xs font-extrabold text-[#165DFC] transition hover:bg-[#165DFC] hover:text-white"
                          >
                            Profil →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Point Weights & Optional Leaderboard Settings Card (PRD 5.11 KP) */}
          <section className="nola-card p-5 sm:p-6">
            <div className="flex items-center gap-2">
              <Sliders className="h-5 w-5 text-[var(--nola-primary)]" aria-hidden="true" />
              <h2 className="text-lg font-extrabold text-[var(--nola-ink)]">
                {messages.dashboard.pointWeightsTitle} &amp;{' '}
                {messages.dashboard.leaderboardToggleTitle}
              </h2>
            </div>
            <p className="mt-1 text-sm text-[var(--nola-ink-secondary)]">
              {messages.dashboard.pointWeightsSubtitle}
            </p>

            <form
              onSubmit={(e) => void handleSaveSettings(e)}
              className="mt-5 space-y-5"
            >
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="weight-easy"
                    className="block text-xs font-bold text-[var(--nola-ink)]"
                  >
                    {messages.dashboard.easyPointsLabel}
                  </label>
                  <input
                    id="weight-easy"
                    type="number"
                    min={1}
                    max={10000}
                    value={easyWeight}
                    onChange={(e) => setEasyWeight(Number(e.target.value))}
                    className="mt-1 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-sm font-bold text-[var(--nola-ink)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="weight-medium"
                    className="block text-xs font-bold text-[var(--nola-ink)]"
                  >
                    {messages.dashboard.mediumPointsLabel}
                  </label>
                  <input
                    id="weight-medium"
                    type="number"
                    min={1}
                    max={10000}
                    value={mediumWeight}
                    onChange={(e) => setMediumWeight(Number(e.target.value))}
                    className="mt-1 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-sm font-bold text-[var(--nola-ink)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="weight-hard"
                    className="block text-xs font-bold text-[var(--nola-ink)]"
                  >
                    {messages.dashboard.hardPointsLabel}
                  </label>
                  <input
                    id="weight-hard"
                    type="number"
                    min={1}
                    max={10000}
                    value={hardWeight}
                    onChange={(e) => setHardWeight(Number(e.target.value))}
                    className="mt-1 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2.5 text-sm font-bold text-[var(--nola-ink)]"
                  />
                </div>
              </div>

              {/* Explicit Leaderboard Toggle (OFF by default) */}
              <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-4 sm:flex-row sm:items-center">
                <div>
                  <p className="text-sm font-extrabold text-[var(--nola-ink)]">
                    {messages.dashboard.leaderboardToggleTitle}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--nola-ink-secondary)]">
                    {messages.dashboard.leaderboardToggleDesc}{' '}
                    <span className="font-semibold text-[var(--nola-ink)]">
                      {messages.dashboard.leaderboardOffDefaultNote}
                    </span>
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={leaderboardEnabled}
                  onClick={() => setLeaderboardEnabled((v) => !v)}
                  className={`inline-flex min-h-11 shrink-0 items-center gap-2.5 rounded-full border px-4 py-2 text-xs font-extrabold transition-colors ${
                    leaderboardEnabled
                      ? 'border-[var(--nola-primary)] bg-[var(--nola-primary)] text-white'
                      : 'border-[var(--nola-border-strong)] bg-[var(--nola-surface)] text-[var(--nola-ink-secondary)]'
                  }`}
                >
                  <span
                    className={`h-3 w-3 rounded-full ${
                      leaderboardEnabled ? 'bg-white' : 'bg-[var(--nola-border-strong)]'
                    }`}
                  />
                  <span>
                    {leaderboardEnabled
                      ? messages.dashboard.leaderboardEnabled
                      : messages.dashboard.leaderboardDisabled}
                  </span>
                </button>
              </div>

              {savedNotice && (
                <p
                  role="status"
                  className="flex items-center gap-1.5 rounded-xl bg-[var(--nola-success-soft)] px-3.5 py-2 text-xs font-bold text-[var(--nola-success)]"
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{savedNotice}</span>
                </p>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="nola-btn-primary"
                >
                  {savingSettings ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{messages.dashboard.saveWeights}</span>
                </button>
              </div>
            </form>
          </section>
        </>
      ) : null}
    </div>
  );
}

export default function TeacherDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex max-w-6xl items-center justify-center px-4 py-20">
          <Loader2
            className="h-6 w-6 animate-spin text-[var(--nola-primary)]"
            aria-hidden="true"
          />
        </div>
      }
    >
      <TeacherDashboardContent />
    </Suspense>
  );
}
