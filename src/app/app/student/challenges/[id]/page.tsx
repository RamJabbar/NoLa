'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  Mic,
  RotateCcw,
  Send,
  Trophy,
  XCircle,
} from 'lucide-react';
import { getRetryMultiplier } from '@/lib/logic/scoring';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';
import { SpeakingPracticeWidget } from '@/components/speaking/SpeakingPracticeWidget';
import type {
  Difficulty,
  LanguageCode,
  PointWeights,
  QuizQuestion,
  SpeakingEvaluation,
} from '@/types';

interface ChallengeDetail {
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
}

interface PastSubmissionItem {
  id: string;
  attemptNumber: number;
  score: number;
  maxScore: number;
  pointsAwarded: number;
  submittedAt: string;
}

interface ChallengeGetResponse {
  challenge: ChallengeDetail;
  mySubmissions: PastSubmissionItem[];
  attemptsUsed: number;
  remainingAttempts: number;
  isPastDue: boolean;
  pointWeights: PointWeights;
}

interface GradedQuestionDetail {
  questionId: string;
  isCorrect: boolean;
  expected?: string;
  received?: string;
  correctAnswer?: string;
  accuracy?: number;
}

interface SubmitChallengeResponse {
  submission: {
    id: string;
    score: number;
    pointsAwarded: number;
    attemptNumber: number;
    correctCount: number;
    totalCount: number;
    details: GradedQuestionDetail[];
  };
  student: {
    totalPoints: number;
    level: number;
    nextLevelMin: number;
    progressPercent: number;
  };
  remainingAttempts: number;
}

type AnswerValue = string | { spokenText: string; accuracy: number };

