'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  LayoutGrid,
  Loader2,
  RefreshCw,
  Send,
  Shuffle,
  Trophy,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import {
  getPresentStudents,
  pickRandomPresentStudent,
  splitPresentIntoGroups,
  type StudentGroup,
} from '@/lib/logic/attendance';
import { useI18n } from '@/components/I18nProvider';
import { useSlidingIndicator } from '@/components/MotionPrimitives';
import type { AttendanceRecord, AttendanceStatus } from '@/types';

export interface WheelBroadcastInput {
  mode: 'pick_one' | 'split_groups';
  winner?: { studentId: string; nickname: string };
  groups?: {
    groupNumber: number;
    name: string;
    members: { studentId: string; nickname: string }[];
  }[];
  postToBoard?: boolean;
}

export interface AttendanceWheelPanelProps {
  sessionId: string;
  classId: string;
  attendance: AttendanceRecord[];
  onToggleAttendance: (studentId: string, status: AttendanceStatus) => void;
  onWheelBroadcast: (result: WheelBroadcastInput) => Promise<void>;
}

interface SessionHistoryItem {
  id: string;
  title: string;
  startedAt: string;
  isActive: boolean;
  presentCount: number;
  absentCount: number;
  attendance: AttendanceRecord[];
}

const WHEEL_COLORS = [
  '#1e40af',
  '#c2410c',
  '#166534',
  '#b91c1c',
  '#a16207',
  '#334155',
];

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeSlice(
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number
): string {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y} Z`;
}

export function AttendanceWheelPanel({
  sessionId,
  classId,
  attendance,
  onToggleAttendance,
  onWheelBroadcast,
}: AttendanceWheelPanelProps) {
  const { lang, messages, t } = useI18n();

  const [activeTab, setActiveTab] = useState<'attendance' | 'wheel'>('attendance');
  const [wheelMode, setWheelMode] = useState<'pick_one' | 'split_groups'>('pick_one');
  const tabTrackRef = useRef<HTMLDivElement | null>(null);

  // Attendance history state
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySessions, setHistorySessions] = useState<SessionHistoryItem[]>([]);

  // Spin wheel state
  const [spinning, setSpinning] = useState(false);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [poolResetNotice, setPoolResetNotice] = useState(false);
  const [winner, setWinner] = useState<{ studentId: string; nickname: string } | null>(
    null
  );

  // Group split state
  const [groupCount, setGroupCount] = useState(2);
  const [previewGroups, setPreviewGroups] = useState<StudentGroup[]>([]);
  const [broadcasting, setBroadcasting] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const presentStudents = useMemo(() => getPresentStudents(attendance), [attendance]);
  const absentStudents = useMemo(
    () => attendance.filter((a) => a.status === 'absent'),
    [attendance]
  );
  const tabPill = useSlidingIndicator(tabTrackRef, activeTab, [lang, presentStudents.length]);

  // Keep groupCount within valid bounds as attendance changes
  useEffect(() => {
    if (presentStudents.length >= 2 && groupCount > presentStudents.length) {
      setGroupCount(presentStudents.length);
    }
  }, [presentStudents.length, groupCount]);

  // Auto-generate initial group preview when entering split_groups mode
  useEffect(() => {
    if (wheelMode === 'split_groups' && presentStudents.length > 0) {
      setPreviewGroups(splitPresentIntoGroups(attendance, groupCount));
    } else if (presentStudents.length === 0) {
      setPreviewGroups([]);
    }
  }, [wheelMode, attendance, groupCount, presentStudents.length]);

  const loadHistory = useCallback(async () => {
    if (!classId) return;
    setHistoryLoading(true);
    try {
      const res = await fetch(
        `/api/sessions?classId=${encodeURIComponent(classId)}`,
        { credentials: 'same-origin', cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { sessions?: SessionHistoryItem[] };
      setHistorySessions(Array.isArray(data.sessions) ? data.sessions : []);
    } catch {
      // Ignore offline fetch failure
    } finally {
      setHistoryLoading(false);
    }
  }, [classId]);

  useEffect(() => {
    if (historyOpen) {
      void loadHistory();
    }
  }, [historyOpen, loadHistory]);

  const handleSpinPickOne = () => {
    if (spinning || presentStudents.length === 0) return;

    const remainingBefore = presentStudents.filter(
      (s) => !pickedIds.includes(s.studentId)
    );
    const didReset = remainingBefore.length === 0 && pickedIds.length > 0;
    const effectiveExcluded = didReset ? [] : pickedIds;

    const chosen = pickRandomPresentStudent(attendance, effectiveExcluded);
    if (!chosen) return;

    const chosenIndex = presentStudents.findIndex(
      (s) => s.studentId === chosen.studentId
    );
    const sliceDeg = 360 / presentStudents.length;
    const sliceCenterDeg = chosenIndex * sliceDeg + sliceDeg / 2;
    const targetMod = (360 - (sliceCenterDeg % 360)) % 360;
    const currentMod = ((rotationDeg % 360) + 360) % 360;
    const delta = (targetMod - currentMod + 360) % 360;
    const nextRotation = rotationDeg + 360 * 4 + delta;

    setSpinning(true);
    setFeedbackMsg(null);
    setPoolResetNotice(didReset);
    setRotationDeg(nextRotation);

    window.setTimeout(() => {
      const nextWinner = {
        studentId: chosen.studentId,
        nickname: chosen.nickname,
      };
      setWinner(nextWinner);
      setPickedIds((prev) =>
        didReset ? [chosen.studentId] : [...prev, chosen.studentId]
      );
      setSpinning(false);
      void onWheelBroadcast({
        mode: 'pick_one',
        winner: nextWinner,
        postToBoard: false,
      });
    }, 2200);
  };

  const handlePostWinnerToBoard = async () => {
    if (!winner || broadcasting) return;
    setBroadcasting(true);
    setFeedbackMsg(null);
    try {
      await onWheelBroadcast({
        mode: 'pick_one',
        winner,
        postToBoard: true,
      });
      setFeedbackMsg(messages.materials.savedSuccess);
    } finally {
      setBroadcasting(false);
    }
  };

  const handleReshuffleGroups = () => {
    if (presentStudents.length === 0) return;
    setPreviewGroups(splitPresentIntoGroups(attendance, groupCount));
    setFeedbackMsg(null);
  };

  const handlePostGroupsToBoard = async () => {
    if (previewGroups.length === 0 || broadcasting) return;
    setBroadcasting(true);
    setFeedbackMsg(null);
    try {
      await onWheelBroadcast({
        mode: 'split_groups',
        groups: previewGroups,
        postToBoard: true,
      });
      setFeedbackMsg(messages.attendance.groupsResultTitle);
    } finally {
      setBroadcasting(false);
    }
  };

  return (
    <section className="nola-card flex flex-col overflow-hidden">
      {/* Sub-tabs Header */}
      <div className="border-b border-[#E7DFD3] bg-[#FBF6EE]/70 p-2.5">
        <div
          ref={tabTrackRef}
          role="tablist"
          aria-label={messages.attendance.title}
          className="relative grid grid-cols-2 rounded-full border border-[#E7DFD3] bg-[#F7F1E6] p-1"
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-full bg-[#0B1A33] shadow-xs"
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
            data-slide-key="attendance"
            aria-selected={activeTab === 'attendance'}
            onClick={() => setActiveTab('attendance')}
            className={`relative z-10 inline-flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-bold transition-colors ${
              activeTab === 'attendance'
                ? tabPill.ready
                  ? 'text-white'
                  : 'bg-[#0B1A33] text-white'
                : 'text-[#4A5568] hover:text-[#0B1A33]'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              {messages.attendance.present} ({presentStudents.length})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            data-slide-key="wheel"
            aria-selected={activeTab === 'wheel'}
            aria-label={messages.attendance.spinWheelTitle}
            onClick={() => setActiveTab('wheel')}
            className={`relative z-10 inline-flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-bold transition-colors ${
              activeTab === 'wheel'
                ? tabPill.ready
                  ? 'text-white'
                  : 'bg-[#0B1A33] text-white'
                : 'text-[#4A5568] hover:text-[#0B1A33]'
            }`}
          >
            <Trophy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{lang === 'de' ? 'Glücksrad' : 'Spin Wheel'}</span>
          </button>
        </div>
      </div>

      {/* Sub-tab A: Attendance */}
      {activeTab === 'attendance' && (
        <div className="nola-dropdown-in space-y-4 p-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/70 bg-emerald-50 px-3 py-1 text-emerald-800">
                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {t('attendance.presentCount', { count: presentStudents.length })}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-red-700">
                <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                {t('attendance.absentCount', { count: absentStudents.length })}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[#64748B]">
              {messages.attendance.autoPresentNote}
            </p>
          </div>

          {attendance.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-[#D5CBBF] bg-[#FBF6EE]/70 p-6 text-center">
              <div className="mx-auto mb-2.5 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EEF4FF] text-[#165DFC]">
                <Users className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-xs font-semibold leading-relaxed text-[#4A5568]">
                {messages.attendance.noStudentsYet}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#E7DFD3] overflow-hidden rounded-2xl border-2 border-[#E7DFD3] bg-white">
              {attendance.map((rec) => {
                const isPresent = rec.status === 'present';
                return (
                  <li
                    key={rec.studentId}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 transition-colors hover:bg-[#FBF6EE]/60"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#EEF4FF] text-xs font-extrabold text-[#165DFC]">
                        {rec.nickname.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-[var(--nola-ink)]">
                          {rec.nickname}
                        </p>
                        <p className="text-[11px] text-[var(--nola-ink-muted)]">
                          {t('attendance.joinedAt', {
                            time: new Date(rec.joinedAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            }),
                          })}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onToggleAttendance(
                          rec.studentId,
                          isPresent ? 'absent' : 'present'
                        )
                      }
                      aria-label={`${messages.attendance.toggleStatus}: ${rec.nickname}`}
                      className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border-2 px-3 py-1 text-xs font-bold transition-colors ${
                        isPresent
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                      }`}
                    >
                      {isPresent ? (
                        <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {isPresent
                          ? messages.attendance.present
                          : messages.attendance.absent}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Collapsible Session Attendance History */}
          <div className="overflow-hidden rounded-2xl border-2 border-[#E7DFD3] bg-white transition-colors hover:border-[#165DFC]/35">
            <button
              type="button"
              onClick={() => setHistoryOpen((o) => !o)}
              aria-expanded={historyOpen}
              className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-bold text-[#0B1A33] sm:text-sm"
            >
              <span className="inline-flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-[#FFF3EB] text-[#FF6B1A]">
                  <History className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <span>{messages.attendance.sessionHistory}</span>
              </span>
              {historyOpen ? (
                <ChevronUp className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
              )}
            </button>

            {historyOpen && (
              <div className="nola-dropdown-in border-t border-[#E7DFD3] bg-[#FBF6EE]/60 p-3">
                <div className="mb-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => void loadHistory()}
                    disabled={historyLoading}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[var(--nola-primary)] hover:underline"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${historyLoading ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{messages.common.refresh}</span>
                  </button>
                </div>

                {historyLoading && historySessions.length === 0 ? (
                  <p className="py-3 text-center text-xs text-[var(--nola-ink-muted)]">
                    {messages.common.loading}
                  </p>
                ) : historySessions.length === 0 ? (
                  <p className="py-2 text-center text-xs text-[var(--nola-ink-muted)]">
                    {messages.common.noData}
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {historySessions.map((sess) => (
                      <li
                        key={sess.id}
                        className={`rounded-lg border p-2.5 text-xs ${
                          sess.id === sessionId
                            ? 'border-[var(--nola-primary)] bg-[var(--nola-surface)]'
                            : 'border-[var(--nola-border)] bg-[var(--nola-surface)]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-bold text-[var(--nola-ink)]">
                            {sess.title}
                          </span>
                          <span className="text-[var(--nola-ink-muted)]">
                            {new Date(sess.startedAt).toLocaleDateString()}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-semibold">
                          <span className="text-[var(--nola-success)]">
                            {t('attendance.presentCount', { count: sess.presentCount })}
                          </span>
                          <span className="text-[var(--nola-danger)]">
                            {t('attendance.absentCount', { count: sess.absentCount })}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-tab B: Spin Wheel & Group Splitter */}
      {activeTab === 'wheel' && (
        <div className="nola-dropdown-in space-y-4 p-4">
          {/* Present-only safety badge */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#FF6B1A]/25 bg-[#FFF3EB] px-3.5 py-2 text-xs font-bold text-[#B94100]">
            <span className="inline-flex items-center gap-1.5">
              <UserCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              {t('attendance.presentCount', { count: presentStudents.length })}
            </span>
            {absentStudents.length > 0 && (
              <span className="font-medium text-[#64748B]">
                ({t('attendance.absentCount', { count: absentStudents.length })} — excluded)
              </span>
            )}
          </div>

          {/* Mode Toggle */}
          <div className="grid grid-cols-2 gap-1.5 rounded-full border border-[#E7DFD3] bg-[#F7F1E6] p-1">
            <button
              type="button"
              onClick={() => setWheelMode('pick_one')}
              className={`min-h-9 rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                wheelMode === 'pick_one'
                  ? 'bg-[#0B1A33] text-white shadow-xs'
                  : 'text-[#4A5568] hover:text-[#0B1A33]'
              }`}
            >
              {messages.attendance.pickOneStudent}
            </button>
            <button
              type="button"
              onClick={() => setWheelMode('split_groups')}
              className={`inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                wheelMode === 'split_groups'
                  ? 'bg-[#0B1A33] text-white shadow-xs'
                  : 'text-[#4A5568] hover:text-[#0B1A33]'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{messages.attendance.splitGroups}</span>
            </button>
          </div>

          {presentStudents.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-[#D5CBBF] bg-[#FBF6EE]/70 p-6 text-center">
              <div className="mx-auto mb-2.5 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FFF3EB] text-[#FF6B1A]">
                <Trophy className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-xs font-semibold leading-relaxed text-[#4A5568]">
                {messages.attendance.needPresentStudents}
              </p>
            </div>
          ) : wheelMode === 'pick_one' ? (
            <div className="flex flex-col items-center space-y-4">
              {/* Animated SVG Spin Wheel */}
              <div className="relative flex items-center justify-center">
                {/* Top Pointer */}
                <div
                  aria-hidden="true"
                  className="absolute -top-2 left-1/2 z-10 h-0 w-0 -translate-x-1/2 border-r-[10px] border-l-[10px] border-t-[18px] border-r-transparent border-l-transparent border-t-[var(--nola-ink)] drop-shadow-xs"
                />

                <div
                  className="h-56 w-56 rounded-full border-4 border-[var(--nola-ink)] bg-white shadow-md sm:h-64 sm:w-64"
                  style={{
                    transform: `rotate(${rotationDeg}deg)`,
                    transition: spinning
                      ? 'transform 2.2s cubic-bezier(0.17, 0.89, 0.22, 1)'
                      : 'none',
                  }}
                >
                  <svg
                    viewBox="0 0 240 240"
                    className="h-full w-full"
                    role="img"
                    aria-label={messages.attendance.spinWheelTitle}
                  >
                    {presentStudents.length === 1 ? (
                      <>
                        <circle cx="120" cy="120" r="118" fill={WHEEL_COLORS[0]} />
                        <text
                          x="120"
                          y="124"
                          textAnchor="middle"
                          fill="#ffffff"
                          fontSize="16"
                          fontWeight="700"
                        >
                          {presentStudents[0].nickname.slice(0, 14)}
                        </text>
                      </>
                    ) : (
                      presentStudents.map((student, idx) => {
                        const sliceDeg = 360 / presentStudents.length;
                        const start = idx * sliceDeg;
                        const end = start + sliceDeg;
                        const mid = start + sliceDeg / 2;
                        const labelPos = polarToCartesian(120, 120, 74, mid);
                        const color = WHEEL_COLORS[idx % WHEEL_COLORS.length];

                        return (
                          <g key={student.studentId}>
                            <path
                              d={describeSlice(120, 120, 118, start, end)}
                              fill={color}
                              stroke="#ffffff"
                              strokeWidth="2"
                            />
                            <text
                              x={labelPos.x}
                              y={labelPos.y}
                              fill="#ffffff"
                              fontSize={presentStudents.length > 8 ? '10' : '12'}
                              fontWeight="700"
                              textAnchor="middle"
                              dominantBaseline="middle"
                              transform={`rotate(${mid - 90}, ${labelPos.x}, ${labelPos.y})`}
                            >
                              {student.nickname.slice(0, 11)}
                            </text>
                          </g>
                        );
                      })
                    )}
                    <circle
                      cx="120"
                      cy="120"
                      r="16"
                      fill="#ffffff"
                      stroke="#0f172a"
                      strokeWidth="3"
                    />
                  </svg>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSpinPickOne}
                disabled={spinning}
                className="nola-btn-primary w-full"
              >
                {spinning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{messages.attendance.spinning}</span>
                  </>
                ) : (
                  <>
                    <Shuffle className="h-4 w-4" aria-hidden="true" />
                    <span>{messages.attendance.spinNow}</span>
                  </>
                )}
              </button>

              {poolResetNotice && (
                <p className="text-center text-xs text-[var(--nola-ink-muted)]">
                  {messages.attendance.allStudentsExcludedNote}
                </p>
              )}

              {winner && (
                <div
                  role="status"
                  aria-live="polite"
                  className="w-full rounded-2xl border-2 border-[var(--nola-accent)] bg-[var(--nola-accent-soft)] p-4 text-center"
                >
                  <p className="text-xs font-bold tracking-wide text-[var(--nola-accent)] uppercase">
                    {messages.attendance.winnerLabel}
                  </p>
                  <p className="mt-1 text-xl font-extrabold text-[var(--nola-ink)]">
                    {winner.nickname}
                  </p>
                  <button
                    type="button"
                    onClick={() => void handlePostWinnerToBoard()}
                    disabled={broadcasting}
                    className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[var(--nola-ink)] px-3 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{messages.attendance.postToBoard}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {/* Group Count Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-3">
                <label
                  htmlFor="wheel-group-count"
                  className="text-xs font-bold text-[var(--nola-ink)]"
                >
                  {messages.attendance.groupCountLabel}
                </label>
                <div className="flex items-center gap-2">
                  <select
                    id="wheel-group-count"
                    value={groupCount}
                    onChange={(e) => setGroupCount(Number(e.target.value))}
                    className="min-h-9 rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-2.5 text-sm font-bold text-[var(--nola-ink)]"
                  >
                    {Array.from(
                      { length: Math.max(1, presentStudents.length) },
                      (_, i) => i + 1
                    )
                      .filter((n) => (presentStudents.length >= 2 ? n >= 2 : n >= 1))
                      .map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleReshuffleGroups}
                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-2.5 text-xs font-bold text-[var(--nola-ink)] hover:border-[var(--nola-primary)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{messages.attendance.spinNow}</span>
                  </button>
                </div>
              </div>

              {/* Balanced Groups Preview */}
              <div className="grid gap-2.5 sm:grid-cols-2">
                {previewGroups.map((group) => (
                  <div
                    key={group.groupNumber}
                    className="rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface)] p-3"
                  >
                    <p className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--nola-primary-ink)]">
                      <Users className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{group.name}</span>
                    </p>
                    <ul className="mt-1.5 space-y-1 text-xs font-semibold text-[var(--nola-ink)]">
                      {group.members.map((m) => (
                        <li
                          key={m.studentId}
                          className="rounded-md bg-[var(--nola-surface-subtle)] px-2 py-1"
                        >
                          {m.nickname}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={() => void handlePostGroupsToBoard()}
                disabled={broadcasting || previewGroups.length === 0}
                className="nola-btn-primary w-full"
              >
                {broadcasting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-4 w-4" aria-hidden="true" />
                )}
                <span>
                  {messages.attendance.postToBoard} &amp; {messages.attendance.saveResult}
                </span>
              </button>
            </div>
          )}

          {feedbackMsg && (
            <p
              role="status"
              className="flex items-center gap-1.5 rounded-lg bg-[var(--nola-success-soft)] px-3 py-1.5 text-xs font-bold text-[var(--nola-success)]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{feedbackMsg}</span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
