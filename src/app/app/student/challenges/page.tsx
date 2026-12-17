'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  Mic,
  QrCode,
  Trophy,
  User,
} from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';
import type { Difficulty, LanguageCode, QuizQuestion, StudentSessionUser } from '@/types';

interface HydratedStudent extends StudentSessionUser {
  className?: string;
  totalPoints?: number;
  level?: number;
  currentLevelMin?: number;
  nextLevelMin?: number;
  progressPercent?: number;
}

interface StudentChallengeListItem {
  id: string;
  classId: string;
  title: string;
  description?: string;
  materialSummary?: string;
  language: LanguageCode;
  difficulty: Difficulty;
  questions: QuizQuestion[];
  dueAt: string | null;
  maxAttempts: number;
  attemptsUsed: number;
  remainingAttempts: number;
  bestScore: number | null;
  bestPoints: number | null;
  isPastDue: boolean;
}

export default function StudentChallengesListPage() {
  const { messages, t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [student, setStudent] = useState<HydratedStudent | null>(null);
  const [challenges, setChallenges] = useState<StudentChallengeListItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const meRes = await fetch('/api/auth/me', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const meData = (await meRes.json().catch(() => ({}))) as {
        student?: HydratedStudent | null;
      };
      if (!meData.student) {
        setStudent(null);
        setChallenges([]);
        return;
      }
      setStudent(meData.student);

      const chRes = await fetch('/api/challenges?role=student', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!chRes.ok) {
        const errData = (await chRes.json().catch(() => ({}))) as { error?: string };
        setError(errData.error ?? messages.common.error);
        return;
      }
      const chData = (await chRes.json()) as {
        challenges?: StudentChallengeListItem[];
      };
      setChallenges(Array.isArray(chData.challenges) ? chData.challenges : []);
    } catch {
      setError(messages.common.error);
    } finally {
      setLoading(false);
    }
  }, [messages.common.error]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const difficultyMeta = (diff: Difficulty) => {
    if (diff === 'easy') {
      return {
        label: messages.challenges.difficultyEasy,
        cls: 'bg-[var(--nola-success-soft)] text-[var(--nola-success)]',
      };
    }
    if (diff === 'hard') {
      return {
        label: messages.challenges.difficultyHard,
        cls: 'bg-[var(--nola-danger-soft)] text-[var(--nola-danger)]',
      };
    }
    return {
      label: messages.challenges.difficultyMedium,
      cls: 'bg-[var(--nola-warning-soft)] text-[var(--nola-warning)]',
    };
  };

  if (loading) {
    return (
      <div className="mx-auto flex max-w-4xl items-center justify-center gap-2 px-4 py-20 text-sm font-semibold text-[var(--nola-ink-secondary)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--nola-primary)]" aria-hidden="true" />
        <span>{messages.common.loading}</span>
      </div>
    );
  }

  if (!student) {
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

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      {/* Compact Student Level & Points Summary Card */}
      <section className="nola-card p-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--nola-primary)] text-white">
              <Award className="h-6 w-6" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-base font-extrabold text-[var(--nola-ink)]">
                  {student.nickname}
                </p>
                <span className="rounded-full bg-[var(--nola-primary-soft)] px-2.5 py-0.5 text-xs font-extrabold text-[var(--nola-primary-ink)]">
                  {t('profile.levelLabel', { level: student.level ?? 1 })}
                </span>
              </div>
              <p className="mt-0.5 text-xs font-semibold text-[var(--nola-ink-secondary)]">
                {student.className ?? student.classCode} •{' '}
                <span className="text-[var(--nola-accent)]">
                  {student.totalPoints ?? 0} {messages.profile.pointsUnit}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={
                student.classId
                  ? `/app/class/${encodeURIComponent(student.classId)}`
                  : '/app/student/classes'
              }
              className="nola-btn-secondary text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{messages.nav.whiteboard}</span>
            </Link>
            <Link href="/app/student/profile" className="nola-btn-primary text-xs">
              <User className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{messages.nav.profile}</span>
            </Link>
          </div>
        </div>

        {/* Mini Level Progress Bar */}
        {typeof student.progressPercent === 'number' && (
          <div className="mt-4">
            <div className="flex justify-between text-xs font-semibold text-[var(--nola-ink-muted)]">
              <span>
                {t('profile.progressToNextLevel', {
                  nextLevel: (student.level ?? 1) + 1,
                })}
              </span>
              <span>{Math.round(student.progressPercent)}%</span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--nola-surface-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--nola-primary)] transition-all"
                style={{
                  width: `${Math.max(4, Math.min(100, student.progressPercent))}%`,
                }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Header */}
      <div>
        <h1 className="font-editorial flex items-center gap-2 text-2xl font-normal text-[var(--nola-ink)]">
          <Trophy className="h-6 w-6 text-[var(--nola-accent)]" aria-hidden="true" />
          <span>{messages.challenges.title}</span>
        </h1>
        <p className="mt-1 text-xs text-[var(--nola-ink-secondary)]">
          {messages.challenges.retryPenaltyInfo}
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[var(--nola-danger)]/35 bg-[var(--nola-danger-soft)] p-3 text-sm font-semibold text-[var(--nola-danger)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Challenges List */}
      {challenges.length === 0 ? (
        <div className="nola-card p-8 text-center">
          <Trophy
            className="mx-auto h-10 w-10 text-[var(--nola-ink-muted)]"
            aria-hidden="true"
          />
          <p className="mt-3 text-base font-bold text-[var(--nola-ink)]">
            {messages.challenges.noChallenges}
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {challenges.map((ch) => {
            const diff = difficultyMeta(ch.difficulty);
            const questions = Array.isArray(ch.questions) ? ch.questions : [];
            const hasSpeaking = questions.some((q) => q.type === 'speaking');
            const attemptsUsed = ch.attemptsUsed ?? 0;
            const remainingAttempts =
              ch.remainingAttempts ?? Math.max(0, ch.maxAttempts - attemptsUsed);
            const isExhausted = remainingAttempts <= 0;
            const canAttempt = !isExhausted && !ch.isPastDue;

            return (
              <article
                key={ch.id}
                className="nola-card flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-extrabold text-[var(--nola-ink)]">
                      {ch.title}
                    </h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${diff.cls}`}
                    >
                      {diff.label}
                    </span>
                    <span className="rounded-full bg-[var(--nola-surface-subtle)] px-2 py-0.5 text-xs font-bold uppercase text-[var(--nola-ink-secondary)]">
                      {ch.language}
                    </span>
                    {ch.isPastDue && (
                      <span className="rounded-full bg-[var(--nola-danger-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--nola-danger)]">
                        {messages.challenges.pastDue}
                      </span>
                    )}
                  </div>

                  {(ch.materialSummary || ch.description) && (
                    <p className="line-clamp-2 text-xs text-[var(--nola-ink-secondary)]">
                      {ch.materialSummary || ch.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--nola-ink-secondary)]">
                    <span className="rounded-lg bg-[var(--nola-surface-subtle)] px-2.5 py-1">
                      {questions.length} {messages.boardQuiz.questionCountLabel.toLowerCase()}
                    </span>
                    {hasSpeaking && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--nola-primary-soft)] px-2.5 py-1 text-[var(--nola-primary-ink)]">
                        <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                        {messages.boardQuiz.typeSpeaking}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--nola-surface-subtle)] px-2.5 py-1">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('challenges.attemptInfo', {
                        current: attemptsUsed,
                        max: ch.maxAttempts,
                      })}
                    </span>
                    {typeof ch.bestScore === 'number' && Number.isFinite(ch.bestScore) && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--nola-success-soft)] px-2.5 py-1 text-[var(--nola-success)]">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {Math.round(ch.bestScore)}%
                      </span>
                    )}
                  </div>

                  {ch.dueAt && (
                    <p className="inline-flex items-center gap-1.5 text-xs text-[var(--nola-ink-muted)]">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {messages.challenges.dueDateLabel}:{' '}
                        {new Date(ch.dueAt).toLocaleString()}
                      </span>
                    </p>
                  )}
                </div>

                <div className="shrink-0">
                  <Link
                    href={`/app/student/challenges/${encodeURIComponent(ch.id)}`}
                    className={
                      canAttempt
                        ? 'nola-btn-primary w-full sm:w-auto'
                        : 'nola-btn-secondary w-full sm:w-auto'
                    }
                  >
                    <span>
                      {!canAttempt
                        ? messages.challenges.resultsTitle
                        : attemptsUsed > 0
                          ? messages.common.retry
                          : messages.challenges.startChallenge}
                    </span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
