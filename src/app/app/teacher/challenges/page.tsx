'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  GraduationCap,
  Loader2,
  Mic,
  Plus,
  Trash2,
  Trophy,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '@/lib/i18n';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';
import { ChallengeSharePanel } from '@/components/class/ChallengeSharePanel';
import type {
  Difficulty,
  LanguageCode,
  Material,
  QuizQuestion,
  TeacherSessionUser,
} from '@/types';

interface ClassOption {
  id: string;
  name: string;
  classCode: string;
  language: LanguageCode;
}

interface TeacherChallengeItem {
  id: string;
  classId: string;
  materialId?: string | null;
  title: string;
  description?: string;
  materialSummary?: string;
  language: LanguageCode;
  difficulty: Difficulty;
  questions: QuizQuestion[];
  dueAt: string | null;
  maxAttempts: number;
  shareCode?: string;
  createdAt: string;
  submissionCount?: number;
  avgScore?: number;
}

interface ChallengeStudentResult {
  studentId: string;
  nickname: string;
  attemptsUsed: number;
  bestScore: number;
  latestScore: number;
  totalPointsEarned: number;
  submissions: Array<{
    id: string;
    attemptNumber: number;
    score: number;
    maxScore: number;
    pointsAwarded: number;
    submittedAt: string;
  }>;
}

function isoToDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function makeQuestion(
  type: QuizQuestion['type'],
  idx: number,
  language: LanguageCode
): QuizQuestion {
  const id = `ch-q-${Date.now()}-${idx}`;
  if (type === 'mcq') {
    return {
      id,
      type: 'mcq',
      prompt: '',
      options: ['', '', '', ''],
      correctAnswer: '',
      explanation: '',
      language,
    };
  }
  if (type === 'speaking') {
    return {
      id,
      type: 'speaking',
      prompt:
        language === 'de'
          ? 'Sprich diesen Satz laut aus:'
          : language === 'en'
            ? 'Speak this sentence aloud:'
            : 'Ucapkan kalimat berikut dengan jelas:',
      targetSentence: '',
      correctAnswer: '',
      language,
    };
  }
  return {
    id,
    type: 'fill_blank',
    prompt: '',
    correctAnswer: '',
    explanation: '',
    language,
  };
}

