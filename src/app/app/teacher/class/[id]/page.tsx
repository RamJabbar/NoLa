'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Circle,
  ClipboardList,
  Columns2,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  FileText,
  Hand,
  KeyRound,
  List,
  Loader2,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Network,
  Pencil,
  Plus,
  QrCode,
  Redo2,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  SplitSquareHorizontal,
  Square,
  Table2,
  Trash2,
  Trophy,
  Undo2,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';
import { saveOfflineBoard } from '@/lib/offline/db';
import {
  AttendanceWheelPanel,
  type WheelBroadcastInput,
} from '@/components/class/AttendanceWheelPanel';
import { ClassQrModal } from '@/components/class/ClassQrModal';
import { LiveQuizPanel } from '@/components/class/LiveQuizPanel';
import { ClassroomDiagnosticsPanel } from '@/components/pronunciation/ClassroomDiagnosticsPanel';
import { SaveMaterialModal } from '@/components/class/SaveMaterialModal';
import { VoiceCommandBar } from '@/components/class/VoiceCommandBar';
import {
  WhiteboardCanvas,
  type AgentCursorState,
  type CanvasTool,
} from '@/components/whiteboard/WhiteboardCanvas';
import { useLiveSession } from '@/hooks/useLiveSession';
import {
  buildLanguageCompareTemplate,
  buildSentenceAnalysisTemplate,
  buildVocabCardTemplate,
  extractSpeakingCandidatesFromElement,
} from '@/lib/ai/language-elements';
import { exportBoardToPdf, exportBoardToPng } from '@/lib/export-board';
import type {
  BoardElement,
  BoardElementType,
  ClassRoom,
  ClassSession,
  LanguageCode,
  QuizQuestion,
  Student,
  WheelResult,
} from '@/types';

type DrawerTab = 'attendance' | 'quiz' | 'access' | 'challenges' | 'pronunciation';

interface ClassChallengeSummary {
  id: string;
  title: string;
  language: LanguageCode;
  difficulty: 'easy' | 'medium' | 'hard';
  questionCount?: number;
  shareCode?: string | null;
  isActive?: boolean;
  dueAt?: string | null;
}

interface ToastMessage {
  kind: 'success' | 'error' | 'info';
  text: string;
}

interface ClassDetailResponse {
  classRoom: ClassRoom;
  activeSession: ClassSession | null;
  sessions: ClassSession[];
  students: Student[];
  joinUrl?: string;
  qrDataUrl?: string;
  error?: string;
}

const MAX_HISTORY = 40;

function extractReadableTextFromElement(el: BoardElement): string {
  const c = el.content ?? {};

  switch (el.type) {
    case 'text': {
      const body = String(c.text ?? c.body ?? '').trim();
      return body || (el.title ?? '').trim();
    }
    case 'concept_map': {
      const center = String(c.center ?? '').trim();
      const rawNodes = Array.isArray(c.nodes) ? c.nodes : [];
      const labels = rawNodes
        .map((n) => {
          if (typeof n === 'string') return n.trim();
          const obj = (n ?? {}) as Record<string, unknown>;
          const label = String(obj.label ?? obj.text ?? '').trim();
          const desc = String(obj.description ?? '').trim();
          return desc ? `${label}: ${desc}` : label;
        })
        .filter(Boolean);
      return [center, ...labels].filter(Boolean).join('. ');
    }
    case 'list': {
      const rawItems = Array.isArray(c.items) ? c.items : [];
      const lines = rawItems
        .map((it) => {
          if (typeof it === 'string') return it.trim();
          const obj = (it ?? {}) as Record<string, unknown>;
          const art = typeof obj.article === 'string' && obj.article ? `${obj.article} ` : '';
          const word = String(obj.text ?? obj.word ?? '').trim();
          if (!word) return '';
          return word.toLowerCase().startsWith(art.toLowerCase()) ? word : `${art}${word}`;
        })
        .filter(Boolean);
      return lines.join(', ');
    }
    case 'table': {
      const headers = Array.isArray(c.headers) ? c.headers.map((h) => String(h ?? '')) : [];
      const rows = Array.isArray(c.rows)
        ? c.rows
            .filter((r) => Array.isArray(r))
            .map((r) => (r as unknown[]).map((cell) => String(cell ?? '')).join(' - '))
        : [];
      return [headers.join(' | '), ...rows].filter(Boolean).join('\n');
    }
    case 'translation': {
      return String(c.translatedText ?? c.sourceText ?? c.text ?? '').trim();
    }
    case 'groups': {
      const rawGroups = Array.isArray(c.groups) ? c.groups : [];
      return rawGroups
        .map((g) => {
          const obj = (g ?? {}) as Record<string, unknown>;
          const name = String(obj.name ?? '').trim();
          const members = Array.isArray(obj.members)
            ? obj.members
                .map((m) =>
                  typeof m === 'string'
                    ? m
                    : String((m as Record<string, unknown>)?.nickname ?? '')
                )
                .filter(Boolean)
                .join(', ')
            : '';
          return `${name}: ${members}`;
        })
        .filter(Boolean)
        .join('; ');
    }
    case 'vocab_card': {
      const rawItems = Array.isArray(c.items) ? c.items : [];
      return rawItems
        .map((it) => {
          if (!it || typeof it !== 'object') return '';
          const obj = it as Record<string, unknown>;
          const art = typeof obj.article === 'string' && obj.article ? `${obj.article} ` : '';
          const word = String(obj.word ?? obj.text ?? '').trim();
          const ex = String(obj.example ?? '').trim();
          return ex ? `${art}${word} — ${ex}` : `${art}${word}`.trim();
        })
        .filter(Boolean)
        .join('\n');
    }
    case 'sentence_analysis': {
      return String(c.sentence ?? '').trim();
    }
    case 'language_compare': {
      const left = String(c.leftSentence ?? '').trim();
      const right = String(c.rightSentence ?? '').trim();
      return [left, right].filter(Boolean).join(' / ');
    }
    case 'sketch': {
      return String(c.alt ?? el.title ?? '').trim();
    }
  }
}

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  gap = 24
): boolean {
  return (
    a.x < b.x + b.width + gap &&
    a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap &&
    a.y + a.height + gap > b.y
  );
}

function findFreeBoardPosition(
  width: number,
  height: number,
  existing: BoardElement[],
  preferred?: Array<{ x: number; y: number }>
): { x: number; y: number } {
  const isFree = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    !existing.some((el) => rectsOverlap({ x, y, width, height }, el, 24));

  if (preferred) {
    for (const pos of preferred) {
      if (isFree(pos.x, pos.y)) {
        return pos;
      }
    }
  }

  const stepX = Math.max(120, Math.round(width / 2) + 24);
  const stepY = Math.max(100, Math.round(height / 2) + 24);
  for (let row = 0; row < 20; row++) {
    const y = 48 + row * stepY;
    for (let col = 0; col < 12; col++) {
      const x = 48 + col * stepX;
      if (isFree(x, y)) {
        return { x, y };
      }
    }
  }

  const maxBottom = existing.reduce((max, el) => Math.max(max, el.y + el.height), 24);
  return { x: 48, y: maxBottom + 24 };
}

