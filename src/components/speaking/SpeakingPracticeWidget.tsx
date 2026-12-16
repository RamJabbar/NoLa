'use client';

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  HelpCircle,
  Keyboard,
  Mic,
  MicOff,
  RotateCcw,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getSpeechLocale } from '@/lib/i18n';
import { compareSpokenSentence } from '@/lib/logic/speaking';
import { useI18n } from '@/components/I18nProvider';
import type { LanguageCode, SpeakingEvaluation } from '@/types';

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

export interface SpeakingPracticeWidgetProps {
  sentence: string;
  language: LanguageCode;
  translationHint?: string;
  compact?: boolean;
  autoSaveAttempt?: boolean;
  classId?: string;
  onEvaluated?: (evaluation: SpeakingEvaluation) => void;
}

const LANG_BADGE_STYLES: Record<LanguageCode, string> = {
  id: 'bg-blue-100 text-blue-900 border-blue-300',
  en: 'bg-sky-100 text-sky-900 border-sky-300',
  de: 'bg-orange-100 text-orange-900 border-orange-300',
};

const LANG_LABEL: Record<LanguageCode, string> = {
  id: 'ID · Indonesia',
  en: 'EN · English',
  de: 'DE · Deutsch',
};

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function SpeakingPracticeWidget({
  sentence,
  language,
  translationHint,
  compact = false,
  autoSaveAttempt = false,
  classId,
  onEvaluated,
}: SpeakingPracticeWidgetProps) {
  const { lang: uiLang, t, isOnline } = useI18n();
  const fallbackInputId = useId();
  const mobileListenLabel =
    uiLang === 'de' ? 'Anhören' : uiLang === 'en' ? 'Listen' : 'Dengarkan';
  const mobileTypeLabel =
    uiLang === 'de' ? 'Tippen' : uiLang === 'en' ? 'Type Text' : 'Ketik Teks';

  const [speechSupported, setSpeechSupported] = useState<boolean>(true);
  const [ttsSupported, setTtsSupported] = useState<boolean>(false);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isListeningTts, setIsListeningTts] = useState<boolean>(false);
  const [interimTranscript, setInterimTranscript] = useState<string>('');
  const [micError, setMicError] = useState<string | null>(null);
  const [showTextFallback, setShowTextFallback] = useState<boolean>(false);
  const [manualText, setManualText] = useState<string>('');
  const [evaluation, setEvaluation] = useState<SpeakingEvaluation | null>(null);
  const [saveNotice, setSaveNotice] = useState<'idle' | 'saved' | 'offline'>('idle');

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const finalTranscriptRef = useRef<string>('');
  const hadRecognitionResultRef = useRef<boolean>(false);

  // Detect browser Speech APIs on mount
  useEffect(() => {
    const supported = Boolean(getSpeechRecognitionCtor());
    setSpeechSupported(supported);
    if (!supported) {
      setShowTextFallback(true);
    }
    setTtsSupported(
      typeof window !== 'undefined' && 'speechSynthesis' in window
    );
  }, []);

  // Cleanup recognition & TTS on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore cleanup error
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore cleanup error
        }
      }
    };
  }, []);

  // Reset state whenever the target sentence or language changes
  useEffect(() => {
    try {
      recognitionRef.current?.abort();
    } catch {
      // Ignore abort error
    }
    recognitionRef.current = null;
    finalTranscriptRef.current = '';
    hadRecognitionResultRef.current = false;
    setIsRecording(false);
    setInterimTranscript('');
    setMicError(null);
    setManualText('');
    setEvaluation(null);
    setSaveNotice('idle');
  }, [sentence, language]);

  const evaluateTranscript = useCallback(
    (spokenText: string) => {
      const result = compareSpokenSentence(sentence, spokenText, language);
      setEvaluation(result);
      onEvaluated?.(result);

      if (autoSaveAttempt && result.feedbackKey !== 'no_speech') {
        if (!isOnline) {
          setSaveNotice('offline');
          return;
        }
        // Text-only analytics save — NEVER sends or stores audio
        fetch('/api/speaking/attempts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetSentence: sentence,
            spokenText: result.spokenText,
            language,
            ...(classId ? { classId } : {}),
          }),
        })
          .then((res) => {
            if (res.ok) {
              setSaveNotice('saved');
            }
          })
          .catch(() => {
            // Best-effort offline/unauthenticated graceful ignore
          });
      }
    },
    [sentence, language, onEvaluated, autoSaveAttempt, isOnline, classId]
  );

  const handleListenExample = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;

    if (isListeningTts) {
      synth.cancel();
      setIsListeningTts(false);
      return;
    }

    synth.cancel();
    const locale = getSpeechLocale(language);
    const utterance = new SpeechSynthesisUtterance(sentence);
    utterance.lang = locale;
    utterance.rate = 0.92;

    const voices = synth.getVoices();
    const matchingVoice =
      voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ??
      voices.find((v) =>
        v.lang.toLowerCase().startsWith(language.toLowerCase())
      );
    if (matchingVoice) {
      utterance.voice = matchingVoice;
    }

    utterance.onstart = () => setIsListeningTts(true);
    utterance.onend = () => setIsListeningTts(false);
    utterance.onerror = () => setIsListeningTts(false);

    setIsListeningTts(true);
    synth.speak(utterance);
  }, [isListeningTts, language, sentence]);

  const handleStopRecording = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      setIsRecording(false);
    }
  }, []);

  const handleStartRecording = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSpeechSupported(false);
      setShowTextFallback(true);
      setMicError(t('speaking.micUnavailable'));
      return;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        setIsListeningTts(false);
      } catch {
        // Ignore TTS cancel error
      }
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore abort errors
      }
      recognitionRef.current = null;
    }

    setMicError(null);
    setEvaluation(null);
    setInterimTranscript('');
    setSaveNotice('idle');
    finalTranscriptRef.current = '';
    hadRecognitionResultRef.current = false;

    const recognition = new Ctor();
    recognition.lang = getSpeechLocale(language);
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setIsRecording(true);
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalChunk += `${transcript} `;
        } else {
          interimChunk += `${transcript} `;
        }
      }

      const combinedFinal = finalChunk.trim();
      const combinedInterim = `${combinedFinal} ${interimChunk}`.trim();
      if (combinedFinal) {
        finalTranscriptRef.current = combinedFinal;
        hadRecognitionResultRef.current = true;
      } else if (combinedInterim) {
        finalTranscriptRef.current = combinedInterim;
        hadRecognitionResultRef.current = true;
      }
      setInterimTranscript(combinedInterim);
    };

    recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
      setIsRecording(false);
      if (
        event.error === 'not-allowed' ||
        event.error === 'service-not-allowed'
      ) {
        setMicError(t('speaking.micPermissionDenied'));
        setShowTextFallback(true);
      } else if (event.error === 'no-speech') {
        setMicError(t('speaking.feedbackNoSpeech'));
        evaluateTranscript('');
      } else if (event.error === 'audio-capture') {
        setMicError(t('speaking.micUnavailable'));
        setShowTextFallback(true);
      } else if (event.error !== 'aborted') {
        setMicError(t('speaking.micUnavailable'));
        setShowTextFallback(true);
      }
    };

    recognition.onend = () => {
      setIsRecording(false);
      recognitionRef.current = null;
      const captured = finalTranscriptRef.current.trim();
      if (hadRecognitionResultRef.current && captured) {
        evaluateTranscript(captured);
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setIsRecording(false);
      setMicError(t('speaking.micUnavailable'));
      setShowTextFallback(true);
    }
  }, [evaluateTranscript, language, t]);

  const handleManualSubmit = () => {
    setMicError(null);
    evaluateTranscript(manualText);
  };

  const handleReset = () => {
    setEvaluation(null);
    setInterimTranscript('');
    setManualText('');
    setMicError(null);
    setSaveNotice('idle');
  };

  const accuracyPercent = evaluation
    ? Math.round(evaluation.accuracy * 100)
    : null;

  const feedbackBannerText = evaluation
    ? evaluation.feedbackKey === 'perfect'
      ? t('speaking.feedbackPerfect')
      : evaluation.feedbackKey === 'almost'
        ? t('speaking.feedbackAlmost')
        : evaluation.feedbackKey === 'no_speech'
          ? t('speaking.feedbackNoSpeech')
          : t('speaking.feedbackNeedsPractice')
    : null;

  const feedbackBannerClass = evaluation
    ? evaluation.feedbackKey === 'perfect'
      ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
      : evaluation.feedbackKey === 'almost'
        ? 'bg-blue-50 border-blue-300 text-blue-950'
        : 'bg-orange-50 border-orange-300 text-orange-950'
    : '';

  return (
    <div
      className={`nola-card ${
        compact ? 'p-3.5 sm:p-4' : 'p-4 sm:p-6'
      }`}
    >
      {/* Header strip: target language badge + zero-audio privacy reminder (compact on mobile) */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${LANG_BADGE_STYLES[language]}`}
          >
            {LANG_LABEL[language]}
          </span>
          <span className="text-xs font-medium text-[var(--nola-ink-muted)]">
            {t('speaking.targetSentenceLabel')}
          </span>
        </div>
        <span className="hidden items-center gap-1.5 rounded-full bg-[var(--nola-surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--nola-ink-secondary)] sm:inline-flex">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--nola-primary)]" aria-hidden="true" />
          <span>{t('speaking.privacyReminder')}</span>
        </span>
      </div>

      {/* Target Sentence Card */}
      <div
        className={`rounded-2xl border border-[var(--nola-border)] bg-[var(--nola-bg)] sm:rounded-xl ${
          compact ? 'p-3.5' : 'p-4 sm:p-5'
        }`}
      >
        <p
          lang={language}
          className={`font-bold leading-snug text-[var(--nola-ink)] sm:font-semibold sm:leading-relaxed ${
            compact ? 'text-base sm:text-lg' : 'text-xl sm:text-2xl'
          }`}
        >
          {sentence}
        </p>
        {translationHint && (
          <p className="mt-2 text-sm text-[var(--nola-ink-muted)]">
            {translationHint}
          </p>
        )}
      </div>

      {/* Primary Action Controls (Mobile: prominent thumb-zone primary CTA + 2-col secondary; Desktop: inline row) */}
      <div className="mt-4 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
        {isRecording ? (
          <button
            type="button"
            onClick={handleStopRecording}
            className="order-first inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full border-2 border-[#0B1A33] bg-red-600 px-5 py-2.5 text-base font-extrabold text-white shadow-[inset_0_2px_0_rgba(255,255,255,0.28),0_4px_0_#0B1A33] hover:bg-red-700 active:scale-[0.98] sm:order-2 sm:min-h-[2.75rem] sm:w-auto sm:text-sm"
          >
            <Square className="h-4 w-4 fill-current" aria-hidden="true" />
            <span>{t('speaking.recordStop')}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleStartRecording}
            disabled={!speechSupported}
            className="nola-btn-primary order-first !min-h-[52px] w-full !text-base sm:order-2 sm:!min-h-[2.75rem] sm:w-auto sm:!text-[0.9375rem]"
          >
            {speechSupported ? (
              <Mic className="h-4 w-4" aria-hidden="true" />
            ) : (
              <MicOff className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {evaluation
                ? t('speaking.reRecord')
                : t('speaking.recordStart')}
            </span>
          </button>
        )}

        <div className={`grid w-full gap-2 sm:contents ${ttsSupported ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {ttsSupported && (
            <button
              type="button"
              onClick={handleListenExample}
              className={`${isListeningTts ? 'nola-btn-accent' : 'nola-btn-secondary'} w-full !px-3 !text-xs sm:order-1 sm:w-auto sm:!px-[1.45rem] sm:!text-[0.9375rem]`}
            >
              {isListeningTts ? (
                <>
                  <VolumeX className="h-4 w-4 shrink-0 text-[#FF6B1A]" aria-hidden="true" />
                  <span className="truncate">{t('speaking.listening')}</span>
                  <span className="ml-0.5 inline-flex h-3.5 items-end gap-0.5" aria-hidden="true">
                    {[0, 120, 240].map((d) => (
                      <span
                        key={d}
                        style={{ animationDelay: `${d}ms` }}
                        className="nola-eq-bar h-3.5 w-0.5 rounded-full bg-[#FF6B1A]"
                      />
                    ))}
                  </span>
                </>
              ) : (
                <>
                  <Volume2 className="h-4 w-4 shrink-0 text-[#165DFC]" aria-hidden="true" />
                  <span className="sm:hidden">{mobileListenLabel}</span>
                  <span className="hidden sm:inline">{t('speaking.listenExample')}</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowTextFallback((prev) => !prev)}
            className={`inline-flex min-h-[2.75rem] w-full items-center justify-center gap-1.5 rounded-full border-2 px-3 py-2.5 text-xs font-bold transition sm:order-3 sm:w-auto sm:px-4 sm:text-sm ${
              showTextFallback
                ? 'border-[#165DFC] bg-[#EEF4FF] text-[#165DFC] shadow-[0_3px_0_rgba(22,93,252,0.18)]'
                : 'border-[#E7DFD3] bg-[#F7F1E6] text-[#0B1A33] hover:border-[#165DFC]/50 hover:bg-[#EEF4FF] hover:text-[#165DFC]'
            }`}
          >
            <Keyboard className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">{mobileTypeLabel}</span>
            <span className="hidden sm:inline">{t('speaking.fallbackTextLabel')}</span>
          </button>
        </div>

        {evaluation && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex min-h-[2.75rem] w-full items-center justify-center gap-1.5 rounded-full border-2 border-[#E7DFD3] bg-white px-4 py-2.5 text-sm font-bold text-[#4A5568] hover:border-[#0B1A33] hover:text-[#0B1A33] sm:order-4 sm:w-auto"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>{t('speaking.practiceAgain')}</span>
          </button>
        )}
      </div>

      {/* Active Recording Live Transcript */}
      {isRecording && (
        <div
          role="status"
          aria-live="polite"
          className="nola-dropdown-in mt-3 flex items-center gap-3 rounded-2xl border-2 border-red-300 bg-red-50 px-4 py-3 text-sm text-red-950"
        >
          <span className="relative flex h-3 w-3 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
            <span className="relative inline-flex h-3 w-3 rounded-full bg-red-600" />
          </span>
          <div className="flex h-5 shrink-0 items-end gap-0.5" aria-hidden="true">
            {[0, 110, 220, 70, 180].map((d, i) => (
              <span
                key={i}
                style={{ animationDelay: `${d}ms` }}
                className="nola-eq-bar h-5 w-1 rounded-full bg-red-600/80"
              />
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-bold">{t('speaking.recordingNow')}</p>
            {interimTranscript && (
              <p className="mt-0.5 truncate text-red-900">
                &ldquo;{interimTranscript}&rdquo;
              </p>
            )}
          </div>
        </div>
      )}

      {/* Mic Permission / Unsupported / No-Speech Alert */}
      {micError && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2.5 rounded-xl border border-orange-300 bg-orange-50 px-4 py-3 text-sm text-orange-950"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-orange-700" aria-hidden="true" />
          <p>{micError}</p>
        </div>
      )}

      {/* Text-Input Fallback Form */}
      {showTextFallback && (
        <div
          className="mt-3 rounded-xl border border-[var(--nola-border)] bg-[var(--nola-surface-subtle)] p-3.5"
        >
          <label
            htmlFor={fallbackInputId}
            className="block text-xs font-semibold text-[var(--nola-ink-secondary)]"
          >
            {t('speaking.fallbackTextLabel')}
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
            <textarea
              id={fallbackInputId}
              rows={2}
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  e.stopPropagation();
                  handleManualSubmit();
                }
              }}
              placeholder={t('speaking.fallbackTextPlaceholder')}
              lang={language}
              className="flex-1 resize-none rounded-2xl border-2 border-[var(--nola-border-strong)] bg-[var(--nola-surface)] px-3.5 py-2 text-sm leading-snug text-[var(--nola-ink)] focus:border-[#165DFC] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleManualSubmit}
              className="nola-btn-primary shrink-0"
            >
              {t('speaking.fallbackTextSubmit')}
            </button>
          </div>
        </div>
      )}

      {/* Word-by-Word Honest Evaluation Results (ZERO accent score) */}
      {evaluation && (
        <div className="mt-4 space-y-3" aria-live="polite">
          {/* Overall Feedback Banner */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 ${feedbackBannerClass}`}
          >
            <div className="flex items-center gap-2">
              {evaluation.feedbackKey === 'perfect' ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-5 w-5 shrink-0 text-orange-700" aria-hidden="true" />
              )}
              <span className="text-sm font-semibold">{feedbackBannerText}</span>
            </div>
            <span className="rounded-full bg-white/80 px-3 py-0.5 text-sm font-bold text-[var(--nola-ink)]">
              {t('speaking.accuracyLabel', { percent: accuracyPercent ?? 0 })}
            </span>
          </div>

          {/* Spoken Transcript Echo */}
          {evaluation.spokenText.trim() && (
            <div className="rounded-lg bg-[var(--nola-surface-subtle)] px-3.5 py-2 text-sm text-[var(--nola-ink-secondary)]">
              <span className="font-semibold">{t('speaking.spokenResultLabel')}: </span>
              <span lang={language}>&ldquo;{evaluation.spokenText}&rdquo;</span>
            </div>
          )}

          {/* Word-by-word badges */}
          <div className="flex flex-wrap gap-2" role="list" aria-label={t('speaking.spokenResultLabel')}>
            {evaluation.words.map((word, idx) => {
              if (word.status === 'correct') {
                return (
                  <span
                    key={`${word.targetWord}-${idx}`}
                    role="listitem"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-950"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                    <span lang={language}>{word.targetWord}</span>
                  </span>
                );
              }
              if (word.status === 'wrong') {
                return (
                  <span
                    key={`${word.targetWord}-${idx}`}
                    role="listitem"
                    title={t('speaking.feedbackWrongWord')}
                    className="inline-flex flex-col rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-sm text-red-950"
                  >
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <AlertCircle className="h-3.5 w-3.5 text-red-600" aria-hidden="true" />
                      <span lang={language}>{word.targetWord}</span>
                    </span>
                    <span className="text-xs text-red-800">
                      {word.spokenWord ? `(${word.spokenWord}) · ` : ''}
                      {t('speaking.feedbackWrongWord')}
                    </span>
                  </span>
                );
              }
              return (
                <span
                  key={`${word.targetWord}-${idx}`}
                  role="listitem"
                  title={t('speaking.feedbackMissedWord')}
                  className="inline-flex flex-col rounded-lg border border-dashed border-orange-400 bg-orange-50 px-3 py-1.5 text-sm text-orange-950"
                >
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <HelpCircle className="h-3.5 w-3.5 text-orange-700" aria-hidden="true" />
                    <span lang={language}>{word.targetWord}</span>
                  </span>
                  <span className="text-xs text-orange-900">
                    {t('speaking.feedbackMissedWord')}
                  </span>
                </span>
              );
            })}
          </div>

          {/* Legend & Honest No-Accent-Score Notice */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nola-border)] pt-2.5 text-xs text-[var(--nola-ink-muted)]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                {t('speaking.wordStatusCorrect')}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-red-600" />
                {t('speaking.wordStatusWrong')}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
                {t('speaking.wordStatusMissed')}
              </span>
            </div>
            <p className="italic">
              {t('speaking.noAccentScoreNotice')}
              {saveNotice === 'offline' ? ` · ${t('common.offline')}` : ''}
            </p>
          </div>
        </div>
      )}

      {/* Compact mobile zero-audio privacy caption at bottom (keeps sentence front-and-center above) */}
      <p className="mt-3.5 flex items-start gap-1.5 border-t border-[var(--nola-border)]/70 pt-2.5 text-[11px] leading-snug text-[var(--nola-ink-muted)] sm:hidden">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--nola-primary)]" aria-hidden="true" />
        <span>{t('speaking.privacyReminder')}</span>
      </p>
    </div>
  );
}

export default SpeakingPracticeWidget;
