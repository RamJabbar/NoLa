'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Loader2,
  Maximize2,
  Minimize2,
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
  const rawRouteKey = typeof params?.code === 'string' ? params.code : '';
  const routeKey = decodeURIComponent(rawRouteKey).trim();

  const router = useRouter();
  const { lang, messages, t } = useI18n();

  const [hydrating, setHydrating] = useState(true);
  const [student, setStudent] = useState<HydratedStudent | null>(null);
  const [classRoom, setClassRoom] = useState<ClassRoom | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionTitle, setSessionTitle] = useState<string>('');
  const [pageError, setPageError] = useState<string | null>(null);

  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [quizModalOpen, setQuizModalOpen] = useState(false);
  const [editRequestedLocal, setEditRequestedLocal] = useState(false);
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [boardFullscreen, setBoardFullscreen] = useState(true);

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

      let currentStudent = meData.student ?? null;
      if (!currentStudent) {
        setStudent(null);
        setClassRoom(null);
        setSessionId(null);
        return;
      }

      // Migrate legacy predictable join-code URLs (/app/class/NOLA26) to opaque classId for enrolled students
      if (
        currentStudent.classId !== routeKey &&
        currentStudent.classCode &&
        currentStudent.classCode.trim().toUpperCase() === routeKey.toUpperCase() &&
        currentStudent.classId
      ) {
        router.replace(`/app/class/${encodeURIComponent(currentStudent.classId)}`);
        return;
      }

      // If student has a unified account and opened another enrolled class by opaque classId, switch active class seamlessly
      if (currentStudent.classId !== routeKey && currentStudent.accountId && routeKey) {
        const switchRes = await fetch('/api/student/classes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ classId: routeKey }),
        });
        if (switchRes.ok) {
          const switched = (await switchRes.json().catch(() => ({}))) as {
            student?: HydratedStudent | null;
          };
          if (switched.student?.classId === routeKey) {
            currentStudent = { ...currentStudent, ...switched.student };
          }
        }
      }

      if (currentStudent.classId !== routeKey) {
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
  }, [routeKey, messages.common.error, router]);

  useEffect(() => {
    void loadStudentAndClass();
  }, [loadStudentAndClass]);

  useEffect(() => {
    if (!exitConfirmOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExitConfirmOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exitConfirmOpen]);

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
    classCode: student?.classCode ?? '',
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

  const isBoardFullscreen = Boolean(student && sessionId && boardFullscreen);

  useEffect(() => {
    if (!isBoardFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isBoardFullscreen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (exitConfirmOpen) {
        setExitConfirmOpen(false);
        return;
      }
      if (!quizModalOpen && isBoardFullscreen) {
        setBoardFullscreen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [exitConfirmOpen, quizModalOpen, isBoardFullscreen]);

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
          <div className="mt-6">
            <Link href="/app/join" className="nola-btn-primary w-full">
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
    classRoom?.name ?? sessionMeta?.className ?? student.className ?? student.classCode;

  const minimizeLabel =
    lang === 'de' ? 'Verkleinern' : lang === 'en' ? 'Minimize' : 'Perkecil';
  const fullscreenLabel =
    lang === 'de' ? 'Vollbild' : lang === 'en' ? 'Fullscreen' : 'Layar Penuh';

  return (
    <div className="mx-auto max-w-7xl space-y-3.5 px-3 py-4 sm:px-6 sm:py-5">
      {/* Top Student Classroom Header */}
      <header className="nola-card px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          {/* Back Button + Class Info + Ambient Live Connection Indicator */}
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setExitConfirmOpen(true)}
              aria-label={messages.common.back}
              title={messages.common.back}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-[#E7DFD3] bg-white text-[#0B1A33] shadow-2xs hover:border-[#F25C05]/50 hover:text-[#F25C05]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>

            <div className="min-w-0">
              <h1 className="truncate font-sans text-lg font-extrabold tracking-tight text-[#0B1A33] sm:text-xl">
                {displayClassName}
              </h1>

              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[#64748B]">
                {(sessionMeta?.title || sessionTitle) && (
                  <span>{sessionMeta?.title || sessionTitle}</span>
                )}
                {(sessionMeta?.title || sessionTitle) && <span className="hidden sm:inline" aria-hidden="true">·</span>}
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('sync.viewersCount', { count: Math.max(presentCount, 1) })}
                </span>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                {connectionStatus === 'connected' && (
                  <span className="inline-flex items-center gap-1.5 text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 ring-4 ring-emerald-500/15" />
                    <span>{messages.sync.connected}</span>
                  </span>
                )}
                {connectionStatus === 'connecting' && (
                  <span className="inline-flex items-center gap-1 text-[#B94100]">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    <span>{messages.sync.connecting}</span>
                  </span>
                )}
                {connectionStatus === 'reconnecting' && (
                  <span className="inline-flex items-center gap-1 text-[var(--nola-warning)]">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    <span>{messages.sync.reconnecting}</span>
                  </span>
                )}
                {connectionStatus === 'offline' && (
                  <span className="inline-flex items-center gap-1 text-[var(--nola-danger)]">
                    <WifiOff className="h-3 w-3" aria-hidden="true" />
                    <span>{messages.sync.offline}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Code Badge, Student Profile Badge & Edit Request */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-9 items-center rounded-full border border-[#BFDBFE]/80 bg-[#EFF6FF] px-3 font-mono text-xs font-bold tracking-wider text-[#1D4ED8]">
              {student.classCode}
            </span>

            <div className="inline-flex h-9 items-center gap-2 rounded-full border border-[#E7DFD3] bg-[#F7F1E6] px-3 text-xs">
              <User className="h-3.5 w-3.5 text-[#FF6B1A]" aria-hidden="true" />
              <span className="font-extrabold text-[#0B1A33]">
                {student.nickname}
              </span>
              <span className="rounded-full bg-[#FFF3EB] px-2 py-0.5 text-[11px] font-bold text-[#B94100]">
                {t('profile.levelLabel', { level: student.level ?? 1 })}
              </span>
              <span className="font-bold text-[#165DFC] tabular-nums">
                {student.totalPoints ?? 0} {messages.profile.pointsUnit}
              </span>
            </div>

            {/* P2 Student Edit Access Control */}
            {hasEditLock ? (
              <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 text-xs font-bold text-white shadow-xs">
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{messages.p2.editLockActiveBanner}</span>
              </span>
            ) : isRequestPending ? (
              <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--nola-warning)]/40 bg-[var(--nola-warning-soft)] px-3.5 text-xs font-bold text-[var(--nola-warning)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>{messages.p2.editRequestPending}</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={handleRequestEdit}
                disabled={connectionStatus !== 'connected'}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border-2 border-[#E7DFD3] bg-white px-3.5 text-xs font-bold text-[#0B1A33] hover:border-[#165DFC] hover:bg-[#EEF4FF] hover:text-[#165DFC] disabled:opacity-50"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{messages.p2.requestEditAccess}</span>
              </button>
            )}
          </div>
        </div>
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
        <section
          aria-label={messages.whiteboard.title}
          className={
            isBoardFullscreen
              ? 'fixed inset-0 z-40 flex h-dvh w-full flex-col gap-2.5 bg-[#FBF6EE] px-2.5 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] sm:p-4'
              : 'space-y-2'
          }
        >
          {isBoardFullscreen ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#EBE3D9] bg-white/95 px-3 py-2 shadow-xs backdrop-blur-md md:gap-2.5 md:px-3.5 md:py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setExitConfirmOpen(true)}
                  aria-label={messages.common.back}
                  title={messages.common.back}
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 border-[#E7DFD3] bg-white text-[#0B1A33] shadow-2xs transition-all duration-150 hover:border-[#F25C05]/50 hover:text-[#F25C05] active:scale-[0.97] md:h-9 md:w-9"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                </button>

                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate font-sans text-sm font-extrabold tracking-tight text-[#0B1A33] sm:text-base">
                      {displayClassName}
                    </h2>
                    <span className="hidden rounded-full border border-[#BFDBFE]/80 bg-[#EFF6FF] px-2.5 py-0.5 font-mono text-[11px] font-bold tracking-wider text-[#1D4ED8] sm:inline-flex">
                      {student.classCode}
                    </span>
                    <Link
                      href={`/app/offline/board?classId=${encodeURIComponent(student.classId)}&classCode=${encodeURIComponent(student.classCode)}&back=${encodeURIComponent(`/app/class/${student.classId}`)}`}
                      title="Beralih ke Offline Mode (WebRTC Hotspot)"
                      className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10.5px] font-extrabold text-amber-900 hover:bg-amber-100"
                    >
                      Offline (WebRTC)
                    </Link>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] font-medium text-[#64748B]">
                    {(sessionMeta?.title || sessionTitle) && (
                      <span className="truncate max-w-[200px] sm:max-w-xs">
                        {sessionMeta?.title || sessionTitle}
                      </span>
                    )}
                    {(sessionMeta?.title || sessionTitle) && <span className="hidden sm:inline" aria-hidden="true">·</span>}
                    {connectionStatus === 'connected' ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 ring-4 ring-emerald-500/15" />
                        <span>{messages.sync.connected}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#B94100]">
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        <span>
                          {connectionStatus === 'connecting'
                            ? messages.sync.connecting
                            : connectionStatus === 'reconnecting'
                              ? messages.sync.reconnecting
                              : messages.sync.offline}
                        </span>
                      </span>
                    )}
                    {hasEditLock && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-bold text-emerald-700">
                          {messages.p2.yourTurnToEdit}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeQuiz?.quiz && (activeQuiz.quiz.isOpen || activeQuiz.quiz.showResults) && (
                  <button
                    type="button"
                    onClick={() => setQuizModalOpen(true)}
                    className="inline-flex h-11 items-center gap-1.5 rounded-full border border-[#FDD8B8] bg-[#FFF4EB] px-3.5 text-xs font-bold text-[#EA580C] transition-all hover:bg-[#FFE9D6] active:scale-[0.97] md:h-9 md:px-3"
                  >
                    <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {activeQuiz.quiz.isOpen
                        ? messages.boardQuiz.submitAnswer
                        : messages.boardQuiz.resultsSummaryTitle}
                    </span>
                  </button>
                )}

                {hasEditLock ? (
                  <span className="inline-flex h-11 items-center gap-1.5 rounded-full bg-emerald-600 px-3 text-xs font-bold text-white shadow-2xs md:h-9">
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sm:hidden">
                      {lang === 'de' ? 'Aktiv' : lang === 'en' ? 'Can Edit' : 'Bisa Edit'}
                    </span>
                    <span className="hidden sm:inline">{messages.p2.editLockActiveBanner}</span>
                  </span>
                ) : isRequestPending ? (
                  <span className="inline-flex h-11 items-center gap-1.5 rounded-full border border-[var(--nola-warning)]/40 bg-[var(--nola-warning-soft)] px-3 text-xs font-bold text-[var(--nola-warning)] md:h-9">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span className="sm:hidden">
                      {lang === 'de' ? 'Warten…' : lang === 'en' ? 'Pending…' : 'Menunggu…'}
                    </span>
                    <span className="hidden sm:inline">{messages.p2.editRequestPending}</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={handleRequestEdit}
                    disabled={connectionStatus !== 'connected'}
                    aria-label={messages.p2.requestEditAccess}
                    className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full border-2 border-[#E7DFD3] bg-white px-3 text-xs font-bold text-[#0B1A33] transition-all hover:border-[#165DFC] hover:bg-[#EEF4FF] hover:text-[#165DFC] active:scale-[0.97] disabled:opacity-50 md:h-9"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="md:hidden">
                      {lang === 'de' ? 'Bearbeiten' : lang === 'en' ? 'Edit Access' : 'Minta Edit'}
                    </span>
                    <span className="hidden md:inline">{messages.p2.requestEditAccess}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setBoardFullscreen(false)}
                  aria-label={minimizeLabel}
                  title={minimizeLabel}
                  className="inline-flex h-11 items-center gap-1.5 rounded-full border-2 border-[#0B1A33] bg-[#0B1A33] px-4 text-xs font-bold text-white shadow-xs transition-all hover:bg-[#172C52] active:scale-[0.97] md:h-9 md:px-3.5"
                >
                  <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{minimizeLabel}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[var(--nola-ink-muted)]">
              <span>
                {hasEditLock
                  ? messages.p2.yourTurnToEdit
                  : messages.whiteboard.studentReadOnlyNotice}
              </span>
              <div className="flex items-center gap-2">
                {sessionHydrating && (
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    {messages.common.loading}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setBoardFullscreen(true)}
                  className="inline-flex h-11 items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-white px-4 text-xs font-bold text-[#0B1A33] shadow-2xs transition-all hover:border-[#F25C05] hover:text-[#F25C05] active:scale-[0.97] md:h-8 md:px-3"
                >
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{fullscreenLabel}</span>
                </button>
              </div>
            </div>
          )}

          {isBoardFullscreen && wheelResult && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FDD8B8] bg-[#FFF4EB] px-3.5 py-2 text-xs text-[#0B1A33]"
            >
              {wheelResult.result.type === 'winner' && wheelResult.result.winner ? (
                <div className="flex items-center gap-2 font-bold">
                  <Trophy className="h-4 w-4 text-[#F25C05]" aria-hidden="true" />
                  <span>
                    {messages.attendance.winnerLabel}: {wheelResult.result.winner.nickname}
                    {wheelResult.result.winner.studentId === student.id && ' 🎉'}
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setBoardFullscreen(false)}
                  className="inline-flex items-center gap-1.5 font-bold text-[#B94100] underline-offset-2 hover:underline"
                >
                  <Users className="h-4 w-4" aria-hidden="true" />
                  <span>{messages.attendance.groupsResultTitle}</span>
                </button>
              )}
              <button
                type="button"
                onClick={clearWheelResult}
                aria-label={messages.common.close}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#64748B] hover:bg-white/70 hover:text-[#0B1A33]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <div key="whiteboard-slot" className={isBoardFullscreen ? 'min-h-0 flex-1' : ''}>
            <WhiteboardCanvas
              elements={elements.filter((el) => !el.isDraft)}
              editable={hasEditLock}
              selectedId={selectedElementId}
              onSelect={setSelectedElementId}
              onChangeElements={hasEditLock ? syncBoard : undefined}
              heightClass={
                isBoardFullscreen
                  ? 'h-full min-h-[320px]'
                  : 'h-[58dvh] min-h-[360px] sm:h-[66dvh]'
              }
            />
          </div>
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

      {/* Exit Verification Modal */}
      {exitConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="student-exit-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setExitConfirmOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1A33]/45 p-4 backdrop-blur-xs"
        >
          <div className="nola-dropdown-in nola-card w-full max-w-md p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFF3EB] text-[#FF6B1A]">
                  <ArrowLeft className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2
                    id="student-exit-title"
                    className="text-lg font-extrabold text-[#0B1A33]"
                  >
                    {lang === 'de'
                      ? 'Klassenzimmer verlassen?'
                      : lang === 'en'
                        ? 'Leave Classroom?'
                        : 'Keluar dari Papan Kelas?'}
                  </h2>
                  <p className="text-xs font-medium text-[#64748B]">
                    {displayClassName} ({student.classCode})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExitConfirmOpen(false)}
                aria-label={messages.common.close}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] text-[#4A5568] hover:text-[#0B1A33]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-[#4A5568]">
              {lang === 'de'
                ? 'Wenn du diese Seite verlässt, wird die Live-Synchronisation der Tafel für diese Registerkarte pausiert.'
                : lang === 'en'
                  ? 'Leaving this page will pause live whiteboard synchronization for this tab. You can rejoin anytime using the class code.'
                  : 'Jika kamu keluar sekarang, sinkronisasi papan tulis langsung untuk tab ini akan dihentikan sementara. Kamu bisa masuk lagi kapan saja.'}
            </p>

            {hasEditLock && (
              <p className="mt-3 rounded-xl border border-[#FF6B1A]/30 bg-[#FFF3EB] px-3 py-2 text-xs font-bold text-[#B94100]">
                {lang === 'de'
                  ? 'Hinweis: Du hast derzeit Schreibrechte auf der Tafel.'
                  : lang === 'en'
                    ? 'Note: You currently hold edit access on the whiteboard.'
                    : 'Catatan: Kamu saat ini sedang memegang izin edit papan tulis.'}
              </p>
            )}

            <div className="mt-6 flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setExitConfirmOpen(false)}
                className="nola-btn-secondary !min-h-10 !px-4 !text-sm"
              >
                {lang === 'de'
                  ? 'Im Raum bleiben'
                  : lang === 'en'
                    ? 'Stay in Class'
                    : 'Tetap di Kelas'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setExitConfirmOpen(false);
                  router.push('/app');
                }}
                className="nola-btn-primary !min-h-10 !px-5 !text-sm"
              >
                {lang === 'de'
                  ? 'Ja, verlassen'
                  : lang === 'en'
                    ? 'Yes, Leave'
                    : 'Ya, Keluar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
