'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  CheckCircle2,
  Loader2,
  Mic,
  QrCode,
  Trophy,
  User,
} from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';
import type { LanguageCode } from '@/types';

interface StudentProfileData {
  student: {
    id: string;
    nickname: string;
    classId: string;
    className: string;
    classCode: string;
    totalPoints: number;
    level: number;
    currentLevelMin: number;
    nextLevelMin: number;
    progressPercent: number;
  };
  submissions: Array<{
    id: string;
    challengeId: string;
    challengeTitle?: string;
    attemptNumber: number;
    score: number;
    maxScore?: number;
    pointsAwarded: number;
    submittedAt: string;
  }>;
  speakingSummary: {
    totalAttempts: number;
    avgAccuracy: number;
    recentAttempts: Array<{
      id: string;
      language: LanguageCode;
      targetSentence: string;
      accuracy: number;
      createdAt: string;
    }>;
  };
  leaderboardEnabled: boolean;
  leaderboard: Array<{
    rank: number;
    nickname: string;
    level: number;
    totalPoints: number;
    isMe: boolean;
  }> | null;
}

export default function StudentProfilePage() {
  const { messages, t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<StudentProfileData | null>(null);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    setUnauthenticated(false);
    try {
      const res = await fetch('/api/student/profile', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        setUnauthenticated(true);
        setProfile(null);
        return;
      }
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errData.error ?? messages.common.error);
        return;
      }
      const data = (await res.json()) as StudentProfileData;
      setProfile(data);
    } catch {
      setError(messages.common.error);
    } finally {
      setLoading(false);
    }
  }, [messages.common.error]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  if (loading) {
    return (
      <div className="mx-auto flex max-w-4xl items-center justify-center gap-2 px-4 py-20 text-sm font-semibold text-[var(--nola-ink-secondary)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--nola-primary)]" aria-hidden="true" />
        <span>{messages.common.loading}</span>
      </div>
    );
  }

  if (unauthenticated) {
    return (
      <div className="mx-auto max-w-md px-4 py-14 sm:px-6">
        <div className="nola-card p-6 text-center sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--nola-accent-soft)] text-[var(--nola-accent)]">
            <QrCode className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="font-editorial mt-4 text-2xl font-normal text-[var(--nola-ink)]">
            {messages.auth.joinClassTitle}
          </h1>
          <p className="mt-2 text-sm text-[var(--nola-ink-secondary)]">
            {messages.auth.joinClassSubtitle}
          </p>
          <div className="mt-6">
            <Link href="/app/join" className="nola-btn-primary w-full">
              <QrCode className="h-4 w-4" aria-hidden="true" />
              <span>{messages.auth.joinButton}</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12 sm:px-6">
        <div className="nola-card p-6 text-center">
          <AlertCircle
            className="mx-auto h-10 w-10 text-[var(--nola-danger)]"
            aria-hidden="true"
          />
          <p className="mt-3 text-base font-bold text-[var(--nola-ink)]">
            {error ?? messages.common.error}
          </p>
          <button
            type="button"
            onClick={() => void loadProfile()}
            className="nola-btn-primary mt-5"
          >
            {messages.common.retry}
          </button>
        </div>
      </div>
    );
  }

  const { student, submissions, speakingSummary, leaderboardEnabled, leaderboard } =
    profile;
  const remainingToNext = Math.max(0, student.nextLevelMin - student.totalPoints);

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      {/* Top Back Links */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href={`/app/class/${encodeURIComponent(student.classCode)}`}
          className="inline-flex min-h-9 items-center gap-1.5 text-sm font-bold text-[var(--nola-primary)] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>
            {student.className} ({student.classCode})
          </span>
        </Link>
        <Link href="/app/student/challenges" className="nola-btn-secondary text-xs">
          <Trophy className="h-3.5 w-3.5 text-[var(--nola-accent)]" aria-hidden="true" />
          <span>{messages.nav.challenges}</span>
        </Link>
      </div>

      {/* Hero Level & Total Points Card */}
      <header className="nola-card p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-4">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[var(--nola-primary)] text-2xl font-extrabold text-white shadow-sm">
              L{student.level}
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-editorial text-2xl font-normal text-[var(--nola-ink)]">
                  {student.nickname}
                </h1>
                <span className="rounded-full bg-[var(--nola-primary-soft)] px-3 py-0.5 text-xs font-extrabold text-[var(--nola-primary-ink)]">
                  {t('profile.levelLabel', { level: student.level })}
                </span>
              </div>
              <p className="mt-1 text-xs font-semibold text-[var(--nola-ink-secondary)]">
                {messages.profile.classCode}:{' '}
                <span className="font-mono font-extrabold text-[var(--nola-ink)]">
                  {student.classCode}
                </span>
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--nola-accent)]/35 bg-[var(--nola-accent-soft)]/70 px-5 py-3 text-left sm:text-right">
            <p className="text-xs font-bold text-[var(--nola-accent)] uppercase">
              {messages.profile.totalPoints}
            </p>
            <p className="text-3xl font-extrabold text-[var(--nola-ink)]">
              {student.totalPoints}{' '}
              <span className="text-sm font-bold text-[var(--nola-ink-secondary)]">
                {messages.profile.pointsUnit}
              </span>
            </p>
          </div>
        </div>

        {/* Visual Progress Bar to Next Level */}
        <div className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
            <span className="text-[var(--nola-ink)]">
              {t('profile.progressToNextLevel', { nextLevel: student.level + 1 })}
            </span>
            <span className="text-[var(--nola-primary-ink)]">
              {remainingToNext > 0
                ? t('profile.nextLevelAt', { remaining: remainingToNext })
                : messages.profile.maxLevelReached}
            </span>
          </div>
          <div className="mt-2 h-3 w-full overflow-hidden rounded-full bg-[var(--nola-surface-subtle)]">
            <div
              className="h-full rounded-full bg-[var(--nola-primary)] transition-all"
              style={{
                width: `${Math.max(4, Math.min(100, student.progressPercent))}%`,
              }}
            />
          </div>
          <div className="mt-1 flex justify-between text-[0.7rem] font-semibold text-[var(--nola-ink-muted)]">
            <span>{student.currentLevelMin}</span>
            <span>{student.nextLevelMin}</span>
          </div>
        </div>
      </header>

      {/* Two-Column Activity: Challenges & Speaking */}
      <div className="grid gap-6 md:grid-cols-2">
        {/* Challenge History */}
        <section className="nola-card p-5">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-[var(--nola-ink)]">
            <Trophy className="h-5 w-5 text-[var(--nola-accent)]" aria-hidden="true" />
            <span>{messages.profile.recentSubmissions}</span>
          </h2>

          {submissions.length === 0 ? (
            <p className="mt-4 text-sm text-[var(--nola-ink-muted)]">
              {messages.profile.noActivityYet}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--nola-border)]">
              {submissions.map((sub) => (
                <li
                  key={sub.id}
                  className="flex items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/app/student/challenges/${encodeURIComponent(sub.challengeId)}`}
                      className="block truncate font-bold text-[var(--nola-ink)] hover:text-[var(--nola-primary)] hover:underline"
                    >
                      {sub.challengeTitle || sub.challengeId}
                    </Link>
                    <p className="text-[var(--nola-ink-muted)]">
                      #{sub.attemptNumber} •{' '}
                      {new Date(sub.submittedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 font-extrabold">
                    <span className="rounded-full bg-[var(--nola-primary-soft)] px-2 py-0.5 text-[var(--nola-primary-ink)]">
                      {Math.round(sub.score)}%
                    </span>
                    <span className="text-[var(--nola-accent)]">
                      +{sub.pointsAwarded}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Speaking Practice Summary */}
        <section className="nola-card p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-[var(--nola-ink)]">
              <Mic className="h-5 w-5 text-[var(--nola-primary)]" aria-hidden="true" />
              <span>{messages.profile.speakingHistory}</span>
            </h2>
            <Link
              href="/app/speaking"
              className="text-xs font-bold text-[var(--nola-primary)] hover:underline"
            >
              {messages.nav.speaking} →
            </Link>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-[var(--nola-surface-subtle)] p-3">
              <p className="text-[0.7rem] font-bold text-[var(--nola-ink-muted)]">
                {messages.dashboard.speakingAttemptsCount}
              </p>
              <p className="mt-0.5 text-xl font-extrabold text-[var(--nola-ink)]">
                {speakingSummary.totalAttempts}
              </p>
            </div>
            <div className="rounded-xl bg-[var(--nola-surface-subtle)] p-3">
              <p className="text-[0.7rem] font-bold text-[var(--nola-ink-muted)]">
                {messages.dashboard.colSpeakingAccuracy}
              </p>
              <p className="mt-0.5 text-xl font-extrabold text-[var(--nola-primary-ink)]">
                {Math.round(speakingSummary.avgAccuracy)}%
              </p>
            </div>
          </div>

          {speakingSummary.recentAttempts.length > 0 ? (
            <ul className="mt-3 divide-y divide-[var(--nola-border)]">
              {speakingSummary.recentAttempts.slice(0, 6).map((att) => (
                <li
                  key={att.id}
                  className="flex items-center justify-between gap-2 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[var(--nola-ink)]">
                      {att.targetSentence}
                    </p>
                    <p className="text-[0.7rem] text-[var(--nola-ink-muted)] uppercase">
                      {att.language} •{' '}
                      {new Date(att.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--nola-success-soft)] px-2 py-0.5 font-extrabold text-[var(--nola-success)]">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    {Math.round(
                      att.accuracy <= 1 ? att.accuracy * 100 : att.accuracy
                    )}
                    %
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-xs text-[var(--nola-ink-muted)]">
              {messages.profile.noActivityYet}
            </p>
          )}
        </section>
      </div>

      {/* OPTIONAL CLASS LEADERBOARD — ONLY shown when Teacher explicitly enables it! */}
      {leaderboardEnabled && Array.isArray(leaderboard) && leaderboard.length > 0 && (
        <section className="nola-card p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-extrabold text-[var(--nola-ink)]">
              <Award className="h-5 w-5 text-[var(--nola-accent)]" aria-hidden="true" />
              <span>{messages.dashboard.leaderboardSectionTitle}</span>
            </h2>
            <span className="rounded-full bg-[var(--nola-surface-subtle)] px-2.5 py-0.5 text-xs font-bold text-[var(--nola-ink-muted)]">
              {student.className}
            </span>
          </div>

          <ul className="mt-3 divide-y divide-[var(--nola-border)]">
            {leaderboard.map((row) => (
              <li
                key={`${row.rank}-${row.nickname}`}
                className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm ${
                  row.isMe
                    ? 'bg-[var(--nola-primary-soft)]/70 font-extrabold'
                    : ''
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--nola-surface-subtle)] font-mono text-xs font-extrabold text-[var(--nola-ink)]">
                    #{row.rank}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-bold text-[var(--nola-ink)]">
                    <User className="h-3.5 w-3.5 text-[var(--nola-primary)]" aria-hidden="true" />
                    {row.nickname}
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs font-extrabold">
                  <span className="rounded-full bg-white px-2 py-0.5 text-[var(--nola-primary-ink)]">
                    L{row.level}
                  </span>
                  <span className="text-[var(--nola-accent)]">
                    {row.totalPoints} {messages.profile.pointsUnit}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
