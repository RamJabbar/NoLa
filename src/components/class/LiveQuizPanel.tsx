'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Loader2,
  Play,
  Plus,
  Save,
  Send,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { LiveQuizPayload } from '@/hooks/useLiveSession';
import { useI18n } from '@/components/I18nProvider';
import { stripMarkdownInline } from '@/components/whiteboard/RichMarkdownText';
import type { BoardElement, LanguageCode, QuizQuestion, QuizStats } from '@/types';

export interface LiveQuizPanelProps {
  sessionId: string;
  classId: string;
  language: LanguageCode;
  boardElements: BoardElement[];
  activeQuiz: LiveQuizPayload | null;
  onQuizChanged: () => void;
  onPostSummaryToBoard?: (el: BoardElement) => void;
}

interface SavedQuizListItem {
  id: string;
  title: string;
  language: LanguageCode;
  status: 'draft' | 'live' | 'closed';
  questions: QuizQuestion[];
  stats: QuizStats;
}

function makeBlankMcq(idx: number, language: LanguageCode): QuizQuestion {
  return {
    id: `draft-q-${Date.now()}-${idx}`,
    type: 'mcq',
    prompt: '',
    options: ['', '', '', ''],
    correctAnswer: '',
    explanation: '',
    language,
  };
}

function makeBlankFill(idx: number, language: LanguageCode): QuizQuestion {
  return {
    id: `draft-q-${Date.now()}-${idx}`,
    type: 'fill_blank',
    prompt: '',
    correctAnswer: '',
    explanation: '',
    language,
  };
}

