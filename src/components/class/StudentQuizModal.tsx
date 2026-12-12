'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Lock,
  Send,
  X,
} from 'lucide-react';
import type { LiveQuizPayload } from '@/hooks/useLiveSession';
import { useI18n } from '@/components/I18nProvider';
import { SpeakingPracticeWidget } from '@/components/speaking/SpeakingPracticeWidget';

export interface StudentQuizModalProps {
  activeQuiz: LiveQuizPayload;
  onSubmitted?: () => void;
  onClose?: () => void;
}

interface StudentQuizHydrateResponse {
  submittedQuestionIds?: string[];
  myResponses?: Array<{
    questionId: string;
    answer: string;
    isCorrect?: boolean;
  }>;
}

export function StudentQuizModal({
  activeQuiz,
  onSubmitted,
  onClose,
}: StudentQuizModalProps) {
  const { messages, t } = useI18n();
  const quiz = activeQuiz.quiz;
  const stats = activeQuiz.stats;

  const [draftAnswers, setDraftAnswers] = useState<Record<string, string>>({});
  const [submittedIds, setSubmittedIds] = useState<Record<string, boolean>>({});
  const [myResults, setMyResults] = useState<
    Record<string, { answer: string; isCorrect?: boolean }>
  >({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [errorByQuestion, setErrorByQuestion] = useState<Record<string, string>>({});

  // Restore student's already-submitted answers on open or quiz status change
  useEffect(() => {
    if (!quiz?.quizId) return;
    let cancelled = false;

    fetch(`/api/quizzes/${encodeURIComponent(quiz.quizId)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: StudentQuizHydrateResponse | null) => {
        if (cancelled || !data) return;
        const nextSubmitted: Record<string, boolean> = {};
        for (const qId of data.submittedQuestionIds ?? []) {
          nextSubmitted[qId] = true;
        }
        const nextMyResults: Record<string, { answer: string; isCorrect?: boolean }> = {};
        const nextDrafts: Record<string, string> = {};
        for (const r of data.myResponses ?? []) {
          nextMyResults[r.questionId] = {
            answer: r.answer,
            isCorrect: r.isCorrect,
          };
          nextDrafts[r.questionId] = r.answer;
          nextSubmitted[r.questionId] = true;
        }
        setSubmittedIds((prev) => ({ ...prev, ...nextSubmitted }));
        setMyResults((prev) => ({ ...prev, ...nextMyResults }));
        setDraftAnswers((prev) => ({ ...nextDrafts, ...prev }));
      })
      .catch(() => {
        // Ignore network errors while hydrating
      });

    return () => {
      cancelled = true;
    };
  }, [quiz?.quizId, quiz?.isOpen]);

  if (!quiz) return null;

  const totalQuestions = quiz.questions.length;
  const answeredCount = quiz.questions.filter((q) => submittedIds[q.id]).length;

  const handleSubmitQuestion = async (questionId: string, answer: string) => {
    const clean = answer.trim();
    if (!clean || submittingId || submittedIds[questionId]) return;

    setSubmittingId(questionId);
    setErrorByQuestion((prev) => {
      const next = { ...prev };
      delete next[questionId];
      return next;
    });

    try {
      const res = await fetch(
        `/api/quizzes/${encodeURIComponent(quiz.quizId)}/respond`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ questionId, answer: clean }),
        }
      );

      if (res.status === 409) {
        // Already answered once — lock cleanly
        setSubmittedIds((prev) => ({ ...prev, [questionId]: true }));
        return;
      }

      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorByQuestion((prev) => ({
          ...prev,
          [questionId]: data.error ?? messages.common.error,
        }));
        return;
      }

      setSubmittedIds((prev) => ({ ...prev, [questionId]: true }));
      setMyResults((prev) => ({ ...prev, [questionId]: { answer: clean } }));
      onSubmitted?.();
    } catch {
      setErrorByQuestion((prev) => ({
        ...prev,
        [questionId]: messages.common.error,
      }));
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-quiz-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-2 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div className="nola-card flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--nola-primary)] text-white">
              {quiz.isOpen ? (
                <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
              ) : (
                <BarChart3 className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="student-quiz-title"
                  className="text-base font-extrabold text-[var(--nola-ink)] sm:text-lg"
                >
                  {quiz.title}
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[0.7rem] font-bold ${
                    quiz.isOpen
                      ? 'bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]'
                      : 'bg-[var(--nola-success-soft)] text-[var(--nola-success)]'
                  }`}
                >
                  {quiz.isOpen
                    ? messages.boardQuiz.quizLiveBadge
                    : messages.boardQuiz.resultsSummaryTitle}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[var(--nola-ink-secondary)]">
                {quiz.isOpen
                  ? `${answeredCount} / ${totalQuestions} ${messages.boardQuiz.answerSubmitted}`
                  : t('boardQuiz.accuracyPercent', {
                      percent: Math.round(stats?.averageScore ?? 0),
                    })}
              </p>
            </div>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={messages.common.close}
              className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--nola-ink-secondary)] hover:bg-[var(--nola-surface)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Questions Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {quiz.questions.map((q, idx) => {
            const locked = Boolean(submittedIds[q.id]);
            const chosenAnswer = draftAnswers[q.id] ?? myResults[q.id]?.answer ?? '';
            const qErr = errorByQuestion[q.id];
            const qStat = stats?.questions.find((s) => s.questionId === q.id);
            const totalResp = qStat?.totalResponses ?? 0;
            const correctResp = qStat?.correctCount ?? 0;
            const pct = totalResp > 0 ? Math.round((correctResp / totalResp) * 100) : 0;

            return (
              <div
                key={q.id}
                className="rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold text-[var(--nola-ink)] sm:text-base">
                    <span className="mr-1.5 text-[var(--nola-primary)]">
                      {idx + 1}.
                    </span>
                    {q.prompt}
                  </p>
                  {locked && quiz.isOpen && (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--nola-success-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--nola-success)]">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      {messages.boardQuiz.answerSubmitted}
                    </span>
                  )}
                </div>

                {/* Live Answering UI */}
                {quiz.isOpen ? (
                  <div className="mt-3 space-y-2.5">
                    {q.type === 'mcq' && Array.isArray(q.options) ? (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {q.options.map((opt) => {
                          const selected = chosenAnswer === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              disabled={locked || submittingId === q.id}
                              aria-pressed={selected}
                              onClick={() =>
                                setDraftAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: opt,
                                }))
                              }
                              className={`min-h-11 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors ${
                                selected
                                  ? 'border-[var(--nola-primary)] bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]'
                                  : 'border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] text-[var(--nola-ink)] hover:border-[var(--nola-primary)]/60'
                              } disabled:opacity-75`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    ) : q.type === 'speaking' ? (
                      <SpeakingPracticeWidget
                        sentence={q.targetSentence || q.prompt}
                        language={q.language ?? 'id'}
                        compact
                        autoSaveAttempt={false}
                        onEvaluated={(ev) => {
                          if (!locked) {
                            setDraftAnswers((prev) => ({
                              ...prev,
                              [q.id]: ev.spokenText,
                            }));
                          }
                        }}
                      />
                    ) : (
                      <input
                        type="text"
                        disabled={locked || submittingId === q.id}
                        value={chosenAnswer}
                        onChange={(e) =>
                          setDraftAnswers((prev) => ({
                            ...prev,
                            [q.id]: e.target.value,
                          }))
                        }
                        placeholder={messages.boardQuiz.correctAnswerLabel}
                        className="min-h-11 w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2 text-sm text-[var(--nola-ink)] disabled:bg-[var(--nola-surface-subtle)]"
                      />
                    )}

                    {qErr && (
                      <p
                        role="alert"
                        className="flex items-center gap-1.5 text-xs font-semibold text-[var(--nola-danger)]"
                      >
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{qErr}</span>
                      </p>
                    )}

                    {!locked && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={!chosenAnswer.trim() || submittingId === q.id}
                          onClick={() => void handleSubmitQuestion(q.id, chosenAnswer)}
                          className="nola-btn-primary text-xs sm:text-sm"
                        >
                          {submittingId === q.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <Send className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>{messages.boardQuiz.submitAnswer}</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  /* Closed Class Summary UI */
                  <div className="mt-3 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-[var(--nola-ink-secondary)]">
                        {messages.boardQuiz.resultsSummaryTitle}
                      </span>
                      <span className="text-[var(--nola-primary-ink)]">
                        {t('boardQuiz.accuracyPercent', { percent: pct })} ({correctResp}/
                        {totalResp})
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--nola-surface-subtle)]">
                      <div
                        className="h-full rounded-full bg-[var(--nola-success)]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    {q.correctAnswer && (
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--nola-success)]">
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          {messages.boardQuiz.correctAnswerLabel}: {q.correctAnswer}
                        </span>
                      </p>
                    )}

                    {myResults[q.id] && (
                      <p className="text-xs text-[var(--nola-ink-secondary)]">
                        {messages.boardQuiz.submitAnswer}:{' '}
                        <span className="font-bold text-[var(--nola-ink)]">
                          {myResults[q.id].answer}
                        </span>
                      </p>
                    )}

                    {q.explanation && (
                      <p className="rounded-lg bg-[var(--nola-surface-subtle)] p-2 text-xs text-[var(--nola-ink-secondary)]">
                        {q.explanation}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
