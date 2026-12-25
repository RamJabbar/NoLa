'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Layers,
  Loader2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import {
  acousticEngine,
  type InferenceMode,
  type ModelLoadProgress,
} from '@/lib/pronunciation/acoustic-engine';
import {
  getWeakestPhonemes,
  loadLearnerProfile,
  saveLearnerProfile,
  selectAutoDifficulty,
  selectNextAdaptiveExercise,
  updateLearnerProfileWithResult,
  updateMinimalPairOutcome,
} from '@/lib/pronunciation/adaptive-engine';
import {
  analyzeAcousticFrame,
  getDspEngineKind,
  initWasmDsp,
} from '@/lib/pronunciation/dsp/dsp-engine';
import { getVerifiedExercisesForLanguage } from '@/lib/pronunciation/exercise-bank';
import { prefetchOfflineExercise } from '@/lib/pronunciation/material-generator';
import { PracticeSessionFsm } from '@/lib/pronunciation/state-machine';
import { ContinuousVad } from '@/lib/pronunciation/vad';
import type {
  ClassroomPronunciationEvent,
  LearnerProfile,
  LipMetrics,
  LivePronunciationResult,
  PracticeExercise,
  PracticeSessionState,
} from '@/lib/pronunciation/types';
import type { LanguageCode } from '@/types';
import { ArticulationViewer } from './ArticulationViewer';
import { LipTrackerPanel } from './LipTrackerPanel';
import { MinimalPairsStudio } from './MinimalPairsStudio';
import { VowelSpaceChart, type LiveVowelPoint } from './VowelSpaceChart';

interface LivePronunciationStudioProps {
  language: LanguageCode;
  uiLang: 'id' | 'en' | 'de';
  sessionId?: string | null;
  onResult?: (result: LivePronunciationResult) => void;
}

type HelperTool = 'mouth' | 'pairs' | 'vowel';

const LEVEL_LABEL: Record<string, string> = {
  easy: 'Dasar',
  medium: 'Menengah',
  hard: 'Mahir',
};

const FRIENDLY_STATE: Record<PracticeSessionState, string> = {
  IDLE: 'Siap',
  INITIALIZING: 'Menyalakan mikrofon...',
  CALIBRATING: 'Mengukur suara ruangan...',
  PREPARING: 'Menyiapkan kalimat...',
  LISTENING: 'Silakan bicara sekarang',
  ANALYZING: 'Memeriksa pengucapan...',
  FEEDBACK: 'Lihat hasilmu',
  NEXT_EXERCISE: 'Menyiapkan kalimat baru...',
  PAUSED: 'Dijeda',
  STOPPED: 'Sesi selesai',
  ERROR: 'Perlu cek mikrofon',
  RECOVERING: 'Menyambung ulang...',
};

