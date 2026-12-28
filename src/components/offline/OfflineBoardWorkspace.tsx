'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ClipboardList,
  Cpu,
  Dices,
  Hand,
  Mic,
  MicOff,
  MousePointer2,
  PenTool,
  Plus,
  QrCode,
  Radio,
  Redo2,
  RefreshCw,
  Send,
  ShieldCheck,
  Square,
  Undo2,
  Users,
  Volume2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { WhiteboardCanvas, type CanvasTool } from '@/components/whiteboard/WhiteboardCanvas';
import { AnimatedQrPanel } from '@/components/offline/AnimatedQrPanel';
import { QrVideoScanner } from '@/components/offline/QrVideoScanner';
import { OnDeviceAiModal } from '@/components/offline/OnDeviceAiModal';
import {
  getOfflineBoard,
  getOfflineSession,
  isOfflineSessionValid,
  saveOfflineBoard,
  type OfflineAttendanceEntry,
  type OfflineQuizAnswer,
  type OfflineQuizItem,
  type OfflineSessionRecord,
} from '@/lib/offline/db';
import { getDeviceFingerprint } from '@/lib/offline/fingerprint';
import { encodePacketToQrFrames, type SignalingPacket } from '@/lib/offline/qr-codec';
import {
  StudentOfflinePeer,
  TeacherOfflineHub,
  type OfflinePeerInfo,
  type OfflineVoiceState,
} from '@/lib/offline/webrtc-hub';
import { enqueueOfflineAction, flushOfflineSyncQueue, getPendingSyncCount } from '@/lib/offline/sync-queue';
import {
  cancelOnDeviceAi,
  generateWithOnDeviceAi,
  getInstalledModels,
} from '@/lib/offline/on-device-ai';
import type { BoardElement, LanguageCode } from '@/types';

type DrawerTab = 'qr' | 'voice' | 'attendance' | 'quiz' | null;

const PEN_COLORS = ['#0B1A33', '#165DFC', '#FF6B1A', '#DC2626', '#059669'];

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function buildQuickOfflineElement(
  prompt: string,
  lang: LanguageCode,
  existingCount: number,
  aiBody?: string
): BoardElement {
  const x = 120 + (existingCount % 3) * 80;
  const y = 120 + (existingCount % 4) * 70;
  const clean = prompt.trim();
  const content = aiBody?.trim() || clean;

  const nowIso = new Date().toISOString();

  if (/kosakata|vocab/i.test(clean) && !aiBody) {
    return {
      id: makeId('el'),
      type: 'list',
      language: lang,
      x,
      y,
      width: 320,
      height: 220,
      createdAt: nowIso,
      updatedAt: nowIso,
      content: {
        title: clean.slice(0, 60),
        items: [
          'Tambahkan kata pertama di sini',
          'Klik kartu untuk mengedit arti & contoh kalimat',
        ],
      },
    };
  }
  if (/tabel|table/i.test(clean) && !aiBody) {
    return {
      id: makeId('el'),
      type: 'table',
      language: lang,
      x,
      y,
      width: 420,
      height: 240,
      createdAt: nowIso,
      updatedAt: nowIso,
      content: {
        title: clean.slice(0, 60),
        headers: ['Kata', 'Arti', 'Contoh'],
        rows: [
          ['Contoh 1', 'Arti 1', 'Kalimat 1'],
          ['Contoh 2', 'Arti 2', 'Kalimat 2'],
        ],
      },
    };
  }
  return {
    id: makeId('el'),
    type: 'text',
    language: lang,
    x,
    y,
    width: 340,
    height: 180,
    createdAt: nowIso,
    updatedAt: nowIso,
    content: {
      title: aiBody ? clean.slice(0, 54) : 'Catatan Offline',
      body: content,
    },
  };
}

interface OfflineBoardWorkspaceProps {
  initialClassId?: string;
  initialClassCode?: string;
  onlineBackHref?: string;
}

