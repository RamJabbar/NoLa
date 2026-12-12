'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Square,
  Terminal,
} from 'lucide-react';
import { getSpeechLocale } from '@/lib/i18n';
import { useI18n } from '@/components/I18nProvider';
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

export interface VoiceCommandBarProps {
  language: LanguageCode;
  existingElements: BoardElement[];
  disabled?: boolean;
  onElementsCreated: (els: BoardElement[]) => void;
  onQuizRequested: (count: number) => void;
  onFallbackTemplate?: (transcript: string, fallbackEl?: BoardElement) => void;
}

const EXAMPLE_COMMANDS = [
  'buat kartu kosakata tema makanan dalam bahasa Jerman',
  'bedah kalimat: Adik membaca buku di perpustakaan',
  'bandingkan kalimat ini dalam bahasa Indonesia dan Jerman',
  'buat kuis 5 soal',
] as const;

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
  onElementsCreated,
  onQuizRequested,
  onFallbackTemplate,
}: VoiceCommandBarProps) {
  const { messages, isOnline } = useI18n();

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

  const executeCommand = useCallback(
    async (rawTranscript: string) => {
      const cleaned = rawTranscript.trim();
      if (!cleaned || disabled || processingRef.current) return;

      processingRef.current = true;
      setProcessing(true);
      setErrorMsg(null);
      setStatusNotice(null);
      setWarningNotice(null);

      try {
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
      } catch {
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
      }
    },
    [disabled, isOnline, language, messages, onElementsCreated, onFallbackTemplate, onQuizRequested]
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

  const handleExampleClick = (example: string) => {
    if (disabled || processing) return;
    setCommandText(example);
    void executeCommand(example);
  };

  return (
    <section
      aria-label={messages.whiteboard.voiceButton}
      className="nola-card p-3.5 sm:p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
      >
        {/* Voice Mic Button */}
        <button
          type="button"
          onClick={isListening ? stopListening : startListening}
          disabled={disabled || processing || !speechSupported}
          aria-pressed={isListening}
          className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors ${
            isListening
              ? 'animate-pulse bg-[var(--nola-danger)] text-white shadow-sm'
              : 'bg-[var(--nola-primary)] text-white hover:bg-[var(--nola-primary-hover)] disabled:opacity-50'
          }`}
        >
          {isListening ? (
            <>
              <Square className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>{messages.whiteboard.voiceStop}</span>
            </>
          ) : speechSupported ? (
            <>
              <Mic className="h-4 w-4" aria-hidden="true" />
              <span>{messages.whiteboard.voiceButton}</span>
            </>
          ) : (
            <>
              <MicOff className="h-4 w-4" aria-hidden="true" />
              <span>{messages.whiteboard.voiceButton}</span>
            </>
          )}
        </button>

        {/* Text Command Fallback / Direct Input */}
        <div className="relative flex-1">
          <input
            type="text"
            value={commandText}
            onChange={(e) => setCommandText(e.target.value)}
            disabled={disabled || processing}
            aria-label={messages.whiteboard.voiceButton}
            placeholder={messages.whiteboard.voiceHint}
            className="min-h-11 w-full rounded-xl border border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2 text-sm text-[var(--nola-ink)] placeholder:text-[var(--nola-ink-muted)] disabled:bg-[var(--nola-surface-subtle)]"
          />
        </div>

        {/* Submit Text Command */}
        <button
          type="submit"
          disabled={disabled || processing || !commandText.trim()}
          className="nola-btn-secondary shrink-0"
        >
          {processing ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="h-4 w-4" aria-hidden="true" />
          )}
          <span>
            {processing ? messages.whiteboard.voiceProcessing : messages.common.submit}
          </span>
        </button>
      </form>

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

      {/* Quick Example Command Chips */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--nola-ink-muted)]">
          <Terminal className="h-3.5 w-3.5 text-[var(--nola-primary)]" aria-hidden="true" />
          {messages.whiteboard.voiceExamplesTitle}:
        </span>
        {EXAMPLE_COMMANDS.map((example) => (
          <button
            key={example}
            type="button"
            disabled={disabled || processing}
            onClick={() => handleExampleClick(example)}
            className="rounded-full border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] px-2.5 py-1 text-xs font-semibold text-[var(--nola-ink-secondary)] transition-colors hover:border-[var(--nola-ink-muted)] hover:bg-[var(--nola-surface)] hover:text-[var(--nola-ink)] disabled:opacity-50"
          >
            “{example}”
          </button>
        ))}
      </div>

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

      {!speechSupported && !errorMsg && (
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

      {/* Privacy reminder */}
      <p className="mt-2 flex items-center gap-1 text-[0.7rem] text-[var(--nola-ink-muted)]">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--nola-success)]" aria-hidden="true" />
        <span>{messages.speaking.privacyReminder}</span>
      </p>
    </section>
  );
}