const SUMMARY_COPY: Record<LivePronunciationResult['summaryKey'], { text: string; tone: string }> = {
  excellent: { text: 'Mantap! Pelafalanmu sudah jelas sekali.', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  good: { text: 'Bagus! Tinggal pertajam sedikit bunyi yang ditandai.', tone: 'bg-blue-50 text-blue-800 border-blue-200' },
  needs_practice: { text: 'Yuk ulangi lagi — fokus ke bunyi berwarna oranye di bawah.', tone: 'bg-amber-50 text-amber-900 border-amber-200' },
  uncertain_noise: { text: 'Suara sekitar agak ramai — coba ulangi di tempat lebih tenang.', tone: 'bg-slate-100 text-slate-700 border-slate-200' },
  uncertain_low_conf: { text: 'Belum terdengar cukup jelas — coba ucapkan perlahan ya.', tone: 'bg-slate-100 text-slate-700 border-slate-200' },
  model_not_loaded: { text: 'Suaramu terdengar jelas! Skor fonem sedang disiapkan.', tone: 'bg-blue-50 text-blue-900 border-blue-200' },
  prana_unavailable: { text: 'Suaramu terdengar jelas, tetapi server penilaian suara sedang bangun/sibuk. Coba ulangi beberapa detik lagi.', tone: 'bg-amber-50 text-amber-900 border-amber-200' },
  retry_quiet: { text: 'Suaramu terlalu pelan. Dekatkan sedikit ke mikrofon.', tone: 'bg-amber-50 text-amber-900 border-amber-200' },
  retry_clipped: { text: 'Suaramu terlalu keras. Jauhkan sedikit dari mikrofon.', tone: 'bg-amber-50 text-amber-900 border-amber-200' },
  retry_short: { text: 'Ucapan terlalu singkat. Bacakan seluruh kalimat dengan tenang.', tone: 'bg-amber-50 text-amber-900 border-amber-200' },
  stt_baseline_note: { text: 'Mode cek teks sederhana aktif.', tone: 'bg-slate-100 text-slate-700 border-slate-200' },
};

export function LivePronunciationStudio({
  language,
  uiLang,
  sessionId,
  onResult,
}: LivePronunciationStudioProps) {
  const fsmRef = useRef<PracticeSessionFsm>(new PracticeSessionFsm());
  const vadRef = useRef<ContinuousVad>(new ContinuousVad());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const scriptNodeRef = useRef<ScriptProcessorNode | null>(null);
  const zeroGainRef = useRef<GainNode | null>(null);
  const micStartIdRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const autoNextTimerRef = useRef<number | null>(null);
  const activeExerciseRef = useRef<PracticeExercise | null>(null);
  const prefetchedRef = useRef<PracticeExercise | null>(null);
  const profileRef = useRef<LearnerProfile>(loadLearnerProfile(language));
  const calibFramesRef = useRef<Float32Array[]>([]);
  const dspRingRef = useRef<Float32Array>(new Float32Array(2048));
  const frameCounterRef = useRef(0);
  const analyzingLockRef = useRef(false);

  const [fsmState, setFsmState] = useState<PracticeSessionState>('IDLE');
  const [profile, setProfile] = useState<LearnerProfile>(() => loadLearnerProfile(language));
  const [exercise, setExercise] = useState<PracticeExercise | null>(() => {
    const pool = getVerifiedExercisesForLanguage(language);
    return selectNextAdaptiveExercise(loadLearnerProfile(language), pool);
  });
  const [lastResult, setLastResult] = useState<LivePronunciationResult | null>(null);
  const [modelStatus, setModelStatus] = useState<ModelLoadProgress>(() => acousticEngine.getStatus());
  const [inferenceMode, setInferenceMode] = useState<InferenceMode>(() =>
    acousticEngine.getInferenceMode()
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [micLevelDb, setMicLevelDb] = useState(-60);
  const [dspKind, setDspKind] = useState<'rust_wasm' | 'ts_fallback'>('ts_fallback');
  const [currentVowel, setCurrentVowel] = useState<LiveVowelPoint | null>(null);
  const [vowelTrail, setVowelTrail] = useState<LiveVowelPoint[]>([]);
  const [selectedIpa, setSelectedIpa] = useState<string>(language === 'de' ? 'yː' : language === 'en' ? 'iː' : 'ŋ');
  const [cameraLipMetrics, setCameraLipMetrics] = useState<LipMetrics | null>(null);
  const [activeTool, setActiveTool] = useState<HelperTool>('mouth');
  const [voiceGender, setVoiceGender] = useState<'female' | 'male'>('female');
  const [playingSample, setPlayingSample] = useState(false);
  const [autoNextNotice, setAutoNextNotice] = useState<'next' | 'retry' | null>(null);
  const [isMobileDevice, setIsMobileDevice] = useState(false);

  activeExerciseRef.current = exercise;
  profileRef.current = profile;

  const setStateSafe = useCallback((next: PracticeSessionState, reason?: string) => {
    const fsm = fsmRef.current;
    if (fsm.canTransition(next)) {
      fsm.transition(next, reason);
      setFsmState(fsm.getState());
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const mobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
      setIsMobileDevice(mobileUa || window.innerWidth < 768);
    }
    void initWasmDsp().then(() => setDspKind(getDspEngineKind()));
    acousticEngine.warmupPrana();
    return acousticEngine.subscribe(setModelStatus);
  }, []);

  const stopSessionResources = useCallback(() => {
    micStartIdRef.current += 1;
    if (autoNextTimerRef.current) {
      window.clearTimeout(autoNextTimerRef.current);
      autoNextTimerRef.current = null;
    }
    setAutoNextNotice(null);
    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.port.onmessage = null;
        workletNodeRef.current.disconnect();
      } catch {
        // ignore
      }
      workletNodeRef.current = null;
    }
    if (scriptNodeRef.current) {
      try {
        scriptNodeRef.current.onaudioprocess = null;
        scriptNodeRef.current.disconnect();
      } catch {
        // ignore
      }
      scriptNodeRef.current = null;
    }
    if (zeroGainRef.current) {
      try {
        zeroGainRef.current.disconnect();
      } catch {
        // ignore
      }
      zeroGainRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    vadRef.current.reset();
    analyzingLockRef.current = false;
    setPlayingSample(false);
    setMicLevelDb(-60);
  }, []);

  useEffect(() => {
    stopSessionResources();
    fsmRef.current.reset();
    setFsmState('IDLE');
    const loaded = loadLearnerProfile(language);
    setProfile(loaded);
    const pool = getVerifiedExercisesForLanguage(language);
    setExercise(selectNextAdaptiveExercise(loaded, pool));
    setLastResult(null);
    setErrorMsg(null);
    setSelectedIpa(language === 'de' ? 'yː' : language === 'en' ? 'iː' : 'ŋ');
    setVowelTrail([]);
    setCurrentVowel(null);
  }, [language, stopSessionResources]);

  useEffect(() => {
    return () => {
      stopSessionResources();
      acousticEngine.abortLoading();
    };
  }, [stopSessionResources]);

  useEffect(() => {
    if (!exercise) return;
    prefetchedRef.current = prefetchOfflineExercise(
      language,
      selectAutoDifficulty(profile),
      getWeakestPhonemes(profile, 3).map((p) => p.phoneme),
      [exercise.id, ...profile.recentExerciseIds.slice(-4)]
    );
  }, [exercise, language, profile]);

  const sendClassroomEvent = useCallback(
    async (res: LivePronunciationResult, ex: PracticeExercise) => {
      if (!sessionId || !ex.targetPhonemes[0]) return;
      const evt: ClassroomPronunciationEvent = {
        sessionId,
        exerciseId: ex.id,
        language,
        targetPhoneme: res.weakPhonemes[0] ?? ex.targetPhonemes[0],
        contrastId: ex.contrastId ?? null,
        status:
          res.status !== 'scored'
            ? 'uncertain'
            : (res.sentenceScore ?? 0) >= 0.72
              ? 'correct'
              : 'error',
        score: res.sentenceScore,
        confidence: res.confidence,
        audioQuality: res.audioQuality.flag,
        phase: ex.isTransferTest ? 'post' : 'pre',
        clientTimestamp: new Date().toISOString(),
      };
      try {
        await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/pronunciation`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(evt),
        });
      } catch {
        // non-blocking
      }
    },
    [sessionId, language]
  );

  const playReferenceAudio = useCallback(() => {
    if (!exercise) return;
    if (audioElRef.current) audioElRef.current.pause();

    if (exercise.audioSentenceId && /^spk-(id|en|de)-\d{2}$/.test(exercise.audioSentenceId)) {
      const el = new Audio(`/audio/speaking/${voiceGender}/${exercise.audioSentenceId}.mp3`);
      audioElRef.current = el;
      setPlayingSample(true);
      el.onended = () => setPlayingSample(false);
      el.onerror = () => setPlayingSample(false);
      void el.play().catch(() => setPlayingSample(false));
      return;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(exercise.text);
      u.lang = language === 'de' ? 'de-DE' : language === 'en' ? 'en-US' : 'id-ID';
      u.rate = 0.9;
      setPlayingSample(true);
      u.onend = () => setPlayingSample(false);
      u.onerror = () => setPlayingSample(false);
      window.speechSynthesis.speak(u);
    }
  }, [exercise, voiceGender, language]);

  const advanceToNextExercise = useCallback(() => {
    if (autoNextTimerRef.current) {
      window.clearTimeout(autoNextTimerRef.current);
      autoNextTimerRef.current = null;
    }
    const pool = getVerifiedExercisesForLanguage(language);
    const exclude = activeExerciseRef.current ? [activeExerciseRef.current.id] : [];
    const candidate =
      prefetchedRef.current && !exclude.includes(prefetchedRef.current.id)
        ? prefetchedRef.current
        : selectNextAdaptiveExercise(profileRef.current, pool, exclude);

    if (candidate) {
      setExercise(candidate);
      setLastResult(null);
      setAutoNextNotice(null);
      if (candidate.targetPhonemes[0]) setSelectedIpa(candidate.targetPhonemes[0]);
    }
    if (fsmRef.current.getState() === 'FEEDBACK') {
      setStateSafe('NEXT_EXERCISE', 'advance');
      setStateSafe('PREPARING', 'ready_next');
      setStateSafe('LISTENING', 'auto_listen');
    } else if (fsmRef.current.getState() === 'LISTENING') {
      vadRef.current.reset();
    }
  }, [language, setStateSafe]);

  const handleUtteranceComplete = useCallback(
    async (samples: Float32Array) => {
      const ex = activeExerciseRef.current;
      if (!ex || analyzingLockRef.current || fsmRef.current.getState() !== 'LISTENING') return;

      analyzingLockRef.current = true;
      setStateSafe('ANALYZING', 'vad_utterance_complete');
      try {
        const res = await acousticEngine.assessUtterance({
          exerciseId: ex.id,
          targetText: ex.text,
          language,
          samples,
          sampleRate: 16000,
          noiseFloorDb: vadRef.current.getNoiseFloorDb(),
        });

        setLastResult(res);
        onResult?.(res);

        const updatedProfile = updateLearnerProfileWithResult(profileRef.current, res);
        profileRef.current = updatedProfile;
        setProfile(updatedProfile);
        saveLearnerProfile(updatedProfile);

        if (res.weakPhonemes[0]) {
          setSelectedIpa(res.weakPhonemes[0]);
        }

        void sendClassroomEvent(res, ex);
        setStateSafe('FEEDBACK', 'assessment_done');

        const willAdvance = res.status === 'scored' && (res.sentenceScore ?? 0) >= 0.65;
        setAutoNextNotice(willAdvance ? 'next' : 'retry');
        autoNextTimerRef.current = window.setTimeout(() => {
          setAutoNextNotice(null);
          if (fsmRef.current.getState() === 'FEEDBACK') {
            if (willAdvance) {
              advanceToNextExercise();
            } else {
              vadRef.current.reset();
              setStateSafe('LISTENING', 'auto_retry');
            }
          }
        }, 3500);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal memeriksa ucapan.');
        setStateSafe('RECOVERING', 'analyze_error');
        vadRef.current.reset();
        setStateSafe('LISTENING', 'recovered');
      } finally {
        analyzingLockRef.current = false;
      }
    },
    [language, onResult, sendClassroomEvent, setStateSafe, advanceToNextExercise]
  );

  const startLiveSession = async () => {
    setErrorMsg(null);
    setStateSafe('INITIALIZING', 'user_start');
    const startId = ++micStartIdRef.current;

    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        throw new Error('Browser ini belum mendukung mikrofon lokal.');
      }

      // Create & unlock AudioContext synchronously inside the user gesture for iOS Safari / Android Chrome.
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtxCtor) {
        throw new Error('Browser ini belum mendukung Web Audio API.');
      }
      const ctx = new AudioCtxCtor();
      audioCtxRef.current = ctx;
      void ctx.resume().catch(() => {});

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });

      if (startId !== micStartIdRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => {});
        return;
      }
      streamRef.current = stream;

      if (ctx.state !== 'running') {
        await ctx.resume().catch(() => {});
      }

      const source = ctx.createMediaStreamSource(stream);
      // Zero-gain sink keeps AudioWorklet / ScriptProcessor active on mobile WebKit/Chromium with zero echo.
      const zeroGain = ctx.createGain();
      zeroGain.gain.value = 0;
      zeroGain.connect(ctx.destination);
      zeroGainRef.current = zeroGain;

      calibFramesRef.current = [];
      frameCounterRef.current = 0;

      const handlePcmFrame = (frame: Float32Array) => {
        if (startId !== micStartIdRef.current) return;
        const state = fsmRef.current.getState();
        if (state === 'PAUSED' || state === 'STOPPED' || state === 'IDLE') return;

        frameCounterRef.current += 1;

        // Slide 2048-sample (128 ms) ring buffer so WASM YIN F0 & LPC formants are accurate for male & female voices.
        const ring = dspRingRef.current;
        if (frame.length >= ring.length) {
          ring.set(frame.subarray(frame.length - ring.length));
        } else {
          ring.copyWithin(0, frame.length);
          ring.set(frame, ring.length - frame.length);
        }

        if (frameCounterRef.current % 3 === 0) {
          // Fast RMS meter from newest 512-sample frame; stable pitch & formants from full 2048-sample window.
          let sq = 0;
          for (let k = 0; k < frame.length; k++) sq += frame[k] * frame[k];
          const instantDb = 20 * Math.log10(Math.max(Math.sqrt(sq / Math.max(1, frame.length)), 1e-6));
          setMicLevelDb(instantDb);

          const dsp = analyzeAcousticFrame(ring, 16000);
          if (dsp.f1Hz && dsp.f2Hz && dsp.formantConfidence >= 0.5 && instantDb > -48) {
            const pt: LiveVowelPoint = {
              f1Hz: dsp.f1Hz,
              f2Hz: dsp.f2Hz,
              f0Hz: dsp.f0Hz,
              confidence: dsp.formantConfidence,
              at: Date.now(),
            };
            setCurrentVowel(pt);
            setVowelTrail((prev) => [...prev.slice(-14), pt]);
          }
        }

        if (state === 'CALIBRATING') {
          calibFramesRef.current.push(frame);
          if (calibFramesRef.current.length >= 16) {
            const rmsArr: number[] = calibFramesRef.current.map((f) => {
              let sq = 0;
              for (let k = 0; k < f.length; k++) sq += f[k] * f[k];
              return 20 * Math.log10(Math.max(Math.sqrt(sq / f.length), 1e-6));
            });
            rmsArr.sort((a, b) => a - b);
            const rawFloor = rmsArr[Math.floor(rmsArr.length * 0.3)] ?? -54;
            // Clamp so speaking/tapping during the first 0.5s never locks out VAD onset.
            vadRef.current.setNoiseFloorDb(Math.min(-34, rawFloor));
            vadRef.current.reset();
            setStateSafe('PREPARING', 'calibration_complete');
            setStateSafe('LISTENING', 'ready_to_listen');
          }
          return;
        }

        if (state === 'LISTENING') {
          const tick = vadRef.current.pushFrame(frame);
          if (tick.state === 'utterance_complete' && tick.utteranceSamples) {
            void handleUtteranceComplete(tick.utteranceSamples);
          } else if (tick.state === 'timeout_no_speech') {
            setErrorMsg('Belum terdengar suara — bacakan kalimat di atas atau naikkan volume mikrofon.');
            vadRef.current.reset();
          }
        }
      };

      let attachedWorklet = false;
      if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
        try {
          await ctx.audioWorklet.addModule('/worklets/pcm-capture-processor.js');
          if (startId !== micStartIdRef.current) {
            return;
          }
          const worklet = new AudioWorkletNode(ctx, 'nola-pcm-capture', {
            processorOptions: { targetSampleRate: 16000, frameSize: 512 },
          });
          worklet.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
            handlePcmFrame(new Float32Array(event.data));
          };
          source.connect(worklet);
          worklet.connect(zeroGain);
          workletNodeRef.current = worklet;
          attachedWorklet = true;
        } catch {
          attachedWorklet = false;
        }
      }

      if (!attachedWorklet) {
        // Fallback for older mobile WebViews / restricted contexts lacking AudioWorklet.
        const scriptNode = ctx.createScriptProcessor(4096, 1, 1);
        const ratio = Math.max(1, ctx.sampleRate / 16000);
        const accum = new Float32Array(512);
        let accumIndex = 0;
        let phase = 0;

        scriptNode.onaudioprocess = (ev) => {
          const ch = ev.inputBuffer.getChannelData(0);
          while (phase < ch.length) {
            const idx = Math.floor(phase);
            const frac = phase - idx;
            const r0 = ch[idx];
            const r1 = ch[Math.min(idx + 1, ch.length - 1)];
            const s0 = Number.isFinite(r0) ? r0 : 0;
            const s1 = Number.isFinite(r1) ? r1 : s0;
            accum[accumIndex++] = s0 + (s1 - s0) * frac;
            if (accumIndex >= 512) {
              handlePcmFrame(accum.slice());
              accumIndex = 0;
            }
            phase += ratio;
          }
          phase -= ch.length;
        };
        source.connect(scriptNode);
        scriptNode.connect(zeroGain);
        scriptNodeRef.current = scriptNode;
      }

      if (ctx.state !== 'running') {
        setErrorMsg(
          'Audio perangkat masih tertahan. Ketuk Mulai Bicara sekali lagi atau cek mode silent/hemat daya.'
        );
      }

      // Lightweight mobile-first default: do NOT auto-download the 188-303 MB phoneme model!
      // Users can opt in explicitly to encrypted Prana Cloud or local offline model download.
      setStateSafe('CALIBRATING', 'mic_ready');
    } catch (err) {
      if (startId !== micStartIdRef.current) return;
      stopSessionResources();
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Izin mikrofon ditolak. Izinkan mikrofon di browser untuk mulai bicara.'
      );
      setStateSafe('ERROR', 'mic_failed');
    }
  };

  const handlePauseToggle = () => {
    if (fsmState === 'PAUSED') {
      fsmRef.current.resume();
      setFsmState(fsmRef.current.getState());
      vadRef.current.reset();
    } else if (fsmState !== 'IDLE' && fsmState !== 'STOPPED' && fsmState !== 'ERROR') {
      if (autoNextTimerRef.current) {
        window.clearTimeout(autoNextTimerRef.current);
        autoNextTimerRef.current = null;
      }
      setStateSafe('PAUSED', 'user_pause');
    }
  };

  const handleStop = () => {
    stopSessionResources();
    setStateSafe('STOPPED', 'user_stop');
  };

  const isActive =
    fsmState === 'INITIALIZING' ||
    fsmState === 'CALIBRATING' ||
    fsmState === 'PREPARING' ||
    fsmState === 'LISTENING' ||
    fsmState === 'ANALYZING' ||
    fsmState === 'FEEDBACK' ||
    fsmState === 'NEXT_EXERCISE';

  const micMeterPct = Math.max(0, Math.min(100, ((micLevelDb + 60) / 50) * 100));
  const weakList = getWeakestPhonemes(profile, 3);
  const autoDiff = selectAutoDifficulty(profile);

  return (
    <div className="space-y-6">
      {/* 1. CLEAN FOCAL PRACTICE STAGE (Listen -> Speak -> Auto Feedback) */}
      <section className="overflow-hidden rounded-3xl border border-[#E7DFD3] bg-white p-6 shadow-[0_12px_36px_rgba(11,26,51,0.06)] sm:p-8">
        {/* Minimal status row */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-extrabold ${
              fsmState === 'LISTENING'
                ? 'bg-emerald-100 text-emerald-800'
                : fsmState === 'CALIBRATING' || fsmState === 'ANALYZING'
                  ? 'bg-blue-100 text-blue-800'
                  : fsmState === 'ERROR'
                    ? 'bg-red-100 text-red-800'
                    : 'bg-[#FBF6EE] text-[#0B1A33]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                fsmState === 'LISTENING'
                  ? 'animate-pulse bg-emerald-500'
                  : fsmState === 'ANALYZING'
                    ? 'bg-blue-500'
                    : 'bg-[#FF6B1A]'
              }`}
            />
            {FRIENDLY_STATE[fsmState]}
          </span>

          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#64748B]">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            {inferenceMode === 'prana_e2ee'
              ? 'Terenkripsi E2EE · tidak disimpan'
              : 'Privat · tidak direkam'}
          </span>
        </div>

        {/* Big readable sentence */}
        {exercise && (
          <div className="py-2 text-center sm:py-4">
            <p
              lang={exercise.language}
              className="mx-auto max-w-2xl font-sans text-2xl font-black leading-snug tracking-tight text-[#0B1A33] sm:text-4xl"
            >
              {exercise.text}
            </p>
            <p className="mx-auto mt-2.5 max-w-xl text-sm text-[#64748B] sm:text-base">
              {uiLang === 'en'
                ? exercise.translationEn
                : uiLang === 'de'
                  ? exercise.translationDe
                  : exercise.translationId}
            </p>
          </div>
        )}

        {/* Live microphone pulse bar */}
        {isActive && (
          <div className="mx-auto mt-4 flex max-w-md items-center gap-3">
            <Mic className="h-4 w-4 shrink-0 text-[#FF6B1A]" />
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#EFE7DA]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-[#FF6B1A] transition-all duration-75"
                style={{ width: `${micMeterPct}%` }}
              />
            </div>
            <span className="w-14 shrink-0 text-right font-mono text-[10px] font-bold tabular-nums text-[#64748B]">
              {Math.round(micLevelDb)} dB
            </span>
          </div>
        )}

        {/* Model download progress (shown only while loading) */}
        {(modelStatus.phase === 'loading_runtime' ||
          modelStatus.phase === 'loading_model' ||
          modelStatus.phase === 'fallback_wasm') && (
          <div className="mx-auto mt-4 max-w-md rounded-2xl border border-blue-200 bg-blue-50/70 px-4 py-2.5">
            <div className="mb-1 flex items-center justify-between text-xs font-bold text-blue-900">
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Menyiapkan pendeteksi suara lokal...
              </span>
              <span className="tabular-nums">{modelStatus.progress}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-blue-100">
              <div
                className="h-full rounded-full bg-[#165DFC] transition-all"
                style={{ width: `${modelStatus.progress}%` }}
              />
            </div>
          </div>
        )}

        {/* 2 Crystal-Clear Primary Actions */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {!isActive && fsmState !== 'PAUSED' ? (
            <>
              <button
                type="button"
                onClick={playReferenceAudio}
                className="inline-flex h-12 items-center gap-2 rounded-full border-2 border-[#0B1A33] bg-white px-6 text-sm font-extrabold text-[#0B1A33] transition hover:bg-[#FBF6EE]"
              >
                <Volume2 className={`h-4 w-4 text-[#165DFC] ${playingSample ? 'animate-pulse' : ''}`} />
                <span>Dengar Contoh</span>
              </button>

              <button
                type="button"
                onClick={() => void startLiveSession()}
                className="nola-btn-primary inline-flex h-12 items-center gap-2 px-8 text-sm"
              >
                <Mic className="h-4 w-4" />
                <span>Mulai Bicara</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handlePauseToggle}
                className="inline-flex h-11 items-center gap-1.5 rounded-full border border-[#0B1A33] bg-white px-4 text-xs font-extrabold text-[#0B1A33]"
              >
                {fsmState === 'PAUSED' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                <span>{fsmState === 'PAUSED' ? 'Lanjut' : 'Jeda'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  vadRef.current.reset();
                  setLastResult(null);
                  setStateSafe('LISTENING', 'manual_repeat');
                }}
                className="inline-flex h-11 items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-[#FBF6EE] px-4 text-xs font-bold text-[#0B1A33]"
              >
                <RotateCcw className="h-4 w-4" /> Ulangi
              </button>
              <button
                type="button"
                onClick={advanceToNextExercise}
                className="inline-flex h-11 items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-[#FBF6EE] px-4 text-xs font-bold text-[#0B1A33]"
              >
                <SkipForward className="h-4 w-4" /> Kalimat Lain
              </button>
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex h-11 items-center gap-1.5 rounded-full bg-red-600 px-5 text-xs font-extrabold text-white hover:bg-red-700"
              >
                <Square className="h-3.5 w-3.5" /> Selesai
              </button>
            </>
          )}
        </div>

        {/* Quiet secondary row: voice selector + compact progress summary */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3 border-t border-[#F4EDE3] pt-4 text-xs text-[#64748B]">
          <div className="inline-flex rounded-full border border-[#E7DFD3] bg-[#FBF6EE] p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setVoiceGender('female')}
              className={`rounded-full px-2.5 py-0.5 ${voiceGender === 'female' ? 'bg-white text-[#0B1A33] shadow-2xs' : 'text-[#64748B]'}`}
            >
              Cewek
            </button>
            <button
              type="button"
              onClick={() => setVoiceGender('male')}
              className={`rounded-full px-2.5 py-0.5 ${voiceGender === 'male' ? 'bg-white text-[#0B1A33] shadow-2xs' : 'text-[#64748B]'}`}
            >
              Cowok
            </button>
          </div>
          <span>·</span>
          <span>
            Level <strong className="text-[#0B1A33]">{LEVEL_LABEL[autoDiff]}</strong>
          </span>
          <span>·</span>
          <span>
            <strong className="tabular-nums text-[#0B1A33]">{profile.totalExercises}</strong> kalimat selesai
          </span>
          <span>·</span>
          <span>Auto-lanjut jika skor ≥ 65%</span>
          {weakList.length > 0 && (
            <>
              <span>·</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedIpa(weakList[0].phoneme);
                  setActiveTool('mouth');
                }}
                className="font-bold text-[#B94100] underline-offset-2 hover:underline"
              >
                Fokus bunyi /{weakList[0].phoneme}/
              </button>
            </>
          )}
        </div>

        {errorMsg && (
          <div className="mx-auto mt-4 flex max-w-md items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Friendly Feedback Result */}
        {lastResult && (
          <div className="mx-auto mt-5 max-w-2xl space-y-3 rounded-2xl border border-[#E7DFD3] bg-[#FBF6EE]/70 p-4">
            <div
              className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-sm font-bold ${SUMMARY_COPY[lastResult.summaryKey].tone}`}
            >
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {SUMMARY_COPY[lastResult.summaryKey].text}
              </span>
              {lastResult.sentenceScore !== null && (
                <span className="font-mono text-base font-black tabular-nums">
                  {Math.round(lastResult.sentenceScore * 100)}%
                </span>
              )}
            </div>

            {(lastResult.summaryKey === 'prana_unavailable' ||
              lastResult.summaryKey === 'model_not_loaded') && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs text-[#334155]">
                <span>
                  Terukur lokal: <strong>{lastResult.fluency.wordsPerMinute} kata/mnt</strong> · SNR{' '}
                  <strong>{lastResult.audioQuality.snrDb} dB</strong>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setInferenceMode('prana_e2ee');
                    acousticEngine.setInferenceMode('prana_e2ee');
                    vadRef.current.reset();
                    setLastResult(null);
                    setStateSafe('LISTENING', 'retry_prana');
                  }}
                  className="rounded-full bg-[#165DFC] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#1249CA]"
                >
                  Coba Lagi
                </button>
              </div>
            )}

            {autoNextNotice && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-[#334155]">
                <span>
                  {autoNextNotice === 'next'
                    ? 'Skor ≥ 65% — otomatis lanjut ke kalimat berikutnya dalam 3 detik.'
                    : 'Otomatis mendengarkan ulang dalam 3 detik agar kamu bisa coba lagi.'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (autoNextTimerRef.current) {
                      window.clearTimeout(autoNextTimerRef.current);
                      autoNextTimerRef.current = null;
                    }
                    setAutoNextNotice(null);
                  }}
                  className="rounded-full border border-[#E7DFD3] bg-[#FBF6EE] px-2.5 py-1 text-[11px] font-bold text-[#0B1A33] hover:bg-[#EFE7DA]"
                >
                  Tahan di sini
                </button>
              </div>
            )}

            {lastResult.isPhonemeLevel && lastResult.words.some((w) => w.phonemes.length > 0) && (
              <div className="flex flex-wrap justify-center gap-2">
                {lastResult.words.map((w, idx) => (
                  <div
                    key={`${w.word}-${idx}`}
                    className={`rounded-xl border px-3 py-1.5 text-center ${
                      w.status === 'correct'
                        ? 'border-emerald-200 bg-emerald-50'
                        : w.status === 'uncertain'
                          ? 'border-slate-200 bg-white'
                          : 'border-amber-200 bg-amber-50'
                    }`}
                  >
                    <p className="text-xs font-extrabold text-[#0B1A33]">{w.word}</p>
                    <div className="mt-0.5 flex flex-wrap justify-center gap-0.5 font-mono text-[10px]">
                      {w.phonemes.map((ph, pIdx) => (
                        <button
                          key={`${ph.target}-${pIdx}`}
                          type="button"
                          onClick={() => {
                            setSelectedIpa(ph.target);
                            setActiveTool('mouth');
                          }}
                          title={ph.hint || `Lihat cara ucap /${ph.target}/`}
                          className={`rounded px-1 font-bold ${
                            ph.status === 'correct'
                              ? 'bg-emerald-100 text-emerald-800'
                              : ph.status === 'uncertain'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {ph.target}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. THREE CLEAR, HIGH-IMPACT LEARNING TOOLS (No jargon!) */}
      <section className="space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'mouth', title: 'Cara Gerak Mulut', sub: 'Lidah & bibir', icon: Sparkles },
              { id: 'pairs', title: 'Kata Mirip', sub: 'Beda bunyi & arti', icon: Layers },
              { id: 'vowel', title: 'Peta Suara', sub: 'Vokal & kamera', icon: Activity },
            ] as const
          ).map((tool) => {
            const Icon = tool.icon;
            const active = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => setActiveTool(tool.id)}
                className={`flex flex-col items-center rounded-2xl border-2 px-2 py-3 text-center transition sm:flex-row sm:justify-center sm:gap-2.5 sm:px-4 sm:text-left ${
                  active
                    ? 'border-[#0B1A33] bg-[#0B1A33] text-white shadow-sm'
                    : 'border-[#E7DFD3] bg-white text-[#0B1A33] hover:border-[#0B1A33]/30'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#FF6B1A]' : 'text-[#64748B]'}`} />
                <div className="min-w-0">
                  <p className="truncate text-xs font-extrabold sm:text-sm">{tool.title}</p>
                  <p
                    className={`hidden truncate text-[11px] sm:block ${
                      active ? 'text-white/75' : 'text-[#64748B]'
                    }`}
                  >
                    {tool.sub}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {activeTool === 'mouth' && (
          <ArticulationViewer
            selectedIpa={selectedIpa}
            onSelectIpa={setSelectedIpa}
            cameraLipMetrics={cameraLipMetrics}
          />
        )}

        {activeTool === 'pairs' && (
          <MinimalPairsStudio
            language={language}
            onSelectContrastPhoneme={(ipa) => {
              setSelectedIpa(ipa);
            }}
            onPracticePairResult={(correct) => {
              const next = updateMinimalPairOutcome(profileRef.current, correct);
              profileRef.current = next;
              setProfile(next);
              saveLearnerProfile(next);
            }}
          />
        )}

        {activeTool === 'vowel' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <VowelSpaceChart
              currentPoint={currentVowel}
              trail={vowelTrail}
              targetIpa={selectedIpa}
              speakerStats={
                profile.speakerProfile.f1MeanHz && profile.speakerProfile.f2MeanHz
                  ? {
                      f1MeanHz: profile.speakerProfile.f1MeanHz,
                      f1StdHz: profile.speakerProfile.f1StdHz ?? 120,
                      f2MeanHz: profile.speakerProfile.f2MeanHz,
                      f2StdHz: profile.speakerProfile.f2StdHz ?? 280,
                      sampleCount: profile.speakerProfile.sampleCount,
                    }
                  : null
              }
              dspEngine={dspKind}
            />
            <LipTrackerPanel onMetricsUpdate={setCameraLipMetrics} />
          </div>
        )}
      </section>

      {/* 3. COLLAPSIBLE TECHNICAL DETAILS (Clean for beginners, transparent for judges!) */}
      <details className="group rounded-2xl border border-[#E7DFD3] bg-[#FBF6EE]/60 px-4 py-3 text-xs text-[#475569]">
        <summary className="flex cursor-pointer list-none items-center justify-between font-bold text-[#0B1A33]">
          <span>Detail Teknis &amp; Privasi (untuk Guru &amp; Juri)</span>
          <ChevronDown className="h-4 w-4 text-[#64748B] transition group-open:rotate-180" />
        </summary>
        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-[#E7DFD3] pt-3 sm:grid-cols-2">
          <p>
            <strong>Mesin DSP:</strong> {dspKind === 'rust_wasm' ? 'Rust/WebAssembly (lokal)' : 'TypeScript fallback'}
          </p>
          <p className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <span>
              <strong>Penilai Fonem (Otomatis):</strong>{' '}
              {inferenceMode === 'local_worker' && modelStatus.phase === 'ready'
                ? `Mode Offline Laptop aktif (${modelStatus.backend?.toUpperCase()} · 100% lokal)`
                : modelStatus.phase === 'loading_model' || modelStatus.phase === 'loading_runtime'
                  ? modelStatus.message
                  : modelStatus.phase === 'ready'
                    ? 'Prana E2EE aktif (ECDH P-256 + HKDF-SHA256 + AES-256-GCM)'
                    : modelStatus.message}
            </span>
          </p>
          <div className="sm:col-span-2 rounded-xl border border-[#E7DFD3] bg-white px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-bold text-[#0B1A33]">
                  Mode Offline · Unduh Model Fonem (Khusus Laptop/PC)
                </p>
                <p className="mt-0.5 text-[11px] text-[#64748B]">
                  {isMobileDevice
                    ? 'Direkomendasikan untuk Laptop/PC (~188–303 MB). Di HP, sistem otomatis memakai Prana E2EE agar tetap ringan dan hemat kuota.'
                    : 'Opsional: simpan model wav2vec2 di browser agar penilaian fonem bisa berjalan 100% offline tanpa internet (~188–303 MB).'}
                </p>
              </div>
              {inferenceMode === 'local_worker' && modelStatus.phase === 'ready' ? (
                <button
                  type="button"
                  onClick={() => {
                    setInferenceMode('prana_e2ee');
                    acousticEngine.setInferenceMode('prana_e2ee');
                  }}
                  className="shrink-0 rounded-full border border-[#165DFC] bg-white px-3 py-1 text-[11px] font-bold text-[#165DFC] hover:bg-[#EEF4FF]"
                >
                  Kembali ke Prana E2EE
                </button>
              ) : isMobileDevice ? (
                <span className="shrink-0 rounded-full bg-[#F7F1E6] px-2.5 py-1 text-[10px] font-bold text-[#64748B]">
                  Utama di Laptop/PC
                </span>
              ) : (
                <button
                  type="button"
                  disabled={
                    modelStatus.phase === 'loading_model' ||
                    (inferenceMode === 'local_worker' && modelStatus.phase === 'loading_runtime')
                  }
                  onClick={() => {
                    setInferenceMode('local_worker');
                    void acousticEngine.loadModel(true);
                  }}
                  className="shrink-0 rounded-full bg-[#0B1A33] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#1E293B] disabled:opacity-50"
                >
                  Unduh untuk Laptop (~188 MB)
                </button>
              )}
            </div>
          </div>
          {inferenceMode === 'prana_e2ee' && modelStatus.fingerprint && (
            <p className="sm:col-span-2 break-all font-mono text-[10px] text-emerald-800">
              Key Fingerprint (SHA-256): {modelStatus.fingerprint}
            </p>
          )}
          <p>
            <strong>Privasi Audio/Video:</strong>{' '}
            {inferenceMode === 'prana_e2ee'
              ? 'Audio dienkripsi end-to-end (ECDH P-256 + AES-256-GCM + padding 16 KB) tanpa identitas siswa, lalu didekripsi sementara hanya di RAM Space Prana (tanpa penyimpanan disk/log). Kamera tetap 100% lokal.'
              : 'Seluruh pemrosesan berjalan 100% di browser. Tidak ada audio atau video yang diunggah ke server.'}
          </p>
          <p>
            <strong>Sinkronisasi Kelas:</strong>{' '}
            {sessionId ? `Terhubung ke sesi kelas (${sessionId}) — hanya metadata anonim per fonem.` : 'Mode belajar mandiri.'}
          </p>
          {lastResult && (
            <p className="sm:col-span-2 font-mono text-[11px] text-[#64748B]">
              Last run: confidence={Math.round(lastResult.confidence * 100)}% · wpm={lastResult.fluency.wordsPerMinute} · quality={lastResult.audioQuality.flag} · latency={lastResult.inferenceMs}ms
            </p>
          )}
        </div>
      </details>
    </div>
  );
}