export function OfflineBoardWorkspace({
  initialClassId,
  initialClassCode,
  onlineBackHref,
}: OfflineBoardWorkspaceProps) {
  const [authState, setAuthState] = useState<'loading' | 'ready' | 'blocked'>('loading');
  const [blockReason, setBlockReason] = useState<string>('');
  const [session, setSession] = useState<OfflineSessionRecord | null>(null);
  const [online, setOnline] = useState(true);
  const [pendingSync, setPendingSync] = useState(0);

  // Whiteboard state
  const [language, setLanguage] = useState<LanguageCode>('id');
  const [elements, setElements] = useState<BoardElement[]>([]);
  const [historyPast, setHistoryPast] = useState<BoardElement[][]>([]);
  const [historyFuture, setHistoryFuture] = useState<BoardElement[][]>([]);
  const [activeTool, setActiveTool] = useState<CanvasTool>('select');
  const [strokeColor, setStrokeColor] = useState(PEN_COLORS[0]);
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // UI & drawers
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('qr');
  const [toast, setToast] = useState<string | null>(null);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [activeModelName, setActiveModelName] = useState<string | null>(null);
  const [promptText, setPromptText] = useState('');
  const [aiRunning, setAiRunning] = useState(false);

  // WebRTC state
  const teacherHubRef = useRef<TeacherOfflineHub | null>(null);
  const studentPeerRef = useRef<StudentOfflinePeer | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const [peers, setPeers] = useState<OfflinePeerInfo[]>([]);
  const [studentConnState, setStudentConnState] = useState<RTCPeerConnectionState>('new');
  const [studentCanEdit, setStudentCanEdit] = useState(false);
  const [teacherMicOn, setTeacherMicOn] = useState(false);
  const [voiceState, setVoiceState] = useState<OfflineVoiceState>({
    activePeerId: null,
    activeStudentName: null,
    broadcastAll: false,
    queue: [],
  });
  const [studentSelfSpeaking, setStudentSelfSpeaking] = useState(false);
  const [studentVoiceRequested, setStudentVoiceRequested] = useState(false);

  // QR pairing flow state
  const [offerFrames, setOfferFrames] = useState<string[]>([]);
  const [answerFrames, setAnswerFrames] = useState<string[]>([]);
  const [teacherScanMode, setTeacherScanMode] = useState(false);
  const [creatingOffer, setCreatingOffer] = useState(false);
  const [pendingOfferPeerId, setPendingOfferPeerId] = useState<string | null>(null);
  const [studentScanMode, setStudentScanMode] = useState(true);

  // Attendance, Wheel & Quiz state (offline-first -> auto-synced on reconnect)
  const [attendance, setAttendance] = useState<OfflineAttendanceEntry[]>([]);
  const [wheelWinner, setWheelWinner] = useState<string | null>(null);
  const [activeQuiz, setActiveQuiz] = useState<OfflineQuizItem | null>(null);
  const [quizResponses, setQuizResponses] = useState<OfflineQuizAnswer[]>([]);
  const [quizQuestion, setQuizQuestion] = useState('');
  const [quizOptions, setQuizOptions] = useState(['Pilihan A', 'Pilihan B', 'Pilihan C', 'Pilihan D']);
  const [quizCorrect, setQuizCorrect] = useState('Pilihan A');
  const [studentQuizAnswer, setStudentQuizAnswer] = useState('');

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3500);
  }, []);

  const boardKey = initialClassId ? `class:${initialClassId}` : 'offline:default';
  const isTeacher = session?.role === 'teacher';
  const displayName =
    session?.role === 'teacher'
      ? (session.user as { name?: string } | undefined)?.name || 'Guru'
      : (session?.user as { nickname?: string } | undefined)?.nickname || 'Siswa';
  const studentNisn =
    session?.role === 'student'
      ? (session.user as { nisn?: string | null; nis?: string | null } | undefined)?.nisn ||
        (session.user as { nis?: string | null } | undefined)?.nis ||
        null
      : null;
  const studentClassCode =
    initialClassCode ||
    (session?.role === 'student'
      ? (session.user as { classCode?: string } | undefined)?.classCode || ''
      : '');
  const backHref =
    onlineBackHref ||
    (session?.role === 'teacher'
      ? initialClassId
        ? `/app/teacher/class/${initialClassId}`
        : '/app/teacher'
      : studentClassCode
        ? `/app/student/classes`
        : '/app');

  const refreshActiveModel = useCallback(async () => {
    const models = await getInstalledModels();
    const active = models.find((m) => m.installed && m.active);
    setActiveModelName(
      active ? (active.id === 'gemma-4-e2b' ? 'Gemma 4 E2B' : 'Qwen 3 0.6B') : null
    );
  }, []);

  // Load 7-day offline session + fingerprint verification + cached board snapshot
  useEffect(() => {
    setOnline(navigator.onLine);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const onSyncUpdate = () => void getPendingSyncCount().then(setPendingSync);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('nola:sync-queue-updated', onSyncUpdate);

    void (async () => {
      const [fp, saved, count] = await Promise.all([
        getDeviceFingerprint(),
        getOfflineSession(),
        getPendingSyncCount(),
      ]);
      setPendingSync(count);

      const check = isOfflineSessionValid(saved, fp.fpHash);
      if (!check.valid || !saved) {
        setBlockReason(
          check.reason === 'expired'
            ? 'Sesi offline sudah melewati 7 hari tanpa login online. Sambungkan internet dan login kembali.'
            : check.reason === 'device_mismatch'
              ? 'Sesi offline ini terikat ke perangkat/browser berbeda. Login ulang secara online di perangkat ini.'
              : 'Belum ada sesi offline tersimpan. Login sekali sebagai Guru atau Siswa saat online untuk mengaktifkan mode offline penuh.'
        );
        setAuthState('blocked');
        return;
      }

      setSession(saved);
      const cached = await getOfflineBoard(boardKey);
      if (cached) {
        setElements(cached.elements);
        setLanguage(cached.language);
        setAttendance(cached.attendance);
        if (cached.quizzes?.[0]) setActiveQuiz(cached.quizzes[0]);
      }
      await refreshActiveModel();
      setAuthState('ready');
    })();

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('nola:sync-queue-updated', onSyncUpdate);
    };
  }, [boardKey, refreshActiveModel]);

  // Persist board locally to IndexedDB on change
  useEffect(() => {
    if (authState !== 'ready' || !session) return;
    const timer = window.setTimeout(() => {
      void saveOfflineBoard({
        key: boardKey,
        classId: initialClassId || 'offline',
        classCode: studentClassCode || 'OFFLINE',
        className: 'Papan Offline WebRTC',
        title: 'Sesi Offline WebRTC',
        language,
        elements,
        components: [],
        attendance,
        quizzes: activeQuiz ? [activeQuiz] : [],
        quizResponses: activeQuiz ? { [activeQuiz.id]: quizResponses } : {},
        updatedAt: new Date().toISOString(),
      });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [authState, session, boardKey, initialClassId, studentClassCode, language, elements, attendance, activeQuiz, quizResponses]);

  // Initialize Teacher Hub OR Student Peer
  useEffect(() => {
    if (authState !== 'ready' || !session) return;

    if (session.role === 'teacher') {
      const hub = new TeacherOfflineHub(
        {
          title: 'Sesi Offline WebRTC',
          language,
          elements,
          components: [],
          attendance,
          activeQuiz,
          quizResponses,
          editGrantedPeerId: null,
          voiceState,
          wheelWinner,
        },
        {
          onPeersChange: (list) => setPeers(list),
          onBoardFromStudent: (nextEls, _nextComps, peer) => {
            setElements(nextEls);
            showToast(`Edit dari ${peer.name} diterapkan`);
          },
          onEditRequest: (peer) => {
            showToast(`${peer.name} meminta izin edit papan.`);
            setDrawerTab('qr');
          },
          onVoiceStateChange: (vs) => setVoiceState(vs),
          onQuizAnswer: ({ peerId, studentName, quizId, answer }) => {
            setQuizResponses((prev) => {
              const filtered = prev.filter((r) => !(r.quizId === quizId && r.studentId === peerId));
              const next: OfflineQuizAnswer[] = [
                ...filtered,
                {
                  id: makeId('qrsp'),
                  quizId,
                  studentId: peerId,
                  studentNickname: studentName,
                  answer,
                  isCorrect: activeQuiz ? answer === activeQuiz.correctAnswer : false,
                  submittedAt: new Date().toISOString(),
                },
              ];
              hub.broadcastQuiz(activeQuiz, next);
              return next;
            });
          },
          onRemoteAudioStream: (_peerId, stream) => {
            if (remoteAudioRef.current) {
              remoteAudioRef.current.srcObject = stream;
              if (stream) void remoteAudioRef.current.play().catch(() => {});
            }
          },
        }
      );
      teacherHubRef.current = hub;
      return () => {
        hub.destroy();
        teacherHubRef.current = null;
      };
    }

    const peer = new StudentOfflinePeer(
      {
        studentId: session.user.id,
        name: displayName,
        nisn: studentNisn,
        classCode: studentClassCode,
      },
      {
        onConnectionState: (st) => {
          setStudentConnState(st);
          if (st === 'connected') showToast('Terhubung ke papan Guru via WebRTC!');
        },
        onRoomState: (room) => {
          setElements(room.elements);
          setLanguage(room.language);
          setAttendance(room.attendance);
          setActiveQuiz(room.activeQuiz);
          setQuizResponses(room.quizResponses);
          setVoiceState(room.voiceState);
          setWheelWinner(room.wheelWinner);
        },
        onBoardUpdate: (nextEls) => setElements(nextEls),
        onEditGrant: (canEdit, granteeName) => {
          setStudentCanEdit(canEdit);
          showToast(
            canEdit
              ? 'Guru memberi izin edit! Anda bisa menulis/menggeser kartu.'
              : granteeName
                ? `Izin edit diberikan kepada ${granteeName}.`
                : 'Izin edit dimatikan oleh Guru.'
          );
        },
        onVoiceState: (vs, isSelf) => {
          setVoiceState(vs);
          setStudentSelfSpeaking(isSelf);
          if (isSelf) {
            setStudentVoiceRequested(false);
            showToast('Mic aktif! Silakan berbicara sekarang.');
          }
        },
        onQuizState: (quiz, responses) => {
          setActiveQuiz(quiz);
          setQuizResponses(responses);
          setStudentQuizAnswer('');
          if (quiz) setDrawerTab('quiz');
        },
        onWheelResult: (winner) => {
          setWheelWinner(winner);
          showToast(`Spin Wheel: ${winner} terpilih!`);
        },
        onAttendanceUpdate: (att) => setAttendance(att),
        onRemoteAudioStream: (stream) => {
          if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = stream;
            if (stream) void remoteAudioRef.current.play().catch(() => {});
          }
        },
      }
    );
    studentPeerRef.current = peer;
    return () => {
      peer.destroy();
      studentPeerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authState, session?.role, session?.user?.id]);

  // Keep teacher hub snapshot synchronized with local board/quiz/attendance edits
  useEffect(() => {
    teacherHubRef.current?.updateSnapshot({
      elements,
      language,
      attendance,
      activeQuiz,
      quizResponses,
      voiceState,
      wheelWinner,
    });
  }, [elements, language, attendance, activeQuiz, quizResponses, voiceState, wheelWinner]);

  const applyElementsChange = useCallback(
    (next: BoardElement[]) => {
      setHistoryPast((prev) => [...prev.slice(-24), elements]);
      setHistoryFuture([]);
      setElements(next);
      if (isTeacher) {
        teacherHubRef.current?.broadcastBoard(next, []);
      } else if (studentCanEdit) {
        studentPeerRef.current?.sendBoardUpdate(next, []);
      }
    },
    [elements, isTeacher, studentCanEdit]
  );

  const handleUndo = () => {
    if (historyPast.length === 0) return;
    const prev = historyPast[historyPast.length - 1];
    setHistoryPast((p) => p.slice(0, -1));
    setHistoryFuture((f) => [elements, ...f.slice(0, 24)]);
    setElements(prev);
    if (isTeacher) teacherHubRef.current?.broadcastBoard(prev, []);
    else if (studentCanEdit) studentPeerRef.current?.sendBoardUpdate(prev, []);
  };

  const handleRedo = () => {
    if (historyFuture.length === 0) return;
    const next = historyFuture[0];
    setHistoryFuture((f) => f.slice(1));
    setHistoryPast((p) => [...p.slice(-24), elements]);
    setElements(next);
    if (isTeacher) teacherHubRef.current?.broadcastBoard(next, []);
    else if (studentCanEdit) studentPeerRef.current?.sendBoardUpdate(next, []);
  };

  // Teacher QR flow: create offer for next student
  const handleStartTeacherOffer = async () => {
    const hub = teacherHubRef.current;
    if (!hub || creatingOffer) return;
    setCreatingOffer(true);
    try {
      const { peerId, packet } = await hub.createOfferForStudent(displayName);
      const frames = await encodePacketToQrFrames(packet);
      setPendingOfferPeerId(peerId);
      setOfferFrames(frames);
      setTeacherScanMode(false);
      showToast(`QR Offer siap (${frames.length} frame). Minta siswa scan sekarang.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat QR Offer.');
    } finally {
      setCreatingOffer(false);
    }
  };

  const handleTeacherScannedAnswer = useCallback(
    async (pkt: SignalingPacket) => {
      const hub = teacherHubRef.current;
      if (!hub) return;
      const ok = await hub.acceptAnswer(pkt);
      setTeacherScanMode(false);
      if (ok) {
        setOfferFrames([]);
        setPendingOfferPeerId(null);
        showToast(`Siswa ${pkt.name || ''} dipasangkan! Menghubungkan WebRTC...`);
      } else {
        showToast('QR balasan tidak cocok dengan Offer aktif.');
      }
    },
    [showToast]
  );

  // Student QR flow: scan teacher offer -> show answer animated QR
  const handleStudentScannedOffer = useCallback(
    async (pkt: SignalingPacket) => {
      const peer = studentPeerRef.current;
      if (!peer) return;
      try {
        const answerPkt = await peer.acceptOfferAndCreateAnswer(pkt);
        const frames = await encodePacketToQrFrames(answerPkt);
        setAnswerFrames(frames);
        setStudentScanMode(false);
        showToast('QR Balasan siap! Tunjukkan ke kamera Guru.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memproses QR Guru.');
      }
    },
    [showToast]
  );

  // Queue offline data to IndexedDB sync_queue (auto-sent & auto-deleted when back online!)
  const handleQueueBoardSave = async () => {
    const targetSessionId =
      session?.classes?.find((c) => c.id === initialClassId)?.activeSessionId || null;
    if (targetSessionId) {
      await enqueueOfflineAction({
        type: 'board_save',
        label: `Simpan Papan Offline (${elements.length} elemen)`,
        classId: initialClassId,
        sessionId: targetSessionId,
        endpoint: `/api/sessions/${targetSessionId}`,
        method: 'PUT',
        body: { elements, components: [] },
      });
    } else {
      await enqueueOfflineAction({
        type: 'board_save',
        label: `Arsip Papan Offline (${elements.length} elemen)`,
        classId: initialClassId,
        endpoint: '/api/materials',
        method: 'POST',
        body: {
          title: `Materi Offline ${new Date().toLocaleDateString('id-ID')}`,
          language,
          classId: initialClassId || session?.classes?.[0]?.id,
          elements,
        },
      });
    }
    const c = await getPendingSyncCount();
    setPendingSync(c);
    if (navigator.onLine) {
      const r = await flushOfflineSyncQueue();
      setPendingSync(r.remaining);
      showToast(
        r.synced > 0
          ? 'Tersinkron ke server & antrean lokal dibersihkan!'
          : 'Tersimpan di antrean IndexedDB.'
      );
    } else {
      showToast('Disimpan di IndexedDB — otomatis tersinkron & terhapus saat online.');
    }
  };

  const handleQueueAttendance = async () => {
    const targetSessionId =
      session?.classes?.find((c) => c.id === initialClassId)?.activeSessionId || null;
    if (!targetSessionId || attendance.length === 0) {
      showToast(
        attendance.length === 0
          ? 'Belum ada siswa hadir di sesi offline.'
          : 'Presensi tersimpan lokal (akan tersinkron bila sesi kelas aktif).'
      );
      return;
    }
    for (const a of attendance) {
      await enqueueOfflineAction({
        type: 'attendance_upsert',
        label: `Presensi: ${a.studentNickname}`,
        classId: initialClassId,
        sessionId: targetSessionId,
        endpoint: `/api/sessions/${targetSessionId}/attendance`,
        method: 'POST',
        body: { studentId: a.studentId, status: a.status },
      });
    }
    setPendingSync(await getPendingSyncCount());
    showToast(`${attendance.length} presensi masuk antrean sinkron otomatis.`);
  };

  const handleLaunchOfflineQuiz = () => {
    if (!quizQuestion.trim()) {
      showToast('Tulis pertanyaan kuis dulu.');
      return;
    }
    const validOpts = quizOptions.map((o) => o.trim()).filter(Boolean);
    if (validOpts.length < 2) {
      showToast('Minimal 2 pilihan jawaban.');
      return;
    }
    const quiz: OfflineQuizItem = {
      id: makeId('offquiz'),
      question: quizQuestion.trim(),
      options: validOpts,
      correctAnswer: validOpts.includes(quizCorrect) ? quizCorrect : validOpts[0],
      status: 'active',
      createdAt: new Date().toISOString(),
    };
    setActiveQuiz(quiz);
    setQuizResponses([]);
    teacherHubRef.current?.broadcastQuiz(quiz, []);
    showToast('Kuis offline dikirim ke semua siswa via WebRTC!');
  };

  const handleCloseOfflineQuiz = async () => {
    if (!activeQuiz) return;
    const closed: OfflineQuizItem = { ...activeQuiz, status: 'closed' };
    setActiveQuiz(closed);
    teacherHubRef.current?.broadcastQuiz(closed, quizResponses);
    if (initialClassId) {
      await enqueueOfflineAction({
        type: 'quiz_create',
        label: `Kuis Offline: ${closed.question.slice(0, 32)}`,
        classId: initialClassId,
        endpoint: '/api/quizzes',
        method: 'POST',
        body: {
          classId: initialClassId,
          title: closed.question.slice(0, 80),
          language,
          questions: [
            {
              id: closed.id,
              type: 'mcq',
              prompt: closed.question,
              options: closed.options,
              correctAnswer: closed.correctAnswer,
              explanation: '',
              language,
            },
          ],
        },
      });
      setPendingSync(await getPendingSyncCount());
    }
    showToast('Kuis ditutup & masuk antrean sinkron otomatis.');
  };

  const handleRunPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = promptText.trim();
    if (!prompt) return;
    setAiRunning(true);
    try {
      let aiBody: string | undefined;
      if (activeModelName) {
        const res = await generateWithOnDeviceAi(prompt, language);
        if (res?.text) {
          aiBody = res.text;
          showToast(`Dijawab oleh ${activeModelName} (100% offline)!`);
        }
      }
      const nextEl = buildQuickOfflineElement(prompt, language, elements.length, aiBody);
      applyElementsChange([...elements, nextEl]);
      setPromptText('');
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        showToast('Proses AI lokal dibatalkan.');
        return;
      }
      const nextEl = buildQuickOfflineElement(prompt, language, elements.length);
      applyElementsChange([...elements, nextEl]);
      setPromptText('');
      showToast(
        err instanceof Error
          ? `Fallback lokal: ${err.message.slice(0, 60)}`
          : 'Memakai parser lokal instan.'
      );
    } finally {
      setAiRunning(false);
    }
  };

  const handleSpinWheel = () => {
    const names = attendance.map((a) => a.studentNickname);
    if (names.length === 0) {
      showToast('Belum ada siswa terhubung.');
      return;
    }
    const winner = names[Math.floor(Math.random() * names.length)];
    setWheelWinner(winner);
    teacherHubRef.current?.broadcastWheelWinner(winner);
    showToast(`Pemenang Spin Wheel: ${winner}!`);
  };

  if (authState === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#FBF6EE] p-6">
        <div className="rounded-2xl border border-[#E5DFD5] bg-white px-6 py-4 text-sm font-bold text-[#0B1A33] shadow-sm">
          Memverifikasi sesi offline perangkat...
        </div>
      </div>
    );
  }

  if (authState === 'blocked') {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#FBF6EE] p-6">
        <div className="w-full max-w-md space-y-4 rounded-3xl border border-[#E5DFD5] bg-white p-6 text-center shadow-lg">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-extrabold text-[#0B1A33]">Login Online Diperlukan</h1>
          <p className="text-sm leading-relaxed text-slate-600">{blockReason}</p>
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            <Link
              href="/app/login"
              className="rounded-xl bg-[#0B1A33] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#162D54]"
            >
              Masuk Sekarang (Online)
            </Link>
            <Link
              href="/app"
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-[#0B1A33] hover:bg-slate-50"
            >
              Kembali
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const editable = isTeacher || studentCanEdit;
  const expiryLabel = session
    ? new Date(session.offlineExpiresAt).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '';

  return (
    <div className="fixed inset-0 h-dvh w-screen overflow-hidden overscroll-none bg-[#FBF6EE]">
      {/* Hidden audio output for WebRTC voice */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Full-screen Whiteboard Canvas */}
      <WhiteboardCanvas
        elements={elements}
        editable={editable}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onChangeElements={applyElementsChange}
        activeTool={activeTool}
        onActiveToolChange={setActiveTool}
        strokeColor={strokeColor}
        strokeWidth={strokeWidth}
        heightClass="h-dvh w-screen"
        zoomControlsPositionClass="bottom-3 right-3"
      />

      {/* Top Responsive Header Bar (single flex container so pills never collide on narrow phones) */}
      <div className="no-print pointer-events-none fixed inset-x-2.5 top-2.5 z-40 flex items-center justify-between gap-2 sm:inset-x-3 sm:top-3">
        {/* Left Mode Switcher Pill */}
        <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-2 rounded-full border border-[#E5DFD5] bg-white/95 px-2 py-1.5 shadow-md backdrop-blur sm:flex-none sm:px-2.5">
          <Link
            href={backHref}
            aria-label="Kembali"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[#0B1A33] hover:bg-slate-200"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <p className="truncate text-xs font-extrabold leading-tight text-[#0B1A33]">
              {displayName}
              {studentNisn ? ` · ${studentNisn}` : ''}
            </p>
            <p className="flex items-center gap-1 truncate text-[10px] font-bold text-amber-800">
              <WifiOff className="h-2.5 w-2.5 shrink-0" />
              <span className="truncate">
                <span className="sm:hidden">Offline · {expiryLabel}</span>
                <span className="hidden sm:inline">WebRTC Offline · s/d {expiryLabel}</span>
              </span>
            </p>
          </div>
          <Link
            href={backHref}
            title="Kembali ke Online Mode"
            className={`hidden h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-extrabold sm:inline-flex ${
              online
                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                : 'pointer-events-none bg-slate-100 text-slate-400'
            }`}
          >
            <Wifi className="h-3 w-3" />
            Online Mode
          </Link>
        </div>

        {/* Right Undo/Redo + Sync Queue */}
        <div className="pointer-events-auto flex shrink-0 items-center gap-1 rounded-full border border-[#E5DFD5] bg-white/95 p-1 shadow-md backdrop-blur sm:gap-1.5">
          {editable && (
            <>
              <button
                type="button"
                onClick={handleUndo}
                disabled={historyPast.length === 0}
                aria-label="Undo"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#0B1A33] hover:bg-slate-100 disabled:opacity-30"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={historyFuture.length === 0}
                aria-label="Redo"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#0B1A33] hover:bg-slate-100 disabled:opacity-30"
              >
                <Redo2 className="h-4 w-4" />
              </button>
            </>
          )}
          {isTeacher && (
            <button
              type="button"
              onClick={() => void handleQueueBoardSave()}
              aria-label="Simpan"
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#FF6B1A] px-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-[#E0530A] sm:px-3"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden min-[400px]:inline">Simpan</span>
              {pendingSync > 0 ? <span>({pendingSync})</span> : null}
            </button>
          )}
        </div>
      </div>

      {/* Left Vertical Dock */}
      <div className="no-print fixed left-3 top-1/2 z-40 flex -translate-y-1/2 flex-col items-center gap-1.5 rounded-2xl border border-[#E5DFD5] bg-white/95 p-1.5 shadow-lg backdrop-blur">
        <button
          type="button"
          onClick={() => setDrawerTab((t) => (t === 'qr' ? null : 'qr'))}
          title="QR Pairing WebRTC"
          className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${
            drawerTab === 'qr' ? 'bg-[#165DFC] text-white' : 'text-[#0B1A33] hover:bg-slate-100'
          }`}
        >
          <QrCode className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setDrawerTab((t) => (t === 'voice' ? null : 'voice'))}
          title="Suara (Minta Mic / Broadcast)"
          className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl ${
            drawerTab === 'voice' ? 'bg-[#165DFC] text-white' : 'text-[#0B1A33] hover:bg-slate-100'
          }`}
        >
          <Mic className="h-4 w-4" />
          {voiceState.queue.length > 0 && isTeacher && (
            <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#FF6B1A] text-[9px] font-bold text-white">
              {voiceState.queue.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setDrawerTab((t) => (t === 'attendance' ? null : 'attendance'))}
          title="Presensi & Spin Wheel"
          className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${
            drawerTab === 'attendance' ? 'bg-[#165DFC] text-white' : 'text-[#0B1A33] hover:bg-slate-100'
          }`}
        >
          <Users className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => setDrawerTab((t) => (t === 'quiz' ? null : 'quiz'))}
          title="Kuis Offline"
          className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${
            drawerTab === 'quiz' ? 'bg-[#165DFC] text-white' : 'text-[#0B1A33] hover:bg-slate-100'
          }`}
        >
          <ClipboardList className="h-4 w-4" />
        </button>

        {editable && (
          <>
            <div className="my-0.5 h-px w-6 bg-slate-200" />
            <button
              type="button"
              onClick={() => setActiveTool('select')}
              title="Pilih & Geser"
              className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${
                activeTool === 'select' ? 'bg-[#0B1A33] text-white' : 'text-[#0B1A33] hover:bg-slate-100'
              }`}
            >
              <MousePointer2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTool('pan')}
              title="Geser Kanvas"
              className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${
                activeTool === 'pan' ? 'bg-[#0B1A33] text-white' : 'text-[#0B1A33] hover:bg-slate-100'
              }`}
            >
              <Hand className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTool('pen')}
              title="Pena"
              className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${
                activeTool === 'pen' ? 'bg-[#0B1A33] text-white' : 'text-[#0B1A33] hover:bg-slate-100'
              }`}
            >
              <PenTool className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTool('rect')}
              title="Bentuk Kotak"
              className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${
                activeTool === 'rect' ? 'bg-[#0B1A33] text-white' : 'text-[#0B1A33] hover:bg-slate-100'
              }`}
            >
              <Square className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                applyElementsChange([
                  ...elements,
                  buildQuickOfflineElement('Catatan baru', language, elements.length),
                ])
              }
              title="Tambah Kartu"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-[#0B1A33] hover:bg-slate-100"
            >
              <Plus className="h-4 w-4" />
            </button>
          </>
        )}
      </div>

      {/* Pen Color Mini-Bar */}
      {editable && activeTool === 'pen' && (
        <div className="no-print fixed left-[4.25rem] top-1/2 z-40 flex -translate-y-1/2 flex-col gap-1.5 rounded-2xl border border-[#E5DFD5] bg-white p-2 shadow-lg">
          {PEN_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setStrokeColor(c)}
              aria-label={`Warna ${c}`}
              className={`h-6 w-6 rounded-full border-2 ${
                strokeColor === c ? 'scale-110 border-[#FF6B1A]' : 'border-white'
              }`}
              style={{ backgroundColor: c }}
            />
          ))}
          <select
            aria-label="Ukuran pena"
            value={strokeWidth}
            onChange={(e) => setStrokeWidth(Number(e.target.value))}
            className="mt-1 rounded-md border border-slate-200 px-1 py-0.5 text-[10px] font-bold"
          >
            <option value={2}>2px</option>
            <option value={4}>4px</option>
            <option value={7}>7px</option>
          </select>
        </div>
      )}

      {/* Side Drawer */}
      {drawerTab && (
        <aside className="no-print fixed inset-x-3 bottom-4 top-[4.5rem] z-50 flex flex-col overflow-hidden rounded-3xl border border-[#E5DFD5] bg-[#FFFCF7]/98 shadow-2xl backdrop-blur md:inset-x-auto md:bottom-3 md:left-[4.5rem] md:top-16 md:z-30 md:w-[350px]">
          <div className="flex items-center justify-between border-b border-[#E5DFD5] bg-white px-4 py-2.5">
            <h2 className="text-sm font-extrabold text-[#0B1A33]">
              {drawerTab === 'qr' && 'Pairing QR WebRTC (Hotspot)'}
              {drawerTab === 'voice' && 'Kontrol Suara Offline'}
              {drawerTab === 'attendance' && 'Presensi & Spin Wheel'}
              {drawerTab === 'quiz' && 'Kuis Live Offline'}
            </h2>
            <button
              type="button"
              onClick={() => setDrawerTab(null)}
              aria-label="Tutup panel"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
            {/* TAB: QR PAIRING */}
            {drawerTab === 'qr' && (
              <>
                {isTeacher ? (
                  <>
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900">
                      <strong>Langkah Hotspot Offline:</strong> Nyalakan hotspot HP guru (boleh tanpa internet) → siswa konek ke Wi-Fi → klik <strong>Buat QR Offer</strong> → siswa scan → klik <strong>Scan QR Siswa</strong>.
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={creatingOffer}
                        onClick={() => void handleStartTeacherOffer()}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0B1A33] px-3 py-2 text-xs font-bold text-white hover:bg-[#162D54] disabled:opacity-60"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        {creatingOffer
                          ? 'Membuat QR Offer...'
                          : offerFrames.length > 0
                            ? 'Buat QR Offer Baru'
                            : 'Tambah Siswa (QR)'}
                      </button>
                      {offerFrames.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setTeacherScanMode((s) => !s)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#165DFC] px-3 py-2 text-xs font-bold text-white hover:bg-blue-700"
                        >
                          {teacherScanMode ? 'Lihat QR Offer' : 'Scan QR Siswa'}
                        </button>
                      )}
                    </div>

                    {offerFrames.length > 0 && !teacherScanMode && (
                      <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-3">
                        <AnimatedQrPanel
                          frames={offerFrames}
                          label="1. Minta siswa scan QR animasi ini"
                          sublabel={`Peer ID: ${pendingOfferPeerId || '-'}. Setelah siswa menampilkan QR balasan, klik "Scan QR Siswa".`}
                          size={220}
                        />
                      </div>
                    )}

                    {teacherScanMode && (
                      <div className="rounded-2xl border border-slate-200 bg-white p-3">
                        <p className="mb-2 text-center font-extrabold text-[#0B1A33]">
                          2. Pindai QR Balasan di layar Siswa
                        </p>
                        <QrVideoScanner
                          expectedType="answer"
                          onDecoded={(pkt) => void handleTeacherScannedAnswer(pkt)}
                        />
                      </div>
                    )}

                    <div className="space-y-2">
                      <p className="font-extrabold text-[#0B1A33]">
                        Siswa Terhubung ({peers.filter((p) => p.connectionState === 'connected').length}/{peers.length})
                      </p>
                      {peers.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-slate-300 bg-white p-3 text-center text-slate-500">
                          Belum ada siswa terhubung via WebRTC.
                        </p>
                      ) : (
                        peers.map((p) => (
                          <div
                            key={p.peerId}
                            className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-bold text-[#0B1A33]">{p.name}</p>
                              <p className="text-[10px] text-slate-500">
                                {p.connectionState}
                                {p.nisn ? ` · ${p.nisn}` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                teacherHubRef.current?.setEditGrant(p.canEdit ? null : p.peerId)
                              }
                              className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-extrabold ${
                                p.canEdit
                                  ? 'bg-emerald-600 text-white'
                                  : 'border border-slate-300 bg-slate-50 text-[#0B1A33]'
                              }`}
                            >
                              {p.canEdit ? 'Bisa Edit ✓' : 'Izinkan Edit'}
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rounded-2xl border border-slate-200 bg-white p-3">
                      <p className="font-bold text-[#0B1A33]">
                        Status Koneksi:{' '}
                        <span
                          className={
                            studentConnState === 'connected' ? 'text-emerald-700' : 'text-amber-700'
                          }
                        >
                          {studentConnState}
                        </span>
                      </p>
                      <p className="mt-1 text-[11px] text-slate-600">
                        Akun: <strong>{displayName}</strong>
                        {studentNisn ? ` · NISN: ${studentNisn}` : ''}
                        {studentClassCode ? ` · Kelas: ${studentClassCode}` : ''}
                      </p>
                    </div>

                    {studentConnState === 'connected' ? (
                      <div className="space-y-2">
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 font-semibold text-emerald-800">
                          Terhubung langsung ke Guru via WebRTC (tanpa internet)!
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            studentPeerRef.current?.requestEdit();
                            showToast('Permintaan izin edit dikirim ke Guru.');
                          }}
                          className="w-full rounded-xl bg-[#0B1A33] py-2.5 font-bold text-white hover:bg-[#162D54]"
                        >
                          {studentCanEdit ? 'Anda Sedang Diizinkan Edit ✓' : 'Minta Izin Edit Papan'}
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setStudentScanMode(true)}
                            className={`flex-1 rounded-xl py-2 font-bold ${
                              studentScanMode
                                ? 'bg-[#165DFC] text-white'
                                : 'border border-slate-300 bg-white text-[#0B1A33]'
                            }`}
                          >
                            1. Scan QR Guru
                          </button>
                          <button
                            type="button"
                            disabled={answerFrames.length === 0}
                            onClick={() => setStudentScanMode(false)}
                            className={`flex-1 rounded-xl py-2 font-bold disabled:opacity-40 ${
                              !studentScanMode
                                ? 'bg-[#0B1A33] text-white'
                                : 'border border-slate-300 bg-white text-[#0B1A33]'
                            }`}
                          >
                            2. QR Balasan
                          </button>
                        </div>

                        {studentScanMode ? (
                          <div className="rounded-2xl border border-slate-200 bg-white p-3">
                            <QrVideoScanner
                              expectedType="offer"
                              onDecoded={(pkt) => void handleStudentScannedOffer(pkt)}
                            />
                          </div>
                        ) : (
                          <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-3">
                            <AnimatedQrPanel
                              frames={answerFrames}
                              label="Tunjukkan QR ini ke kamera Guru"
                              sublabel="Tahan layar stabil sampai Guru selesai memindai semua frame."
                              size={220}
                            />
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
              </>
            )}

            {/* TAB: VOICE */}
            {drawerTab === 'voice' && (
              <div className="space-y-3">
                {isTeacher ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        void teacherHubRef.current?.setTeacherMicEnabled(!teacherMicOn).then((ok) => {
                          setTeacherMicOn(ok);
                          showToast(ok ? 'Mic Guru aktif.' : 'Mic Guru dimatikan.');
                        });
                      }}
                      className={`inline-flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-extrabold ${
                        teacherMicOn
                          ? 'bg-emerald-600 text-white'
                          : 'border border-slate-300 bg-white text-[#0B1A33]'
                      }`}
                    >
                      {teacherMicOn ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                      {teacherMicOn ? 'Mic Guru: AKTIF' : 'Nyalakan Mic Guru'}
                    </button>

                    <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3">
                      <span className="flex items-center gap-2 font-bold text-[#0B1A33]">
                        <Radio className="h-4 w-4 text-[#FF6B1A]" />
                        Siarkan suara ke semua siswa
                      </span>
                      <input
                        type="checkbox"
                        checked={voiceState.broadcastAll}
                        onChange={(e) =>
                          teacherHubRef.current?.setVoiceBroadcastAll(e.target.checked)
                        }
                        className="h-4 w-4 accent-[#165DFC]"
                      />
                    </label>
                    <p className="text-[11px] text-slate-600">
                      {voiceState.broadcastAll
                        ? 'Mode Siaran ON: seluruh siswa mendengar suara siswa yang sedang berbicara.'
                        : 'Mode Privat ON: suara 2 arah hanya antara Guru dan 1 siswa terpilih.'}
                    </p>

                    {voiceState.activePeerId && (
                      <div className="flex items-center justify-between rounded-xl border border-emerald-300 bg-emerald-50 p-3">
                        <span className="inline-flex items-center gap-1.5 font-extrabold text-emerald-800">
                          <Volume2 className="h-4 w-4" />
                          Berbicara: {voiceState.activeStudentName}
                        </span>
                        <button
                          type="button"
                          onClick={() => teacherHubRef.current?.endActiveVoice()}
                          className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white"
                        >
                          Akhiri
                        </button>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <p className="font-extrabold text-[#0B1A33]">
                        Antrean Minta Mic ({voiceState.queue.length})
                      </p>
                      {voiceState.queue.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-slate-300 bg-white p-3 text-center text-slate-500">
                          Belum ada siswa yang mengajukan mic.
                        </p>
                      ) : (
                        voiceState.queue.map((q) => (
                          <div
                            key={q.peerId}
                            className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2"
                          >
                            <span className="font-bold text-[#0B1A33]">{q.name}</span>
                            <button
                              type="button"
                              onClick={() => teacherHubRef.current?.grantVoiceToPeer(q.peerId)}
                              className="rounded-lg bg-[#165DFC] px-2.5 py-1 text-[11px] font-bold text-white"
                            >
                              Izinkan
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rounded-2xl border border-slate-200 bg-white p-3">
                      <p className="font-bold text-[#0B1A33]">
                        Mode Suara:{' '}
                        {voiceState.broadcastAll
                          ? 'Siaran (terdengar semua siswa)'
                          : 'Privat (2 arah Guru–Siswa)'}
                      </p>
                      {voiceState.activeStudentName && (
                        <p className="mt-1 text-emerald-700">
                          Sedang bicara: <strong>{voiceState.activeStudentName}</strong>
                        </p>
                      )}
                    </div>

                    {studentSelfSpeaking ? (
                      <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-center font-extrabold text-emerald-800">
                        <Volume2 className="mx-auto mb-1 h-6 w-6" />
                        Giliran Anda! Mikrofon aktif.
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={studentConnState !== 'connected'}
                        onClick={() => {
                          if (studentVoiceRequested) {
                            studentPeerRef.current?.cancelVoice();
                            setStudentVoiceRequested(false);
                          } else {
                            studentPeerRef.current?.requestVoice();
                            setStudentVoiceRequested(true);
                          }
                        }}
                        className={`inline-flex w-full items-center justify-center gap-2 rounded-xl py-3 font-extrabold disabled:opacity-40 ${
                          studentVoiceRequested
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-[#0B1A33] text-white'
                        }`}
                      >
                        <Mic className="h-4 w-4" />
                        {studentVoiceRequested ? 'Batalkan Permintaan Mic' : 'Minta Mic (Tanya / Tes Lisan)'}
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {/* TAB: ATTENDANCE & SPIN WHEEL */}
            {drawerTab === 'attendance' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="font-extrabold text-[#0B1A33]">
                    Hadir ({attendance.length})
                  </p>
                  {isTeacher && (
                    <button
                      type="button"
                      onClick={() => void handleQueueAttendance()}
                      className="rounded-lg bg-[#0B1A33] px-2.5 py-1 text-[10px] font-bold text-white"
                    >
                      Antrekan Sinkron
                    </button>
                  )}
                </div>

                {attendance.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-300 bg-white p-3 text-center text-slate-500">
                    Siswa otomatis tercatat hadir begitu terhubung via QR WebRTC.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {attendance.map((a) => (
                      <div
                        key={a.id}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2"
                      >
                        <span className="font-bold text-[#0B1A33]">{a.studentNickname}</span>
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          Hadir
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {isTeacher && (
                  <button
                    type="button"
                    onClick={handleSpinWheel}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF6B1A] py-2.5 font-extrabold text-white hover:bg-[#E0530A]"
                  >
                    <Dices className="h-4 w-4" />
                    Spin Wheel Pilih Siswa
                  </button>
                )}

                {wheelWinner && (
                  <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-center font-extrabold text-amber-900">
                    Terpilih: {wheelWinner}
                  </div>
                )}
              </div>
            )}

            {/* TAB: OFFLINE QUIZ */}
            {drawerTab === 'quiz' && (
              <div className="space-y-3">
                {isTeacher ? (
                  <>
                    <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
                      <p className="font-extrabold text-[#0B1A33]">Buat Kuis Live Offline</p>
                      <input
                        value={quizQuestion}
                        onChange={(e) => setQuizQuestion(e.target.value)}
                        placeholder="Pertanyaan kuis..."
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                      />
                      {quizOptions.map((opt, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <input
                            type="radio"
                            name="quiz-correct"
                            checked={quizCorrect === opt}
                            onChange={() => setQuizCorrect(opt)}
                          />
                          <input
                            value={opt}
                            onChange={(e) => {
                              const next = [...quizOptions];
                              next[idx] = e.target.value;
                              if (quizCorrect === opt) setQuizCorrect(e.target.value);
                              setQuizOptions(next);
                            }}
                            className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={handleLaunchOfflineQuiz}
                        className="w-full rounded-xl bg-[#165DFC] py-2 font-extrabold text-white"
                      >
                        Kirim Kuis via WebRTC
                      </button>
                    </div>

                    {activeQuiz && (
                      <div className="space-y-2 rounded-2xl border border-blue-200 bg-blue-50/50 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-extrabold text-[#0B1A33]">{activeQuiz.question}</p>
                          {activeQuiz.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => void handleCloseOfflineQuiz()}
                              className="shrink-0 rounded-lg bg-[#0B1A33] px-2 py-1 text-[10px] font-bold text-white"
                            >
                              Tutup &amp; Sinkron
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] font-semibold text-slate-600">
                          Jawaban masuk: {quizResponses.length}
                        </p>
                        {quizResponses.map((r) => (
                          <div
                            key={r.id}
                            className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="font-bold">{r.studentNickname}</span>
                            <span className={r.isCorrect ? 'text-emerald-700' : 'text-red-700'}>
                              {r.answer} {r.isCorrect ? '✓' : '✗'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                ) : activeQuiz && activeQuiz.status === 'active' ? (
                  <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-3">
                    <p className="font-extrabold text-[#0B1A33]">{activeQuiz.question}</p>
                    {activeQuiz.options.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => {
                          setStudentQuizAnswer(opt);
                          studentPeerRef.current?.submitQuizAnswer(activeQuiz.id, opt);
                          showToast('Jawaban dikirim ke Guru!');
                        }}
                        className={`w-full rounded-xl border px-3 py-2 text-left font-bold ${
                          studentQuizAnswer === opt
                            ? 'border-[#165DFC] bg-blue-50 text-[#165DFC]'
                            : 'border-slate-200 bg-white text-[#0B1A33] hover:bg-slate-50'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-300 bg-white p-3 text-center text-slate-500">
                    Belum ada kuis offline aktif dari Guru.
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="border-t border-[#E5DFD5] bg-white px-3 py-2 text-[10px] text-slate-500">
            Perangkat: <strong>{session?.deviceName}</strong> · Data antrean: <strong>{pendingSync}</strong> (auto-hapus setelah tersinkron online)
          </div>
        </aside>
      )}

      {/* Bottom Offline AI / Quick Prompt Bar */}
      {editable && (
        <div
          className={`no-print fixed bottom-3 left-3 right-3 z-30 flex flex-col gap-1.5 md:right-[20.5rem] ${
            drawerTab ? 'md:left-[27.5rem]' : 'md:left-1/2 md:right-auto md:w-[min(520px,calc(100vw-20rem))] md:-translate-x-1/2'
          }`}
        >
          <form
            onSubmit={(e) => void handleRunPrompt(e)}
            className="flex items-center gap-2 rounded-2xl border border-[#E5DFD5] bg-white/95 p-1.5 shadow-lg backdrop-blur"
          >
            <button
              type="button"
              onClick={() => setAiModalOpen(true)}
              title="Kelola Model AI On-Device (LiteRT / Qwen 3)"
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-[#0B1A33] px-2.5 text-[11px] font-bold text-white hover:bg-[#162D54]"
            >
              <Cpu className="h-3.5 w-3.5 text-[#FF6B1A]" />
              <span className="hidden sm:inline">{activeModelName || 'AI Lokal'}</span>
            </button>
            <input
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder={
                activeModelName
                  ? `Tanya ${activeModelName} (offline)...`
                  : 'Tambah catatan / kosakata...'
              }
              className="min-w-0 flex-1 bg-transparent px-1 text-xs font-medium text-[#0B1A33] outline-none placeholder:text-slate-400"
            />
            {aiRunning ? (
              <button
                type="button"
                onClick={() => cancelOnDeviceAi()}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700 hover:bg-red-100"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Batal</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!promptText.trim()}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-[#165DFC] px-3 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Kirim</span>
              </button>
            )}
          </form>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed left-1/2 top-16 z-50 max-w-[calc(100vw-1.5rem)] -translate-x-1/2 rounded-xl border border-[#0B1A33]/10 bg-[#0B1A33] px-4 py-2 text-xs font-bold text-white shadow-xl"
        >
          {toast}
        </div>
      )}

      <OnDeviceAiModal
        open={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        onChange={() => void refreshActiveModel()}
      />
    </div>
  );
}