export default function StudentChallengeSolverPage() {
  const params = useParams<{ id: string }>();
  const challengeId = typeof params?.id === 'string' ? params.id : '';

  const { messages, t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<ChallengeGetResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [summaryExpanded, setSummaryExpanded] = useState(true);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const [speakingEvalByQ, setSpeakingEvalByQ] = useState<
    Record<string, SpeakingEvaluation>
  >({});

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitChallengeResponse | null>(null);

  const loadChallenge = useCallback(async () => {
    if (!challengeId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/challenges/${encodeURIComponent(challengeId)}?role=student`,
        { credentials: 'same-origin', cache: 'no-store' }
      );
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errData.error ?? messages.common.error);
        setData(null);
        return;
      }
      const payload = (await res.json()) as ChallengeGetResponse;
      setData(payload);
    } catch {
      setError(messages.common.error);
    } finally {
      setLoading(false);
    }
  }, [challengeId, messages.common.error]);

  useEffect(() => {
    void loadChallenge();
  }, [loadChallenge]);

  const handleSubmit = async () => {
    if (!data || submitting) return;

    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(
        `/api/challenges/${encodeURIComponent(data.challenge.id)}/submit`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ answers: answersRef.current }),
        }
      );
      const payload = (await res.json().catch(() => ({}))) as
        | SubmitChallengeResponse
        | { error?: string };

      if (!res.ok || !('submission' in payload)) {
        setSubmitError(
          ('error' in payload ? payload.error : undefined) ?? messages.common.error
        );
        return;
      }

      setResult(payload);
      notifyAuthChanged();
      await loadChallenge();
    } catch {
      setSubmitError(messages.common.error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTryAgain = () => {
    setResult(null);
    setAnswers({});
    setSpeakingEvalByQ({});
    setSubmitError(null);
  };

  if (loading) {
    return (
      <div className="mx-auto flex max-w-3xl items-center justify-center gap-2 px-4 py-20 text-sm font-semibold text-[var(--nola-ink-secondary)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--nola-primary)]" aria-hidden="true" />
        <span>{messages.common.loading}</span>
      </div>
    );
  }

  if (error || !data) {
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
          <div className="mt-5 flex justify-center gap-2">
            <Link href="/app/student/challenges" className="nola-btn-secondary">
              {messages.common.back}
            </Link>
            <Link href="/app/join" className="nola-btn-primary">
              {messages.nav.joinClass}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const {
    challenge,
    isPastDue,
    pointWeights,
  } = data;

  const mySubmissions = Array.isArray(data.mySubmissions) ? data.mySubmissions : [];
  const attemptsUsed = data.attemptsUsed ?? mySubmissions.length;
  const remainingAttempts =
    data.remainingAttempts ?? Math.max(0, challenge.maxAttempts - attemptsUsed);
  const challengeQuestions = Array.isArray(challenge.questions) ? challenge.questions : [];

  const studyNotes = challenge.materialSummary || challenge.description || '';
  const nextAttemptNumber = attemptsUsed + 1;
  const nextMultiplierPercent = Math.round(
    getRetryMultiplier(nextAttemptNumber) * 100
  );
  const basePoints = pointWeights?.[challenge.difficulty] ?? 100;
  const canSolveNow = !result && remainingAttempts > 0 && !isPastDue;

  const diffLabel =
    challenge.difficulty === 'easy'
      ? messages.challenges.difficultyEasy
      : challenge.difficulty === 'hard'
        ? messages.challenges.difficultyHard
        : messages.challenges.difficultyMedium;

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
      {/* Back Nav */}
      <div>
        <Link
          href="/app/student/challenges"
          className="inline-flex min-h-9 items-center gap-1.5 text-sm font-bold text-[var(--nola-primary)] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{messages.challenges.title}</span>
        </Link>
      </div>

      {/* Challenge Title + Transparent Scoring Info Bar */}
      <header className="nola-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h1 className="font-editorial text-xl font-normal text-[var(--nola-ink)] sm:text-2xl">
            {challenge.title}
          </h1>
          <div className="flex items-center gap-1.5 text-xs font-bold">
            <span className="rounded-full bg-[var(--nola-primary-soft)] px-2.5 py-0.5 text-[var(--nola-primary-ink)]">
              {diffLabel} ({basePoints} {messages.profile.pointsUnit})
            </span>
            <span className="rounded-full bg-[var(--nola-surface-subtle)] px-2 py-0.5 uppercase text-[var(--nola-ink-secondary)]">
              {challenge.language}
            </span>
          </div>
        </div>

        {/* Transparent Retry Multiplier & Attempt Info */}
        <div className="mt-3.5 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-3 text-xs">
          <Info className="h-4 w-4 shrink-0 text-[var(--nola-primary)]" aria-hidden="true" />
          <span className="font-bold text-[var(--nola-ink)]">
            {t('challenges.attemptInfo', {
              current: Math.min(nextAttemptNumber, challenge.maxAttempts),
              max: challenge.maxAttempts,
            })}
          </span>
          <span className="text-[var(--nola-ink-muted)]">•</span>
          <span className="font-bold text-[var(--nola-accent)]">
            {t('challenges.multiplierApplied', {
              multiplier: nextMultiplierPercent,
            })}
          </span>
          <span className="w-full text-[0.7rem] text-[var(--nola-ink-muted)]">
            {messages.challenges.retryPenaltyInfo}
          </span>
        </div>
      </header>

      {/* Collapsible Ringkasan Materi Study Card */}
      {studyNotes && (
        <section className="nola-card overflow-hidden">
          <button
            type="button"
            onClick={() => setSummaryExpanded((v) => !v)}
            aria-expanded={summaryExpanded}
            className="flex min-h-11 w-full items-center justify-between gap-2 bg-[var(--nola-surface-subtle)] px-4 py-3 text-left text-sm font-extrabold text-[var(--nola-ink)]"
          >
            <span className="inline-flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-[var(--nola-primary)]" aria-hidden="true" />
              <span>{messages.materials.materialSummaryLabel}</span>
            </span>
            {summaryExpanded ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
          {summaryExpanded && (
            <div className="border-t border-[var(--nola-border)] p-4 text-sm leading-relaxed whitespace-pre-wrap text-[var(--nola-ink-secondary)]">
              {studyNotes}
            </div>
          )}
        </section>
      )}

      {/* GRADED RESULT VIEW */}
      {result && (
        <section
          aria-live="polite"
          className="nola-card space-y-5 border-2 border-[var(--nola-primary)] p-5 sm:p-6"
        >
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--nola-success-soft)] text-[var(--nola-success)]">
                <Trophy className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-lg font-extrabold text-[var(--nola-ink)]">
                  {messages.challenges.resultsTitle}
                </h2>
                <p className="text-sm font-semibold text-[var(--nola-ink-secondary)]">
                  {t('challenges.scoreLabel', {
                    score: result.submission.correctCount,
                    max: result.submission.totalCount,
                  })}{' '}
                  ({Math.round(result.submission.score)}%)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[var(--nola-accent-soft)] px-3.5 py-1.5 text-sm font-extrabold text-[var(--nola-accent)]">
                {t('challenges.pointsEarned', {
                  points: result.submission.pointsAwarded,
                })}
              </span>
              <span className="rounded-full bg-[var(--nola-primary-soft)] px-3 py-1.5 text-xs font-extrabold text-[var(--nola-primary-ink)]">
                {t('profile.levelLabel', { level: result.student.level })} •{' '}
                {result.student.totalPoints} {messages.profile.pointsUnit}
              </span>
            </div>
          </div>

          {/* Updated Level Progress Bar */}
          <div>
            <div className="flex justify-between text-xs font-semibold text-[var(--nola-ink-muted)]">
              <span>
                {t('profile.progressToNextLevel', {
                  nextLevel: result.student.level + 1,
                })}
              </span>
              <span>{Math.round(result.student.progressPercent)}%</span>
            </div>
            <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-[var(--nola-surface-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--nola-primary)]"
                style={{
                  width: `${Math.max(4, Math.min(100, result.student.progressPercent))}%`,
                }}
              />
            </div>
          </div>

          {/* Per-question Graded Details */}
          <ul className="space-y-2">
            {challengeQuestions.map((q, idx) => {
              const detail = result.submission.details.find(
                (d) => d.questionId === q.id
              );
              const ok = Boolean(detail?.isCorrect);
              return (
                <li
                  key={q.id}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                    ok
                      ? 'border-[var(--nola-success)]/30 bg-[var(--nola-success-soft)]/50'
                      : 'border-[var(--nola-danger)]/30 bg-[var(--nola-danger-soft)]/50'
                  }`}
                >
                  {ok ? (
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nola-success)]"
                      aria-hidden="true"
                    />
                  ) : (
                    <XCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nola-danger)]"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[var(--nola-ink)]">
                      {idx + 1}. {q.prompt}
                    </p>
                    {(detail?.expected || detail?.correctAnswer) && !ok && (
                      <p className="mt-0.5 font-semibold text-[var(--nola-ink-secondary)]">
                        {messages.boardQuiz.correctAnswerLabel}:{' '}
                        {detail.expected || detail.correctAnswer}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nola-border)] pt-4">
            <Link href="/app/student/profile" className="nola-btn-secondary text-xs">
              <Award className="h-4 w-4 text-[var(--nola-primary)]" aria-hidden="true" />
              <span>{messages.nav.profile}</span>
            </Link>

            {result.remainingAttempts > 0 && !isPastDue && (
              <button
                type="button"
                onClick={handleTryAgain}
                className="nola-btn-primary text-xs"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>
                  {messages.common.retry} ({result.remainingAttempts})
                </span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* EXHAUSTED / PAST DUE BANNER */}
      {!result && (remainingAttempts <= 0 || isPastDue) && (
        <div
          role="status"
          className="rounded-2xl border border-[var(--nola-warning)]/40 bg-[var(--nola-warning-soft)] p-4 text-sm font-bold text-[var(--nola-ink)]"
        >
          {isPastDue
            ? messages.challenges.pastDue
            : messages.challenges.attemptsExhausted}
        </div>
      )}

      {/* CHALLENGE QUESTIONS SOLVER FORM */}
      {canSolveNow && (
        <div className="space-y-4">
          {challenge.questions.map((q, idx) => {
            const currentVal = answers[q.id];
            const textVal = typeof currentVal === 'string' ? currentVal : '';
            const spkEval = speakingEvalByQ[q.id];

            return (
              <div key={q.id} className="nola-card space-y-3 p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-base font-extrabold text-[var(--nola-ink)]">
                    <span className="mr-1.5 text-[var(--nola-primary)]">
                      {idx + 1}.
                    </span>
                    {q.prompt}
                  </p>
                  {q.type === 'speaking' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--nola-primary-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--nola-primary-ink)]">
                      <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                      {messages.boardQuiz.typeSpeaking}
                    </span>
                  )}
                </div>

                {/* MCQ */}
                {q.type === 'mcq' && Array.isArray(q.options) && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {q.options.map((opt) => {
                      const selected = textVal === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            setAnswers((prev) => ({ ...prev, [q.id]: opt }))
                          }
                          className={`min-h-12 rounded-xl border px-4 py-2.5 text-left text-sm font-semibold transition-colors ${
                            selected
                              ? 'border-[var(--nola-primary)] bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)] ring-1 ring-[var(--nola-primary)]'
                              : 'border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] text-[var(--nola-ink)] hover:border-[var(--nola-primary)]/60'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Fill in the Blank */}
                {q.type === 'fill_blank' && (
                  <input
                    type="text"
                    value={textVal}
                    onChange={(e) =>
                      setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                    }
                    placeholder={messages.boardQuiz.correctAnswerLabel}
                    className="min-h-12 w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-4 py-2.5 text-sm text-[var(--nola-ink)]"
                  />
                )}

                {/* Speaking Question (P1.6) */}
                {q.type === 'speaking' && (
                  <div className="space-y-2">
                    <SpeakingPracticeWidget
                      sentence={q.targetSentence || q.prompt}
                      language={q.language || challenge.language}
                      compact={true}
                      autoSaveAttempt={true}
                      classId={challenge.classId}
                      onEvaluated={(ev) => {
                        setSpeakingEvalByQ((prev) => ({ ...prev, [q.id]: ev }));
                        setAnswers((prev) => ({
                          ...prev,
                          [q.id]: {
                            spokenText: ev.spokenText,
                            accuracy: ev.accuracy,
                          },
                        }));
                      }}
                    />
                    {spkEval && (
                      <p className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--nola-primary-soft)] px-3 py-1 text-xs font-bold text-[var(--nola-primary-ink)]">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {t('speaking.accuracyLabel', {
                            percent: Math.round(spkEval.accuracy * 100),
                          })}
                        </span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {submitError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-[var(--nola-danger)]/35 bg-[var(--nola-danger-soft)] p-3 text-sm font-semibold text-[var(--nola-danger)]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={submitting}
            className="nola-btn-primary w-full py-3 text-base"
          >
            {submitting ? (
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-5 w-5" aria-hidden="true" />
            )}
            <span>{messages.challenges.submitChallenge}</span>
          </button>
        </div>
      )}

      {/* Past Attempts History */}
      {mySubmissions.length > 0 && (
        <section className="nola-card p-5">
          <h2 className="text-base font-extrabold text-[var(--nola-ink)]">
            {messages.profile.recentSubmissions}
          </h2>
          <ul className="mt-3 divide-y divide-[var(--nola-border)]">
            {mySubmissions.map((sub) => (
              <li
                key={sub.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
              >
                <div>
                  <span className="font-bold text-[var(--nola-ink)]">
                    #{sub.attemptNumber}
                  </span>
                  <span className="ml-2 text-xs text-[var(--nola-ink-muted)]">
                    {new Date(sub.submittedAt).toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs font-extrabold">
                  <span className="rounded-full bg-[var(--nola-primary-soft)] px-2.5 py-0.5 text-[var(--nola-primary-ink)]">
                    {Math.round(sub.score)}%
                  </span>
                  <span className="text-[var(--nola-accent)]">
                    +{sub.pointsAwarded} {messages.profile.pointsUnit}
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
