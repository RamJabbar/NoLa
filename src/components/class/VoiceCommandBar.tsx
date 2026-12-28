'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Loader2,
  Mic,
  MicOff,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { getSpeechLocale } from '@/lib/i18n';
import { useI18n } from '@/components/I18nProvider';
import { OnDeviceAiModal } from '@/components/offline/OnDeviceAiModal';
import {
  cancelOnDeviceAi,
  generateWithOnDeviceAi,
  getInstalledModels,
} from '@/lib/offline/on-device-ai';
import type { BoardElement, LanguageCode } from '@/types';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

interface VoiceCommandApiResponse {
  ok?: boolean;
  intent?: string;
  elements?: BoardElement[];
  fallbackTemplate?: BoardElement;
  quizCount?: number;
  source?: string;
  warning?: string;
  canUseManual?: boolean;
  error?: string;
}

interface BoardAgentComponent {
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  alt: string;
  svg: string;
  shapes?: Array<Record<string, unknown>>;
}

interface BoardAgentApiResponse {
  ok?: boolean;
  source?: 'adk' | 'local';
  reason?: string;
  model?: string;
  elements?: BoardElement[];
  components?: BoardAgentComponent[];
  error?: string;
}

export interface VoiceCommandBarProps {
  language: LanguageCode;
  existingElements: BoardElement[];
  disabled?: boolean;
  floating?: boolean;
  onClose?: () => void;
  onElementsCreated: (els: BoardElement[]) => void;
  onQuizRequested: (count: number) => void;
  onFallbackTemplate?: (transcript: string, fallbackEl?: BoardElement) => void;
  onAgentBusyChange?: (busy: boolean, promptText?: string) => void;
}

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function VoiceCommandBar({
  language,
  existingElements,
  disabled = false,
  floating = false,
  onClose,
  onElementsCreated,
  onQuizRequested,
  onFallbackTemplate,
  onAgentBusyChange,
}: VoiceCommandBarProps) {
  const { lang, messages, isOnline } = useI18n();

  const [mode, setMode] = useState<'fast' | 'adk' | 'local'>('adk');
  const [permissionMode, setPermissionMode] = useState<'auto' | 'confirm'>('auto');
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [activeLocalModelName, setActiveLocalModelName] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<string | null>(null);
  const [adkPreview, setAdkPreview] = useState<{
    source: 'adk' | 'local';
    reason?: string;
    model?: string;
    elements: BoardElement[];
    components: BoardAgentComponent[];
  } | null>(null);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [commandText, setCommandText] = useState('');
  const [processing, setProcessing] = useState(false);

  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [warningNotice, setWarningNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const latestFinalRef = useRef<string>('');
  const existingElementsRef = useRef<BoardElement[]>(existingElements);
  const processingRef = useRef(false);

  useEffect(() => {
    existingElementsRef.current = existingElements;
  }, [existingElements]);

  const refreshActiveLocalModel = useCallback(async () => {
    try {
      const models = await getInstalledModels();
      const active = models.find((m) => m.installed && m.active);
      setActiveLocalModelName(
        active ? (active.id === 'gemma-4-e2b' ? 'Gemma 4 E2B' : 'Qwen 3 0.6B') : null
      );
    } catch {
      setActiveLocalModelName(null);
    }
  }, []);

  useEffect(() => {
    void refreshActiveLocalModel();
  }, [refreshActiveLocalModel]);

  useEffect(() => {
    setSpeechSupported(Boolean(getSpeechRecognitionCtor()));
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore cleanup errors
      }
      recognitionRef.current = null;
    };
  }, []);

  const buildAdkElements = useCallback(
    (els: BoardElement[], comps: BoardAgentComponent[]): BoardElement[] => {
      const now = new Date().toISOString();
      const normalizedCards: BoardElement[] = els.map((el) => ({
        ...el,
        x: Math.max(96, el.x),
        y: Math.max(84, el.y),
        isDraft: false,
      }));
      const svgElements: BoardElement[] = comps
        .filter((comp) => Array.isArray(comp.shapes) && comp.shapes.length > 0)
        .map((comp, idx) => ({
          id: `adk-svg-${Date.now()}-${idx}`,
          type: 'sketch',
          x: Math.max(96, comp.x),
          y: Math.max(84, comp.y),
          width: comp.width || 640,
          height: comp.height || 360,
          title: comp.title,
          language,
          isDraft: false,
          content: {
            kind: 'adk_svg',
            alt: comp.alt,
            shapes: comp.shapes,
          },
          createdAt: now,
          updatedAt: now,
        }));
      return [...svgElements, ...normalizedCards];
    },
    [language]
  );

  const executeCommand = useCallback(
    async (rawTranscript: string) => {
      const cleaned = rawTranscript.trim();
      if (!cleaned || disabled || processingRef.current) return;

      processingRef.current = true;
      setProcessing(true);
      setErrorMsg(null);
      setStatusNotice(null);
      setWarningNotice(null);
      setAdkPreview(null);
      onAgentBusyChange?.(true, cleaned);

      try {
        if (mode === 'local') {
          const installed = await getInstalledModels();
          const activeModel = installed.find((m) => m.installed && m.active);
          if (!activeModel) {
            setWarningNotice(
              lang === 'de'
                ? 'Kein lokales Modell aktiv — Modell verwalten oder ADK-Agent nutzen.'
                : lang === 'en'
                  ? 'No local model active — install one or switch to ADK Agent.'
                  : 'Belum ada model AI lokal aktif — atur/unduh model atau gunakan AI ADK.'
            );
            setAiModalOpen(true);
            return;
          }

          setLocalStatus('Menjalankan model lokal di Web Worker...');
          const localRes = await generateWithOnDeviceAi(
            cleaned,
            language,
            undefined,
            (msg) => setLocalStatus(msg)
          );
          if (!localRes || !localRes.text) {
            setErrorMsg('Model lokal tidak mengembalikan teks. Coba perjelas perintah atau gunakan AI ADK.');
            return;
          }

          const now = new Date().toISOString();
          const idx = existingElementsRef.current.length;
          const modelLabel = localRes.modelId === 'gemma-4-e2b' ? 'Gemma 4 E2B' : 'Qwen 3 0.6B';
          const textCard: BoardElement = {
            id: `local-ai-${Date.now()}`,
            type: 'text',
            language,
            x: 120 + (idx % 3) * 80,
            y: 120 + (idx % 4) * 70,
            width: 380,
            height: 220,
            title: cleaned.slice(0, 60),
            isDraft: false,
            content: {
              title: cleaned.slice(0, 60),
              text: localRes.text,
              body: localRes.text,
              source: `local:${localRes.modelId}`,
            },
            createdAt: now,
            updatedAt: now,
          };

          if (permissionMode === 'auto') {
            onElementsCreated([textCard]);
            setStatusNotice(
              `Dijawab lokal oleh ${modelLabel}${localRes.backend ? ` (${localRes.backend})` : ''}.`
            );
          } else {
            setAdkPreview({
              source: 'local',
              model: `${modelLabel}${localRes.backend ? ` · ${localRes.backend}` : ''}`,
              elements: [textCard],
              components: [],
            });
          }
          setCommandText('');
          return;
        }

        if (mode === 'adk') {
          const res = await fetch('/api/ai/board-agent', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
              prompt: cleaned,
              language,
              existingElements: existingElementsRef.current,
            }),
          });
          const data = (await res.json().catch(() => ({}))) as BoardAgentApiResponse;
          if (!res.ok || data.ok === false) {
            setErrorMsg(
              data.error ||
                `${messages.whiteboard.aiErrorTitle}. ${messages.whiteboard.voiceManualHint}`
            );
            return;
          }
          const els = Array.isArray(data.elements) ? data.elements : [];
          const comps = Array.isArray(data.components) ? data.components : [];
          if (data.source === 'local' && data.reason === 'no_key') {
            setWarningNotice(
              lang === 'de'
                ? 'GEMINI_API_KEY ist nicht gesetzt — lokale Entwurfsvorschau aktiv.'
                : lang === 'en'
                  ? 'GEMINI_API_KEY is not configured — showing local draft preview.'
                  : 'GEMINI_API_KEY belum diisi — menampilkan pratinjau draf lokal.'
            );
          }

          // Mode Auto (No Permission): immediately animate & apply onto the whiteboard!
          if (permissionMode === 'auto') {
            const combined = buildAdkElements(els, comps);
            if (combined.length > 0) {
              onElementsCreated(combined);
            }
            setCommandText('');
            return;
          }

          // Mode Request Permission: show preview card for teacher approval first
          setAdkPreview({
            source: data.source === 'adk' ? 'adk' : 'local',
            reason: data.reason,
            model: data.model,
            elements: els,
            components: comps,
          });
          setCommandText('');
          return;
        }

        const res = await fetch('/api/ai/voice-command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            transcript: cleaned,
            language,
            existingElements: existingElementsRef.current,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as VoiceCommandApiResponse;

        if (!res.ok || data.ok === false) {
          if (data.fallbackTemplate) {
            onElementsCreated([data.fallbackTemplate]);
            setWarningNotice(
              'AI tidak tersedia — templat kosong telah ditambahkan ke papan agar bisa diisi manual.'
            );
            setCommandText('');
            return;
          }
          if (onFallbackTemplate) {
            onFallbackTemplate(cleaned);
            setWarningNotice(
              'AI tidak tersedia — templat kosong telah ditambahkan ke papan agar bisa diisi manual.'
            );
            setCommandText('');
            return;
          }
          setErrorMsg(
            data.error ||
              `${messages.whiteboard.aiErrorTitle}. ${messages.whiteboard.voiceManualHint}`
          );
          return;
        }

        if (data.warning) {
          setWarningNotice(data.warning);
        }

        if (data.intent === 'create_quiz') {
          const count =
            typeof data.quizCount === 'number' && data.quizCount > 0 ? data.quizCount : 5;
          onQuizRequested(count);
          setStatusNotice(
            `${messages.boardQuiz.generateFromBoard} (${count}) — ${
              data.source === 'llm'
                ? messages.whiteboard.aiStatusLlm
                : messages.whiteboard.aiStatusFastPath
            }`
          );
          setCommandText('');
          return;
        }

        if (Array.isArray(data.elements) && data.elements.length > 0) {
          onElementsCreated(data.elements);
          setStatusNotice(
            data.source === 'llm'
              ? messages.whiteboard.aiStatusLlm
              : messages.whiteboard.aiStatusFastPath
          );
          setCommandText('');
        } else {
          setErrorMsg(
            `${messages.whiteboard.aiErrorTitle}. ${messages.whiteboard.voiceManualHint}`
          );
        }
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          setWarningNotice('Proses AI lokal dibatalkan.');
          return;
        }
        if (mode === 'local') {
          setErrorMsg(
            err instanceof Error
              ? `Gagal menjalankan AI lokal: ${err.message}`
              : 'Gagal menjalankan AI lokal di browser.'
          );
          return;
        }
        if (onFallbackTemplate) {
          onFallbackTemplate(cleaned);
          setWarningNotice(
            !isOnline
              ? 'Sedang offline — templat kosong ditambahkan ke papan agar dapat diisi manual.'
              : 'Layanan AI tidak terhubung — templat kosong ditambahkan ke papan agar dapat diisi manual.'
          );
          setCommandText('');
        } else {
          setErrorMsg(
            !isOnline
              ? `${messages.sync.offline}. ${messages.whiteboard.voiceManualHint}`
              : `${messages.whiteboard.aiErrorTitle}. ${messages.whiteboard.voiceManualHint}`
          );
        }
      } finally {
        processingRef.current = false;
        setProcessing(false);
        setLocalStatus(null);
        onAgentBusyChange?.(false);
      }
    },
    [
      buildAdkElements,
      disabled,
      isOnline,
      lang,
      language,
      messages,
      mode,
      onAgentBusyChange,
      onElementsCreated,
      onFallbackTemplate,
      onQuizRequested,
      permissionMode,
    ]
  );

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors
    }
    setIsListening(false);
  }, []);

  const startListening = useCallback(() => {
    if (disabled || processing) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechSupported(false);
      setErrorMsg(messages.whiteboard.voiceUnsupported);
      return;
    }

    setErrorMsg(null);
    setStatusNotice(null);
    setWarningNotice(null);
    setInterimTranscript('');
    latestFinalRef.current = '';

    try {
      recognitionRef.current?.abort();
    } catch {
      // Ignore
    }

    const recognition = new Ctor();
    recognition.lang = getSpeechLocale(language);
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = (event) => {
      let finalChunk = '';
      let interimChunk = '';

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0]?.transcript ?? '';
        if (result.isFinal) {
          finalChunk += `${transcript} `;
        } else {
          interimChunk += transcript;
        }
      }

      if (finalChunk.trim()) {
        latestFinalRef.current = `${latestFinalRef.current} ${finalChunk}`.trim();
        setCommandText(latestFinalRef.current);
      }
      setInterimTranscript(interimChunk.trim());
    };

    recognition.onerror = (event) => {
      setIsListening(false);
      setInterimTranscript('');
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setErrorMsg(messages.speaking.micPermissionDenied);
      } else if (event.error === 'no-speech') {
        setErrorMsg(messages.speaking.feedbackNoSpeech);
      } else if (event.error !== 'aborted') {
        setErrorMsg(
          `${messages.whiteboard.aiErrorTitle} (${event.error}). ${messages.whiteboard.voiceManualHint}`
        );
      }
    };

    recognition.onend = () => {
      setIsListening(false);
      const spoken = latestFinalRef.current.trim();
      setInterimTranscript('');
      if (spoken) {
        void executeCommand(spoken);
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setIsListening(false);
      setErrorMsg(messages.whiteboard.voiceUnsupported);
    }
  }, [disabled, executeCommand, language, messages, processing]);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!commandText.trim() || processing || disabled) return;
    void executeCommand(commandText);
  };

  const handleApplyAdkPreview = () => {
    if (!adkPreview) return;
    const combined = buildAdkElements(adkPreview.elements, adkPreview.components);
    if (combined.length > 0) {
      onElementsCreated(combined);
    }
    setStatusNotice(
      lang === 'de'
        ? `${combined.length} Entwurf(e) zur Tafel hinzugefügt.`
        : lang === 'en'
          ? `Added ${combined.length} draft item(s) to the board.`
          : `${combined.length} item draf ADK diterapkan ke papan.`
    );
    setAdkPreview(null);
  };

  return (
    <section
      aria-label={messages.whiteboard.voiceButton}
      className={
        floating
          ? 'relative rounded-2xl border border-[#D5CBBF] bg-white/95 p-2.5 shadow-[0_14px_34px_rgba(11,26,51,0.14)] backdrop-blur-md'
          : 'nola-card p-4 sm:p-5'
      }
    >
      {/* Engine Mode Toggle: Fast Voice/Text vs ADK Agent vs On-Device Local AI */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-1.5">
        <div
          role="group"
          aria-label="Mode Asisten Papan"
          className="inline-flex items-center gap-0.5 rounded-full border border-[#E7DFD3] bg-[#F7F1E6] p-0.5 text-[11px] font-bold"
        >
          <button
            type="button"
            onClick={() => {
              setMode('fast');
              setAdkPreview(null);
            }}
            className={`rounded-full px-2.5 py-1 transition sm:px-3 ${
              mode === 'fast'
                ? 'bg-[#0B1A33] text-white shadow-2xs'
                : 'text-[#4A5568] hover:text-[#0B1A33]'
            }`}
          >
            <span className="sm:hidden">
              {lang === 'de' ? 'Schnell' : lang === 'en' ? 'Fast' : 'Cepat'}
            </span>
            <span className="hidden sm:inline">
              {lang === 'de' ? 'Schnellmodus' : lang === 'en' ? 'Fast Mode' : 'Mode Cepat'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMode('adk')}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 transition sm:px-3 ${
              mode === 'adk'
                ? 'bg-[#165DFC] text-white shadow-2xs'
                : 'text-[#4A5568] hover:text-[#0B1A33]'
            }`}
          >
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            <span>
              {lang === 'de' ? 'ADK' : lang === 'en' ? 'ADK' : 'AI ADK'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMode('local')}
            title="Jalankan model internal browser (Qwen 3 0.6B / Gemma 4 E2B)"
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 transition sm:px-3 ${
              mode === 'local'
                ? 'bg-[#059669] text-white shadow-2xs'
                : 'text-[#4A5568] hover:text-[#0B1A33]'
            }`}
          >
            <Cpu className="h-3 w-3" aria-hidden="true" />
            <span>{lang === 'de' ? 'Lokal' : lang === 'en' ? 'Local' : 'Lokal'}</span>
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          {mode === 'local' && (
            <button
              type="button"
              onClick={() => setAiModalOpen(true)}
              aria-label="Atur Model AI Lokal"
              title="Kelola model Qwen 3 0.6B / Gemma 4 E2B"
              className="inline-flex h-7 items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 text-[10px] font-extrabold text-emerald-800 transition hover:bg-emerald-100"
            >
              <Settings2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="max-w-[84px] truncate">
                {activeLocalModelName ?? 'Atur Model'}
              </span>
            </button>
          )}
          {(mode === 'adk' || mode === 'local') && (
            <div
              role="group"
              aria-label="Mode izin AI Agent"
              className="inline-flex items-center gap-0.5 rounded-full border border-[#E7DFD3] bg-[#FBF6EE] p-0.5 text-[11px] font-bold"
            >
              <button
                type="button"
                onClick={() => setPermissionMode('auto')}
                title="Agent langsung membuat materi tanpa perlu konfirmasi"
                className={`rounded-full px-2 py-0.5 transition ${
                  permissionMode === 'auto'
                    ? 'bg-[#FF6B1A] text-white shadow-2xs'
                    : 'text-[#4A5568] hover:text-[#0B1A33]'
                }`}
              >
                Auto
              </button>
              <button
                type="button"
                onClick={() => setPermissionMode('confirm')}
                title="Agent meminta konfirmasi pratinjau sebelum diterapkan ke papan"
                className={`rounded-full px-2 py-0.5 transition ${
                  permissionMode === 'confirm'
                    ? 'bg-[#0B1A33] text-white shadow-2xs'
                    : 'text-[#4A5568] hover:text-[#0B1A33]'
                }`}
              >
                {lang === 'de' ? 'Freigabe' : lang === 'en' ? 'Ask' : 'Izin'}
              </button>
            </div>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Sembunyikan panel AI"
              title="Sembunyikan"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[#64748B] transition hover:bg-[#F7F1E6] hover:text-[#0B1A33]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="flex flex-row items-center gap-1.5 rounded-2xl border border-[#E7DFD3] bg-[#FBF6EE]/55 p-1.5 transition-colors focus-within:border-[#165DFC]/50 focus-within:bg-white sm:gap-2"
      >
        {/* Voice Mic Button */}
        <button
          type="button"
          onClick={isListening ? stopListening : startListening}
          disabled={disabled || processing || !speechSupported}
          aria-pressed={isListening}
          aria-label={isListening ? messages.whiteboard.voiceStop : messages.whiteboard.voiceButton}
          title={isListening ? messages.whiteboard.voiceStop : messages.whiteboard.voiceButton}
          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center gap-2 rounded-xl text-xs font-bold transition-all sm:w-auto sm:px-4 sm:text-sm ${
            isListening
              ? 'animate-pulse bg-[var(--nola-danger)] text-white shadow-sm'
              : 'bg-[#FF6B1A] text-white shadow-2xs hover:bg-[#EA580C] disabled:opacity-50'
          }`}
        >
          {isListening ? (
            <>
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              <span className="hidden sm:inline">{messages.whiteboard.voiceStop}</span>
            </>
          ) : speechSupported ? (
            <>
              <Mic className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">{messages.whiteboard.voiceButton}</span>
            </>
          ) : (
            <>
              <MicOff className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">{messages.whiteboard.voiceButton}</span>
            </>
          )}
        </button>

        {/* Text Command Fallback / Direct Input */}
        <div className="relative min-w-0 flex-1">
          <input
            type="text"
            value={commandText}
            onChange={(e) => setCommandText(e.target.value)}
            disabled={disabled || processing}
            aria-label={messages.whiteboard.voiceButton}
            placeholder={
              mode === 'local'
                ? activeLocalModelName
                  ? `Tanya ${activeLocalModelName}...`
                  : 'Tanya AI lokal...'
                : messages.whiteboard.voiceHint
            }
            className="h-10 w-full min-w-0 rounded-xl bg-transparent px-2 text-sm text-[#0B1A33] placeholder:text-[#64748B] focus:outline-none disabled:opacity-60 sm:px-3"
          />
        </div>

        {/* Submit Text Command (or Cancel while Local Web Worker is running) */}
        {processing && mode === 'local' ? (
          <button
            type="button"
            onClick={() => cancelOnDeviceAi()}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700 shadow-2xs transition hover:bg-red-100 sm:px-4 sm:text-sm"
          >
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Batalkan</span>
          </button>
        ) : (
          <button
            type="submit"
            disabled={disabled || processing || !commandText.trim()}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#E7DFD3] bg-white px-3 text-xs font-bold text-[#0B1A33] shadow-2xs transition hover:border-[#0B1A33]/30 hover:bg-[#F7F1E6] disabled:opacity-45 sm:px-4 sm:text-sm"
          >
            {processing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {processing ? messages.whiteboard.voiceProcessing : messages.common.submit}
            </span>
          </button>
        )}
      </form>

      {/* Live Local Web Worker Status */}
      {processing && mode === 'local' && localStatus && (
        <p
          role="status"
          aria-live="polite"
          className="mt-2 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-800"
        >
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
          <span className="truncate">{localStatus}</span>
        </p>
      )}

      {/* Live Interim Transcript */}
      {isListening && (
        <div
          role="status"
          aria-live="polite"
          className="mt-2.5 flex items-center gap-2 rounded-xl border border-[var(--nola-danger)]/30 bg-[var(--nola-danger-soft)]/70 px-3 py-2 text-sm text-[var(--nola-ink)]"
        >
          <span className="h-2.5 w-2.5 shrink-0 animate-ping rounded-full bg-[var(--nola-danger)]" />
          <span className="font-bold text-[var(--nola-danger)]">
            {messages.whiteboard.voiceListening} ({getSpeechLocale(language)})
          </span>
          {interimTranscript && (
            <span className="truncate italic text-[var(--nola-ink-secondary)]">
              “{interimTranscript}”
            </span>
          )}
        </div>
      )}

      {/* ADK Draft Preview Card (XSS-safe SVG via data URI; pops upward in floating mode) */}
      {adkPreview && (
        <div
          className={
            floating
              ? 'absolute bottom-full left-0 right-0 z-40 mb-2.5 max-h-[60vh] overflow-y-auto rounded-2xl border-2 border-[#165DFC]/35 bg-white p-4 shadow-2xl'
              : 'mt-3 rounded-2xl border-2 border-[#165DFC]/35 bg-[#FDFEFF] p-4 shadow-2xs'
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF4FF] px-2.5 py-0.5 text-[11px] font-extrabold text-[#165DFC]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                <span>
                  {adkPreview.source === 'adk'
                    ? `Gemini ADK${adkPreview.model ? ` (${adkPreview.model})` : ''}`
                    : adkPreview.model
                      ? `AI Lokal (${adkPreview.model})`
                      : lang === 'de'
                        ? 'Lokale ADK-Vorschau'
                        : lang === 'en'
                          ? 'Local ADK Preview'
                          : 'Pratinjau Lokal ADK'}
                </span>
              </span>
              <span className="text-xs font-semibold text-[#4A5568]">
                {adkPreview.elements.length}{' '}
                {lang === 'de' ? 'Karten' : lang === 'en' ? 'cards' : 'kartu'}
                {adkPreview.components.length > 0
                  ? ` · ${adkPreview.components.length} SVG`
                  : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAdkPreview(null)}
              aria-label={messages.common.close}
              className="rounded-lg p-1 text-[#64748B] hover:bg-[#F7F1E6] hover:text-[#0B1A33]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {adkPreview.elements.length > 0 && (
            <ul className="mt-2.5 space-y-1.5">
              {adkPreview.elements.map((el) => (
                <li
                  key={el.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#E7DFD3] bg-white px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-bold text-[#0B1A33]">
                      {el.title || el.type}
                    </p>
                    {typeof el.content?.text === 'string' && el.content.text && (
                      <p className="truncate text-[11px] text-[#64748B]">
                        {el.content.text}
                      </p>
                    )}
                  </div>
                  <span className="shrink-0 rounded-md bg-[#F7F1E6] px-2 py-0.5 font-mono text-[10px] font-bold text-[#4A5568]">
                    {el.type}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {adkPreview.components.length > 0 && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {adkPreview.components.map((comp, idx) => (
                <figure
                  key={`${comp.title}-${idx}`}
                  className="overflow-hidden rounded-xl border border-[#E7DFD3] bg-white p-2"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(comp.svg)}`}
                    alt={comp.alt}
                    className="h-auto w-full rounded-lg border border-[#F1ECE3] bg-white"
                  />
                  <figcaption className="mt-1.5 truncate text-[11px] font-bold text-[#0B1A33]">
                    {comp.title}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setAdkPreview(null)}
              className="nola-btn-secondary !min-h-9 !px-3.5 text-xs"
            >
              {messages.common.cancel}
            </button>
            <button
              type="button"
              onClick={handleApplyAdkPreview}
              disabled={adkPreview.elements.length === 0 && adkPreview.components.length === 0}
              className="nola-btn-primary !min-h-9 !px-4 text-xs"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {lang === 'de'
                  ? 'Auf Tafel anwenden'
                  : lang === 'en'
                    ? 'Apply to Board'
                    : 'Terapkan ke Papan'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Subtle Privacy Note (hidden in compact floating mode to save canvas height) */}
      {!floating && (
        <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-[#64748B]/85">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--nola-success)]" aria-hidden="true" />
          <span>{messages.speaking.privacyReminder}</span>
        </p>
      )}

      {/* Status / Warning / Error Feedback */}
      {statusNotice && (
        <p
          role="status"
          className="mt-2.5 flex items-center gap-1.5 rounded-lg bg-[var(--nola-success-soft)] px-3 py-1.5 text-xs font-bold text-[var(--nola-success)]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{statusNotice}</span>
        </p>
      )}

      {warningNotice && (
        <p
          role="status"
          className="mt-2 flex items-center gap-1.5 rounded-lg bg-[var(--nola-warning-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--nola-warning)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{warningNotice}</span>
        </p>
      )}

      {!floating && !speechSupported && !errorMsg && (
        <p className="mt-2 text-xs text-[var(--nola-ink-muted)]">
          {messages.whiteboard.voiceUnsupported}
        </p>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="mt-2.5 flex items-start gap-2 rounded-xl border border-[var(--nola-danger)]/30 bg-[var(--nola-danger-soft)] p-2.5 text-xs font-semibold text-[var(--nola-danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p>{errorMsg}</p>
            <p className="mt-0.5 font-normal text-[var(--nola-ink-secondary)]">
              {messages.whiteboard.voiceManualHint}
            </p>
          </div>
        </div>
      )}
      <OnDeviceAiModal
        open={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        onChange={() => void refreshActiveLocalModel()}
      />
    </section>
  );
}