function buildManualElement(
  type: Exclude<BoardElementType, 'translation' | 'groups' | 'sketch'>,
  existing: BoardElement[],
  lang: LanguageCode
): BoardElement {
  const now = new Date().toISOString();
  const offset = (existing.length % 6) * 34;
  const x = 48 + offset;
  const y = 48 + offset;
  const id = `el-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  switch (type) {
    case 'text':
      return {
        id,
        type: 'text',
        x,
        y,
        width: 380,
        height: 160,
        title:
          lang === 'en' ? 'Class Note' : lang === 'de' ? 'Tafelnotiz' : 'Catatan Kelas',
        color: '#fef3c7',
        language: lang,
        content: {
          text:
            lang === 'en'
              ? 'Double-click or press Edit to write your note.'
              : lang === 'de'
                ? 'Doppelklicken oder Bearbeiten wählen, um Text einzugeben.'
                : 'Klik dua kali atau tekan Edit untuk menulis catatan materi.',
        },
        createdAt: now,
        updatedAt: now,
      };
    case 'concept_map':
      return {
        id,
        type: 'concept_map',
        x,
        y,
        width: 440,
        height: 260,
        title:
          lang === 'en'
            ? 'Concept Map'
            : lang === 'de'
              ? 'Konzeptkarte'
              : 'Peta Konsep Baru',
        color: '#e0f2fe',
        language: lang,
        content: {
          center: lang === 'en' ? 'Main Topic' : lang === 'de' ? 'Hauptthema' : 'Topik Utama',
          nodes: [
            { id: 'n1', label: 'Subtopik 1', description: 'Penjelasan singkat' },
            { id: 'n2', label: 'Subtopik 2', description: 'Contoh penggunaan' },
          ],
        },
        createdAt: now,
        updatedAt: now,
      };
    case 'list':
      return {
        id,
        type: 'list',
        x,
        y,
        width: 400,
        height: 220,
        title:
          lang === 'en'
            ? 'Vocabulary List'
            : lang === 'de'
              ? 'Wortschatzliste'
              : 'Daftar Kosakata',
        color: '#dcfce7',
        language: lang,
        content: {
          ordered: false,
          items: [
            {
              text: lang === 'de' ? 'Wasser' : lang === 'en' ? 'Water' : 'Air',
              ...(lang === 'de' ? { article: 'das' } : {}),
              translation: lang === 'de' ? 'Air / Water' : 'das Wasser',
              example:
                lang === 'de'
                  ? 'Das Wasser ist frisch.'
                  : lang === 'en'
                    ? 'The water is fresh.'
                    : 'Air ini sangat segar.',
            },
          ],
        },
        createdAt: now,
        updatedAt: now,
      };
    case 'table':
      return {
        id,
        type: 'table',
        x,
        y,
        width: 460,
        height: 220,
        title:
          lang === 'en'
            ? 'Comparison Table'
            : lang === 'de'
              ? 'Vergleichstabelle'
              : 'Tabel Perbandingan',
        color: '#ffffff',
        language: lang,
        content: {
          headers: ['Indonesia', 'English', 'Deutsch'],
          rows: [
            ['Buku', 'Book', 'das Buch'],
            ['Sekolah', 'School', 'die Schule'],
          ],
        },
        createdAt: now,
        updatedAt: now,
      };
    case 'vocab_card': {
      const tpl = buildVocabCardTemplate(lang);
      return {
        id,
        type: 'vocab_card',
        x,
        y,
        width: 480,
        height: 260,
        title: tpl.title,
        color: '#fff7f0',
        language: lang,
        isDraft: true,
        content: tpl.content,
        createdAt: now,
        updatedAt: now,
      };
    }
    case 'sentence_analysis': {
      const tpl = buildSentenceAnalysisTemplate(lang);
      return {
        id,
        type: 'sentence_analysis',
        x,
        y,
        width: 500,
        height: 230,
        title: tpl.title,
        color: '#eff6ff',
        language: lang,
        isDraft: true,
        content: tpl.content,
        createdAt: now,
        updatedAt: now,
      };
    }
    case 'language_compare': {
      const tpl = buildLanguageCompareTemplate('id', lang === 'id' ? 'de' : lang);
      return {
        id,
        type: 'language_compare',
        x,
        y,
        width: 560,
        height: 280,
        title: tpl.title,
        color: '#fff5f5',
        language: lang === 'id' ? 'de' : lang,
        isDraft: true,
        content: tpl.content,
        createdAt: now,
        updatedAt: now,
      };
    }
  }
}

export default function TeacherClassStudioPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const classId = typeof params?.id === 'string' ? params.id : '';
  const { messages } = useI18n();

  const [loadingClass, setLoadingClass] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [demoLoading, setDemoLoading] = useState(false);

  const [classRoom, setClassRoom] = useState<ClassRoom | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionTitle, setSessionTitle] = useState<string>('');
  const [students, setStudents] = useState<Student[]>([]);
  const [qrDataUrl, setQrDataUrl] = useState<string | undefined>(undefined);

  const [boardLang, setBoardLang] = useState<LanguageCode>('id');
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [translatingId, setTranslatingId] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>('attendance');
  const [classChallenges, setClassChallenges] = useState<ClassChallengeSummary[]>([]);
  const [loadingChallenges, setLoadingChallenges] = useState(false);
  const [activeTool, setActiveTool] = useState<CanvasTool>('select');
  const [strokeColor, setStrokeColor] = useState<string>('#0B1A33');
  const [strokeWidth, setStrokeWidth] = useState<number>(4);
  const [leftPopover, setLeftPopover] = useState<'none' | 'pen' | 'shapes' | 'cards'>('none');
  const [agentCursor, setAgentCursor] = useState<AgentCursorState | null>(null);
  const [animatingElements, setAnimatingElements] = useState<BoardElement[] | null>(null);
  const [canvasFocusTrigger, setCanvasFocusTrigger] = useState<number>(0);
  const [aiBarOpen, setAiBarOpen] = useState<boolean>(false);
  const [deletingSession, setDeletingSession] = useState<boolean>(false);
  const [confirmDeleteSession, setConfirmDeleteSession] = useState<boolean>(false);
  const agentAnimTokenRef = useRef<number>(0);

  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [mobileMoreSheetOpen, setMobileMoreSheetOpen] = useState(false);
  const [mobileAddSheetOpen, setMobileAddSheetOpen] = useState(false);
  const mobileDrawerAsideRef = useRef<HTMLElement | null>(null);
  const [saveMaterialOpen, setSaveMaterialOpen] = useState(false);
  const [creatingSession, setCreatingSession] = useState(false);
  const [generatingVoiceQuiz, setGeneratingVoiceQuiz] = useState(false);
  const [quizReloadKey, setQuizReloadKey] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  // Undo / Redo history stacks
  const [undoStack, setUndoStack] = useState<BoardElement[][]>([]);
  const [redoStack, setRedoStack] = useState<BoardElement[][]>([]);

  const showToast = useCallback((kind: ToastMessage['kind'], text: string) => {
    setToast({ kind, text });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [exportMenuOpen]);

  const fetchClassDetails = useCallback(async () => {
    if (!classId) return;
    setLoadingClass(true);
    setLoadError(null);
    setAuthRequired(false);

    try {
      const res = await fetch(`/api/classes/${encodeURIComponent(classId)}`, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });

      if (res.status === 401 || res.status === 403) {
        setAuthRequired(true);
        setLoadingClass(false);
        return;
      }

      const data = (await res.json().catch(() => ({}))) as ClassDetailResponse;
      if (!res.ok || !data.classRoom) {
        throw new Error(data.error || 'Kelas tidak ditemukan.');
      }

      setClassRoom(data.classRoom);
      setBoardLang(data.classRoom.language);
      setStudents(Array.isArray(data.students) ? data.students : []);
      setQrDataUrl(data.qrDataUrl);

      if (data.activeSession) {
        setActiveSessionId(data.activeSession.id);
        setSessionTitle(data.activeSession.title);
      } else {
        setActiveSessionId(null);
        setSessionTitle(data.classRoom.name);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Gagal memuat data kelas.'
      );
    } finally {
      setLoadingClass(false);
    }
  }, [classId]);

  useEffect(() => {
    void fetchClassDetails();
  }, [fetchClassDetails]);

  const fetchClassChallenges = useCallback(async () => {
    if (!classId) return;
    setLoadingChallenges(true);
    try {
      const res = await fetch(
        `/api/challenges?role=teacher&classId=${encodeURIComponent(classId)}`,
        { credentials: 'same-origin', cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = (await res.json().catch(() => ({}))) as {
        challenges?: ClassChallengeSummary[];
      };
      setClassChallenges(Array.isArray(data.challenges) ? data.challenges : []);
    } catch {
      // Ignore offline error
    } finally {
      setLoadingChallenges(false);
    }
  }, [classId]);

  useEffect(() => {
    if (drawerOpen && drawerTab === 'challenges') {
      void fetchClassChallenges();
    }
  }, [drawerOpen, drawerTab, fetchClassChallenges]);

  const {
    connectionStatus,
    error: socketError,
    elements,
    attendance,
    activeQuiz,
    editLockStudentId,
    editRequests,
    syncBoard,
    toggleAttendance,
    grantEditAccess,
    revokeEditAccess,
    reconnectNow,
    refreshSession,
  } = useLiveSession({
    sessionId: activeSessionId,
    classCode: classRoom?.classCode,
    role: 'teacher',
    actorId: classRoom?.teacherId,
    enabled: Boolean(classRoom && activeSessionId),
  });

  const elementsRef = useRef<BoardElement[]>(elements);

  useEffect(() => {
    elementsRef.current = elements;
  }, [elements]);

  useEffect(() => {
    if (socketError) {
      showToast('error', socketError);
    }
  }, [socketError, showToast]);

  // Commit board changes with Undo/Redo tracking and <1s live broadcast
  const commitElements = useCallback(
    (nextElements: BoardElement[]) => {
      const prevElements = elementsRef.current;
      elementsRef.current = nextElements;
      setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), prevElements]);
      setRedoStack([]);
      syncBoard(nextElements);
    },
    [syncBoard]
  );

  const appendElements = useCallback(
    (added: BoardElement[]) => {
      if (added.length === 0) return;
      const prevElements = elementsRef.current;
      const nextElements = [...prevElements, ...added];
      elementsRef.current = nextElements;
      setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), prevElements]);
      setRedoStack([]);
      syncBoard(nextElements);
    },
    [syncBoard]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), elements]);
    syncBoard(previous);
  }, [undoStack, elements, syncBoard]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), elements]);
    syncBoard(next);
  }, [redoStack, elements, syncBoard]);

  // Keyboard shortcuts Ctrl+Z / Ctrl+Y / Cmd+Shift+Z
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isTyping) return;

      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        e.key.toLowerCase() === 'y' ||
        (e.key.toLowerCase() === 'z' && e.shiftKey)
      ) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleDemoLogin = async () => {
    setDemoLoading(true);
    try {
      const res = await fetch('/api/auth/teacher/demo', {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Gagal masuk akun Demo Guru.');
      await fetchClassDetails();
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal masuk Demo Guru.');
    } finally {
      setDemoLoading(false);
    }
  };

  const handleCopyCode = async () => {
    if (!classRoom) return;
    try {
      await navigator.clipboard?.writeText(classRoom.classCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      showToast('info', `Kode kelas: ${classRoom.classCode}`);
    }
  };

  const handleDeleteCurrentSession = async () => {
    if (!activeSessionId || deletingSession) return;
    setDeletingSession(true);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(activeSessionId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        nextActiveSessionId?: string | null;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menghapus sesi papan tulis.');
      }
      setConfirmDeleteSession(false);
      setExportMenuOpen(false);
      setMobileMoreSheetOpen(false);
      setUndoStack([]);
      setRedoStack([]);
      setSelectedElementId(null);
      if (data.nextActiveSessionId) {
        showToast('success', 'Sesi papan tulis dihapus. Beralih ke sesi sebelumnya.');
        await fetchClassDetails();
      } else {
        setActiveSessionId(null);
        setSessionTitle('');
        showToast('success', 'Sesi papan tulis berhasil dihapus.');
        router.push('/app/teacher');
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal menghapus sesi papan tulis.');
    } finally {
      setDeletingSession(false);
    }
  };

  const handleStartNewSession = async () => {
    if (!classRoom || creatingSession) return;
    setCreatingSession(true);
    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          classId: classRoom.id,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        session?: ClassSession;
        error?: string;
      };
      if (!res.ok || !data.session) {
        throw new Error(data.error || 'Gagal memulai sesi baru.');
      }
      setUndoStack([]);
      setRedoStack([]);
      setSelectedElementId(null);
      setActiveSessionId(data.session.id);
      setSessionTitle(data.session.title);
      showToast('success', `Sesi baru dimulai: ${data.session.title}`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gagal membuat sesi baru.');
    } finally {
      setCreatingSession(false);
    }
  };

  const handleManualAdd = (type: Exclude<BoardElementType, 'translation' | 'groups' | 'sketch'>) => {
    const newEl = buildManualElement(type, elementsRef.current, boardLang);
    appendElements([newEl]);
    setSelectedElementId(newEl.id);
    showToast('success', 'Elemen baru ditambahkan ke papan tulis.');
  };

  const handleAgentBusyChange = useCallback((busy: boolean, promptText?: string) => {
    if (busy) {
      agentAnimTokenRef.current += 1;
      const base = elementsRef.current;
      const targetX = base.length > 0 ? Math.min(680, base[base.length - 1].x + 180) : 260;
      const targetY = base.length > 0 ? Math.min(340, base[base.length - 1].y + 80) : 180;
      setAgentCursor({
        active: true,
        x: targetX,
        y: targetY,
        label: promptText ? `Merancang: "${promptText.slice(0, 26)}..."` : 'Merancang materi...',
        phase: 'thinking',
      });
    } else {
      setAgentCursor((prev) => (prev?.phase === 'thinking' ? null : prev));
    }
  }, []);

  const handleVoiceElementsCreated = useCallback(
    (created: BoardElement[]) => {
      if (created.length === 0) return;

      const token = ++agentAnimTokenRef.current;
      const baseElements = [...elementsRef.current];

      void (async () => {
        const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
        const working = [...baseElements];
        let clickSeq = 1;

        for (const el of created) {
          if (agentAnimTokenRef.current !== token) return;

          const isAdkSvg =
            el.type === 'sketch' &&
            el.content?.kind === 'adk_svg' &&
            Array.isArray(el.content.shapes) &&
            el.content.shapes.length > 0;

          if (isAdkSvg) {
            // Computer-Use step 1: glide to left dock tool area and click Pen/Sketch tool
            setAgentCursor({
              active: true,
              x: 42,
              y: 260,
              label: 'Memilih alat sketsa vektor...',
              phase: 'clicking',
              clickSeq: ++clickSeq,
            });
            await sleep(550);
            if (agentAnimTokenRef.current !== token) return;

            const allShapes = el.content.shapes as Array<{
              kind?: string;
              points?: number[];
              label?: string;
            }>;
            const progressiveEl: BoardElement = {
              ...el,
              content: { ...el.content, shapes: [] },
            };
            working.push(progressiveEl);
            const idxInWorking = working.length - 1;
            setAnimatingElements([...working]);

            setAgentCursor({
              active: true,
              x: el.x + 48,
              y: el.y + 44,
              label: `Membuka kanvas: ${el.title || 'Ilustrasi'}`,
              phase: 'clicking',
              clickSeq: ++clickSeq,
            });
            await sleep(480);

            const stepDelay = Math.max(220, Math.min(380, Math.round(4200 / Math.max(1, allShapes.length))));
            const drawnShapes: unknown[] = [];

            for (const shape of allShapes) {
              if (agentAnimTokenRef.current !== token) return;
              const pts = Array.isArray(shape.points) ? shape.points : [];
              const sx = typeof pts[0] === 'number' ? pts[0] : 320;
              const sy = typeof pts[1] === 'number' ? pts[1] : 180;
              const cursorX = Math.round(el.x + (sx / 640) * Math.max(240, el.width));
              const cursorY = Math.round(el.y + 52 + (sy / 360) * Math.max(160, el.height - 52));

              setAgentCursor({
                active: true,
                x: cursorX,
                y: cursorY,
                label: shape.label
                  ? `Mengetik label: ${shape.label}`
                  : `Menggambar ${shape.kind || 'bentuk'}...`,
                phase: 'drawing',
                clickSeq: ++clickSeq,
              });

              drawnShapes.push(shape);
              working[idxInWorking] = {
                ...el,
                content: { ...el.content, shapes: [...drawnShapes] },
              };
              setAnimatingElements([...working]);
              await sleep(stepDelay);
            }
          } else {
            setAgentCursor({
              active: true,
              x: Math.round(el.x + Math.min(180, el.width / 2)),
              y: Math.round(el.y + 36),
              label: `Menempatkan: ${el.title || el.type}`,
              phase: 'placing',
              clickSeq: ++clickSeq,
            });
            await sleep(520);
            if (agentAnimTokenRef.current !== token) return;
            working.push(el);
            setAnimatingElements([...working]);
            await sleep(360);
          }
        }

        if (agentAnimTokenRef.current !== token) return;
        setAnimatingElements(null);
        appendElements(created);
        setSelectedElementId(created[created.length - 1].id);
        setCanvasFocusTrigger((n) => n + 1);
        const lastEl = created[created.length - 1];
        setAgentCursor({
          active: true,
          x: Math.round(lastEl.x + Math.min(200, lastEl.width / 2)),
          y: Math.round(lastEl.y + 24),
          label: 'Selesai ✓',
          phase: 'done',
        });
        showToast('success', `${created.length} elemen berhasil dibuat oleh NoLa AI.`);
        await sleep(1400);
        if (agentAnimTokenRef.current === token) {
          setAgentCursor(null);
        }
      })();
    },
    [appendElements, showToast]
  );

  // Voice command "buat kuis 5 soal" opens Quiz drawer and prepares an editable draft quiz
  const handleVoiceQuizRequested = useCallback(
    async (count: number) => {
      setDrawerOpen(true);
      setDrawerTab('quiz');

      if (!classRoom || generatingVoiceQuiz) return;
      setGeneratingVoiceQuiz(true);

      try {
        const genRes = await fetch('/api/ai/generate-quiz', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            elements,
            count: Math.max(1, Math.min(15, count || 5)),
            language: boardLang,
          }),
        });
        const genData = (await genRes.json().catch(() => ({}))) as {
          ok?: boolean;
          questions?: QuizQuestion[];
          error?: string;
        };

        if (!genRes.ok || !genData.questions || genData.questions.length === 0) {
          throw new Error(genData.error || 'Gagal menyusun draft kuis dari papan.');
        }

        const createRes = await fetch('/api/quizzes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            classId: classRoom.id,
            sessionId: activeSessionId,
            title: `Kuis Papan (${genData.questions.length} Soal)`,
            language: boardLang,
            questions: genData.questions,
          }),
        });

        if (!createRes.ok) {
          const errData = (await createRes.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || 'Gagal menyimpan draft kuis.');
        }

        setQuizReloadKey((k) => k + 1);
        showToast(
          'success',
          `Draft kuis (${genData.questions.length} soal) siap ditinjau di panel Kuis Papan.`
        );
      } catch (err) {
        showToast(
          'error',
          err instanceof Error
            ? err.message
            : 'Gagal membuat kuis otomatis. Anda tetap bisa membuatnya manual di panel Kuis.'
        );
      } finally {
        setGeneratingVoiceQuiz(false);
      }
    },
    [classRoom, activeSessionId, elements, boardLang, generatingVoiceQuiz, showToast]
  );

  // PRD 5.5 In-Board Translate: places a NEW paired translation card beside original; never mutates original on error!
  const handleTranslateElement = useCallback(
    async (element: BoardElement, targetLang: LanguageCode) => {
      const sourceText = extractReadableTextFromElement(element);
      if (!sourceText) {
        showToast('error', 'Elemen ini tidak memiliki teks untuk diterjemahkan.');
        return;
      }

      setTranslatingId(element.id);
      try {
        const res = await fetch('/api/ai/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            text: sourceText,
            targetLang,
            sourceLang: element.language || 'auto',
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          translatedText?: string;
          detectedSourceLang?: LanguageCode;
          error?: string;
        };

        if (!res.ok || !data.ok || !data.translatedText) {
          throw new Error(
            data.error || 'Terjemahan gagal. Teks asli di papan tetap aman dan tidak berubah.'
          );
        }

        const now = new Date().toISOString();
        const langLabel: Record<LanguageCode, string> = {
          id: 'Indonesia',
          en: 'English',
          de: 'Deutsch',
        };

        const trWidth = Math.min(440, Math.max(320, element.width));
        const trHeight = Math.max(150, Math.min(280, element.height));
        const pos = findFreeBoardPosition(trWidth, trHeight, elementsRef.current, [
          { x: element.x + element.width + 24, y: element.y },
          { x: element.x, y: element.y + element.height + 24 },
        ]);

        const translationCard: BoardElement = {
          id: `el-tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: 'translation',
          x: pos.x,
          y: pos.y,
          width: trWidth,
          height: trHeight,
          title: `Terjemahan (${langLabel[targetLang]})`,
          color: '#fef2f2',
          language: targetLang,
          sourceElementId: element.id,
          content: {
            sourceLanguage: data.detectedSourceLang || element.language || 'auto',
            targetLanguage: targetLang,
            sourceText,
            translatedText: data.translatedText,
          },
          createdAt: now,
          updatedAt: now,
        };

        appendElements([translationCard]);
        setSelectedElementId(translationCard.id);
        showToast('success', `Kartu terjemahan (${targetLang.toUpperCase()}) ditambahkan di samping elemen asli.`);
      } catch (err) {
        showToast(
          'error',
          err instanceof Error
            ? err.message
            : 'Terjemahan gagal. Elemen asli tidak berubah.'
        );
      } finally {
        setTranslatingId(null);
      }
    },
    [appendElements, showToast]
  );

  // PRD 5.1a Action Chains: Publish Draft, Speaking Practice, Quiz from Element, Save to Dictionary
  const handlePublishDraftElement = useCallback(
    (element: BoardElement) => {
      const now = new Date().toISOString();
      commitElements(
        elements.map((el) =>
          el.id === element.id ? { ...el, isDraft: false, updatedAt: now } : el
        )
      );
      showToast('success', 'Elemen dibagikan secara live ke layar siswa.');
    },
    [elements, commitElements, showToast]
  );

  const handleMakeSpeakingPractice = useCallback(
    (element: BoardElement) => {
      const candidates = extractSpeakingCandidatesFromElement(element, boardLang);
      if (candidates.length === 0) {
        showToast('error', 'Elemen ini belum memiliki kalimat untuk latihan berbicara.');
        return;
      }
      const first = candidates[0];
      const sp = new URLSearchParams({
        sentence: first.text,
        lang: first.language,
        title: element.title || 'Dari Papan Guru',
      });
      if (first.translationHint) {
        sp.set('hint', first.translationHint);
      }
      window.open(`/app/speaking?${sp.toString()}`, '_blank', 'noopener,noreferrer');
      showToast('success', `Membuka latihan bicara untuk: "${first.text}"`);
    },
    [boardLang, showToast]
  );

  const handleGenerateQuizFromElement = useCallback(
    async (element: BoardElement) => {
      setDrawerOpen(true);
      setDrawerTab('quiz');
      if (!classRoom || generatingVoiceQuiz) return;

      setGeneratingVoiceQuiz(true);
      try {
        const genRes = await fetch('/api/ai/generate-quiz', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            elements: [element],
            count: 4,
            language: element.language ?? boardLang,
          }),
        });
        const genData = (await genRes.json().catch(() => ({}))) as {
          ok?: boolean;
          questions?: QuizQuestion[];
          error?: string;
        };
        if (!genRes.ok || !genData.questions || genData.questions.length === 0) {
          throw new Error(genData.error || 'Gagal membuat soal dari elemen ini.');
        }

        const createRes = await fetch('/api/quizzes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            classId: classRoom.id,
            sessionId: activeSessionId,
            title: `Kuis: ${element.title || 'Elemen Bahasa'}`,
            language: element.language ?? boardLang,
            questions: genData.questions,
          }),
        });
        if (!createRes.ok) {
          const errData = (await createRes.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || 'Gagal menyimpan draf kuis.');
        }
        setQuizReloadKey((k) => k + 1);
        showToast(
          'success',
          `Draf kuis (${genData.questions.length} soal) dibuat dari elemen "${element.title || element.type}".`
        );
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : 'Gagal membuat kuis dari elemen.'
        );
      } finally {
        setGeneratingVoiceQuiz(false);
      }
    },
    [classRoom, activeSessionId, boardLang, generatingVoiceQuiz, showToast]
  );

  const handleAddWordToDictionary = useCallback(
    async (element: BoardElement) => {
      if (!classRoom) return;
      const c = element.content ?? {};
      const rawItems = Array.isArray(c.items) ? c.items : [];
      const first = rawItems.find((it) => it && typeof it === 'object') as
        | Record<string, unknown>
        | undefined;
      const word = String(first?.word ?? first?.text ?? '').trim();
      if (!word) {
        showToast('error', 'Tidak ada kata yang dapat disimpan ke kamus.');
        return;
      }
      const meaningId = String(first?.meaningId ?? first?.translation ?? word).trim();
      const meaningEn = String(first?.meaningEn ?? meaningId).trim();
      const example = String(first?.example ?? '').trim();
      const article =
        first?.article === 'der' || first?.article === 'die' || first?.article === 'das'
          ? first.article
          : undefined;

      try {
        const res = await fetch('/api/dictionary', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            classId: classRoom.id,
            word,
            language: element.language ?? boardLang,
            article,
            meaningId,
            meaningEn,
            meaningDe: element.language === 'de' ? `${article ? `${article} ` : ''}${word}` : meaningId,
            example,
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Gagal menyimpan ke kamus kelas.');
        }
        showToast('success', `Kata "${article ? `${article} ` : ''}${word}" ditambahkan ke Kamus Kelas.`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Gagal menyimpan ke kamus.');
      }
    },
    [classRoom, boardLang, showToast]
  );

  const handleVoiceFallbackTemplate = useCallback(
    (transcript: string) => {
      const lower = transcript.toLowerCase();
      const type: Exclude<BoardElementType, 'translation' | 'groups'> =
        /(bedah\s+kalimat|analisis\s+kalimat|sentence\s+analysis|satzanalyse)/i.test(lower)
          ? 'sentence_analysis'
          : /(bandingkan|perbandingan\s+bahasa|compare\s+sentence|vergleiche)/i.test(lower)
            ? 'language_compare'
            : 'vocab_card';
      const newEl = buildManualElement(type, elementsRef.current, boardLang);
      appendElements([newEl]);
      setSelectedElementId(newEl.id);
      showToast('info', 'Templat kosong ditambahkan ke papan — klik Edit untuk mengisi manual.');
    },
    [boardLang, appendElements, showToast]
  );

  // Spin Wheel & Group Split broadcast handler
  const handleWheelBroadcast = useCallback(
    async (input: WheelBroadcastInput) => {
      if (!activeSessionId) return;

      const wheelPayload: WheelResult = {
        type: input.mode === 'split_groups' ? 'groups' : 'winner',
        winner: input.winner,
        groups: input.groups,
        spunAt: new Date().toISOString(),
      };

      const prevElements = elements;
      try {
        const res = await fetch(
          `/api/sessions/${encodeURIComponent(activeSessionId)}/wheel`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              result: wheelPayload,
              postToBoard: Boolean(input.postToBoard),
            }),
          }
        );

        const data = (await res.json().catch(() => ({}))) as {
          boardElements?: BoardElement[];
          error?: string;
        };

        if (!res.ok) {
          throw new Error(data.error || 'Gagal menyiarkan hasil roda undian.');
        }

        if (input.postToBoard && Array.isArray(data.boardElements)) {
          setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY - 1)), prevElements]);
          setRedoStack([]);
          syncBoard(data.boardElements);
          showToast('success', 'Hasil undian/kelompok ditampilkan di papan tulis dan disiarkan ke siswa.');
        } else {
          showToast('success', 'Hasil roda undian disiarkan ke semua siswa.');
        }
      } catch (err) {
        showToast(
          'error',
          err instanceof Error ? err.message : 'Gagal menyiarkan hasil roda putar.'
        );
      }
    },
    [activeSessionId, elements, syncBoard, showToast]
  );

  const presentCount = useMemo(
    () => attendance.filter((a) => a.status === 'present').length,
    [attendance]
  );

  const activeEditorName = useMemo(() => {
    if (!editLockStudentId) return null;
    const fromAtt = attendance.find((a) => a.studentId === editLockStudentId);
    if (fromAtt) return fromAtt.nickname;
    const fromRoster = students.find((s) => s.id === editLockStudentId);
    return fromRoster?.nickname ?? editLockStudentId;
  }, [editLockStudentId, attendance, students]);

  // Loading state
  if (loadingClass) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12 text-center" role="status">
        <Loader2 className="mx-auto h-8 w-8 animate-spin text-[var(--nola-primary)]" />
        <p className="mt-3 text-sm font-semibold text-[var(--nola-ink-secondary)]">
          Memuat ruang papan tulis kelas...
        </p>
      </div>
    );
  }

  // Auth Gate for non-teacher / unauthenticated visitors
  if (authRequired) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12">
        <div className="nola-card p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--nola-primary-soft)] text-[var(--nola-primary-ink)]">
            <KeyRound className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold text-[var(--nola-ink)]">
            Akses Khusus Guru Kelas
          </h1>
          <p className="text-sm text-[var(--nola-ink-secondary)]">
            Silakan masuk sebagai guru pemilik kelas untuk membuka dan mengontrol papan tulis live.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => void handleDemoLogin()}
              disabled={demoLoading}
              className="nola-btn-primary"
            >
              {demoLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              <span>{messages.auth.demoLoginButton}</span>
            </button>
            <Link href="/app/login" className="nola-btn-secondary">
              {messages.nav.login}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Error fallback
  if (loadError || !classRoom) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12">
        <div className="nola-card p-6 text-center space-y-4" role="alert">
          <AlertCircle className="mx-auto h-10 w-10 text-[var(--nola-danger)]" />
          <h1 className="text-lg font-bold text-[var(--nola-ink)]">
            {loadError || 'Kelas tidak ditemukan.'}
          </h1>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={() => void fetchClassDetails()}
              className="nola-btn-primary"
            >
              <RefreshCw className="h-4 w-4" /> Coba Lagi
            </button>
            <Link href="/app/teacher" className="nola-btn-secondary">
              <ArrowLeft className="h-4 w-4" /> Kembali ke Hub Guru
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const cleanSessionTitle = (() => {
    const raw = (sessionTitle || 'Sesi Aktif').trim();
    const suffixes = [`— ${classRoom.name}`, `- ${classRoom.name}`];
    for (const suffix of suffixes) {
      if (raw.endsWith(suffix)) {
        const trimmed = raw.slice(0, -suffix.length).trim();
        if (trimmed) return trimmed;
      }
    }
    return raw;
  })();

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#FBF6EE]">
      {/* Floating Top-Left Mini Pill: Back + Class Name + Live Dot + Three-Dot (⋯) Menu */}
      <div className="no-print fixed left-3 top-3 z-40 flex items-center gap-1.5 rounded-full border border-[#EBE3D9] bg-white/95 px-2 py-1 shadow-[0_8px_24px_rgba(11,26,51,0.1)] backdrop-blur-md">
        <Link
          href="/app/teacher"
          aria-label="Kembali ke Hub Guru"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#0F172A] transition hover:bg-[#F7F1E6] hover:text-[#F25C05]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>

        <div className="min-w-0 max-w-[165px] pr-1 sm:max-w-[230px]">
          <p className="truncate text-xs font-extrabold leading-tight text-[#0F172A] sm:text-[13px]">
            {classRoom.name}
          </p>
          <div className="flex items-center gap-1.5 text-[10.5px] leading-snug">
            {connectionStatus === 'connected' ? (
              <span className="inline-flex items-center gap-1 font-semibold text-[#0F766E]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" aria-hidden="true" />
                <span>Live</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={reconnectNow}
                className="inline-flex items-center gap-1 font-semibold text-[#B45309]"
              >
                <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
                <span className="truncate">
                  {connectionStatus === 'offline' ? 'Offline' : 'Sync...'}
                </span>
              </button>
            )}
            <span className="hidden text-[#94A3B8] sm:inline">·</span>
            <span className="hidden truncate font-mono text-[10px] font-bold text-[#1D4ED8] sm:inline">
              {classRoom.classCode}
            </span>
          </div>
        </div>

        <Link
          href={`/app/offline/board?classId=${encodeURIComponent(classRoom.id)}&classCode=${encodeURIComponent(classRoom.classCode)}&back=${encodeURIComponent(`/app/teacher/class/${classRoom.id}`)}`}
          onClick={() => {
            void saveOfflineBoard({
              key: `class:${classRoom.id}`,
              classId: classRoom.id,
              classCode: classRoom.classCode,
              className: classRoom.name,
              sessionId: activeSessionId ?? null,
              title: sessionTitle || classRoom.name,
              language: boardLang,
              elements,
              components: [],
              attendance: [],
              quizzes: [],
              quizResponses: {},
              updatedAt: new Date().toISOString(),
            });
          }}
          title="Beralih ke Offline Mode (WebRTC Hotspot)"
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 text-[11px] font-extrabold text-amber-900 transition hover:bg-amber-100"
        >
          <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden md:inline">Offline</span>
        </Link>

        {/* Three-Dot (⋯) Menu: QR, Copy Code, Bahasa, Sesi Baru, Ekspor, Simpan */}
        <div ref={exportMenuRef} className="relative">
          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined' && window.innerWidth < 768) {
                setMobileMoreSheetOpen(true);
              } else {
                setExportMenuOpen((o) => !o);
              }
            }}
            aria-expanded={exportMenuOpen || mobileMoreSheetOpen}
            aria-label="Menu papan tulis lainnya"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition ${
              exportMenuOpen
                ? 'bg-[#0B1A33] text-white'
                : 'bg-[#F7F1E6] text-[#0F172A] hover:bg-[#EFE7DC]'
            }`}
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>

          {exportMenuOpen && (
            <div className="nola-dropdown-in absolute left-0 top-full z-50 mt-2 w-60 rounded-2xl border border-[#EBE3D9] bg-white p-2 shadow-2xl">
              <div className="mb-1.5 flex items-center justify-between gap-1.5 rounded-xl bg-[#EFF6FF] px-2.5 py-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                    Kode Kelas
                  </p>
                  <p className="font-mono text-sm font-extrabold text-[#1D4ED8]">
                    {classRoom.classCode}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleCopyCode()}
                    aria-label="Salin kode kelas"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white text-[#1D4ED8] shadow-2xs hover:bg-[#DBEAFE]"
                  >
                    {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      setQrModalOpen(true);
                    }}
                    aria-label="Tampilkan QR Kelas"
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-white px-2 text-xs font-bold text-[#F25C05] shadow-2xs hover:bg-[#FFF4EB]"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    <span>QR</span>
                  </button>
                </div>
              </div>

              <div className="mb-1.5 grid grid-cols-3 gap-1 rounded-xl bg-[#F7F2EB] p-1">
                {(['id', 'en', 'de'] as LanguageCode[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setBoardLang(code)}
                    className={`rounded-lg py-1 text-[11px] font-bold uppercase transition ${
                      boardLang === code
                        ? 'bg-[#0F172A] text-white shadow-xs'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen(false);
                  void handleStartNewSession();
                }}
                disabled={creatingSession}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#FAF5EE]"
              >
                <Plus className="h-3.5 w-3.5 text-[#F25C05]" />
                <span>Mulai Sesi Baru</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen(false);
                  try {
                    exportBoardToPng(elements, sessionTitle || classRoom.name);
                    showToast('success', 'Papan tulis berhasil diekspor sebagai PNG.');
                  } catch (err) {
                    showToast('error', err instanceof Error ? err.message : 'Gagal ekspor PNG.');
                  }
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#FAF5EE]"
              >
                <Download className="h-3.5 w-3.5 text-[#2563EB]" />
                <span>Ekspor PNG</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen(false);
                  try {
                    exportBoardToPdf(elements, sessionTitle || classRoom.name);
                  } catch (err) {
                    showToast('error', err instanceof Error ? err.message : 'Gagal ekspor PDF.');
                  }
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#FAF5EE]"
              >
                <FileDown className="h-3.5 w-3.5 text-[#F25C05]" />
                <span>Ekspor PDF</span>
              </button>

              <div className="my-1 border-t border-[#EBE3D9]" />

              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen(false);
                  setSaveMaterialOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-xl bg-[#FFF3EB] px-2.5 py-2 text-xs font-bold text-[#B94100] hover:bg-[#FFE6D5]"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                <span>Simpan Materi</span>
              </button>

              {activeSessionId && (
                <>
                  <div className="my-1 border-t border-[#EBE3D9]" />
                  {!confirmDeleteSession ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSession(true)}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-bold text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Hapus Papan / Sesi Ini</span>
                    </button>
                  ) : (
                    <div className="flex items-center justify-between gap-1 rounded-xl border border-red-200 bg-red-50 p-1.5">
                      <span className="pl-1 text-[10px] font-bold text-red-700">Yakin hapus?</span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSession(false)}
                          className="rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-[#475569]"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={deletingSession}
                          onClick={() => void handleDeleteCurrentSession()}
                          className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-bold text-white disabled:opacity-50"
                        >
                          {deletingSession ? '...' : 'Hapus'}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Floating Top-Right Mini Pill: Undo / Redo (desktop; mobile uses bottom bar) + Save */}
      <div className="no-print fixed right-3 top-3 z-40 flex items-center gap-1 rounded-full border border-[#EBE3D9] bg-white/95 p-1 shadow-[0_8px_24px_rgba(11,26,51,0.1)] backdrop-blur-md">
        <button
          type="button"
          onClick={handleUndo}
          disabled={undoStack.length === 0}
          aria-label="Undo perubahan papan"
          title="Undo"
          className="hidden h-8 w-8 items-center justify-center rounded-full text-[#475569] transition hover:bg-[#F3ECE2] hover:text-[#0F172A] disabled:opacity-30 md:inline-flex"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleRedo}
          disabled={redoStack.length === 0}
          aria-label="Redo perubahan papan"
          title="Redo"
          className="hidden h-8 w-8 items-center justify-center rounded-full text-[#475569] transition hover:bg-[#F3ECE2] hover:text-[#0F172A] disabled:opacity-30 md:inline-flex"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setSaveMaterialOpen(true)}
          className="inline-flex h-8 items-center gap-1 rounded-full bg-[#F25C05] px-3 text-xs font-bold text-white shadow-2xs transition hover:bg-[#E05200]"
        >
          <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Simpan</span>
        </button>
      </div>

      {/* Accessible Toast / Alert Bar (floating top-center over canvas) */}
      {toast && (
        <div
          role={toast.kind === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`no-print fixed left-1/2 top-[116px] z-50 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center justify-between gap-3 rounded-xl border px-4 py-2 text-xs font-semibold shadow-lg backdrop-blur-md md:top-3 sm:text-sm ${
            toast.kind === 'error'
              ? 'border-red-300 bg-[var(--nola-danger-soft)] text-[var(--nola-danger)]'
              : toast.kind === 'success'
                ? 'border-emerald-300 bg-[var(--nola-success-soft)] text-[var(--nola-success)]'
                : 'border-amber-300 bg-[var(--nola-accent-soft)] text-[var(--nola-accent)]'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.kind === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Tutup notifikasi"
            className="rounded p-1 hover:bg-black/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Full-Screen Whiteboard Workspace (100% viewport) */}
      <div className="relative h-full w-full overflow-hidden">
        {/* Edge-to-Edge Full-Screen Interactive Whiteboard */}
        <WhiteboardCanvas
          elements={animatingElements ?? elements}
          editable={true}
          selectedId={selectedElementId}
          onSelect={setSelectedElementId}
          onChangeElements={commitElements}
          onTranslateElement={(el, targetLang) => void handleTranslateElement(el, targetLang)}
          onAddWordToDictionary={(el) => void handleAddWordToDictionary(el)}
          onMakeSpeakingPractice={handleMakeSpeakingPractice}
          onGenerateQuizFromElement={(el) => void handleGenerateQuizFromElement(el)}
          onPublishDraftElement={handlePublishDraftElement}
          translatingId={translatingId}
          heightClass="h-full"
          activeTool={activeTool}
          onActiveToolChange={setActiveTool}
          strokeColor={strokeColor}
          strokeWidth={strokeWidth}
          agentCursor={agentCursor}
          focusTrigger={canvasFocusTrigger}
          zoomControlsPositionClass="top-[64px] right-3 md:top-auto md:bottom-3 md:right-3"
        />

        {/* LEFT VERTICAL RAIL: Presensi, Kuis, Akses Edit, Tantangan + Pen, Shape, Size, Kartu, Edit/Hapus */}
        <aside
          aria-label="Alat papan tulis dan kontrol kelas"
          className="no-print absolute left-3 top-16 z-30 hidden max-h-[calc(100%-5rem)] flex-col items-center gap-1 overflow-visible rounded-2xl border border-[#EBE3D9] bg-white/95 p-1 shadow-[0_10px_28px_rgba(11,26,51,0.1)] backdrop-blur-md md:flex"
        >
          {/* Classroom Controls (Presensi, Kuis, Akses Edit, Tantangan) */}
          <span className="nola-tip-wrap">
            <button
              type="button"
              onClick={() => {
                setLeftPopover('none');
                if (drawerOpen && drawerTab === 'attendance') {
                  setDrawerOpen(false);
                } else {
                  setDrawerTab('attendance');
                  setDrawerOpen(true);
                }
              }}
              aria-label="Presensi & Spin Wheel"
              className={`relative inline-flex h-10 w-10 items-center justify-center rounded-xl transition ${
                drawerOpen && drawerTab === 'attendance'
                  ? 'bg-[#0B1A33] text-white'
                  : 'text-[#475569] hover:bg-[#F7F1E6] hover:text-[#0B1A33]'
              }`}
            >
              <Users className="h-4 w-4" aria-hidden="true" />
              <span className="absolute -right-1 -top-1 rounded-full bg-[#FF6B1A] px-1.5 py-0.5 font-mono text-[9px] font-extrabold leading-none text-white">
                {presentCount}
              </span>
            </button>
            <span className="nola-tip nola-tip-right" role="tooltip">
              Presensi &amp; Spin Wheel
            </span>
          </span>

          <span className="nola-tip-wrap">
            <button
              type="button"
              onClick={() => {
                setLeftPopover('none');
                if (drawerOpen && drawerTab === 'quiz') {
                  setDrawerOpen(false);
                } else {
                  setDrawerTab('quiz');
                  setDrawerOpen(true);
                }
              }}
              aria-label="Kuis Live"
              className={`relative inline-flex h-10 w-10 items-center justify-center rounded-xl transition ${
                drawerOpen && drawerTab === 'quiz'
                  ? 'bg-[#0B1A33] text-white'
                  : 'text-[#475569] hover:bg-[#F7F1E6] hover:text-[#0B1A33]'
              }`}
            >
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
              {activeQuiz?.quiz?.isOpen && (
                <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              )}
            </button>
            <span className="nola-tip nola-tip-right" role="tooltip">
              Kuis Live
            </span>
          </span>

          <span className="nola-tip-wrap">
            <button
              type="button"
              onClick={() => {
                setLeftPopover('none');
                if (drawerOpen && drawerTab === 'access') {
                  setDrawerOpen(false);
                } else {
                  setDrawerTab('access');
                  setDrawerOpen(true);
                }
              }}
              aria-label="Akses Edit Siswa"
              className={`relative inline-flex h-10 w-10 items-center justify-center rounded-xl transition ${
                drawerOpen && drawerTab === 'access'
                  ? 'bg-[#0B1A33] text-white'
                  : 'text-[#475569] hover:bg-[#F7F1E6] hover:text-[#0B1A33]'
              }`}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {editRequests.length > 0 && (
                <span className="absolute -right-1 -top-1 rounded-full bg-[#165DFC] px-1.5 py-0.5 font-mono text-[9px] font-extrabold leading-none text-white">
                  {editRequests.length}
                </span>
              )}
            </button>
            <span className="nola-tip nola-tip-right" role="tooltip">
              Akses Edit Siswa
            </span>
          </span>

          <span className="nola-tip-wrap">
            <button
              type="button"
              onClick={() => {
                setLeftPopover('none');
                if (drawerOpen && drawerTab === 'challenges') {
                  setDrawerOpen(false);
                } else {
                  setDrawerTab('challenges');
                  setDrawerOpen(true);
                }
              }}
              aria-label="Tantangan Kelas"
              className={`inline-flex h-10 w-10 items-center justify-center rounded-xl transition ${
                drawerOpen && drawerTab === 'challenges'
                  ? 'bg-[#0B1A33] text-white'
                  : 'text-[#475569] hover:bg-[#FFF3EB] hover:text-[#FF6B1A]'
              }`}
            >
              <Trophy className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="nola-tip nola-tip-right" role="tooltip">
              Tantangan Kelas
            </span>
          </span>

          <div className="my-1 h-px w-7 bg-[#E7DFD3]" aria-hidden="true" />

          {/* Canvas & Drawing Tools (Select, Pan, Pen, Shapes, Size, Cards, Delete) */}
          <span className="nola-tip-wrap">
            <button
              type="button"
              onClick={() => {
                setActiveTool('select');
                setLeftPopover('none');
              }}
              aria-label="Alat Pilih & Geser Kartu"
              className={`inline-flex h-10 w-10 items-center justify-center rounded-xl transition ${
                activeTool === 'select'
                  ? 'bg-[#165DFC] text-white'
                  : 'text-[#475569] hover:bg-[#F7F1E6] hover:text-[#0B1A33]'
              }`}
            >
              <MousePointer2 className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="nola-tip nola-tip-right" role="tooltip">
              Pilih / Pindah
            </span>
          </span>

          <span className="nola-tip-wrap">
            <button
              type="button"
              onClick={() => {
                setActiveTool('pan');
                setLeftPopover('none');
              }}
              aria-label="Geser Kanvas"
              className={`inline-flex h-10 w-10 items-center justify-center rounded-xl transition ${
                activeTool === 'pan'
                  ? 'bg-[#165DFC] text-white'
                  : 'text-[#475569] hover:bg-[#F7F1E6] hover:text-[#0B1A33]'
              }`}
            >
              <Hand className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="nola-tip nola-tip-right" role="tooltip">
              Geser Kanvas
            </span>
          </span>

          {/* Pen Tool + Size & Color Flyout */}
          <div className="relative">
            <span className="nola-tip-wrap">
              <button
                type="button"
                onClick={() => {
                  setActiveTool('pen');
                  setLeftPopover((p) => (p === 'pen' ? 'none' : 'pen'));
                }}
                aria-label="Pena & Ukuran"
                className={`inline-flex h-10 w-10 items-center justify-center rounded-xl transition ${
                  activeTool === 'pen'
                    ? 'bg-[#FF6B1A] text-white'
                    : 'text-[#475569] hover:bg-[#F7F1E6] hover:text-[#0B1A33]'
                }`}
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="nola-tip nola-tip-right" role="tooltip">
                Pena (Warna &amp; Ukuran)
              </span>
            </span>

            {leftPopover === 'pen' && (
              <div className="nola-dropdown-in absolute left-full top-0 z-40 ml-2.5 w-52 rounded-2xl border border-[#EBE3D9] bg-white p-3 shadow-xl">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#64748B]">
                  Warna Pena
                </p>
                <div className="mt-2 flex items-center gap-2">
                  {['#0B1A33', '#165DFC', '#FF6B1A', '#166534', '#B91C1C'].map((clr) => (
                    <button
                      key={clr}
                      type="button"
                      onClick={() => {
                        setStrokeColor(clr);
                        setActiveTool('pen');
                      }}
                      aria-label={`Warna ${clr}`}
                      className={`h-6 w-6 rounded-full border-2 transition ${
                        strokeColor === clr ? 'scale-110 border-[#0B1A33] ring-2 ring-[#165DFC]/30' : 'border-white shadow-xs'
                      }`}
                      style={{ backgroundColor: clr }}
                    />
                  ))}
                </div>
                <p className="mt-3 text-[11px] font-extrabold uppercase tracking-wider text-[#64748B]">
                  Ukuran / Ketebalan
                </p>
                <div className="mt-1.5 grid grid-cols-3 gap-1">
                  {[
                    { label: 'S', size: 2 },
                    { label: 'M', size: 4 },
                    { label: 'L', size: 8 },
                  ].map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        setStrokeWidth(opt.size);
                        setActiveTool('pen');
                      }}
                      className={`rounded-lg border py-1 text-xs font-bold transition ${
                        strokeWidth === opt.size
                          ? 'border-[#0B1A33] bg-[#0B1A33] text-white'
                          : 'border-[#E7DFD3] bg-[#FBF6EE] text-[#0B1A33]'
                      }`}
                    >
                      {opt.label} ({opt.size}px)
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Shapes Flyout (Kotak, Lingkaran, Garis, Panah) */}
          <div className="relative">
            <span className="nola-tip-wrap">
              <button
                type="button"
                onClick={() =>
                  setLeftPopover((p) => (p === 'shapes' ? 'none' : 'shapes'))
                }
                aria-label="Bentuk & Garis"
                className={`inline-flex h-10 w-10 items-center justify-center rounded-xl transition ${
                  activeTool === 'rect' ||
                  activeTool === 'circle' ||
                  activeTool === 'line' ||
                  activeTool === 'arrow'
                    ? 'bg-[#165DFC] text-white'
                    : 'text-[#475569] hover:bg-[#F7F1E6] hover:text-[#0B1A33]'
                }`}
              >
                <Square className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="nola-tip nola-tip-right" role="tooltip">
                Bentuk (Kotak, Lingkaran, Panah)
              </span>
            </span>

            {leftPopover === 'shapes' && (
              <div className="nola-dropdown-in absolute left-full top-0 z-40 ml-2.5 w-48 rounded-2xl border border-[#EBE3D9] bg-white p-2 shadow-xl">
                <p className="px-2 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#64748B]">
                  Bentuk Vektor
                </p>
                {[
                  { tool: 'rect' as const, label: 'Kotak', icon: Square },
                  { tool: 'circle' as const, label: 'Lingkaran', icon: Circle },
                  { tool: 'line' as const, label: 'Garis Lurus', icon: Minus },
                  { tool: 'arrow' as const, label: 'Panah', icon: ArrowUpRight },
                ].map(({ tool, label, icon: Icon }) => (
                  <button
                    key={tool}
                    type="button"
                    onClick={() => {
                      setActiveTool(tool);
                      setLeftPopover('none');
                    }}
                    className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-bold transition ${
                      activeTool === tool
                        ? 'bg-[#EEF4FF] text-[#165DFC]'
                        : 'text-[#0B1A33] hover:bg-[#FBF6EE]'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Add Language Cards Flyout */}
          <div className="relative">
            <span className="nola-tip-wrap">
              <button
                type="button"
                onClick={() =>
                  setLeftPopover((p) => (p === 'cards' ? 'none' : 'cards'))
                }
                aria-label="Tambah Kartu Bahasa"
                className={`inline-flex h-10 w-10 items-center justify-center rounded-xl transition ${
                  leftPopover === 'cards'
                    ? 'bg-[#0B1A33] text-white'
                    : 'text-[#475569] hover:bg-[#FFF3EB] hover:text-[#FF6B1A]'
                }`}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="nola-tip nola-tip-right" role="tooltip">
                Tambah Kartu Bahasa
              </span>
            </span>

            {leftPopover === 'cards' && (
              <div className="nola-dropdown-in absolute left-full top-0 z-40 ml-2.5 w-52 rounded-2xl border border-[#EBE3D9] bg-white p-2 shadow-xl">
                <p className="px-2 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#64748B]">
                  Kartu Bahasa
                </p>
                {[
                  { type: 'vocab_card' as const, label: 'Kartu Kosakata', icon: BookOpen, color: 'text-[#FF6B1A]' },
                  { type: 'sentence_analysis' as const, label: 'Bedah Kalimat', icon: SplitSquareHorizontal, color: 'text-[#165DFC]' },
                  { type: 'language_compare' as const, label: 'Bandingkan Bahasa', icon: Columns2, color: 'text-[#FF6B1A]' },
                  { type: 'text' as const, label: 'Catatan Teks', icon: FileText, color: 'text-[#0B1A33]' },
                  { type: 'concept_map' as const, label: 'Peta Konsep', icon: Network, color: 'text-[#165DFC]' },
                  { type: 'list' as const, label: 'Daftar Poin', icon: List, color: 'text-[#0B1A33]' },
                  { type: 'table' as const, label: 'Tabel', icon: Table2, color: 'text-[#0B1A33]' },
                ].map(({ type, label, icon: Icon, color }) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      handleManualAdd(type);
                      setLeftPopover('none');
                      setActiveTool('select');
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-bold text-[#0B1A33] transition hover:bg-[#FBF6EE]"
                  >
                    <Icon className={`h-4 w-4 ${color}`} aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Delete Selected Element or Clear Board */}
          {selectedElementId ? (
            <span className="nola-tip-wrap">
              <button
                type="button"
                onClick={() => {
                  commitElements(elements.filter((el) => el.id !== selectedElementId));
                  setSelectedElementId(null);
                }}
                aria-label="Hapus elemen terpilih"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-red-50 text-red-600 transition hover:bg-red-100"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="nola-tip nola-tip-right" role="tooltip">
                Hapus Elemen Terpilih
              </span>
            </span>
          ) : elements.length > 0 ? (
            <span className="nola-tip-wrap">
              <button
                type="button"
                onClick={() => setConfirmClear((c) => !c)}
                aria-label="Bersihkan papan"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-red-600 transition hover:bg-red-50"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="nola-tip nola-tip-right" role="tooltip">
                Bersihkan Papan
              </span>
            </span>
          ) : null}
        </aside>

        {/* Confirm Clear Floating Pill */}
        {confirmClear && (
          <div className="nola-dropdown-in absolute left-16 bottom-24 z-40 flex items-center gap-2 rounded-full border border-red-300 bg-white px-3.5 py-1.5 text-xs shadow-lg md:bottom-auto md:top-3">
            <span className="font-bold text-red-700">Hapus semua elemen papan?</span>
            <button
              type="button"
              onClick={() => {
                commitElements([]);
                setSelectedElementId(null);
                setConfirmClear(false);
                showToast('info', 'Papan dibersihkan. Gunakan Undo untuk mengembalikan.');
              }}
              className="rounded-full bg-red-600 px-2.5 py-0.5 font-bold text-white"
            >
              Ya
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear(false)}
              className="rounded-full border border-[#E7DFD3] bg-[#FBF6EE] px-2.5 py-0.5 font-semibold text-[#0B1A33]"
            >
              Batal
            </button>
          </div>
        )}

        {/* Active Student Editor Pill (Top-Right on desktop, cleanly below zoom toolbar on mobile) */}
        {activeEditorName && (
          <div className="no-print absolute left-1/2 top-[7.5rem] z-30 inline-flex h-8 max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50/95 px-3 text-xs font-bold text-amber-950 shadow-sm backdrop-blur-xs md:left-auto md:right-3 md:top-3 md:h-9 md:translate-x-0">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Editor: {activeEditorName}</span>
            <button
              type="button"
              onClick={() => revokeEditAccess(editLockStudentId ?? undefined)}
              className="ml-1 shrink-0 underline hover:text-red-700"
            >
              Cabut
            </button>
          </div>
        )}

        {/* Bottom-Center Collapsible AI ADK Toggle Pill / Compact Floating Bar */}
        {!aiBarOpen ? (
          <button
            type="button"
            onClick={() => setAiBarOpen(true)}
            aria-label="Buka Asisten AI Papan Tulis"
            className={`no-print fixed bottom-20 left-1/2 z-30 inline-flex h-10 -translate-x-1/2 items-center gap-2 rounded-full border-2 border-[#0B1A33] bg-[#0B1A33] px-4 text-xs font-extrabold text-white shadow-[0_4px_0_#FF6B1A,0_10px_24px_rgba(11,26,51,0.22)] transition hover:-translate-y-0.5 hover:bg-[#162D54] active:translate-y-0 md:bottom-3.5 ${
              drawerOpen ? 'md:left-[calc(50%+60px)]' : ''
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-[#FF6B1A]" aria-hidden="true" />
            <span>AI Asisten</span>
          </button>
        ) : (
          <div
            className={`no-print absolute bottom-20 left-3 right-3 z-30 ${
              drawerOpen
                ? 'md:bottom-3 md:left-[28rem] md:right-[20.5rem] md:mx-auto md:max-w-[560px] xl:left-[28rem] xl:right-[20.5rem]'
                : 'md:bottom-3 md:left-1/2 md:right-auto md:w-[min(520px,calc(100vw-20rem))] md:-translate-x-1/2'
            }`}
          >
            <VoiceCommandBar
              language={boardLang}
              existingElements={elements}
              disabled={generatingVoiceQuiz}
              floating={true}
              onClose={() => setAiBarOpen(false)}
              onElementsCreated={handleVoiceElementsCreated}
              onQuizRequested={(count) => void handleVoiceQuizRequested(count)}
              onFallbackTemplate={handleVoiceFallbackTemplate}
              onAgentBusyChange={handleAgentBusyChange}
            />
          </div>
        )}

        {/* Collapsible Left Slide-Over Panel (Presensi / Kuis / Akses Edit) */}
        {drawerOpen && (
          <aside
            ref={mobileDrawerAsideRef}
            aria-label="Panel Kontrol Kelas"
            className="no-print nola-card fixed inset-x-3 top-16 bottom-[4.5rem] z-50 flex flex-col overflow-hidden shadow-2xl md:inset-x-auto md:left-[4.5rem] md:top-16 md:bottom-3 md:z-40 md:w-[392px]"
          >
            {/* Drawer Header with Close */}
            <div className="flex items-center justify-between border-b border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-2.5 py-2">
              <div
                role="tablist"
                aria-label="Menu panel kelas"
                className="grid flex-1 grid-cols-5 gap-1"
              >
              <button
                type="button"
                role="tab"
                id="drawer-tab-attendance"
                aria-selected={drawerTab === 'attendance'}
                aria-controls="drawer-panel-attendance"
                onClick={() => setDrawerTab('attendance')}
                className={`relative inline-flex min-h-10 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 py-1.5 text-[10px] font-bold leading-tight transition-colors ${
                  drawerTab === 'attendance'
                    ? 'bg-white text-[var(--nola-primary-ink)] shadow-xs'
                    : 'text-[var(--nola-ink-secondary)] hover:text-[var(--nola-ink)]'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Users className="h-3.5 w-3.5 shrink-0" />
                  {presentCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 rounded-full bg-[var(--nola-primary-soft)] px-1 text-[8px] leading-tight text-[var(--nola-primary-ink)]">
                      {presentCount}
                    </span>
                  )}
                </span>
                <span className="truncate">Presensi</span>
              </button>

              <button
                type="button"
                role="tab"
                id="drawer-tab-quiz"
                aria-selected={drawerTab === 'quiz'}
                aria-controls="drawer-panel-quiz"
                onClick={() => setDrawerTab('quiz')}
                className={`relative inline-flex min-h-10 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 py-1.5 text-[10px] font-bold leading-tight transition-colors ${
                  drawerTab === 'quiz'
                    ? 'bg-white text-[var(--nola-primary-ink)] shadow-xs'
                    : 'text-[var(--nola-ink-secondary)] hover:text-[var(--nola-ink)]'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <ClipboardList className="h-3.5 w-3.5 shrink-0" />
                  {activeQuiz?.quiz?.isOpen && (
                    <span className="absolute -top-1 -right-1.5 h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  )}
                </span>
                <span className="truncate">Kuis</span>
              </button>

              <button
                type="button"
                role="tab"
                id="drawer-tab-access"
                aria-selected={drawerTab === 'access'}
                aria-controls="drawer-panel-access"
                onClick={() => setDrawerTab('access')}
                className={`relative inline-flex min-h-10 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 py-1.5 text-[10px] font-bold leading-tight transition-colors ${
                  drawerTab === 'access'
                    ? 'bg-white text-[var(--nola-primary-ink)] shadow-xs'
                    : 'text-[var(--nola-ink-secondary)] hover:text-[var(--nola-ink)]'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  {editRequests.length > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 rounded-full bg-[var(--nola-accent)] px-1 text-[8px] text-white">
                      {editRequests.length}
                    </span>
                  )}
                </span>
                <span className="truncate">Akses</span>
              </button>

              <button
                type="button"
                role="tab"
                id="drawer-tab-challenges"
                aria-selected={drawerTab === 'challenges'}
                aria-controls="drawer-panel-challenges"
                onClick={() => setDrawerTab('challenges')}
                className={`inline-flex min-h-10 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[10px] font-bold transition-colors ${
                  drawerTab === 'challenges'
                    ? 'bg-white text-[var(--nola-primary-ink)] shadow-xs'
                    : 'text-[var(--nola-ink-secondary)] hover:text-[var(--nola-ink)]'
                }`}
              >
                <Trophy className="h-3.5 w-3.5 shrink-0 text-[#FF6B1A]" />
                <span>Tugas</span>
              </button>

              <button
                type="button"
                role="tab"
                id="drawer-tab-pronunciation"
                aria-selected={drawerTab === 'pronunciation'}
                aria-controls="drawer-panel-pronunciation"
                onClick={() => setDrawerTab('pronunciation')}
                className={`inline-flex min-h-10 flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-[10px] font-bold transition-colors ${
                  drawerTab === 'pronunciation'
                    ? 'bg-white text-[var(--nola-primary-ink)] shadow-xs'
                    : 'text-[var(--nola-ink-secondary)] hover:text-[var(--nola-ink)]'
                }`}
              >
                <Activity className="h-3.5 w-3.5 shrink-0 text-[#165DFC]" />
                <span>Lafal</span>
              </button>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Tutup panel kelas"
                className="ml-1.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#475569] hover:bg-black/5 hover:text-[#0F172A]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Tab Panels */}
            <div className="flex-1 overflow-y-auto p-3.5">
              {drawerTab === 'pronunciation' && activeSessionId && (
                <div
                  id="drawer-panel-pronunciation"
                  role="tabpanel"
                  aria-labelledby="drawer-tab-pronunciation"
                >
                  <ClassroomDiagnosticsPanel
                    sessionId={activeSessionId}
                    language={boardLang}
                    onApproveToWhiteboard={(proposal) => {
                      const now = new Date().toISOString();
                      const card: BoardElement = {
                        id: `rem-card-${Date.now()}`,
                        type: 'text',
                        language: proposal.language,
                        title: proposal.whiteboardTitle,
                        content: { text: proposal.whiteboardBody },
                        x: 120 + (elements.length % 4) * 32,
                        y: 120 + (elements.length % 4) * 28,
                        width: 440,
                        height: 240,
                        createdAt: now,
                        updatedAt: now,
                      };
                      appendElements([card]);
                      showToast('success', 'Kartu remediasi pelafalan ditempel ke papan tulis.');
                    }}
                  />
                </div>
              )}

              {drawerTab === 'attendance' && (
                <div
                  id="drawer-panel-attendance"
                  role="tabpanel"
                  aria-labelledby="drawer-tab-attendance"
                >
                  {activeSessionId && (
                    <AttendanceWheelPanel
                      sessionId={activeSessionId}
                      classId={classRoom.id}
                      attendance={attendance}
                      onToggleAttendance={toggleAttendance}
                      onWheelBroadcast={handleWheelBroadcast}
                    />
                  )}
                </div>
              )}

              {drawerTab === 'quiz' && (
                <div
                  id="drawer-panel-quiz"
                  role="tabpanel"
                  aria-labelledby="drawer-tab-quiz"
                  className="space-y-3"
                >
                  {generatingVoiceQuiz && (
                    <div className="flex items-center gap-2 rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-primary-soft)] p-3 text-xs font-semibold text-[var(--nola-primary-ink)]">
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                      <span>Menyusun draft kuis dari papan tulis...</span>
                    </div>
                  )}
                  {activeSessionId && (
                    <LiveQuizPanel
                      key={`${activeSessionId}-${quizReloadKey}`}
                      sessionId={activeSessionId}
                      classId={classRoom.id}
                      language={boardLang}
                      boardElements={elements}
                      activeQuiz={activeQuiz}
                      onQuizChanged={() => void refreshSession()}
                      onPostSummaryToBoard={(summaryEl) => {
                        appendElements([summaryEl]);
                        showToast('success', 'Ringkasan hasil kuis ditempel ke papan tulis.');
                      }}
                    />
                  )}
                </div>
              )}

              {drawerTab === 'access' && (
                <div
                  id="drawer-panel-access"
                  role="tabpanel"
                  aria-labelledby="drawer-tab-access"
                  className="space-y-4"
                >
                  <div className="rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-3">
                    <h2 className="text-sm font-bold text-[var(--nola-ink)]">
                      Kontrol Akses Edit Papan (Maks. 1 Siswa)
                    </h2>
                    <p className="mt-1 text-xs text-[var(--nola-ink-secondary)]">
                      Secara default semua siswa hanya dapat membaca papan. Anda dapat memberi izin edit sementara kepada 1 siswa secara bergantian.
                    </p>
                  </div>

                  {/* Active Lock Holder */}
                  <div className="rounded-xl border border-[var(--nola-border)] bg-white p-3.5 space-y-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-[var(--nola-ink-muted)]">
                      Status Izin Edit Saat Ini
                    </span>
                    {editLockStudentId ? (
                      <div className="flex flex-col gap-2.5 rounded-lg border border-emerald-300 bg-emerald-50 p-2.5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-emerald-950">
                            {activeEditorName}
                          </p>
                          <p className="text-xs text-emerald-800">
                            Sedang memegang izin edit papan
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            revokeEditAccess(editLockStudentId);
                            showToast('info', `Izin edit untuk ${activeEditorName} dicabut.`);
                          }}
                          className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-lg bg-[var(--nola-danger)] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-red-800"
                        >
                          <ShieldOff className="h-3.5 w-3.5 shrink-0" /> Cabut Akses
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs text-[var(--nola-ink-secondary)]">
                        Tidak ada siswa yang sedang memiliki izin edit. Hanya guru yang dapat mengedit papan.
                      </p>
                    )}
                  </div>

                  {/* Pending Edit Requests */}
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--nola-ink-muted)]">
                      Permintaan Masuk ({editRequests.length})
                    </h3>
                    {editRequests.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-[var(--nola-border)] p-3 text-xs text-[var(--nola-ink-muted)]">
                        Belum ada siswa yang meminta izin edit papan.
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {editRequests.map((req) => (
                          <li
                            key={req.studentId}
                            className="flex flex-col gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-2.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-[var(--nola-ink)]">
                                {req.nickname}
                              </p>
                              <p className="text-[11px] text-[var(--nola-ink-secondary)]">
                                Meminta izin edit papan
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  grantEditAccess(req.studentId);
                                  showToast(
                                    'success',
                                    `Izin edit papan diberikan kepada ${req.nickname}.`
                                  );
                                }}
                                className="inline-flex min-h-9 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-[var(--nola-primary)] px-3 py-1.5 text-xs font-bold text-white hover:bg-[var(--nola-primary-hover)] sm:flex-none sm:px-2.5"
                              >
                                <span className="sm:hidden">Izinkan</span>
                                <span className="hidden sm:inline">Izinkan (1 siswa)</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => revokeEditAccess(req.studentId)}
                                aria-label={`Tolak permintaan ${req.nickname}`}
                                className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-lg border border-[var(--nola-border-strong)] bg-white px-2.5 text-xs font-semibold text-[var(--nola-ink-secondary)] hover:bg-red-50 hover:text-[var(--nola-danger)]"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Direct Grant to Present Students */}
                  {attendance.filter((a) => a.status === 'present').length > 0 && (
                    <div className="space-y-2 border-t border-[var(--nola-border)] pt-3">
                      <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--nola-ink-muted)]">
                        Pilih Langsung Siswa Hadir
                      </h3>
                      <div className="space-y-1.5">
                        {attendance
                          .filter((a) => a.status === 'present')
                          .map((st) => {
                            const isHolder = editLockStudentId === st.studentId;
                            return (
                              <div
                                key={st.studentId}
                                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--nola-border)] bg-white px-3 py-2"
                              >
                                <span className="text-sm font-semibold text-[var(--nola-ink)] truncate">
                                  {st.nickname}
                                </span>
                                {isHolder ? (
                                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900">
                                    Aktif
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      grantEditAccess(st.studentId);
                                      showToast(
                                        'success',
                                        `Izin edit papan dialihkan ke ${st.nickname}.`
                                      );
                                    }}
                                    className="rounded-lg border border-[var(--nola-border-strong)] bg-[var(--nola-surface-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--nola-ink)] hover:border-[var(--nola-primary)] hover:bg-[var(--nola-primary-soft)]"
                                  >
                                    Izinkan
                                  </button>
                                )}
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {drawerTab === 'challenges' && (
                <div
                  id="drawer-panel-challenges"
                  role="tabpanel"
                  aria-labelledby="drawer-tab-challenges"
                  className="space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-extrabold text-[#0B1A33]">
                        Tantangan Kelas Ini
                      </h3>
                      <p className="text-[11px] text-[#64748B]">
                        Tetap di sesi papan tulis tanpa keluar ruangan.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void fetchClassChallenges()}
                      disabled={loadingChallenges}
                      aria-label="Muat ulang tantangan"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#E7DFD3] bg-white text-[#475569] hover:bg-[#FBF6EE]"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${loadingChallenges ? 'animate-spin' : ''}`}
                      />
                    </button>
                  </div>

                  {loadingChallenges ? (
                    <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#64748B]">
                      <Loader2 className="h-4 w-4 animate-spin text-[#FF6B1A]" />
                      <span>Memuat tantangan...</span>
                    </div>
                  ) : classChallenges.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#D5CBBF] bg-[#FBF6EE] p-4 text-center text-xs text-[#64748B]">
                      Belum ada tantangan di kelas ini.
                    </div>
                  ) : (
                    <ul className="space-y-2">
                      {classChallenges.map((ch) => (
                        <li
                          key={ch.id}
                          className="rounded-xl border border-[#E7DFD3] bg-white p-3 text-xs shadow-2xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-extrabold text-[#0B1A33] leading-snug">
                              {ch.title}
                            </p>
                            <span className="shrink-0 rounded-md bg-[#EEF4FF] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#165DFC]">
                              {ch.language}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#64748B]">
                            <span className="rounded bg-[#F7F1E6] px-1.5 py-0.5 font-semibold capitalize text-[#0B1A33]">
                              {ch.difficulty}
                            </span>
                            {typeof ch.questionCount === 'number' && (
                              <span>{ch.questionCount} soal</span>
                            )}
                            {ch.shareCode && (
                              <span className="rounded bg-[#FFF3EB] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#B94100]">
                                {ch.shareCode}
                              </span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  <a
                    href="/app/teacher/challenges"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="nola-btn-primary !min-h-10 w-full text-xs"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Kelola / Buat Tantangan (Tab Baru)</span>
                  </a>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Modals */}
      <ClassQrModal
        open={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        className={classRoom.name}
        classCode={classRoom.classCode}
        qrDataUrl={qrDataUrl}
        presentCount={presentCount}
      />

      <SaveMaterialModal
        open={saveMaterialOpen}
        onClose={() => setSaveMaterialOpen(false)}
        classId={classRoom.id}
        sessionId={activeSessionId}
        defaultLanguage={boardLang}
        boardElements={elements}
        onSaved={(saved) => {
          showToast('success', `Materi "${saved.title}" berhasil disimpan dengan tautan baca saja.`);
        }}
      />

      {/* Mobile-Only Sticky Thumb-Zone Bottom Utility Dock (< 768px) */}
      <div
        role="toolbar"
        aria-label="Alat cepat papan tulis mobile"
        className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-[#EBE3D9] bg-white/95 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur-md md:hidden"
      >
        <div className="mx-auto flex max-w-md items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            aria-label="Undo perubahan papan"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#EBE3D9] bg-[#FDF8F2] text-[#0F172A] transition-transform duration-150 active:scale-[0.97] disabled:opacity-35"
          >
            <Undo2 className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            aria-label="Redo perubahan papan"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#EBE3D9] bg-[#FDF8F2] text-[#0F172A] transition-transform duration-150 active:scale-[0.97] disabled:opacity-35"
          >
            <Redo2 className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setMobileAddSheetOpen(true)}
            className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#0F172A] px-3 text-xs font-bold text-white shadow-sm transition-transform duration-150 active:scale-[0.97]"
          >
            <Plus className="h-4 w-4 shrink-0 text-[#FF6B1A]" aria-hidden="true" />
            <span>Tambah</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDrawerOpen(true);
              setTimeout(() => {
                mobileDrawerAsideRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 80);
            }}
            aria-label="Buka Panel Kontrol Kelas"
            className="relative inline-flex h-11 items-center justify-center gap-1.5 rounded-full border border-[#EBE3D9] bg-[#FDF8F2] px-3.5 text-xs font-bold text-[#0F172A] transition-transform duration-150 active:scale-[0.97]"
          >
            <Users className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
            <span>Panel</span>
            {(editRequests.length > 0 || activeQuiz?.quiz?.isOpen) && (
              <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#F25C05] ring-2 ring-white" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile-Only Native Bottom Sheet: Add Board Element (< 768px) */}
      {mobileAddSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tambah Elemen ke Papan"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileAddSheetOpen(false);
          }}
          className="no-print fixed inset-0 z-50 flex items-end bg-[#0F172A]/45 backdrop-blur-xs md:hidden"
        >
          <div className="nola-sheet-up w-full rounded-t-3xl border-t border-[#EBE3D9] bg-white px-4 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#D5CBBF]" aria-hidden="true" />
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[#0F172A]">Tambah ke Papan</h2>
              <button
                type="button"
                onClick={() => setMobileAddSheetOpen(false)}
                aria-label="Tutup"
                className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#FDF8F2] text-[#475569] active:scale-[0.97]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="mb-3 space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                Alat Kanvas
              </p>
              <div className="grid grid-cols-4 gap-1.5 rounded-2xl border border-[#EBE3D9] bg-[#FDF8F2] p-1">
                {(
                  [
                    { tool: 'select', label: 'Pilih', icon: MousePointer2 },
                    { tool: 'pan', label: 'Geser', icon: Hand },
                    { tool: 'pen', label: 'Pena', icon: Pencil },
                    { tool: 'rect', label: 'Kotak', icon: Square },
                  ] as const
                ).map(({ tool, label, icon: ToolIcon }) => {
                  const active = activeTool === tool;
                  return (
                    <button
                      key={tool}
                      type="button"
                      onClick={() => {
                        setActiveTool(tool);
                        setMobileAddSheetOpen(false);
                      }}
                      className={`flex min-h-[42px] items-center justify-center gap-1 rounded-xl text-xs font-bold transition ${
                        active
                          ? 'bg-[#0F172A] text-white shadow-xs'
                          : 'text-[#475569] hover:text-[#0F172A]'
                      }`}
                    >
                      <ToolIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  { type: 'vocab_card', label: 'Kartu Kosakata', icon: BookOpen, color: 'text-[#F25C05] bg-[#FFF4EB]' },
                  { type: 'sentence_analysis', label: 'Bedah Kalimat', icon: SplitSquareHorizontal, color: 'text-[#2563EB] bg-[#EFF6FF]' },
                  { type: 'language_compare', label: 'Bandingkan Bahasa', icon: Columns2, color: 'text-[#F25C05] bg-[#FFF4EB]' },
                  { type: 'text', label: 'Catatan Teks', icon: FileText, color: 'text-[#0F172A] bg-[#F7F1E6]' },
                  { type: 'concept_map', label: 'Peta Konsep', icon: Network, color: 'text-[#2563EB] bg-[#EFF6FF]' },
                  { type: 'list', label: 'Daftar Poin', icon: List, color: 'text-[#0F172A] bg-[#F7F1E6]' },
                  { type: 'table', label: 'Tabel', icon: Table2, color: 'text-[#0F172A] bg-[#F7F1E6]' },
                ] as const
              ).map(({ type, label, icon: Icon, color }) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => {
                    handleManualAdd(type);
                    setMobileAddSheetOpen(false);
                  }}
                  className="flex min-h-[52px] items-center gap-2.5 rounded-2xl border border-[#EBE3D9] bg-[#FDF8F2]/80 px-3 py-2.5 text-left text-xs font-bold text-[#0F172A] transition-transform duration-150 active:scale-[0.97]"
                >
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${color}`}>
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="leading-tight">{label}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setMobileAddSheetOpen(false);
                  setDrawerTab('quiz');
                  setDrawerOpen(true);
                }}
                className="flex min-h-[52px] items-center gap-2.5 rounded-2xl border border-[#EBE3D9] bg-[#FDF8F2]/80 px-3 py-2.5 text-left text-xs font-bold text-[#0F172A] transition-transform duration-150 active:scale-[0.97]"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF4FF] text-[#165DFC]">
                  <ClipboardList className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="leading-tight">Buat Kuis Live</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile-Only Native Bottom Sheet: Session Utilities, Code, QR, Language, Export (< 768px) */}
      {mobileMoreSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Utilitas Kelas"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMoreSheetOpen(false);
          }}
          className="no-print fixed inset-0 z-50 flex items-end bg-[#0F172A]/45 backdrop-blur-xs md:hidden"
        >
          <div className="nola-sheet-up max-h-[85dvh] w-full overflow-y-auto rounded-t-3xl border-t border-[#EBE3D9] bg-white px-4 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[#D5CBBF]" aria-hidden="true" />
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-[#0F172A]">Kontrol &amp; Utilitas Kelas</h2>
                <p className="text-xs text-[#64748B]">{cleanSessionTitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMoreSheetOpen(false)}
                aria-label="Tutup"
                className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#FDF8F2] text-[#475569] active:scale-[0.97]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4">
              {/* Session Code & QR Row */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border border-[#BFDBFE] bg-[#EFF6FF] px-3 font-mono text-sm font-bold text-[#1D4ED8] transition-transform duration-150 active:scale-[0.97]"
                >
                  <span>{classRoom.classCode}</span>
                  {copiedCode ? (
                    <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMoreSheetOpen(false);
                    setQrModalOpen(true);
                  }}
                  className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border border-[#EBE3D9] bg-[#FDF8F2] px-3 text-sm font-bold text-[#0F172A] transition-transform duration-150 active:scale-[0.97]"
                >
                  <QrCode className="h-4 w-4 text-[#F25C05]" aria-hidden="true" />
                  <span>QR ({presentCount})</span>
                </button>
              </div>

              {/* Language Switcher */}
              <div>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                  Bahasa Papan &amp; Suara
                </p>
                <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#EBE3D9] bg-[#FDF8F2] p-1">
                  {(['id', 'en', 'de'] as LanguageCode[]).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setBoardLang(code)}
                      className={`min-h-[44px] rounded-xl text-xs font-extrabold uppercase transition-all ${
                        boardLang === code
                          ? 'bg-[#0F172A] text-white shadow-xs'
                          : 'text-[#64748B]'
                      }`}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              </div>

              {/* Session & Export Actions */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMoreSheetOpen(false);
                    void handleStartNewSession();
                  }}
                  disabled={creatingSession}
                  className="flex min-h-[48px] w-full items-center gap-3 rounded-2xl border border-[#EBE3D9] bg-white px-4 text-sm font-bold text-[#0F172A] transition-transform duration-150 active:scale-[0.98]"
                >
                  <Plus className="h-4 w-4 text-[#F25C05]" aria-hidden="true" />
                  <span>Mulai Sesi Baru</span>
                </button>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreSheetOpen(false);
                      try {
                        exportBoardToPng(elements, sessionTitle || classRoom.name);
                        showToast('success', 'Papan tulis berhasil diekspor sebagai PNG.');
                      } catch (err) {
                        showToast('error', err instanceof Error ? err.message : 'Gagal ekspor PNG.');
                      }
                    }}
                    className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border border-[#EBE3D9] bg-white px-3 text-sm font-bold text-[#0F172A] transition-transform duration-150 active:scale-[0.97]"
                  >
                    <Download className="h-4 w-4 text-[#2563EB]" aria-hidden="true" />
                    <span>Ekspor PNG</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreSheetOpen(false);
                      try {
                        exportBoardToPdf(elements, sessionTitle || classRoom.name);
                      } catch (err) {
                        showToast('error', err instanceof Error ? err.message : 'Gagal ekspor PDF.');
                      }
                    }}
                    className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border border-[#EBE3D9] bg-white px-3 text-sm font-bold text-[#0F172A] transition-transform duration-150 active:scale-[0.97]"
                  >
                    <FileDown className="h-4 w-4 text-[#F25C05]" aria-hidden="true" />
                    <span>Ekspor PDF</span>
                  </button>
                </div>

                {elements.length > 0 && !confirmClear && (
                  <button
                    type="button"
                    onClick={() => setConfirmClear(true)}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 text-sm font-bold text-red-700 transition-transform duration-150 active:scale-[0.98]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    <span>Bersihkan Semua Elemen Papan</span>
                  </button>
                )}

                {elements.length > 0 && confirmClear && (
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-red-300 bg-red-50 p-2.5">
                    <span className="pl-2 text-xs font-bold text-red-700">Hapus semua?</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmClear(false)}
                        className="min-h-[44px] rounded-xl border border-[#EBE3D9] bg-white px-3.5 text-xs font-bold text-[#475569] active:scale-[0.97]"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          commitElements([]);
                          setSelectedElementId(null);
                          setConfirmClear(false);
                          setMobileMoreSheetOpen(false);
                          showToast('info', 'Papan dibersihkan. Gunakan Undo untuk mengembalikan.');
                        }}
                        className="min-h-[44px] rounded-xl bg-red-600 px-3.5 text-xs font-bold text-white active:scale-[0.97]"
                      >
                        Ya, Hapus
                      </button>
                    </div>
                  </div>
                )}

                {activeSessionId && (
                  !confirmDeleteSession ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSession(true)}
                      className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl border border-red-300 bg-white px-4 text-sm font-bold text-red-700 transition-transform duration-150 active:scale-[0.98]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      <span>Hapus Papan / Sesi Ini</span>
                    </button>
                  ) : (
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-red-300 bg-red-50 p-2.5">
                      <span className="pl-2 text-xs font-bold text-red-700">Hapus sesi ini?</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSession(false)}
                          className="min-h-[44px] rounded-xl border border-[#EBE3D9] bg-white px-3.5 text-xs font-bold text-[#475569]"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={deletingSession}
                          onClick={() => void handleDeleteCurrentSession()}
                          className="min-h-[44px] rounded-xl bg-red-600 px-3.5 text-xs font-bold text-white disabled:opacity-50"
                        >
                          {deletingSession ? '...' : 'Ya, Hapus'}
                        </button>
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
