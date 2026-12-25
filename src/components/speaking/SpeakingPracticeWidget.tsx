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
  Loader2,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  ShieldCheck,
  Square,
  Volume2,
} from 'lucide-react';
import { getSpeechLocale } from '@/lib/i18n';
import { compareSpokenSentence } from '@/lib/logic/speaking';
import { useI18n } from '@/components/I18nProvider';
import type { LanguageCode, SpeakingEvaluation } from '@/types';

type VoiceGender = 'female' | 'male';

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
  /** Optional ID of a built-in sentence (e.g. `spk-id-01`) to lazy-load Supertonic 3 INT8 MP3 audio. */
  sentenceId?: string;
  sentence: string;
  language: LanguageCode;
  translationHint?: string;
  compact?: boolean;
  autoSaveAttempt?: boolean;
  classId?: string;
  onEvaluated?: (evaluation: SpeakingEvaluation) => void;
}

const LANG_LABEL: Record<LanguageCode, string> = {
  id: 'Indonesia',
  en: 'English',
  de: 'Deutsch',
};

const LANG_BADGE_STYLE: Record<LanguageCode, string> = {
  id: 'bg-blue-50 text-blue-800 border-blue-200',
  en: 'bg-sky-50 text-sky-800 border-sky-200',
  de: 'bg-orange-50 text-orange-800 border-orange-200',
};

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function hasPreGeneratedAudio(sentenceId?: string): boolean {
  return Boolean(sentenceId && /^spk-(id|en|de)-\d{2}$/.test(sentenceId));
}

