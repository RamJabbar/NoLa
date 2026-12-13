'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Loader2,
  Mic,
  Newspaper,
  QrCode,
  Radio,
  RefreshCw,
  Trophy,
  User,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useLiveSession } from '@/hooks/useLiveSession';
import { useI18n } from '@/components/I18nProvider';
import { WhiteboardCanvas } from '@/components/whiteboard/WhiteboardCanvas';
import { StudentQuizModal } from '@/components/class/StudentQuizModal';
import type { ClassRoom, StudentSessionUser } from '@/types';

interface HydratedStudent extends StudentSessionUser {
  className?: string;
  activeSessionId?: string | null;
  totalPoints?: number;
  completedChallenges?: number;
  level?: number;
  currentLevelMin?: number;
  nextLevelMin?: number;
  progressPercent?: number;
}

interface ClassDetailResponse {
  classRoom?: ClassRoom;
  activeSession?: { id: string; title: string; isActive: boolean } | null;
}

export default function StudentLiveClassPage() {
  const params = useParams<{ code: string }>();
  const rawCode = typeof params?.code === 'string' ? params.code : '';
  const classCode = decodeURIComponent(rawCode).trim().toUpperCase();

  const { messages, t } = useI18n();

  const [hydrating, setHydrating] = useState(true);
  const [student, setStudent] = useState<HydratedStudent | null>(null);
  const [classRoom, setClassRoom] = useState<ClassRoom | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionTitle, setSessionTitle] = useState<string>('');
  const [pageError, setPageError] = useState<string | null>(null);

  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [quizModalOpen, setQuizModalOpen] = useState(false);
  const [editRequestedLocal, setEditRequestedLocal] = useState(false);

  const lastQuizSignalRef = useRef<string | null>(null);

  const loadStudentAndClass = useCallback(async () => {
    setHydrating(true);
    setPageError(null);
    try {
      const meRes = await fetch('/api/auth/me', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const meData = (await meRes.json().catch(() => ({}))) as {
        student?: HydratedStudent | null;
      };

      const currentStudent = meData.student ?? null;
      if (
        !currentStudent ||
        currentStudent.classCode.trim().toUpperCase() !== classCode
      ) {
        setStudent(null);
        setClassRoom(null);
        setSessionId(null);
        return;
      }

      setStudent(currentStudent);

      const clsRes = await fetch(
        `/api/classes/${encodeURIComponent(currentStudent.classId)}`,
        {
          credentials: 'same-origin',
          cache: 'no-store',
        }
      );

      if (clsRes.ok) {
        const clsData = (await clsRes.json()) as ClassDetailResponse;
        if (clsData.classRoom) setClassRoom(clsData.classRoom);
        const resolvedSessionId =
          clsData.activeSession?.id ?? currentStudent.activeSessionId ?? null;
        setSessionId(resolvedSessionId);
        setSessionTitle(clsData.activeSession?.title ?? '');
      } else {
        setSessionId(currentStudent.activeSessionId ?? null);
      }
    } catch {
      setPageError(messages.common.error);
    } finally {
      setHydrating(false);
    }
  }, [classCode, messages.common.error]);

  useEffect(() => {
    void loadStudentAndClass();
  }, [loadStudentAndClass]);

  const {
    connectionStatus,
    isHydrating: sessionHydrating,
    error: sessionError,
    sessionMeta,
    elements,
    attendance,
    activeQuiz,
    wheelResult,
    editLockStudentId,
    editRequests,
    syncBoard,
    requestEditAccess,
    clearWheelResult,
    reconnectNow,
    refreshSession,
  } = useLiveSession({
    sessionId,
    classCode: student?.classCode ?? classCode,
    role: 'student',
    actorId: student?.id,
    studentId: student?.id,
    nickname: student?.nickname,
    enabled: Boolean(student && sessionId),
  });

  const hasEditLock = Boolean(student && editLockStudentId === student.id);
  const isRequestPending = useMemo(() => {
    if (!student || hasEditLock) return false;
    return (
      editRequestedLocal ||
      editRequests.some((req) => req.studentId === student.id)
    );
  }, [student, hasEditLock, editRequestedLocal, editRequests]);

  // Clear local optimistic request flag once server clears or grants
  useEffect(() => {
    if (hasEditLock) {
      setEditRequestedLocal(false);
    }
  }, [hasEditLock]);

  // Auto-open StudentQuizModal when a live quiz launches or transitions to closed results
  useEffect(() => {
    const q = activeQuiz?.quiz;
    if (!q) {
      lastQuizSignalRef.current = null;
      setQuizModalOpen(false);
      return;
    }
    const signal = `${q.quizId}:${q.isOpen ? 'live' : q.showResults ? 'closed' : 'hidden'}`;
    if (lastQuizSignalRef.current === null && !q.isOpen) {
      lastQuizSignalRef.current = signal;
      return;
    }
    if (signal !== lastQuizSignalRef.current && (q.isOpen || q.showResults)) {
      lastQuizSignalRef.current = signal;
      setQuizModalOpen(true);
    }
  }, [activeQuiz?.quiz]);

  const activeEditorName = useMemo(() => {
    if (!editLockStudentId) return null;
    const match = attendance.find((a) => a.studentId === editLockStudentId);
    return match?.nickname ?? messages.roles.student;
  }, [attendance, editLockStudentId, messages.roles.student]);

  const presentCount = useMemo(
    () => attendance.filter((a) => a.status === 'present').length,
    [attendance]
  );

  const handleRequestEdit = () => {
    if (hasEditLock || isRequestPending) return;
    setEditRequestedLocal(true);
    requestEditAccess();
  };

  if (hydrating) {
    return (
      <div className="mx-auto flex max-w-5xl items-center justify-center gap-2 px-4 py-20 text-sm font-semibold text-[var(--nola-ink-secondary)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--nola-primary)]" aria-hidden="true" />
        <span>{messages.common.loading}</span>
      </div>
    );
  }

  // Not joined for this class code -> seamless redirect CTA to /join?code=CODE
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
          {classCode && (
            <p className="mt-3 inline-block rounded-xl border border-[var(--nola-primary)]/30 bg-[var(--nola-primary-soft)] px-4 py-1.5 font-mono text-lg font-extrabold tracking-widest text-[var(--nola-primary-ink)]">
              {classCode}
            </p>
          )}
          <div className="mt-6">
            <Link
              href={`/app/join?code=${encodeURIComponent(classCode)}`}
              className="nola-btn-primary w-full"
            >
              <QrCode className="h-4 w-4" aria-hidden="true" />
              <span>{messages.auth.joinButton}</span>
            </Link>
          </div>
          <p className="mt-3 text-xs text-[var(--nola-ink-muted)]">
            {messages.auth.noEmailNotice}
          </p>
        </div>
      </div>
    );
  }

  const displayClassName =
    classRoom?.name ?? sessionMeta?.className ?? student.className ?? classCode;

  return (
    <div className="mx-auto max-w-7xl space-y-3.5 px-3 py-4 sm:px-6 sm:py-5">
      {/* Top Student Classroom Header */}
      <header className="nola-card p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* Class Info + Live Connection Pill */}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-editorial truncate text-lg font-normal text-[var(--nola-ink)] sm:text-xl">
                {displayClassName}
              </h1>
              <span className="rounded-md bg-[var(--nola-surface-subtle)] px-2 py-0.5 font-mono text-xs font-extrabold tracking-wider text-[var(--nola-primary-ink)]">
                {student.classCode}
              </span>

              {/* Live Connection Status Pill (PRD 5.2 KP) */}
              {connectionStatus === 'connected' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--nola-success-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--nola-success)]">
                  <span className="h-2 w-2 rounded-full bg-[var(--nola-success)]" />
                  {messages.sync.connected}
                </span>
              )}
              {connectionStatus === 'connecting' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--nola-primary-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--nola-primary-ink)]">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  {messages.sync.connecting}
                </span>
              )}
              {connectionStatus === 'reconnecting' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--nola-warning-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--nola-warning)]">
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  {messages.sync.reconnecting}
                </span>
              )}
              {connectionStatus === 'offline' && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--nola-danger-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--nola-danger)]">
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                  {messages.sync.offline}
                </span>
              )}
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-[var(--nola-ink-muted)]">
              {(sessionMeta?.title || sessionTitle) && (
                <span>{sessionMeta?.title || sessionTitle}</span>
              )}
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                {t('sync.viewersCount', { count: Math.max(presentCount, 1) })}
              </span>
            </div>
          </div>

          {/* Student Profile Badge (Nickname, Level, Points) + P2 Edit Request */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-3 py-1.5 text-xs">
              <User className="h-4 w-4 text-[var(--nola-primary)]" aria-hidden="true" />
              <span className="font-extrabold text-[var(--nola-ink)]">
                {student.nickname}
              </span>
              <span className="rounded-full bg-[var(--nola-primary-soft)] px-2 py-0.5 font-bold text-[var(--nola-primary-ink)]">
                {t('profile.levelLabel', { level: student.level ?? 1 })}
              </span>
              <span className="font-bold text-[var(--nola-accent)]">
                {student.totalPoints ?? 0} {messages.profile.pointsUnit}
              </span>
            </div>

            {/* P2 Student Edit Access Control */}
            {hasEditLock ? (
              <span className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[var(--nola-success)] px-3 py-1.5 text-xs font-bold text-white">
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{messages.p2.editLockActiveBanner}</span>
              </span>
            ) : isRequestPending ? (
              <span className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--nola-warning)]/40 bg-[var(--nola-warning-soft)] px-3 py-1.5 text-xs font-bold text-[var(--nola-warning)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>{messages.p2.editRequestPending}</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={handleRequestEdit}
                disabled={connectionStatus !== 'connected'}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3 py-1.5 text-xs font-bold text-[var(--nola-ink)] transition-colors hover:border-[var(--nola-primary)] hover:text-[var(--nola-primary-ink)] disabled:opacity-50"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{messages.p2.requestEditAccess}</span>
              </button>
            )}
          </div>
        </div>

        {/* Mode Mandiri Quick Navigation Strip */}
        <nav
          aria-label="Mode Mandiri"
          className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--nola-border)] pt-3"
        >
          <Link
            href="/app/student/challenges"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-3 py-1 text-xs font-bold text-[var(--nola-ink-secondary)] hover:border-[var(--nola-primary)] hover:bg-[var(--nola-primary-soft)] hover:text-[var(--nola-primary-ink)]"
          >
            <Trophy className="h-3.5 w-3.5 text-[var(--nola-accent)]" aria-hidden="true" />
            <span>{messages.nav.challenges}</span>
          </Link>
          <Link
            href="/app/speaking"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-3 py-1 text-xs font-bold text-[var(--nola-ink-secondary)] hover:border-[var(--nola-primary)] hover:bg-[var(--nola-primary-soft)] hover:text-[var(--nola-primary-ink)]"
          >
            <Mic className="h-3.5 w-3.5 text-[var(--nola-primary)]" aria-hidden="true" />
            <span>{messages.nav.speaking}</span>
          </Link>
          <Link
            href="/app/mading"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-3 py-1 text-xs font-bold text-[var(--nola-ink-secondary)] hover:border-[var(--nola-primary)] hover:bg-[var(--nola-primary-soft)] hover:text-[var(--nola-primary-ink)]"
          >
            <Newspaper className="h-3.5 w-3.5 text-[var(--nola-primary)]" aria-hidden="true" />
            <span>{messages.nav.mading}</span>
          </Link>
          <Link
            href="/app/dictionary"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-3 py-1 text-xs font-bold text-[var(--nola-ink-secondary)] hover:border-[var(--nola-primary)] hover:bg-[var(--nola-primary-soft)] hover:text-[var(--nola-primary-ink)]"
          >
            <BookOpen className="h-3.5 w-3.5 text-[var(--nola-primary)]" aria-hidden="true" />
            <span>{messages.nav.dictionary}</span>
          </Link>
        </nav>
      </header>

      {/* Auto-Reconnect / Offline Alert Banner */}
      {(connectionStatus === 'reconnecting' || connectionStatus === 'offline') && (
        <div
          role="status"
          aria-live="polite"
          className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-sm ${
            connectionStatus === 'offline'
              ? 'border-[var(--nola-danger)]/35 bg-[var(--nola-danger-soft)] text-[var(--nola-danger)]'
              : 'border-[var(--nola-warning)]/35 bg-[var(--nola-warning-soft)] text-[var(--nola-ink)]'
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            {connectionStatus === 'offline' ? (
              <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            )}
            <span>
              {connectionStatus === 'offline'
                ? messages.sync.offlineModeNotice
                : messages.sync.reconnecting}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              reconnectNow();
              void refreshSession();
            }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--nola-surface)] px-3 py-1 text-xs font-bold text-[var(--nola-ink)] shadow-2xs hover:bg-[var(--nola-surface-subtle)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{messages.sync.reconnectNow}</span>
          </button>
        </div>
      )}

      {/* P2 Active Edit Lock Banner */}
      {hasEditLock ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-2xl border-2 border-[var(--nola-success)] bg-[var(--nola-success-soft)] px-4 py-2.5 text-sm font-bold text-[var(--nola-success)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{messages.p2.yourTurnToEdit}</span>
        </div>
      ) : editLockStudentId ? (
        <div className="flex items-center gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--nola-ink-secondary)]">
          <Edit3 className="h-3.5 w-3.5 text-[var(--nola-primary)]" aria-hidden="true" />
          <span>
            {t('p2.editLockHeldBy', { nickname: activeEditorName ?? '' })}
          </span>
        </div>
      ) : null}

      {/* Prominent Live Board Quiz Trigger Banner */}
      {activeQuiz?.quiz && (activeQuiz.quiz.isOpen || activeQuiz.quiz.showResults) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-[var(--nola-primary)] bg-[var(--nola-primary-soft)] px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--nola-primary)] text-white">
              {activeQuiz.quiz.isOpen ? (
                <Radio className="h-5 w-5 animate-pulse" aria-hidden="true" />
              ) : (
                <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div>
              <p className="text-sm font-extrabold text-[var(--nola-primary-ink)]">
                {activeQuiz.quiz.isOpen
                  ? messages.boardQuiz.quizLiveBadge
                  : messages.boardQuiz.resultsSummaryTitle}
                : {activeQuiz.quiz.title}
              </p>
              <p className="text-xs text-[var(--nola-ink-secondary)]">
                {activeQuiz.quiz.questions.length}{' '}
                {messages.boardQuiz.questionCountLabel.toLowerCase()}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setQuizModalOpen(true)}
            className="nola-btn-primary text-xs sm:text-sm"
          >
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            <span>
              {activeQuiz.quiz.isOpen
                ? messages.boardQuiz.submitAnswer
                : messages.boardQuiz.resultsSummaryTitle}
            </span>
          </button>
        </div>
      )}

      {/* Spin Wheel / Group Split Result Banner (PRD 5.3) */}
      {wheelResult && (
        <div
          role="status"
          aria-live="polite"
          className="relative rounded-2xl border-2 border-[var(--nola-accent)] bg-[var(--nola-accent-soft)] p-4 shadow-xs"
        >
          <button
            type="button"
            onClick={clearWheelResult}
            aria-label={messages.common.close}
            className="absolute top-3 right-3 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--nola-ink-secondary)] hover:bg-white/60"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>

          {wheelResult.result.type === 'winner' && wheelResult.result.winner ? (
            <div className="flex items-center gap-3 pr-8">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--nola-accent)] text-white">
                <Trophy className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-bold tracking-wide text-[var(--nola-accent)] uppercase">
                  {messages.attendance.winnerLabel}
                </p>
                <p className="text-lg font-extrabold text-[var(--nola-ink)]">
                  {wheelResult.result.winner.nickname}
                  {wheelResult.result.winner.studentId === student.id && ' 🎉'}
                </p>
              </div>
            </div>
          ) : wheelResult.result.type === 'groups' &&
            Array.isArray(wheelResult.result.groups) ? (
            <div className="space-y-2.5 pr-8">
              <p className="flex items-center gap-1.5 text-sm font-extrabold text-[var(--nola-ink)]">
                <Users className="h-4 w-4 text-[var(--nola-accent)]" aria-hidden="true" />
                <span>{messages.attendance.groupsResultTitle}</span>
              </p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {wheelResult.result.groups.map((grp) => {
                  const isMyGroup = grp.members.some(
                    (m) => m.studentId === student.id
                  );
                  return (
                    <div
                      key={grp.groupNumber}
                      className={`rounded-xl border p-2.5 text-xs ${
                        isMyGroup
                          ? 'border-[var(--nola-primary)] bg-white ring-2 ring-[var(--nola-primary-soft)]'
                          : 'border-[var(--nola-border)] bg-white/80'
                      }`}
                    >
                      <p className="font-extrabold text-[var(--nola-primary-ink)]">
                        {grp.name}
                      </p>
                      <p className="mt-1 font-medium text-[var(--nola-ink)]">
                        {grp.members.map((m) => m.nickname).join(', ')}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Error Alert */}
      {(pageError || sessionError) && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[var(--nola-danger)]/35 bg-[var(--nola-danger-soft)] px-3.5 py-2.5 text-xs font-semibold text-[var(--nola-danger)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{pageError || sessionError}</span>
        </div>
      )}

      {/* Live Whiteboard Canvas */}
      {!sessionId ? (
        <div className="nola-card p-8 text-center">
          <p className="text-base font-bold text-[var(--nola-ink)]">
            {messages.classes.noActiveSession}
          </p>
          <p className="mt-1 text-sm text-[var(--nola-ink-secondary)]">
            {messages.boardQuiz.waitingForTeacher}
          </p>
          <button
            type="button"
            onClick={() => void loadStudentAndClass()}
            className="nola-btn-secondary mt-4"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>{messages.common.refresh}</span>
          </button>
        </div>
      ) : (
        <section aria-label={messages.whiteboard.title} className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--nola-ink-muted)]">
            <span>
              {hasEditLock
                ? messages.p2.yourTurnToEdit
                : messages.whiteboard.studentReadOnlyNotice}
            </span>
            {sessionHydrating && (
              <span className="inline-flex items-center gap-1 font-semibold">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                {messages.common.loading}
              </span>
            )}
          </div>

          <WhiteboardCanvas
            elements={elements.filter((el) => !el.isDraft)}
            editable={hasEditLock}
            selectedId={selectedElementId}
            onSelect={setSelectedElementId}
            onChangeElements={hasEditLock ? syncBoard : undefined}
            heightClass="h-[58dvh] min-h-[360px] sm:h-[66dvh]"
          />
        </section>
      )}

      {/* Student Live Quiz Modal */}
      {quizModalOpen && activeQuiz?.quiz && (
        <StudentQuizModal
          activeQuiz={activeQuiz}
          onSubmitted={() => void refreshSession()}
          onClose={() => setQuizModalOpen(false)}
        />
      )}
    </div>
  );
}