export function LiveQuizPanel({
  sessionId,
  classId,
  language,
  boardElements,
  activeQuiz,
  onQuizChanged,
  onPostSummaryToBoard,
}: LiveQuizPanelProps) {
  const { messages, t } = useI18n();

  const [quizzes, setQuizzes] = useState<SavedQuizListItem[]>([]);
  const [questionCount, setQuestionCount] = useState(5);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Draft Editor state
  const [editingQuizId, setEditingQuizId] = useState<string | null>(null);
  const [draftOpen, setDraftOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftQuestions, setDraftQuestions] = useState<QuizQuestion[]>([]);

  const loadQuizzes = useCallback(async () => {
    if (!classId) return;
    try {
      const qs = sessionId
        ? `sessionId=${encodeURIComponent(sessionId)}`
        : `classId=${encodeURIComponent(classId)}`;
      const res = await fetch(`/api/quizzes?${qs}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { quizzes?: SavedQuizListItem[] };
      setQuizzes(Array.isArray(data.quizzes) ? data.quizzes : []);
    } catch {
      // Ignore offline fetch failure
    }
  }, [classId, sessionId]);

  useEffect(() => {
    void loadQuizzes();
  }, [loadQuizzes, activeQuiz?.quiz?.quizId, activeQuiz?.quiz?.isOpen]);

  const handleGenerateFromBoard = async () => {
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/ai/generate-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          elements: boardElements,
          count: questionCount,
          language,
          includeSpeaking: false,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        questions?: QuizQuestion[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
        setError(data.error ?? messages.common.error);
        return;
      }

      setEditingQuizId(null);
      setDraftTitle(
        `${messages.boardQuiz.title} — ${new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        })}`
      );
      setDraftQuestions(
        data.questions.map((q, idx) => {
          const cleanOptions =
            q.type === 'mcq'
              ? (q.options && q.options.length >= 2
                  ? q.options
                  : [q.correctAnswer, '', '', '']
                ).map((o) => stripMarkdownInline(o || ''))
              : undefined;
          return {
            ...q,
            id: q.id || `q-${idx + 1}`,
            prompt: stripMarkdownInline(q.prompt || ''),
            correctAnswer: stripMarkdownInline(q.correctAnswer || ''),
            explanation: q.explanation ? stripMarkdownInline(q.explanation) : '',
            options: cleanOptions,
          };
        })
      );
      setDraftOpen(true);
      setNotice(messages.boardQuiz.draftReviewNotice);
    } catch {
      setError(messages.common.error);
    } finally {
      setGenerating(false);
    }
  };

  const handleStartManualDraft = () => {
    setError(null);
    setNotice(null);
    setEditingQuizId(null);
    setDraftTitle(messages.boardQuiz.title);
    setDraftQuestions([makeBlankMcq(1, language)]);
    setDraftOpen(true);
  };

  const handleOpenExistingDraft = (quiz: SavedQuizListItem) => {
    setError(null);
    setNotice(null);
    setEditingQuizId(quiz.id);
    setDraftTitle(quiz.title);
    setDraftQuestions(quiz.questions);
    setDraftOpen(true);
  };

  const updateQuestion = (index: number, patch: Partial<QuizQuestion>) => {
    setDraftQuestions((prev) =>
      prev.map((q, i) => (i === index ? { ...q, ...patch } : q))
    );
  };

  const updateMcqOption = (qIndex: number, optIndex: number, value: string) => {
    setDraftQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIndex) return q;
        const oldOptions = q.options ?? ['', '', '', ''];
        const oldVal = oldOptions[optIndex];
        const nextOptions = [...oldOptions];
        nextOptions[optIndex] = value;
        const nextCorrect =
          q.correctAnswer === oldVal ? value : q.correctAnswer;
        return { ...q, options: nextOptions, correctAnswer: nextCorrect };
      })
    );
  };

  const removeQuestion = (index: number) => {
    setDraftQuestions((prev) => prev.filter((_, i) => i !== index));
  };

  const validateAndSanitizeDraft = (): QuizQuestion[] | null => {
    if (draftTitle.trim().length < 2) {
      setError(messages.common.required);
      return null;
    }
    if (draftQuestions.length === 0) {
      setError(messages.boardQuiz.noQuestionsYet);
      return null;
    }
    const prepared: QuizQuestion[] = [];
    for (let i = 0; i < draftQuestions.length; i++) {
      const q = draftQuestions[i];
      const prompt = q.prompt.trim();
      if (prompt.length < 2) {
        setError(`#${i + 1}: ${messages.boardQuiz.questionPromptLabel} (${messages.common.required})`);
        return null;
      }
      if (q.type === 'mcq') {
        const cleanOpts = (q.options ?? []).map((o) => o.trim()).filter(Boolean);
        if (cleanOpts.length < 2) {
          setError(`#${i + 1}: ${messages.boardQuiz.optionsLabel} (min 2)`);
          return null;
        }
        const correct = q.correctAnswer.trim() || cleanOpts[0];
        prepared.push({
          ...q,
          prompt,
          options: cleanOpts,
          correctAnswer: cleanOpts.includes(correct) ? correct : cleanOpts[0],
          explanation: q.explanation?.trim() || undefined,
        });
      } else {
        const correct = q.correctAnswer.trim();
        if (!correct) {
          setError(`#${i + 1}: ${messages.boardQuiz.correctAnswerLabel} (${messages.common.required})`);
          return null;
        }
        prepared.push({
          ...q,
          prompt,
          options: undefined,
          correctAnswer: correct,
          explanation: q.explanation?.trim() || undefined,
        });
      }
    }
    return prepared;
  };

  const saveDraft = async (): Promise<string | null> => {
    const cleanQuestions = validateAndSanitizeDraft();
    if (!cleanQuestions) return null;

    setSaving(true);
    setError(null);
    try {
      const url = editingQuizId ? `/api/quizzes/${encodeURIComponent(editingQuizId)}` : '/api/quizzes';
      const method = editingQuizId ? 'PATCH' : 'POST';
      const body = editingQuizId
        ? {
            title: draftTitle.trim(),
            language,
            questions: cleanQuestions,
            status: 'draft',
            sessionId,
          }
        : {
            classId,
            sessionId,
            title: draftTitle.trim(),
            language,
            questions: cleanQuestions,
          };

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as {
        quiz?: { id: string };
        error?: string;
      };
      if (!res.ok || !data.quiz) {
        setError(data.error ?? messages.common.error);
        return null;
      }

      setEditingQuizId(data.quiz.id);
      setNotice(messages.materials.savedSuccess);
      await loadQuizzes();
      onQuizChanged();
      return data.quiz.id;
    } catch {
      setError(messages.common.error);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleLaunchLive = async (explicitQuizId?: string) => {
    setError(null);
    let targetId = explicitQuizId ?? editingQuizId;
    if (!explicitQuizId) {
      targetId = await saveDraft();
    }
    if (!targetId) return;

    setSaving(true);
    try {
      const res = await fetch(`/api/quizzes/${encodeURIComponent(targetId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          status: 'live',
          sessionId,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? messages.common.error);
        return;
      }
      setDraftOpen(false);
      setNotice(messages.boardQuiz.quizLiveBadge);
      await loadQuizzes();
      onQuizChanged();
    } catch {
      setError(messages.common.error);
    } finally {
      setSaving(false);
    }
  };

  const handleCloseLiveQuiz = async (quizId: string) => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/quizzes/${encodeURIComponent(quizId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          status: 'closed',
          sessionId,
          showResults: true,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? messages.common.error);
        return;
      }
      await loadQuizzes();
      onQuizChanged();
    } catch {
      setError(messages.common.error);
    } finally {
      setSaving(false);
    }
  };

  const handleClearClosedFromBoard = async (quizId: string) => {
    setSaving(true);
    try {
      await fetch(`/api/quizzes/${encodeURIComponent(quizId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          status: 'closed',
          sessionId,
          clearFromBoard: true,
        }),
      });
      onQuizChanged();
    } finally {
      setSaving(false);
    }
  };

  const handlePostSummaryToBoard = () => {
    if (!activeQuiz?.quiz || !onPostSummaryToBoard) return;
    const quiz = activeQuiz.quiz;
    const stats = activeQuiz.stats;
    const now = new Date().toISOString();

    const rows = quiz.questions.map((q, idx) => {
      const qStat = stats?.questions.find((s) => s.questionId === q.id);
      const total = qStat?.totalResponses ?? 0;
      const correct = qStat?.correctCount ?? 0;
      const pct = total > 0 ? Math.round((correct / total) * 100) : 0;
      return [
        `${idx + 1}. ${q.prompt.slice(0, 64)}`,
        q.correctAnswer,
        `${correct}/${total} (${pct}%)`,
      ];
    });

    const summaryEl: BoardElement = {
      id: `el-quiz-summary-${Date.now()}`,
      type: 'table',
      x: 80,
      y: 80,
      width: 520,
      height: 260,
      title: `${messages.boardQuiz.resultsSummaryTitle}: ${quiz.title}`,
      language,
      color: '#e0ecff',
      content: {
        headers: [
          messages.boardQuiz.questionPromptLabel,
          messages.boardQuiz.correctAnswerLabel,
          messages.boardQuiz.resultsSummaryTitle,
        ],
        rows,
      },
      createdAt: now,
      updatedAt: now,
    };

    onPostSummaryToBoard(summaryEl);
    setNotice(messages.attendance.postToBoard);
  };

  const liveQuiz = activeQuiz?.quiz ?? null;
  const liveStats = activeQuiz?.stats ?? null;

  return (
    <section className="nola-card space-y-4 p-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-[var(--nola-primary)]" aria-hidden="true" />
          <h3 className="text-base font-extrabold text-[var(--nola-ink)]">
            {messages.boardQuiz.title}
          </h3>
        </div>
        {liveQuiz?.isOpen && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--nola-danger-soft)] px-2.5 py-1 text-xs font-bold text-[var(--nola-danger)]">
            <span className="h-2 w-2 animate-ping rounded-full bg-[var(--nola-danger)]" />
            {messages.boardQuiz.quizLiveBadge}
          </span>
        )}
      </div>

      {/* Feedback Alerts */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[var(--nola-danger)]/30 bg-[var(--nola-danger-soft)] p-2.5 text-xs font-semibold text-[var(--nola-danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {notice && !error && (
        <p
          role="status"
          className="flex items-center gap-1.5 rounded-lg bg-[var(--nola-success-soft)] px-3 py-1.5 text-xs font-bold text-[var(--nola-success)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}

      {/* LIVE QUIZ MONITOR */}
      {liveQuiz && liveQuiz.isOpen && (
        <div className="space-y-3 rounded-2xl border-2 border-[var(--nola-primary)] bg-[var(--nola-primary-soft)]/35 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-extrabold text-[var(--nola-ink)]">
                {liveQuiz.title}
              </p>
              <p className="mt-0.5 text-xs font-semibold text-[var(--nola-primary-ink)]">
                {t('boardQuiz.answeredCount', {
                  answered: liveStats?.totalParticipants ?? 0,
                  total: Math.max(liveStats?.totalParticipants ?? 0, 1),
                })}{' '}
                • {liveStats?.totalResponses ?? 0} {messages.boardQuiz.correctLabel.toLowerCase()}/{messages.boardQuiz.submitAnswer.toLowerCase()}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCloseLiveQuiz(liveQuiz.quizId)}
              disabled={saving}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--nola-danger)] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span>{messages.boardQuiz.stopLiveQuiz}</span>
            </button>
          </div>

          <ul className="space-y-2">
            {liveQuiz.questions.map((q, idx) => {
              const qStat = liveStats?.questions.find((s) => s.questionId === q.id);
              const answered = qStat?.totalResponses ?? 0;
              return (
                <li
                  key={q.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface)] px-3 py-2 text-xs"
                >
                  <span className="line-clamp-1 font-semibold text-[var(--nola-ink)]">
                    {idx + 1}. {stripMarkdownInline(q.prompt)}
                  </span>
                  <span className="shrink-0 rounded-full bg-[var(--nola-primary-soft)] px-2 py-0.5 font-bold text-[var(--nola-primary-ink)]">
                    {answered}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* CLOSED QUIZ RESULTS SUMMARY */}
      {liveQuiz && !liveQuiz.isOpen && liveQuiz.showResults && (
        <div className="space-y-3 rounded-2xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface-subtle)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[var(--nola-primary)]" aria-hidden="true" />
              <div>
                <h4 className="text-sm font-extrabold text-[var(--nola-ink)]">
                  {messages.boardQuiz.resultsSummaryTitle}: {liveQuiz.title}
                </h4>
                <p className="text-xs text-[var(--nola-ink-secondary)]">
                  {t('boardQuiz.accuracyPercent', {
                    percent: Math.round(liveStats?.averageScore ?? 0),
                  })}{' '}
                  • {liveStats?.totalParticipants ?? 0} {messages.roles.student.toLowerCase()}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {onPostSummaryToBoard && (
                <button
                  type="button"
                  onClick={handlePostSummaryToBoard}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--nola-primary)] px-3 py-1.5 text-xs font-bold text-white hover:bg-[var(--nola-primary-hover)]"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{messages.attendance.postToBoard}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleClearClosedFromBoard(liveQuiz.quizId)}
                disabled={saving}
                className="inline-flex min-h-9 items-center rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-2.5 text-xs font-bold text-[var(--nola-ink-secondary)]"
              >
                {messages.common.close}
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {liveQuiz.questions.map((q, idx) => {
              const qStat = liveStats?.questions.find((s) => s.questionId === q.id);
              const total = qStat?.totalResponses ?? 0;
              const correct = qStat?.correctCount ?? 0;
              const pct = total > 0 ? Math.round((correct / total) * 100) : 0;

              return (
                <div
                  key={q.id}
                  className="rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-3"
                >
                  <div className="flex items-start justify-between gap-2 text-xs">
                    <p className="font-bold text-[var(--nola-ink)]">
                      {idx + 1}. {stripMarkdownInline(q.prompt)}
                    </p>
                    <span className="shrink-0 font-extrabold text-[var(--nola-primary-ink)]">
                      {t('boardQuiz.accuracyPercent', { percent: pct })}
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--nola-surface-subtle)]">
                    <div
                      className="h-full rounded-full bg-[var(--nola-success)] transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="mt-1.5 text-[0.7rem] text-[var(--nola-ink-muted)]">
                    {messages.boardQuiz.correctAnswerLabel}:{' '}
                    <span className="font-bold text-[var(--nola-ink)]">
                      {stripMarkdownInline(q.correctAnswer)}
                    </span>{' '}
                    ({correct}/{total})
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* CREATE / GENERATE ACTIONS */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-2.5 py-1">
          <label
            htmlFor="quiz-gen-count"
            className="text-xs font-bold text-[var(--nola-ink-secondary)]"
          >
            {messages.boardQuiz.questionCountLabel}
          </label>
          <select
            id="quiz-gen-count"
            value={questionCount}
            onChange={(e) => setQuestionCount(Number(e.target.value))}
            className="rounded bg-transparent text-xs font-extrabold text-[var(--nola-ink)]"
          >
            {[3, 5, 8, 10].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => void handleGenerateFromBoard()}
          disabled={generating || saving}
          className="nola-btn-primary flex-1 text-xs sm:flex-none sm:text-sm"
        >
          {generating ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Wand2 className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{messages.boardQuiz.generateFromBoard}</span>
        </button>

        <button
          type="button"
          onClick={handleStartManualDraft}
          disabled={generating || saving}
          className="nola-btn-secondary text-xs sm:text-sm"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>{messages.boardQuiz.manualCreate}</span>
        </button>
      </div>

      {/* DRAFT REVIEW & EDITOR (PRD 5.4 Teacher Review Gate) */}
      {draftOpen && (
        <div className="space-y-4 rounded-2xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface-subtle)] p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-extrabold text-[var(--nola-ink)]">
                {messages.boardQuiz.draftReviewTitle}
              </h4>
              <p className="text-xs text-[var(--nola-ink-secondary)]">
                {messages.boardQuiz.draftReviewNotice}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDraftOpen(false)}
              className="text-xs font-bold text-[var(--nola-ink-muted)] hover:text-[var(--nola-ink)]"
            >
              {messages.common.close}
            </button>
          </div>

          <div>
            <label
              htmlFor="draft-quiz-title"
              className="block text-xs font-bold text-[var(--nola-ink)]"
            >
              {messages.boardQuiz.title}
            </label>
            <input
              id="draft-quiz-title"
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              className="mt-1 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-2 text-sm font-semibold text-[var(--nola-ink)]"
            />
          </div>

          <div className="space-y-3">
            {draftQuestions.map((q, qIdx) => (
              <div
                key={q.id}
                className="space-y-2.5 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-[var(--nola-primary-soft)] px-2 py-0.5 text-xs font-extrabold text-[var(--nola-primary-ink)]">
                      #{qIdx + 1}
                    </span>
                    <select
                      aria-label={messages.boardQuiz.questionTypeLabel}
                      value={q.type}
                      onChange={(e) => {
                        const nextType = e.target.value as 'mcq' | 'fill_blank';
                        updateQuestion(qIdx, {
                          type: nextType,
                          options:
                            nextType === 'mcq'
                              ? q.options && q.options.length >= 2
                                ? q.options
                                : [q.correctAnswer || '', '', '', '']
                              : undefined,
                        });
                      }}
                      className="rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-2 py-1 text-xs font-bold text-[var(--nola-ink)]"
                    >
                      <option value="mcq">{messages.boardQuiz.typeMcq}</option>
                      <option value="fill_blank">{messages.boardQuiz.typeFillBlank}</option>
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => removeQuestion(qIdx)}
                    aria-label={messages.boardQuiz.removeQuestion}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--nola-danger)] hover:bg-[var(--nola-danger-soft)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                <textarea
                  rows={2}
                  value={q.prompt}
                  onChange={(e) => updateQuestion(qIdx, { prompt: e.target.value })}
                  placeholder={messages.boardQuiz.questionPromptLabel}
                  className="block w-full rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                />

                {q.type === 'mcq' ? (
                  <div className="space-y-1.5">
                    <p className="text-[0.7rem] font-bold text-[var(--nola-ink-muted)]">
                      {messages.boardQuiz.optionsLabel} ({messages.boardQuiz.correctAnswerLabel})
                    </p>
                    {(q.options ?? ['', '', '', '']).map((opt, optIdx) => {
                      const isCorrect = opt.trim() !== '' && q.correctAnswer === opt;
                      const letter = String.fromCharCode(65 + optIdx);
                      return (
                        <div
                          key={optIdx}
                          className={`flex items-center gap-2 rounded-xl border px-2 py-1.5 transition ${
                            isCorrect
                              ? 'border-emerald-400 bg-emerald-50/70'
                              : 'border-[var(--nola-border)] bg-[var(--nola-surface)]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => updateQuestion(qIdx, { correctAnswer: opt })}
                            disabled={!opt.trim()}
                            aria-label={`${messages.boardQuiz.correctAnswerLabel} ${letter}`}
                            title="Tandai sebagai jawaban benar"
                            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold transition disabled:opacity-40 ${
                              isCorrect
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                            }`}
                          >
                            {isCorrect ? '✓' : letter}
                          </button>
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) => updateMcqOption(qIdx, optIdx, e.target.value)}
                            placeholder={`Opsi ${letter}`}
                            className="min-w-0 flex-1 bg-transparent text-xs font-medium text-[var(--nola-ink)] outline-none"
                          />
                          {isCorrect && (
                            <span className="shrink-0 rounded-full bg-emerald-600 px-1.5 py-0.5 text-[9.5px] font-bold text-white">
                              Benar
                            </span>
                          )}
                        </div>
                      );
                    })}
                    {!q.correctAnswer.trim() && (
                      <p className="text-[11px] font-semibold text-amber-700">
                        Klik huruf A/B/C/D untuk memilih kunci jawaban benar.
                      </p>
                    )}
                  </div>
                ) : (
                  <div>
                    <label className="block text-[0.7rem] font-bold text-[var(--nola-ink-muted)]">
                      {messages.boardQuiz.correctAnswerLabel}
                    </label>
                    <input
                      type="text"
                      value={q.correctAnswer}
                      onChange={(e) =>
                        updateQuestion(qIdx, { correctAnswer: e.target.value })
                      }
                      placeholder={messages.boardQuiz.correctAnswerLabel}
                      className="mt-1 block w-full rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--nola-ink)]"
                    />
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Add Question Buttons */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                setDraftQuestions((prev) => [
                  ...prev,
                  makeBlankMcq(prev.length + 1, language),
                ])
              }
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-1 text-xs font-bold text-[var(--nola-ink)]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{messages.boardQuiz.typeMcq}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setDraftQuestions((prev) => [
                  ...prev,
                  makeBlankFill(prev.length + 1, language),
                ])
              }
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-1 text-xs font-bold text-[var(--nola-ink)]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{messages.boardQuiz.typeFillBlank}</span>
            </button>
          </div>

          {/* Save Draft & Start Live */}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--nola-border)] pt-3">
            <button
              type="button"
              onClick={() => void saveDraft()}
              disabled={saving}
              className="nola-btn-secondary text-xs"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{messages.common.save}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLaunchLive()}
              disabled={saving}
              className="nola-btn-primary text-xs"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              )}
              <span>{messages.boardQuiz.startLiveQuiz}</span>
            </button>
          </div>
        </div>
      )}

      {/* Saved Drafts List */}
      {!draftOpen && quizzes.filter((q) => q.status === 'draft').length > 0 && (
        <div className="space-y-2 border-t border-[var(--nola-border)] pt-3">
          <p className="text-xs font-bold text-[var(--nola-ink-muted)]">
            {messages.boardQuiz.draftReviewTitle}
          </p>
          <ul className="space-y-1.5">
            {quizzes
              .filter((q) => q.status === 'draft')
              .map((quiz) => (
                <li
                  key={quiz.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-bold text-[var(--nola-ink)]">{quiz.title}</p>
                    <p className="text-[var(--nola-ink-muted)]">
                      {quiz.questions.length} {messages.boardQuiz.questionCountLabel.toLowerCase()}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleOpenExistingDraft(quiz)}
                      className="rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-2.5 py-1 font-bold text-[var(--nola-ink)]"
                    >
                      {messages.common.edit}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleLaunchLive(quiz.id)}
                      disabled={saving}
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--nola-primary)] px-2.5 py-1 font-bold text-white"
                    >
                      <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                      <span>{messages.boardQuiz.startLiveQuiz}</span>
                    </button>
                  </div>
                </li>
              ))}
          </ul>
        </div>
      )}
    </section>
  );
}