export function SpeakingPracticeWidget({
  sentenceId,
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

  const [speechSupported, setSpeechSupported] = useState(true);
  const [ttsSupported, setTtsSupported] = useState(false);

  // Audio playback state (Supertonic 3 INT8 lazy MP3 OR browser SpeechSynthesis fallback)
  const [voiceGender, setVoiceGender] = useState<VoiceGender>('female');
  const [playbackRate, setPlaybackRate] = useState<0.75 | 1>(1);
  const [audioLoading, setAudioLoading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);
  const [usingBrowserFallback, setUsingBrowserFallback] = useState(false);
  const [audioSource, setAudioSource] = useState<'static' | 'hf' | 'browser'>('static');
  const objectUrlRef = useRef<string | null>(null);

  // Recording & evaluation state
  const [isRecording, setIsRecording] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [showTextFallback, setShowTextFallback] = useState(false);
  const [manualText, setManualText] = useState('');
  const [evaluation, setEvaluation] = useState<SpeakingEvaluation | null>(null);
  const [saveNotice, setSaveNotice] = useState<'idle' | 'saved' | 'offline'>('idle');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const finalTranscriptRef = useRef('');
  const hadRecognitionResultRef = useRef(false);

  const canUseSupertonic = hasPreGeneratedAudio(sentenceId);

  useEffect(() => {
    const supported = Boolean(getSpeechRecognitionCtor());
    setSpeechSupported(supported);
    if (!supported) setShowTextFallback(true);
    setTtsSupported(typeof window !== 'undefined' && 'speechSynthesis' in window);
  }, []);

  const stopAllAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setAudioLoading(false);
    setIsPlaying(false);
    setAudioProgress(0);
  }, []);

  // Revoke any blob URL on unmount
  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
      stopAllAudio();
    };
  }, [stopAllAudio]);

  // Reset state cleanly when target sentence, language, or voice changes
  useEffect(() => {
    try {
      recognitionRef.current?.abort();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    finalTranscriptRef.current = '';
    hadRecognitionResultRef.current = false;
    stopAllAudio();
    setUsingBrowserFallback(false);
    setIsRecording(false);
    setInterimTranscript('');
    setMicError(null);
    setManualText('');
    setEvaluation(null);
    setSaveNotice('idle');
  }, [sentenceId, sentence, language, stopAllAudio]);

  // Keep live audio speed synchronized when user toggles 0.75x / 1x
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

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
            if (res.ok) setSaveNotice('saved');
          })
          .catch(() => {});
      }
    },
    [sentence, language, onEvaluated, autoSaveAttempt, isOnline, classId]
  );

  const playBrowserSpeech = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setAudioLoading(false);
      setIsPlaying(false);
      return;
    }
    const synth = window.speechSynthesis;
    synth.cancel();
    const locale = getSpeechLocale(language);
    const utterance = new SpeechSynthesisUtterance(sentence);
    utterance.lang = locale;
    utterance.rate = playbackRate === 0.75 ? 0.78 : 0.96;

    const voices = synth.getVoices();
    const matched =
      voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ??
      voices.find((v) => v.lang.toLowerCase().startsWith(language.toLowerCase()));
    if (matched) utterance.voice = matched;

    utterance.onstart = () => {
      setAudioLoading(false);
      setIsPlaying(true);
      setAudioProgress(35);
    };
    utterance.onend = () => {
      setIsPlaying(false);
      setAudioProgress(0);
    };
    utterance.onerror = () => {
      setAudioLoading(false);
      setIsPlaying(false);
      setAudioProgress(0);
    };
    setUsingBrowserFallback(true);
    setAudioSource('browser');
    synth.speak(utterance);
  }, [language, playbackRate, sentence]);

  const attachAndPlayUrl = useCallback(
    (src: string, source: 'static' | 'hf') => {
      let audio = audioRef.current;
      if (!audio) {
        audio = new Audio();
        audio.preload = 'none';
        audioRef.current = audio;
      }
      audio.oncanplay = () => setAudioLoading(false);
      audio.onplay = () => {
        setAudioLoading(false);
        setIsPlaying(true);
      };
      audio.ontimeupdate = () => {
        if (audio && audio.duration > 0) {
          setAudioProgress(Math.min(100, (audio.currentTime / audio.duration) * 100));
        }
      };
      audio.onended = () => {
        setIsPlaying(false);
        setAudioProgress(0);
      };
      audio.onerror = () => {
        setAudioLoading(false);
        playBrowserSpeech();
      };
      setAudioSource(source);
      setUsingBrowserFallback(false);
      audio.src = src;
      audio.playbackRate = playbackRate;
      void audio.play().catch(() => {
        setAudioLoading(false);
        playBrowserSpeech();
      });
    },
    [playbackRate, playBrowserSpeech]
  );

  const handleTogglePlay = useCallback(() => {
    if (isPlaying || audioLoading) {
      stopAllAudio();
      return;
    }

    // 1. Built-in 48 sentences: lazy-load static Supertonic 3 INT8 MP3 (~37 KB)
    if (canUseSupertonic && sentenceId) {
      const src = `/audio/speaking/${voiceGender}/${encodeURIComponent(sentenceId)}.mp3`;
      setAudioLoading(true);
      setAudioProgress(0);
      attachAndPlayUrl(src, 'static');
      return;
    }

    // 2. Dynamic/custom sentences: synthesize on-demand via HF Space proxy (fallback: browser TTS)
    if (isOnline) {
      setAudioLoading(true);
      setAudioProgress(0);
      void fetch('/api/speaking/tts', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: sentence,
          lang: language,
          voice: voiceGender,
          steps: 5,
        }),
      })
        .then(async (res) => {
          if (!res.ok) throw new Error('HF TTS unavailable');
          const blob = await res.blob();
          if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
          const url = URL.createObjectURL(blob);
          objectUrlRef.current = url;
          attachAndPlayUrl(url, 'hf');
        })
        .catch(() => {
          setAudioLoading(false);
          playBrowserSpeech();
        });
      return;
    }

    playBrowserSpeech();
  }, [
    isPlaying,
    audioLoading,
    stopAllAudio,
    canUseSupertonic,
    sentenceId,
    voiceGender,
    attachAndPlayUrl,
    isOnline,
    sentence,
    language,
    playBrowserSpeech,
  ]);

  const handleSwitchVoice = useCallback(
    (nextVoice: VoiceGender) => {
      if (nextVoice === voiceGender) return;
      stopAllAudio();
      setVoiceGender(nextVoice);
    },
    [voiceGender, stopAllAudio]
  );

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

    stopAllAudio();

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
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

    recognition.onstart = () => setIsRecording(true);
    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        const transcript = res[0]?.transcript ?? '';
        if (res.isFinal) finalChunk += `${transcript} `;
        else interimChunk += `${transcript} `;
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
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setMicError(t('speaking.micPermissionDenied'));
        setShowTextFallback(true);
      } else if (event.error === 'no-speech') {
        setMicError(t('speaking.feedbackNoSpeech'));
        evaluateTranscript('');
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
  }, [evaluateTranscript, language, stopAllAudio, t]);

  const handleManualSubmit = () => {
    if (!manualText.trim()) return;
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

  const accuracyPercent = evaluation ? Math.round(evaluation.accuracy * 100) : null;

  const feedbackText = evaluation
    ? evaluation.feedbackKey === 'perfect'
      ? t('speaking.feedbackPerfect')
      : evaluation.feedbackKey === 'almost'
        ? t('speaking.feedbackAlmost')
        : evaluation.feedbackKey === 'no_speech'
          ? t('speaking.feedbackNoSpeech')
          : t('speaking.feedbackNeedsPractice')
    : null;

  const feedbackTone = evaluation
    ? evaluation.feedbackKey === 'perfect'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
      : evaluation.feedbackKey === 'almost'
        ? 'border-blue-200 bg-blue-50 text-blue-950'
        : 'border-amber-200 bg-amber-50 text-amber-950'
    : '';

  const showAudioBar = canUseSupertonic || ttsSupported;

  return (
    <div
      className={`rounded-3xl border border-[#E7DFD3] bg-white shadow-[0_10px_30px_rgba(11,26,51,0.06)] ${
        compact ? 'p-4' : 'p-5 sm:p-7'
      }`}
    >
      {/* Top Meta Strip */}
      <div className="mb-4 flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${LANG_BADGE_STYLE[language]}`}
        >
          <span className="uppercase">{language}</span>
          <span>·</span>
          <span>{LANG_LABEL[language]}</span>
        </span>

        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          <span className="hidden sm:inline">
            {uiLang === 'en'
              ? 'Audio never stored'
              : uiLang === 'de'
                ? 'Kein Audio gespeichert'
                : 'Audio tidak disimpan'}
          </span>
        </span>
      </div>

      {/* Target Sentence Stage */}
      <div className="rounded-2xl bg-[#FBF6EE] px-4 py-5 sm:px-6 sm:py-7">
        <p
          lang={language}
          className={`font-extrabold leading-snug tracking-tight text-[#0B1A33] ${
            compact ? 'text-lg sm:text-xl' : 'text-2xl sm:text-[1.7rem]'
          }`}
        >
          {sentence}
        </p>
        {translationHint && (
          <p className="mt-2.5 text-sm leading-relaxed text-[#64748B]">
            {translationHint}
          </p>
        )}
      </div>

      {/* Clean Lazy Audio Studio Bar (Supertonic 3 INT8 for built-in sentences) */}
      {showAudioBar && (
        <div className="mt-4 overflow-hidden rounded-2xl border border-[#EBE3D9] bg-[#FFFCF7]">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePlay}
                className={`inline-flex h-10 items-center gap-2 rounded-full px-4 text-xs font-extrabold transition active:scale-[0.97] ${
                  isPlaying
                    ? 'bg-[#FF6B1A] text-white shadow-sm'
                    : 'bg-[#0B1A33] text-white hover:bg-[#162D54]'
                }`}
              >
                {audioLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : isPlaying ? (
                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                )}
                <span>
                  {audioLoading
                    ? uiLang === 'en'
                      ? 'Loading...'
                      : 'Memuat...'
                    : isPlaying
                      ? uiLang === 'en'
                        ? 'Stop'
                        : 'Berhenti'
                      : uiLang === 'en'
                        ? 'Listen'
                        : uiLang === 'de'
                          ? 'Anhören'
                          : 'Dengarkan'}
                </span>
              </button>

              {(canUseSupertonic || (isOnline && !usingBrowserFallback)) ? (
                <span className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 sm:inline-flex">
                  <Volume2 className="h-3 w-3" aria-hidden="true" />
                  {canUseSupertonic || audioSource === 'static'
                    ? 'Supertonic 3'
                    : 'Supertonic 3 · HF'}
                </span>
              ) : (
                <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600 sm:inline-flex">
                  {uiLang === 'en' ? 'Browser Voice' : 'Suara Browser'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {/* Cewek / Cowok Voice Selector (Supertonic 3 INT8 — static OR HF Space) */}
              {(canUseSupertonic || isOnline) && (
                <div
                  role="group"
                  aria-label="Pilih suara"
                  className="inline-flex rounded-full border border-[#E7DFD3] bg-white p-0.5 text-[11px] font-bold"
                >
                  <button
                    type="button"
                    onClick={() => handleSwitchVoice('female')}
                    className={`rounded-full px-2.5 py-1 transition ${
                      voiceGender === 'female'
                        ? 'bg-[#165DFC] text-white shadow-2xs'
                        : 'text-[#64748B] hover:text-[#0B1A33]'
                    }`}
                  >
                    {uiLang === 'en' ? 'Female' : uiLang === 'de' ? 'Frau' : 'Cewek'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchVoice('male')}
                    className={`rounded-full px-2.5 py-1 transition ${
                      voiceGender === 'male'
                        ? 'bg-[#165DFC] text-white shadow-2xs'
                        : 'text-[#64748B] hover:text-[#0B1A33]'
                    }`}
                  >
                    {uiLang === 'en' ? 'Male' : uiLang === 'de' ? 'Mann' : 'Cowok'}
                  </button>
                </div>
              )}

              {/* Playback Speed Toggle */}
              <div
                role="group"
                aria-label="Kecepatan suara"
                className="inline-flex rounded-full border border-[#E7DFD3] bg-white p-0.5 text-[11px] font-bold"
              >
                <button
                  type="button"
                  onClick={() => setPlaybackRate(0.75)}
                  className={`rounded-full px-2 py-1 tabular-nums transition ${
                    playbackRate === 0.75
                      ? 'bg-[#0B1A33] text-white'
                      : 'text-[#64748B] hover:text-[#0B1A33]'
                  }`}
                >
                  0.75×
                </button>
                <button
                  type="button"
                  onClick={() => setPlaybackRate(1)}
                  className={`rounded-full px-2 py-1 tabular-nums transition ${
                    playbackRate === 1
                      ? 'bg-[#0B1A33] text-white'
                      : 'text-[#64748B] hover:text-[#0B1A33]'
                  }`}
                >
                  1×
                </button>
              </div>
            </div>
          </div>

          {/* Slim Playback Progress Line */}
          <div className="h-1 w-full bg-[#EFE7DA]">
            <div
              className="h-full bg-[#FF6B1A] transition-[width] duration-150"
              style={{ width: `${audioProgress}%` }}
            />
          </div>
        </div>
      )}

      {/* Primary Practice Controls */}
      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        {isRecording ? (
          <button
            type="button"
            onClick={handleStopRecording}
            className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full border-2 border-[#0B1A33] bg-red-600 px-5 text-sm font-extrabold text-white shadow-[0_4px_0_#0B1A33] transition active:translate-y-0.5 sm:flex-none"
          >
            <Square className="h-4 w-4 fill-current" aria-hidden="true" />
            <span>{t('speaking.recordStop')}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleStartRecording}
            disabled={!speechSupported}
            className="nola-btn-primary !min-h-[48px] flex-1 sm:flex-none"
          >
            {speechSupported ? (
              <Mic className="h-4 w-4" aria-hidden="true" />
            ) : (
              <MicOff className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {evaluation ? t('speaking.reRecord') : t('speaking.recordStart')}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setShowTextFallback((prev) => !prev)}
          className={`inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border px-4 text-xs font-bold transition ${
            showTextFallback
              ? 'border-[#165DFC] bg-[#EEF4FF] text-[#165DFC]'
              : 'border-[#E7DFD3] bg-[#FBF6EE] text-[#0B1A33] hover:border-[#0B1A33]/30'
          }`}
        >
          <Keyboard className="h-4 w-4" aria-hidden="true" />
          <span>{uiLang === 'en' ? 'Type' : uiLang === 'de' ? 'Tippen' : 'Ketik'}</span>
        </button>

        {evaluation && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-full border border-[#E7DFD3] bg-white px-4 text-xs font-bold text-[#64748B] hover:text-[#0B1A33]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{uiLang === 'en' ? 'Reset' : 'Ulangi'}</span>
          </button>
        )}
      </div>

      {/* Live Recording Banner */}
      {isRecording && (
        <div
          role="status"
          aria-live="polite"
          className="mt-3 flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-950"
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-600" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-extrabold uppercase tracking-wide text-red-700">
              {t('speaking.recordingNow')}
            </p>
            {interimTranscript && (
              <p className="mt-0.5 truncate text-sm font-medium text-red-950">
                &ldquo;{interimTranscript}&rdquo;
              </p>
            )}
          </div>
        </div>
      )}

      {/* Mic Error */}
      {micError && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-950"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <p>{micError}</p>
        </div>
      )}

      {/* Optional Text Input Fallback */}
      {showTextFallback && (
        <div className="mt-3 flex flex-col gap-2 rounded-2xl border border-[#EBE3D9] bg-[#FBF6EE]/70 p-3 sm:flex-row sm:items-center">
          <label htmlFor={fallbackInputId} className="sr-only">
            {t('speaking.fallbackTextLabel')}
          </label>
          <input
            id={fallbackInputId}
            type="text"
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleManualSubmit();
              }
            }}
            placeholder={t('speaking.fallbackTextPlaceholder')}
            lang={language}
            className="min-h-[42px] flex-1 rounded-xl border border-[#D5CBBF] bg-white px-3.5 text-sm text-[#0B1A33] outline-none focus:border-[#165DFC]"
          />
          <button
            type="button"
            onClick={handleManualSubmit}
            disabled={!manualText.trim()}
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center rounded-xl bg-[#0B1A33] px-4 text-xs font-extrabold text-white hover:bg-[#162D54] disabled:opacity-40"
          >
            {t('speaking.fallbackTextSubmit')}
          </button>
        </div>
      )}

      {/* Word-by-Word Evaluation Result */}
      {evaluation && (
        <div className="mt-5 space-y-3 border-t border-[#EFE7DA] pt-4" aria-live="polite">
          <div className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 ${feedbackTone}`}>
            <span className="inline-flex items-center gap-2 text-sm font-bold">
              {evaluation.feedbackKey === 'perfect' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 text-amber-700" aria-hidden="true" />
              )}
              {feedbackText}
            </span>
            <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-[#0B1A33] shadow-2xs">
              {accuracyPercent}%
            </span>
          </div>

          {evaluation.spokenText.trim() && (
            <p className="text-xs text-[#64748B]">
              <span className="font-bold text-[#0B1A33]">{t('speaking.spokenResultLabel')}: </span>
              <span lang={language}>&ldquo;{evaluation.spokenText}&rdquo;</span>
            </p>
          )}

          <div className="flex flex-wrap gap-1.5" role="list">
            {evaluation.words.map((word, idx) => {
              if (word.status === 'correct') {
                return (
                  <span
                    key={`${word.targetWord}-${idx}`}
                    role="listitem"
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-sm font-semibold text-emerald-900"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    <span lang={language}>{word.targetWord}</span>
                  </span>
                );
              }
              if (word.status === 'wrong') {
                return (
                  <span
                    key={`${word.targetWord}-${idx}`}
                    role="listitem"
                    className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1 text-sm font-semibold text-red-900"
                  >
                    <span lang={language} className="line-through decoration-red-400">
                      {word.targetWord}
                    </span>
                    {word.spokenWord && (
                      <span className="text-[11px] font-medium text-red-700">
                        ({word.spokenWord})
                      </span>
                    )}
                  </span>
                );
              }
              return (
                <span
                  key={`${word.targetWord}-${idx}`}
                  role="listitem"
                  className="inline-flex items-center gap-1 rounded-xl border border-dashed border-amber-300 bg-amber-50 px-2.5 py-1 text-sm font-semibold text-amber-900"
                >
                  <HelpCircle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                  <span lang={language}>{word.targetWord}</span>
                </span>
              );
            })}
          </div>

          <p className="text-[11px] text-slate-400">
            {t('speaking.noAccentScoreNotice')}
            {saveNotice === 'saved' ? ' · Progres tersimpan' : saveNotice === 'offline' ? ` · ${t('common.offline')}` : ''}
          </p>
        </div>
      )}
    </div>
  );
}

export default SpeakingPracticeWidget;