function TeacherChallengesContent() {
  const searchParams = useSearchParams();
  const initialClassParam = searchParams.get('classId') ?? '';

  const { lang, messages } = useI18n();

  const [loading, setLoading] = useState(true);
  const [teacher, setTeacher] = useState<TeacherSessionUser | null>(null);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [selectedClassId, setSelectedClassId] = useState(initialClassParam);
  const [challenges, setChallenges] = useState<TeacherChallengeItem[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);

  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Create / Edit Modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formSummary, setFormSummary] = useState('');
  const [formMaterialId, setFormMaterialId] = useState('');
  const [formLanguage, setFormLanguage] = useState<LanguageCode>(lang);
  const [formDifficulty, setFormDifficulty] = useState<Difficulty>('medium');
  const [formDueAtLocal, setFormDueAtLocal] = useState('');
  const [formMaxAttempts, setFormMaxAttempts] = useState(3);
  const [formQuestions, setFormQuestions] = useState<QuizQuestion[]>([]);
  const [aiQuestionCount, setAiQuestionCount] = useState(5);
  const [includeSpeakingAi, setIncludeSpeakingAi] = useState(true);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Results Modal state
  const [resultsOpen, setResultsOpen] = useState(false);
  const [resultsLoading, setResultsLoading] = useState(false);
  const [resultsChallenge, setResultsChallenge] =
    useState<TeacherChallengeItem | null>(null);
  const [resultsList, setResultsList] = useState<ChallengeStudentResult[]>([]);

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
        setChallenges([]);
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

  const loadClassData = useCallback(async () => {
    if (!teacher || !selectedClassId) return;
    try {
      const [chRes, matRes] = await Promise.all([
        fetch(`/api/challenges?classId=${encodeURIComponent(selectedClassId)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        }),
        fetch(`/api/materials?classId=${encodeURIComponent(selectedClassId)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
        }),
      ]);

      if (chRes.ok) {
        const data = (await chRes.json()) as {
          challenges?: TeacherChallengeItem[];
        };
        setChallenges(Array.isArray(data.challenges) ? data.challenges : []);
      }
      if (matRes.ok) {
        const data = (await matRes.json()) as { materials?: Material[] };
        setMaterials(Array.isArray(data.materials) ? data.materials : []);
      }
    } catch {
      setError(messages.common.error);
    }
  }, [teacher, selectedClassId, messages.common.error]);

  useEffect(() => {
    void loadClassData();
  }, [loadClassData]);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) ?? null,
    [classes, selectedClassId]
  );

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

  const openCreateModal = () => {
    const defaultLang = selectedClass?.language ?? lang;
    setEditingId(null);
    setFormTitle('');
    setFormSummary('');
    setFormMaterialId('');
    setFormLanguage(defaultLang);
    setFormDifficulty('medium');
    setFormDueAtLocal('');
    setFormMaxAttempts(3);
    setFormQuestions([makeQuestion('mcq', 1, defaultLang)]);
    setFormError(null);
    setEditorOpen(true);
  };

  const openEditModal = (item: TeacherChallengeItem) => {
    setEditingId(item.id);
    setFormTitle(item.title);
    setFormSummary(item.materialSummary ?? item.description ?? '');
    setFormMaterialId(item.materialId ?? '');
    setFormLanguage(item.language);
    setFormDifficulty(item.difficulty);
    setFormDueAtLocal(isoToDatetimeLocal(item.dueAt));
    setFormMaxAttempts(item.maxAttempts || 3);
    setFormQuestions(
      item.questions.length > 0
        ? item.questions.map((q) => ({
            ...q,
            options:
              q.type === 'mcq'
                ? q.options && q.options.length >= 2
                  ? q.options
                  : [q.correctAnswer, '', '', '']
                : undefined,
            targetSentence:
              q.type === 'speaking' ? q.targetSentence || q.correctAnswer : q.targetSentence,
          }))
        : [makeQuestion('mcq', 1, item.language)]
    );
    setFormError(null);
    setEditorOpen(true);
  };

  const handleMaterialSelect = (matId: string) => {
    setFormMaterialId(matId);
    const mat = materials.find((m) => m.id === matId);
    if (!mat) return;
    if (!formTitle.trim()) {
      setFormTitle(`Challenge: ${mat.title}`);
    }
    if (!formSummary.trim() && mat.summary) {
      setFormSummary(mat.summary);
    }
    setFormLanguage(mat.language);
  };

  const handleGenerateFromMaterial = async () => {
    const mat = materials.find((m) => m.id === formMaterialId);
    const elements = mat?.boardElements ?? [];
    setAiGenerating(true);
    setFormError(null);
    try {
      const res = await fetch('/api/ai/generate-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          elements,
          count: aiQuestionCount,
          language: formLanguage,
          includeSpeaking: includeSpeakingAi,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        questions?: QuizQuestion[];
        error?: string;
      };
      if (!res.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
        setFormError(data.error ?? messages.common.error);
        return;
      }
      setFormQuestions(
        data.questions.map((q, idx) => ({
          ...q,
          id: q.id || `ai-q-${idx + 1}`,
          options:
            q.type === 'mcq'
              ? q.options && q.options.length >= 2
                ? q.options
                : [q.correctAnswer, '', '', '']
              : undefined,
          targetSentence:
            q.type === 'speaking' ? q.targetSentence || q.correctAnswer : q.targetSentence,
          language: q.language ?? formLanguage,
        }))
      );
    } catch {
      setFormError(messages.common.error);
    } finally {
      setAiGenerating(false);
    }
  };

  const updateQuestion = (index: number, patch: Partial<QuizQuestion>) => {
    setFormQuestions((prev) =>
      prev.map((q, i) => (i === index ? { ...q, ...patch } : q))
    );
  };

  const updateMcqOption = (qIdx: number, optIdx: number, val: string) => {
    setFormQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const oldOpts = q.options ?? ['', '', '', ''];
        const prevVal = oldOpts[optIdx];
        const nextOpts = [...oldOpts];
        nextOpts[optIdx] = val;
        const nextCorrect = q.correctAnswer === prevVal ? val : q.correctAnswer;
        return { ...q, options: nextOpts, correctAnswer: nextCorrect };
      })
    );
  };

  const handleSaveChallenge = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedClassId) {
      setFormError(messages.common.required);
      return;
    }
    if (formTitle.trim().length < 2) {
      setFormError(`${messages.challenges.challengeTitle} (${messages.common.required})`);
      return;
    }
    if (formQuestions.length === 0) {
      setFormError(messages.boardQuiz.noQuestionsYet);
      return;
    }

    const sanitizedQuestions: QuizQuestion[] = [];
    for (let i = 0; i < formQuestions.length; i++) {
      const q = formQuestions[i];
      const prompt = q.prompt.trim();
      if (prompt.length < 2) {
        setFormError(`#${i + 1}: ${messages.boardQuiz.questionPromptLabel}`);
        return;
      }

      if (q.type === 'mcq') {
        const cleanOpts = (q.options ?? []).map((o) => o.trim()).filter(Boolean);
        if (cleanOpts.length < 2) {
          setFormError(`#${i + 1}: ${messages.boardQuiz.optionsLabel} (min 2)`);
          return;
        }
        const correct =
          q.correctAnswer.trim() && cleanOpts.includes(q.correctAnswer.trim())
            ? q.correctAnswer.trim()
            : cleanOpts[0];
        sanitizedQuestions.push({
          ...q,
          prompt,
          options: cleanOpts,
          correctAnswer: correct,
          explanation: q.explanation?.trim() || undefined,
          language: q.language ?? formLanguage,
        });
      } else if (q.type === 'speaking') {
        const sentence = (q.targetSentence || q.correctAnswer || '').trim();
        if (sentence.length < 2) {
          setFormError(`#${i + 1}: ${messages.speaking.targetSentenceLabel}`);
          return;
        }
        sanitizedQuestions.push({
          ...q,
          prompt,
          options: undefined,
          targetSentence: sentence,
          correctAnswer: sentence,
          language: q.language ?? formLanguage,
        });
      } else {
        const correct = q.correctAnswer.trim();
        if (!correct) {
          setFormError(`#${i + 1}: ${messages.boardQuiz.correctAnswerLabel}`);
          return;
        }
        sanitizedQuestions.push({
          ...q,
          prompt,
          options: undefined,
          correctAnswer: correct,
          explanation: q.explanation?.trim() || undefined,
          language: q.language ?? formLanguage,
        });
      }
    }

    const dueAtIso = formDueAtLocal ? new Date(formDueAtLocal).toISOString() : null;

    setSaving(true);
    try {
      const url = editingId
        ? `/api/challenges/${encodeURIComponent(editingId)}`
        : '/api/challenges';
      const method = editingId ? 'PATCH' : 'POST';

      const payload = {
        classId: selectedClassId,
        materialId: formMaterialId || undefined,
        title: formTitle.trim(),
        description: formSummary.trim(),
        materialSummary: formSummary.trim(),
        language: formLanguage,
        difficulty: formDifficulty,
        questions: sanitizedQuestions,
        dueAt: dueAtIso,
        maxAttempts: Math.max(1, Math.min(10, Math.floor(formMaxAttempts))),
      };

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFormError(data.error ?? messages.common.error);
        return;
      }

      setEditorOpen(false);
      setNotice(messages.materials.savedSuccess);
      await loadClassData();
    } catch {
      setFormError(messages.common.error);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteChallenge = async (item: TeacherChallengeItem) => {
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`${messages.common.delete} "${item.title}"?`)
    ) {
      return;
    }
    setError(null);
    try {
      const res = await fetch(`/api/challenges/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? messages.common.error);
        return;
      }
      setChallenges((prev) => prev.filter((c) => c.id !== item.id));
    } catch {
      setError(messages.common.error);
    }
  };

  const handleCopyStudentLink = async (challengeId: string) => {
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}/app/student/challenges/${encodeURIComponent(challengeId)}`
        : `/app/student/challenges/${encodeURIComponent(challengeId)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(challengeId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleOpenResults = async (item: TeacherChallengeItem) => {
    setResultsChallenge(item);
    setResultsList([]);
    setResultsOpen(true);
    setResultsLoading(true);
    try {
      const res = await fetch(
        `/api/challenges/${encodeURIComponent(item.id)}/results`,
        { credentials: 'same-origin', cache: 'no-store' }
      );
      if (res.ok) {
        const data = (await res.json()) as { results?: ChallengeStudentResult[] };
        setResultsList(Array.isArray(data.results) ? data.results : []);
      }
    } catch {
      // Ignore network errors
    } finally {
      setResultsLoading(false);
    }
  };

  const difficultyBadge = (diff: Difficulty) => {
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
                <Trophy className="h-4 w-4" aria-hidden="true" />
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

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      {/* Header */}
      <header className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/app/teacher"
              className="text-xs font-bold text-[var(--nola-primary)] hover:underline"
            >
              ← {messages.classes.title}
            </Link>
            {selectedClass && (
              <span className="rounded-md bg-[var(--nola-primary-soft)] px-2 py-0.5 font-mono text-xs font-extrabold text-[var(--nola-primary-ink)]">
                {selectedClass.classCode}
              </span>
            )}
          </div>
          <h1 className="font-editorial mt-1.5 flex items-center gap-2 text-2xl font-normal text-[var(--nola-ink)] sm:text-3xl">
            <Trophy className="h-7 w-7 text-[var(--nola-accent)]" aria-hidden="true" />
            <span>{messages.challenges.title}</span>
          </h1>
          <p className="mt-1 text-sm text-[var(--nola-ink-secondary)]">
            {messages.challenges.questionTypesSupported}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {classes.length > 0 && (
            <select
              aria-label={messages.classes.className}
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="min-h-11 rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-2 text-sm font-bold text-[var(--nola-ink)]"
            >
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name} ({cls.classCode})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={openCreateModal}
            disabled={!selectedClassId}
            className="nola-btn-primary"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{messages.challenges.createChallenge}</span>
          </button>
        </div>
      </header>

      {/* Alerts */}
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[var(--nola-danger)]/35 bg-[var(--nola-danger-soft)] p-3 text-sm font-semibold text-[var(--nola-danger)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {notice && !error && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl bg-[var(--nola-success-soft)] px-3.5 py-2.5 text-sm font-bold text-[var(--nola-success)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}

      {/* Challenges Grid */}
      {challenges.length === 0 ? (
        <div className="nola-card p-10 text-center">
          <Trophy
            className="mx-auto h-10 w-10 text-[var(--nola-ink-muted)]"
            aria-hidden="true"
          />
          <p className="mt-3 text-base font-bold text-[var(--nola-ink)]">
            {messages.challenges.noChallenges}
          </p>
          <p className="mt-1 text-sm text-[var(--nola-ink-secondary)]">
            {messages.challenges.retryPenaltyInfo}
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            disabled={!selectedClassId}
            className="nola-btn-primary mt-5"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{messages.challenges.createChallenge}</span>
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {challenges.map((item) => {
            const diff = difficultyBadge(item.difficulty);
            const isPastDue = Boolean(
              item.dueAt && new Date(item.dueAt).getTime() < Date.now()
            );
            const speakingCount = item.questions.filter(
              (q) => q.type === 'speaking'
            ).length;

            return (
              <article
                key={item.id}
                className="nola-card flex flex-col justify-between p-5"
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="text-lg font-extrabold text-[var(--nola-ink)]">
                      {item.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${diff.cls}`}
                      >
                        {diff.label}
                      </span>
                      <span className="rounded-full bg-[var(--nola-surface-subtle)] px-2 py-0.5 text-xs font-bold uppercase text-[var(--nola-ink-secondary)]">
                        {item.language}
                      </span>
                    </div>
                  </div>

                  {(item.materialSummary || item.description) && (
                    <p className="mt-1.5 line-clamp-2 text-xs text-[var(--nola-ink-secondary)]">
                      {item.materialSummary || item.description}
                    </p>
                  )}

                  {/* Meta pills */}
                  <div className="mt-3.5 flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--nola-ink-secondary)]">
                    <span className="rounded-lg bg-[var(--nola-surface-subtle)] px-2.5 py-1">
                      {item.questions.length} {messages.boardQuiz.questionCountLabel.toLowerCase()}
                    </span>
                    {speakingCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--nola-primary-soft)] px-2.5 py-1 text-[var(--nola-primary-ink)]">
                        <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                        {speakingCount} {messages.boardQuiz.typeSpeaking}
                      </span>
                    )}
                    <span className="rounded-lg bg-[var(--nola-surface-subtle)] px-2.5 py-1">
                      Max {item.maxAttempts}x
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg bg-[var(--nola-surface-subtle)] px-2.5 py-1">
                      <Users className="h-3.5 w-3.5 text-[var(--nola-primary)]" aria-hidden="true" />
                      {item.submissionCount ?? 0} • Ø {Math.round(item.avgScore ?? 0)}%
                    </span>
                  </div>

                  {item.dueAt && (
                    <p
                      className={`mt-2.5 inline-flex items-center gap-1.5 text-xs font-bold ${
                        isPastDue
                          ? 'text-[var(--nola-danger)]'
                          : 'text-[var(--nola-ink-muted)]'
                      }`}
                    >
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {messages.challenges.dueDateLabel}:{' '}
                        {new Date(item.dueAt).toLocaleString()}
                        {isPastDue ? ` (${messages.challenges.pastDue})` : ''}
                      </span>
                    </p>
                  )}
                </div>

                {/* Actions */}
                <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--nola-border)] pt-3.5">
                  <button
                    type="button"
                    onClick={() => void handleOpenResults(item)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--nola-primary)] px-3 py-1.5 text-xs font-bold text-white hover:bg-[var(--nola-primary-hover)]"
                  >
                    <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{messages.challenges.resultsTitle}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyStudentLink(item.id)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-1.5 text-xs font-bold text-[var(--nola-ink)] hover:border-[var(--nola-primary)]"
                  >
                    {copiedId === item.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[var(--nola-success)]" aria-hidden="true" />
                        <span>{messages.common.copied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{messages.common.copy} Link</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-2.5 py-1.5 text-xs font-bold text-[var(--nola-ink)] hover:border-[var(--nola-primary)]"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{messages.common.edit}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDeleteChallenge(item)}
                    aria-label={`${messages.common.delete}: ${item.title}`}
                    className="ml-auto inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-[var(--nola-danger)] hover:bg-[var(--nola-danger-soft)]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* P2.2 CROSS-TEACHER CHALLENGE SHARING */}
      <ChallengeSharePanel
        challenges={challenges.map((c) => ({
          id: c.id,
          title: c.title,
          language: c.language,
          difficulty: c.difficulty,
        }))}
        onAccepted={() => void loadClassData()}
      />

      {/* CREATE / EDIT CHALLENGE MODAL */}
      {editorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="challenge-editor-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:p-4"
        >
          <div className="nola-card flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-5 py-4">
              <h2
                id="challenge-editor-title"
                className="text-lg font-extrabold text-[var(--nola-ink)]"
              >
                {editingId
                  ? `${messages.common.edit} ${messages.challenges.title}`
                  : messages.challenges.createChallenge}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label={messages.common.close}
                className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--nola-ink-secondary)] hover:bg-[var(--nola-surface)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveChallenge(e)}
              className="flex-1 space-y-5 overflow-y-auto p-5"
            >
              {formError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-[var(--nola-danger)]/35 bg-[var(--nola-danger-soft)] p-3 text-xs font-semibold text-[var(--nola-danger)]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Source Material + AI Auto-Generator */}
              <div className="rounded-2xl border border-[var(--nola-primary)]/30 bg-[var(--nola-primary-soft)]/35 p-4">
                <p className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--nola-primary-ink)]">
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  <span>{messages.challenges.createFromMaterial}</span>
                </p>

                <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
                  <select
                    aria-label={messages.materials.title}
                    value={formMaterialId}
                    onChange={(e) => handleMaterialSelect(e.target.value)}
                    className="min-h-10 rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-2 text-xs font-semibold text-[var(--nola-ink)]"
                  >
                    <option value="">
                      — {messages.challenges.createManual} —
                    </option>
                    {materials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title} ({m.language.toUpperCase()})
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center gap-2">
                    <select
                      aria-label={messages.boardQuiz.questionCountLabel}
                      value={aiQuestionCount}
                      onChange={(e) => setAiQuestionCount(Number(e.target.value))}
                      className="min-h-10 rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-2.5 text-xs font-bold text-[var(--nola-ink)]"
                    >
                      {[3, 5, 8, 10].map((n) => (
                        <option key={n} value={n}>
                          {n} soal
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => void handleGenerateFromMaterial()}
                      disabled={aiGenerating}
                      className="nola-btn-primary flex-1 text-xs"
                    >
                      {aiGenerating ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Wand2 className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>{messages.boardQuiz.generateFromBoard}</span>
                    </button>
                  </div>
                </div>

                <label className="mt-2.5 inline-flex cursor-pointer items-center gap-2 text-xs font-bold text-[var(--nola-ink)]">
                  <input
                    type="checkbox"
                    checked={includeSpeakingAi}
                    onChange={(e) => setIncludeSpeakingAi(e.target.checked)}
                    className="h-4 w-4 accent-[var(--nola-primary)]"
                  />
                  <span>
                    {messages.boardQuiz.typeSpeaking} (P1.6)
                  </span>
                </label>
              </div>

              {/* Challenge Metadata */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="ch-title"
                    className="block text-xs font-bold text-[var(--nola-ink)]"
                  >
                    {messages.challenges.challengeTitle}
                  </label>
                  <input
                    id="ch-title"
                    type="text"
                    required
                    minLength={2}
                    maxLength={150}
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="Contoh: Tantangan Kosakata Makanan Jerman"
                    className="mt-1 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2 text-sm text-[var(--nola-ink)]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label
                    htmlFor="ch-summary"
                    className="block text-xs font-bold text-[var(--nola-ink)]"
                  >
                    {messages.challenges.challengeDescription} / {messages.materials.materialSummaryLabel}
                  </label>
                  <textarea
                    id="ch-summary"
                    rows={2}
                    maxLength={1000}
                    value={formSummary}
                    onChange={(e) => setFormSummary(e.target.value)}
                    className="mt-1 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2 text-sm text-[var(--nola-ink)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ch-lang"
                    className="block text-xs font-bold text-[var(--nola-ink)]"
                  >
                    {messages.common.language}
                  </label>
                  <select
                    id="ch-lang"
                    value={formLanguage}
                    onChange={(e) => setFormLanguage(e.target.value as LanguageCode)}
                    className="mt-1 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                  >
                    {SUPPORTED_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.nativeLabel}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="ch-diff"
                    className="block text-xs font-bold text-[var(--nola-ink)]"
                  >
                    {messages.challenges.difficultyLabel}
                  </label>
                  <select
                    id="ch-diff"
                    value={formDifficulty}
                    onChange={(e) => setFormDifficulty(e.target.value as Difficulty)}
                    className="mt-1 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                  >
                    <option value="easy">{messages.challenges.difficultyEasy}</option>
                    <option value="medium">{messages.challenges.difficultyMedium}</option>
                    <option value="hard">{messages.challenges.difficultyHard}</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="ch-due"
                    className="block text-xs font-bold text-[var(--nola-ink)]"
                  >
                    {messages.challenges.dueDateLabel}{' '}
                    <span className="font-normal text-[var(--nola-ink-muted)]">
                      ({messages.common.optional})
                    </span>
                  </label>
                  <input
                    id="ch-due"
                    type="datetime-local"
                    value={formDueAtLocal}
                    onChange={(e) => setFormDueAtLocal(e.target.value)}
                    className="mt-1 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="ch-attempts"
                    className="block text-xs font-bold text-[var(--nola-ink)]"
                  >
                    {messages.challenges.maxAttemptsLabel} (1–10)
                  </label>
                  <input
                    id="ch-attempts"
                    type="number"
                    min={1}
                    max={10}
                    value={formMaxAttempts}
                    onChange={(e) => setFormMaxAttempts(Number(e.target.value))}
                    className="mt-1 block w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-2 text-sm font-bold text-[var(--nola-ink)]"
                  />
                </div>
              </div>

              {/* Interactive Question Builder (MCQ, Fill-in-the-blank, Speaking) */}
              <div className="space-y-3 border-t border-[var(--nola-border)] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-[var(--nola-ink)]">
                    {messages.boardQuiz.questionCountLabel}: {formQuestions.length}
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setFormQuestions((prev) => [
                          ...prev,
                          makeQuestion('mcq', prev.length + 1, formLanguage),
                        ])
                      }
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-2.5 py-1 text-xs font-bold text-[var(--nola-ink)]"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {messages.boardQuiz.typeMcq}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFormQuestions((prev) => [
                          ...prev,
                          makeQuestion('fill_blank', prev.length + 1, formLanguage),
                        ])
                      }
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-2.5 py-1 text-xs font-bold text-[var(--nola-ink)]"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {messages.boardQuiz.typeFillBlank}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFormQuestions((prev) => [
                          ...prev,
                          makeQuestion('speaking', prev.length + 1, formLanguage),
                        ])
                      }
                      className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[var(--nola-primary)] bg-[var(--nola-primary-soft)] px-2.5 py-1 text-xs font-bold text-[var(--nola-primary-ink)]"
                    >
                      <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                      + {messages.boardQuiz.typeSpeaking}
                    </button>
                  </div>
                </div>

                {formQuestions.map((q, qIdx) => (
                  <div
                    key={q.id}
                    className="space-y-2.5 rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-[var(--nola-primary)] px-2 py-0.5 text-xs font-extrabold text-white">
                          #{qIdx + 1}
                        </span>
                        <select
                          aria-label={messages.boardQuiz.questionTypeLabel}
                          value={q.type}
                          onChange={(e) => {
                            const nextType = e.target.value as QuizQuestion['type'];
                            updateQuestion(qIdx, {
                              type: nextType,
                              options:
                                nextType === 'mcq'
                                  ? q.options && q.options.length >= 2
                                    ? q.options
                                    : [q.correctAnswer || '', '', '', '']
                                  : undefined,
                              targetSentence:
                                nextType === 'speaking'
                                  ? q.targetSentence || q.correctAnswer || ''
                                  : undefined,
                            });
                          }}
                          className="rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface)] px-2 py-1 text-xs font-bold text-[var(--nola-ink)]"
                        >
                          <option value="mcq">{messages.boardQuiz.typeMcq}</option>
                          <option value="fill_blank">
                            {messages.boardQuiz.typeFillBlank}
                          </option>
                          <option value="speaking">
                            {messages.boardQuiz.typeSpeaking}
                          </option>
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setFormQuestions((prev) => prev.filter((_, i) => i !== qIdx))
                        }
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
                      className="block w-full rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface)] px-3 py-2 text-sm text-[var(--nola-ink)]"
                    />

                    {q.type === 'mcq' && (
                      <div className="space-y-1.5">
                        <p className="text-[0.7rem] font-bold text-[var(--nola-ink-muted)]">
                          {messages.boardQuiz.optionsLabel} (
                          {messages.boardQuiz.correctAnswerLabel})
                        </p>
                        {(q.options ?? ['', '', '', '']).map((opt, optIdx) => (
                          <div key={optIdx} className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`ch-correct-${q.id}`}
                              checked={opt.trim() !== '' && q.correctAnswer === opt}
                              onChange={() =>
                                updateQuestion(qIdx, { correctAnswer: opt })
                              }
                              aria-label={`${messages.boardQuiz.correctAnswerLabel} ${optIdx + 1}`}
                              className="h-4 w-4 accent-[var(--nola-success)]"
                            />
                            <input
                              type="text"
                              value={opt}
                              onChange={(e) =>
                                updateMcqOption(qIdx, optIdx, e.target.value)
                              }
                              placeholder={`Opsi ${String.fromCharCode(65 + optIdx)}`}
                              className="flex-1 rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface)] px-2.5 py-1.5 text-xs text-[var(--nola-ink)]"
                            />
                          </div>
                        ))}
                      </div>
                    )}

                    {q.type === 'fill_blank' && (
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
                          className="mt-1 block w-full rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--nola-ink)]"
                        />
                      </div>
                    )}

                    {q.type === 'speaking' && (
                      <div className="grid gap-2.5 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <label className="block text-[0.7rem] font-bold text-[var(--nola-ink-muted)]">
                            {messages.speaking.targetSentenceLabel}
                          </label>
                          <input
                            type="text"
                            value={q.targetSentence ?? q.correctAnswer}
                            onChange={(e) =>
                              updateQuestion(qIdx, {
                                targetSentence: e.target.value,
                                correctAnswer: e.target.value,
                              })
                            }
                            placeholder="Contoh: Die Straße ist heute sehr groß und schön."
                            className="mt-1 block w-full rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--nola-ink)]"
                          />
                        </div>
                        <div>
                          <label className="block text-[0.7rem] font-bold text-[var(--nola-ink-muted)]">
                            {messages.speaking.filterByLanguage}
                          </label>
                          <select
                            value={q.language ?? formLanguage}
                            onChange={(e) =>
                              updateQuestion(qIdx, {
                                language: e.target.value as LanguageCode,
                              })
                            }
                            className="mt-1 block w-full rounded-lg border border-[var(--nola-border)] bg-[var(--nola-surface)] px-2.5 py-1.5 text-xs font-bold text-[var(--nola-ink)]"
                          >
                            {SUPPORTED_LANGUAGES.map((l) => (
                              <option key={l.code} value={l.code}>
                                {l.nativeLabel}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 border-t border-[var(--nola-border)] pt-4">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="nola-btn-secondary"
                >
                  {messages.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="nola-btn-primary"
                >
                  {saving && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  <span>{messages.common.save}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CHALLENGE RESULTS MODAL */}
      {resultsOpen && resultsChallenge && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="challenge-results-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:p-4"
          onClick={() => setResultsOpen(false)}
        >
          <div
            className="nola-card flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 border-b border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-5 py-4">
              <div>
                <h2
                  id="challenge-results-title"
                  className="text-lg font-extrabold text-[var(--nola-ink)]"
                >
                  {messages.challenges.resultsTitle}: {resultsChallenge.title}
                </h2>
                <p className="text-xs text-[var(--nola-ink-muted)]">
                  {resultsList.length} {messages.roles.student.toLowerCase()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResultsOpen(false)}
                aria-label={messages.common.close}
                className="touch-target inline-flex items-center justify-center rounded-lg text-[var(--nola-ink-secondary)] hover:bg-[var(--nola-surface)]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {resultsLoading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-sm text-[var(--nola-ink-muted)]">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>{messages.common.loading}</span>
                </div>
              ) : resultsList.length === 0 ? (
                <p className="py-8 text-center text-sm text-[var(--nola-ink-muted)]">
                  {messages.common.noData}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--nola-border)] text-xs font-bold text-[var(--nola-ink-muted)] uppercase">
                        <th className="py-2 pr-3">{messages.dashboard.colStudent}</th>
                        <th className="px-3 py-2">{messages.challenges.maxAttemptsLabel}</th>
                        <th className="px-3 py-2">{messages.dashboard.colAvgScore}</th>
                        <th className="py-2 pl-3 text-right">{messages.dashboard.colPoints}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--nola-border)]">
                      {resultsList.map((row) => (
                        <tr key={row.studentId}>
                          <td className="py-2.5 pr-3 font-bold text-[var(--nola-ink)]">
                            {row.nickname}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-[var(--nola-ink-secondary)]">
                            {row.attemptsUsed} / {resultsChallenge.maxAttempts}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="rounded-full bg-[var(--nola-primary-soft)] px-2.5 py-0.5 text-xs font-extrabold text-[var(--nola-primary-ink)]">
                              {Math.round(row.bestScore)}%
                            </span>
                          </td>
                          <td className="py-2.5 pl-3 text-right font-extrabold text-[var(--nola-accent)]">
                            +{row.totalPointsEarned}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TeacherChallengesPage() {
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
      <TeacherChallengesContent />
    </Suspense>
  );
}
