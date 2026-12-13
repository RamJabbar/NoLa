'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  isFirebaseRealtimeEnabled,
  subscribeToFirebaseSessionStream,
} from '@/lib/firebase-client';
import type {
  ActiveQuizState,
  AttendanceRecord,
  AttendanceStatus,
  BoardElement,
  ClientToServerEvents,
  EditAccessRequest,
  LanguageCode,
  QuizStats,
  QuizUpdatePayload,
  ServerToClientEvents,
  UserRole,
  WheelResult,
  WheelResultPayload,
} from '@/types';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'offline';

export type LiveQuizPayload = QuizUpdatePayload;

export interface SessionMeta {
  title: string;
  classId: string;
  classCode: string;
  className: string;
  classLanguage: LanguageCode;
  isActive: boolean;
}

export interface UseLiveSessionOptions {
  sessionId?: string | null;
  classCode?: string;
  role: UserRole;
  actorId?: string;
  studentId?: string;
  nickname?: string;
  initialElements?: BoardElement[];
  enabled?: boolean;
}

export interface UseLiveSessionReturn {
  connectionStatus: ConnectionStatus;
  isHydrating: boolean;
  error: string | null;
  lastSyncedAt: string | null;
  sessionMeta: SessionMeta | null;
  elements: BoardElement[];
  attendance: AttendanceRecord[];
  activeQuiz: LiveQuizPayload | null;
  wheelResult: WheelResultPayload | null;
  editLockStudentId: string | null;
  editRequests: EditAccessRequest[];
  syncBoard: (nextElements: BoardElement[]) => void;
  toggleAttendance: (studentId: string, status: AttendanceStatus) => void;
  broadcastWheel: (result: WheelResult) => void;
  broadcastQuiz: (quiz: ActiveQuizState | null, stats?: QuizStats | null) => void;
  requestEditAccess: () => void;
  grantEditAccess: (studentId: string) => void;
  revokeEditAccess: (studentId?: string) => void;
  clearWheelResult: () => void;
  reconnectNow: () => void;
  refreshSession: () => Promise<void>;
}

type NoLaClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function getOfflineStorageKey(sessionId?: string | null): string {
  return `nola_offline_board:${sessionId || 'single-device'}`;
}

function loadOfflineBoardSnapshot(sessionId?: string | null): BoardElement[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getOfflineStorageKey(sessionId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { elements?: BoardElement[] };
    return Array.isArray(parsed.elements) ? parsed.elements : null;
  } catch {
    return null;
  }
}

function saveOfflineBoardSnapshot(
  sessionId: string | null | undefined,
  elements: BoardElement[]
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getOfflineStorageKey(sessionId),
      JSON.stringify({
        elements,
        savedAt: new Date().toISOString(),
      })
    );
  } catch {
    // Ignore quota or private mode storage failures
  }
}

function parseChannelEnvelope<T>(raw: unknown): { updatedAt: string; payload: T } | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.updatedAt !== 'string' || typeof record.payloadJson !== 'string') {
    return null;
  }
  try {
    return {
      updatedAt: record.updatedAt,
      payload: JSON.parse(record.payloadJson) as T,
    };
  } catch {
    return null;
  }
}

export function useLiveSession(options: UseLiveSessionOptions): UseLiveSessionReturn {
  const {
    sessionId,
    classCode,
    role,
    actorId,
    studentId,
    nickname,
    initialElements = [],
    enabled = true,
  } = options;

  const [activeTransport, setActiveTransport] = useState<'firebase' | 'socketio'>(() =>
    isFirebaseRealtimeEnabled() ? 'firebase' : 'socketio'
  );
  const [reconnectNonce, setReconnectNonce] = useState(0);

  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return 'offline';
    }
    return sessionId && enabled ? 'connecting' : 'offline';
  });
  const [isHydrating, setIsHydrating] = useState<boolean>(Boolean(sessionId && enabled));
  const [error, setError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [sessionMeta, setSessionMeta] = useState<SessionMeta | null>(null);

  const [elements, setElements] = useState<BoardElement[]>(initialElements);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [activeQuiz, setActiveQuiz] = useState<LiveQuizPayload | null>(null);
  const [wheelResult, setWheelResult] = useState<WheelResultPayload | null>(null);
  const [editLockStudentId, setEditLockStudentId] = useState<string | null>(null);
  const [editRequests, setEditRequests] = useState<EditAccessRequest[]>([]);

  const socketRef = useRef<NoLaClientSocket | null>(null);
  const hasPendingOfflineEditsRef = useRef(false);
  const latestElementsRef = useRef<BoardElement[]>(initialElements);
  const lastBoardUpdatedAtRef = useRef('');
  const lastWheelUpdatedAtRef = useRef('');
  const patchInFlightRef = useRef(false);
  const queuedElementsRef = useRef<BoardElement[] | null>(null);

  const resolvedActorId = actorId ?? studentId ?? '';
  const resolvedActorIdRef = useRef(resolvedActorId);
  resolvedActorIdRef.current = resolvedActorId;

  // Persist local single-device teacher whiteboard snapshot cleanly for honest offline use
  const persistLocalIfTeacher = useCallback(
    (nextElements: BoardElement[]) => {
      if (role === 'teacher') {
        saveOfflineBoardSnapshot(sessionId, nextElements);
      }
    },
    [role, sessionId]
  );

  // Coalesce rapid board updates into sequential REST PATCH calls without race drops
  const flushBoardPatch = useCallback(
    async (nextElements: BoardElement[]) => {
      if (!sessionId) return;
      queuedElementsRef.current = nextElements;
      if (patchInFlightRef.current) return;

      patchInFlightRef.current = true;
      try {
        while (queuedElementsRef.current !== null) {
          const toSend = queuedElementsRef.current;
          queuedElementsRef.current = null;

          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            if (role === 'teacher') {
              hasPendingOfflineEditsRef.current = true;
            }
            break;
          }

          try {
            const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'include',
              body: JSON.stringify({ boardElements: toSend }),
            });

            if (res.ok) {
              hasPendingOfflineEditsRef.current = false;
              setLastSyncedAt(new Date().toISOString());
              setError(null);
            } else {
              const errData = (await res.json().catch(() => ({}))) as { error?: string };
              if (res.status === 401 || res.status === 403) {
                setError(errData.error ?? 'Anda tidak memiliki izin mengedit papan.');
                break;
              }
              if (role === 'teacher') {
                hasPendingOfflineEditsRef.current = true;
              }
            }
          } catch {
            if (role === 'teacher') {
              hasPendingOfflineEditsRef.current = true;
            }
            break;
          }
        }
      } finally {
        patchInFlightRef.current = false;
      }
    },
    [sessionId, role]
  );

  // Hydrate initial session state from REST API (or localStorage snapshot when teacher is offline)
  const refreshSession = useCallback(async () => {
    if (!sessionId) {
      if (role === 'teacher') {
        const local = loadOfflineBoardSnapshot(null);
        if (local && local.length > 0) {
          latestElementsRef.current = local;
          setElements(local);
        }
      }
      setIsHydrating(false);
      return;
    }

    setIsHydrating(true);
    setError(null);

    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Gagal memuat sesi (${res.status})`);
      }

      const data = (await res.json()) as {
        session?: {
          title: string;
          isActive: boolean;
          updatedAt: string;
        };
        boardElements?: BoardElement[];
        attendance?: AttendanceRecord[];
        activeQuiz?: ActiveQuizState | null;
        activeQuizStats?: QuizStats | null;
        editLockStudentId?: string | null;
        editRequests?: EditAccessRequest[];
        classId?: string;
        classCode?: string;
        className?: string;
        classLanguage?: LanguageCode;
      };

      const hydratedElements = Array.isArray(data.boardElements) ? data.boardElements : [];
      if (!(role === 'teacher' && hasPendingOfflineEditsRef.current)) {
        latestElementsRef.current = hydratedElements;
        setElements(hydratedElements);
        persistLocalIfTeacher(hydratedElements);
      }

      if (Array.isArray(data.attendance)) {
        setAttendance(data.attendance);
      }

      if (data.activeQuiz) {
        setActiveQuiz({
          sessionId,
          quiz: data.activeQuiz,
          stats: data.activeQuizStats ?? null,
        });
      } else {
        setActiveQuiz(null);
      }

      setEditLockStudentId(data.editLockStudentId ?? null);
      setEditRequests(Array.isArray(data.editRequests) ? data.editRequests : []);

      if (data.session && data.classId) {
        setSessionMeta({
          title: data.session.title,
          classId: data.classId,
          classCode: data.classCode ?? classCode ?? '',
          className: data.className ?? '',
          classLanguage: data.classLanguage ?? 'id',
          isActive: data.session.isActive,
        });
        setLastSyncedAt(data.session.updatedAt);
      }
    } catch (err) {
      const offlineNow = typeof navigator !== 'undefined' && !navigator.onLine;
      if (role === 'teacher') {
        const cached = loadOfflineBoardSnapshot(sessionId);
        if (cached) {
          setElements(cached);
        }
      }
      if (offlineNow) {
        setConnectionStatus('offline');
      } else {
        setError(err instanceof Error ? err.message : 'Gagal terhubung ke sesi.');
      }
    } finally {
      setIsHydrating(false);
    }
  }, [sessionId, classCode, role, persistLocalIfTeacher]);

  useEffect(() => {
    if (!enabled) return;
    void refreshSession();
  }, [enabled, refreshSession]);

  // Browser online/offline status listener
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOffline = () => {
      setConnectionStatus('offline');
    };

    const handleOnline = () => {
      if (activeTransport === 'firebase') {
        setConnectionStatus('reconnecting');
        setReconnectNonce((n) => n + 1);
        if (role === 'teacher' && hasPendingOfflineEditsRef.current) {
          void flushBoardPatch(latestElementsRef.current);
        }
        void refreshSession();
        return;
      }

      const socket = socketRef.current;
      if (socket && !socket.connected) {
        setConnectionStatus('reconnecting');
        socket.connect();
      } else if (socket?.connected) {
        setConnectionStatus('connected');
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [activeTransport, role, flushBoardPatch, refreshSession]);

  // Firebase RTDB REST Streaming (EventSource SSE) subscription (with automatic fallback to Socket.IO)
  useEffect(() => {
    if (
      !enabled ||
      !sessionId ||
      typeof window === 'undefined' ||
      activeTransport !== 'firebase'
    ) {
      return;
    }

    lastWheelUpdatedAtRef.current = new Date().toISOString();
    setConnectionStatus(navigator.onLine ? 'connecting' : 'offline');

    const applyChannelUpdate = (channel: string, rawEnvelope: unknown) => {
      switch (channel) {
        case 'board': {
          const boardEnv = parseChannelEnvelope<
            Parameters<ServerToClientEvents['board_state']>[0]
          >(rawEnvelope);
          if (
            boardEnv &&
            boardEnv.payload?.sessionId === sessionId &&
            boardEnv.updatedAt > lastBoardUpdatedAtRef.current
          ) {
            lastBoardUpdatedAtRef.current = boardEnv.updatedAt;
            const incoming = Array.isArray(boardEnv.payload.elements)
              ? boardEnv.payload.elements
              : [];

            if (role === 'teacher') {
              if (
                !hasPendingOfflineEditsRef.current &&
                !patchInFlightRef.current &&
                !queuedElementsRef.current
              ) {
                const localDrafts = latestElementsRef.current.filter((el) => el.isDraft);
                const incomingIds = new Set(incoming.map((el) => el.id));
                const merged = [
                  ...incoming,
                  ...localDrafts.filter((d) => !incomingIds.has(d.id)),
                ];
                latestElementsRef.current = merged;
                setElements(merged);
                persistLocalIfTeacher(merged);
                setLastSyncedAt(boardEnv.payload.updatedAt || boardEnv.updatedAt);
              }
            } else {
              const studentSafe = incoming.filter((el) => !el.isDraft);
              latestElementsRef.current = studentSafe;
              setElements(studentSafe);
              setLastSyncedAt(boardEnv.payload.updatedAt || boardEnv.updatedAt);
            }
          }
          break;
        }
        case 'attendance': {
          const attEnv = parseChannelEnvelope<
            Parameters<ServerToClientEvents['attendance_state']>[0]
          >(rawEnvelope);
          if (
            attEnv &&
            attEnv.payload?.sessionId === sessionId &&
            Array.isArray(attEnv.payload.attendance)
          ) {
            setAttendance(attEnv.payload.attendance);
          }
          break;
        }
        case 'activeQuiz': {
          const quizEnv = parseChannelEnvelope<QuizUpdatePayload>(rawEnvelope);
          if (quizEnv && quizEnv.payload?.sessionId === sessionId) {
            setActiveQuiz(quizEnv.payload.quiz ? quizEnv.payload : null);
          }
          break;
        }
        case 'editAccess': {
          const editEnv = parseChannelEnvelope<
            Parameters<ServerToClientEvents['edit_access_state']>[0]
          >(rawEnvelope);
          if (editEnv && editEnv.payload?.sessionId === sessionId) {
            setEditLockStudentId(editEnv.payload.editLockStudentId ?? null);
            setEditRequests(
              Array.isArray(editEnv.payload.editRequests) ? editEnv.payload.editRequests : []
            );
          }
          break;
        }
        case 'wheelResult': {
          const wheelEnv = parseChannelEnvelope<WheelResultPayload>(rawEnvelope);
          if (
            wheelEnv &&
            wheelEnv.payload?.sessionId === sessionId &&
            wheelEnv.updatedAt > lastWheelUpdatedAtRef.current
          ) {
            lastWheelUpdatedAtRef.current = wheelEnv.updatedAt;
            setWheelResult(wheelEnv.payload);
          }
          break;
        }
      }
    };

    return subscribeToFirebaseSessionStream(sessionId, {
      onConnected: () => {
        setConnectionStatus('connected');
        setError(null);
        if (role === 'teacher' && hasPendingOfflineEditsRef.current) {
          void flushBoardPatch(latestElementsRef.current);
        }
      },
      onDisconnected: (isOffline) => {
        setConnectionStatus(isOffline ? 'offline' : 'reconnecting');
      },
      onChannelUpdate: applyChannelUpdate,
      onPermissionDeniedOrClosed: (reason) => {
        console.warn(
          '[NoLa Firebase] RTDB subscription failed, falling back to Socket.IO:',
          reason
        );
        setActiveTransport('socketio');
      },
    });
  }, [
    enabled,
    sessionId,
    activeTransport,
    reconnectNonce,
    role,
    persistLocalIfTeacher,
    flushBoardPatch,
  ]);

  // Socket.IO realtime connection lifecycle (used when Firebase RTDB is disabled or unavailable)
  useEffect(() => {
    if (
      !enabled ||
      !sessionId ||
      typeof window === 'undefined' ||
      activeTransport !== 'socketio'
    ) {
      return;
    }

    setConnectionStatus(navigator.onLine ? 'connecting' : 'offline');

    const socket: NoLaClientSocket = io(window.location.origin, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
      reconnectionDelayMax: 4000,
    });

    socketRef.current = socket;

    const emitJoin = () => {
      socket.emit('join_session', {
        sessionId,
        classCode,
        role,
        studentId: role === 'student' ? studentId : undefined,
        nickname: role === 'student' ? nickname : undefined,
      });
    };

    socket.on('connect', () => {
      setConnectionStatus('connected');
      setError(null);
      emitJoin();
    });

    socket.on('disconnect', () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setConnectionStatus('offline');
      } else {
        setConnectionStatus('reconnecting');
      }
    });

    socket.on('connect_error', () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setConnectionStatus('offline');
      } else {
        setConnectionStatus('reconnecting');
      }
    });

    socket.io.on('reconnect_attempt', () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setConnectionStatus('offline');
      } else {
        setConnectionStatus('reconnecting');
      }
    });

    socket.io.on('reconnect', () => {
      setConnectionStatus('connected');
      setError(null);
    });

    socket.on('session_state', (payload) => {
      if (payload.sessionId !== sessionId) return;
      if (role === 'teacher' && hasPendingOfflineEditsRef.current) {
        const pendingElements = latestElementsRef.current;
        setElements(pendingElements);
        persistLocalIfTeacher(pendingElements);
        socket.emit('board_update', {
          sessionId,
          elements: pendingElements,
          actorRole: role,
          actorId: resolvedActorIdRef.current,
        });
        hasPendingOfflineEditsRef.current = false;
      } else {
        latestElementsRef.current = payload.elements;
        setElements(payload.elements);
        persistLocalIfTeacher(payload.elements);
      }
      setAttendance(payload.attendance);
      setActiveQuiz((prev) =>
        payload.activeQuiz
          ? {
              sessionId: payload.sessionId,
              quiz: payload.activeQuiz,
              stats:
                prev?.quiz?.quizId === payload.activeQuiz.quizId
                  ? (prev.stats ?? null)
                  : null,
            }
          : null
      );
      setEditLockStudentId(payload.editLockStudentId);
      setEditRequests(payload.editRequests);
      setLastSyncedAt(new Date().toISOString());
    });

    socket.on('board_state', (payload) => {
      if (payload.sessionId !== sessionId) return;
      latestElementsRef.current = payload.elements;
      setElements(payload.elements);
      persistLocalIfTeacher(payload.elements);
      setLastSyncedAt(payload.updatedAt || new Date().toISOString());
    });

    socket.on('attendance_state', (payload) => {
      if (payload.sessionId !== sessionId) return;
      setAttendance(payload.attendance);
    });

    socket.on('quiz_state', (payload) => {
      if (payload.sessionId !== sessionId) return;
      setActiveQuiz(payload.quiz ? payload : null);
    });

    socket.on('wheel_result', (payload) => {
      if (payload.sessionId !== sessionId) return;
      setWheelResult(payload);
    });

    socket.on('edit_access_state', (payload) => {
      if (payload.sessionId !== sessionId) return;
      setEditLockStudentId(payload.editLockStudentId);
      setEditRequests(payload.editRequests);
    });

    socket.on('error_message', (payload) => {
      setError(payload.message);
    });

    return () => {
      socket.emit('leave_session', { sessionId });
      socket.disconnect();
      socketRef.current = null;
    };
  }, [
    enabled,
    sessionId,
    classCode,
    role,
    studentId,
    nickname,
    activeTransport,
    persistLocalIfTeacher,
  ]);

  // Emitters with resilient HTTP fallback & offline local persistence
  const syncBoard = useCallback(
    (nextElements: BoardElement[]) => {
      latestElementsRef.current = nextElements;
      setElements(nextElements);
      persistLocalIfTeacher(nextElements);

      if (!sessionId) return;

      const socket = socketRef.current;
      if (activeTransport === 'socketio' && socket?.connected) {
        hasPendingOfflineEditsRef.current = false;
        socket.emit('board_update', {
          sessionId,
          elements: nextElements,
          actorRole: role,
          actorId: resolvedActorIdRef.current,
        });
        setLastSyncedAt(new Date().toISOString());
        return;
      }

      if (role === 'teacher') {
        hasPendingOfflineEditsRef.current = true;
      }

      if (typeof navigator === 'undefined' || navigator.onLine) {
        void flushBoardPatch(nextElements);
      }
    },
    [sessionId, role, activeTransport, persistLocalIfTeacher, flushBoardPatch]
  );

  const toggleAttendance = useCallback(
    (targetStudentId: string, status: AttendanceStatus) => {
      if (!sessionId) return;
      const socket = socketRef.current;
      if (activeTransport === 'socketio' && socket?.connected) {
        socket.emit('attendance_update', {
          sessionId,
          studentId: targetStudentId,
          status,
        });
        return;
      }

      setAttendance((prev) =>
        prev.map((a) => (a.studentId === targetStudentId ? { ...a, status } : a))
      );

      void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/attendance`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ studentId: targetStudentId, status }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { attendance?: AttendanceRecord[] } | null) => {
          if (data?.attendance) {
            setAttendance(data.attendance);
          }
        })
        .catch(() => {});
    },
    [sessionId, activeTransport]
  );

  const broadcastWheel = useCallback(
    (result: WheelResult) => {
      if (!sessionId) return;
      setWheelResult({ sessionId, result });
      const socket = socketRef.current;
      if (activeTransport === 'socketio' && socket?.connected) {
        socket.emit('wheel_result', { sessionId, result });
      }
    },
    [sessionId, activeTransport]
  );

  const broadcastQuiz = useCallback(
    (quiz: ActiveQuizState | null, stats?: QuizStats | null) => {
      if (!sessionId) return;
      setActiveQuiz(quiz ? { sessionId, quiz, stats: stats ?? null } : null);
      const socket = socketRef.current;
      if (activeTransport === 'socketio' && socket?.connected) {
        socket.emit('quiz_update', { sessionId, quiz, stats: stats ?? null });
      }
    },
    [sessionId, activeTransport]
  );

  const requestEditAccess = useCallback(() => {
    if (!sessionId || !studentId) return;
    const socket = socketRef.current;
    if (activeTransport === 'socketio' && socket?.connected) {
      socket.emit('edit_access_request', {
        sessionId,
        studentId,
        nickname: nickname || 'Siswa',
      });
      return;
    }

    void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/edit-access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ action: 'request' }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            editLockStudentId?: string | null;
            editRequests?: EditAccessRequest[];
          } | null
        ) => {
          if (!data) return;
          if ('editLockStudentId' in data) {
            setEditLockStudentId(data.editLockStudentId ?? null);
          }
          if (Array.isArray(data.editRequests)) {
            setEditRequests(data.editRequests);
          }
        }
      )
      .catch(() => {});
  }, [sessionId, studentId, nickname, activeTransport]);

  const grantEditAccess = useCallback(
    (targetStudentId: string) => {
      if (!sessionId) return;
      const socket = socketRef.current;
      if (activeTransport === 'socketio' && socket?.connected) {
        socket.emit('edit_access_grant', {
          sessionId,
          studentId: targetStudentId,
        });
        return;
      }

      void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/edit-access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'grant', studentId: targetStudentId }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              editLockStudentId?: string | null;
              editRequests?: EditAccessRequest[];
            } | null
          ) => {
            if (!data) return;
            if ('editLockStudentId' in data) {
              setEditLockStudentId(data.editLockStudentId ?? null);
            }
            if (Array.isArray(data.editRequests)) {
              setEditRequests(data.editRequests);
            }
          }
        )
        .catch(() => {});
    },
    [sessionId, activeTransport]
  );

  const revokeEditAccess = useCallback(
    (targetStudentId?: string) => {
      if (!sessionId) return;
      const socket = socketRef.current;
      if (activeTransport === 'socketio' && socket?.connected) {
        socket.emit('edit_access_revoke', {
          sessionId,
          studentId: targetStudentId,
        });
        return;
      }

      void fetch(`/api/sessions/${encodeURIComponent(sessionId)}/edit-access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'revoke',
          ...(targetStudentId ? { studentId: targetStudentId } : {}),
        }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              editLockStudentId?: string | null;
              editRequests?: EditAccessRequest[];
            } | null
          ) => {
            if (!data) return;
            if ('editLockStudentId' in data) {
              setEditLockStudentId(data.editLockStudentId ?? null);
            }
            if (Array.isArray(data.editRequests)) {
              setEditRequests(data.editRequests);
            }
          }
        )
        .catch(() => {});
    },
    [sessionId, activeTransport]
  );

  const clearWheelResult = useCallback(() => {
    setWheelResult(null);
  }, []);

  const reconnectNow = useCallback(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setConnectionStatus('offline');
      return;
    }

    if (activeTransport === 'firebase') {
      setConnectionStatus('reconnecting');
      setReconnectNonce((n) => n + 1);
      if (role === 'teacher' && hasPendingOfflineEditsRef.current) {
        void flushBoardPatch(latestElementsRef.current);
      }
      void refreshSession();
      return;
    }

    const socket = socketRef.current;
    if (!socket) {
      void refreshSession();
      return;
    }
    setConnectionStatus('reconnecting');
    socket.connect();
  }, [activeTransport, role, flushBoardPatch, refreshSession]);

  return {
    connectionStatus,
    isHydrating,
    error,
    lastSyncedAt,
    sessionMeta,
    elements,
    attendance,
    activeQuiz,
    wheelResult,
    editLockStudentId,
    editRequests,
    syncBoard,
    toggleAttendance,
    broadcastWheel,
    broadcastQuiz,
    requestEditAccess,
    grantEditAccess,
    revokeEditAccess,
    clearWheelResult,
    reconnectNow,
    refreshSession,
  };
}
