'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Camera,
  CheckCircle2,
  Cpu,
  Layers,
  Loader2,
  Mic,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Square,
  Volume2,
  AlertTriangle,
} from 'lucide-react';
import {
  acousticEngine,
  type ModelLoadProgress,
} from '@/lib/pronunciation/acoustic-engine';
import {
  loadLearnerProfile,
  saveLearnerProfile,
  selectAutoDifficulty,
  selectNextAdaptiveExercise,
  updateLearnerProfileWithResult,
  updateMinimalPairOutcome,
  getWeakestPhonemes,
} from '@/lib/pronunciation/adaptive-engine';
import {
  analyzeAcousticFrame,
  getDspEngineKind,
  initWasmDsp,
} from '@/lib/pronunciation/dsp/dsp-engine';
import { getVerifiedExercisesForLanguage } from '@/lib/pronunciation/exercise-bank';
import { prefetchOfflineExercise } from '@/lib/pronunciation/material-generator';
import { PracticeSessionFsm, getStateLabel } from '@/lib/pronunciation/state-machine';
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

type StudioTab = 'vowel' | 'articulation' | 'lip' | 'pairs';

const DIFF_LABEL: Record<string, string> = {
  easy: 'Dasar (Otomatis)',
  medium: 'Menengah (Otomatis)',
  hard: 'Mahir (Otomatis)',
};

const SUMMARY_COPY: Record<LivePronunciationResult['summaryKey'], { text: string; tone: string }> = {
  excellent: { text: 'Pelafalan sangat jelas dan stabil! Lanjut ke latihan berikutnya.', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  good: { text: 'Bagus! Beberapa bunyi bisa lebih dipertajam lagi.', tone: 'bg-blue-50 text-blue-800 border-blue-200' },
  needs_practice: { text: 'Coba perhatikan bunyi yang ditandai oranye di bawah ini.', tone: 'bg-amber-50 text-amber-900 border-amber-200' },
  uncertain_noise: { text: 'Suara sekitar cukup bising — hasil belum dinilai agar tidak menyesatkan.', tone: 'bg-slate-100 text-slate-700 border-slate-200' },
  uncertain_low_conf: { text: 'Keyakinan model rendah atau model fonem belum dimuat — coba ulangi perlahan.', tone: 'bg-slate-100 text-slate-700 border-slate-200' },
  retry_quiet: { text: 'Suara terlalu pelan atau belum terdengar. Dekatkan sedikit ke mikrofon.', tone: 'bg-amber-50 text-amber-900 border-amber-200' },
  retry_clipped: { text: 'Volume terlalu keras (terpotong/clipping). Jauhkan sedikit dari mikrofon.', tone: 'bg-amber-50 text-amber-900 border-amber-200' },
  retry_short: { text: 'Ucapan terlalu singkat. Ucapkan seluruh kalimat dengan tenang.', tone: 'bg-amber-50 text-amber-900 border-amber-200' },
  stt_baseline_note: { text: 'Mode fallback teks aktif (bukan penilaian fonem akustik).', tone: 'bg-slate-100 text-slate-700 border-slate-200' },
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
  const streamRef = useRef<MediaStream | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const autoNextTimerRef = useRef<number | null>(null);
  const activeExerciseRef = useRef<PracticeExercise | null>(null);
  const prefetchedRef = useRef<PracticeExercise | null>(null);
  const profileRef = useRef<LearnerProfile>(loadLearnerProfile(language));
  const calibFramesRef = useRef<Float32Array[]>([]);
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [micLevelDb, setMicLevelDb] = useState(-60);
  const [dspKind, setDspKind] = useState<'rust_wasm' | 'ts_fallback'>('ts_fallback');
  const [currentVowel, setCurrentVowel] = useState<LiveVowelPoint | null>(null);
  const [vowelTrail, setVowelTrail] = useState<LiveVowelPoint[]>([]);
  const [selectedIpa, setSelectedIpa] = useState<string>(language === 'de' ? 'yː' : language === 'en' ? 'iː' : 'ŋ');
  const [cameraLipMetrics, setCameraLipMetrics] = useState<LipMetrics | null>(null);
  const [studioTab, setStudioTab] = useState<StudioTab>('vowel');
  const [voiceGender, setVoiceGender] = useState<'female' | 'male'>('female');
  const [playingSample, setPlayingSample] = useState(false);

  activeExerciseRef.current = exercise;
  profileRef.current = profile;

  const setStateSafe = useCallback((next: PracticeSessionState, reason?: string) => {
    const fsm = fsmRef.current;
    if (fsm.canTransition(next)) {
      fsm.transition(next, reason);
      setFsmState(fsm.getState());
    }
  }, []);

  // Init Rust/WASM DSP + subscribe to local acoustic worker progress
  useEffect(() => {
    void initWasmDsp().then(() => setDspKind(getDspEngineKind()));
    return acousticEngine.subscribe(setModelStatus);
  }, []);

  // Reset exercise & profile cleanly when practice language switches
  const stopSessionResources = useCallback(() => {
    if (autoNextTimerRef.current) {
      window.clearTimeout(autoNextTimerRef.current);
      autoNextTimerRef.current = null;
    }
    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.port.onmessage = null;
        workletNodeRef.current.disconnect();
      } catch {
        // ignore
      }
      workletNodeRef.current = null;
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
    const first = selectNextAdaptiveExercise(loaded, pool);
    setExercise(first);
    setLastResult(null);
    setErrorMsg(null);
    setSelectedIpa(language === 'de' ? 'yː' : language === 'en' ? 'iː' : 'ŋ');
    setVowelTrail([]);
    setCurrentVowel(null);
  }, [language, stopSessionResources]);

  // Full cleanup on unmount
  useEffect(() => {
    return () => {
      stopSessionResources();
      acousticEngine.abortLoading();
    };
  }, [stopSessionResources]);

  // Prefetch next exercise silently whenever current exercise changes
  useEffect(() => {
    if (!exercise) return;
    const next = prefetchOfflineExercise(
      language,
      selectAutoDifficulty(profile),
      getWeakestPhonemes(profile, 3).map((p) => p.phoneme),
      [exercise.id, ...profile.recentExerciseIds.slice(-4)]
    );
    prefetchedRef.current = next;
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
        // Non-blocking classroom sync
      }
    },
    [sessionId, language]
  );

  const playReferenceAudio = useCallback(() => {
    if (!exercise) return;
    if (audioElRef.current) {
      audioElRef.current.pause();
    }
    if (exercise.audioSentenceId && /^spk-(id|en|de)-\d{2}$/.test(exercise.audioSentenceId)) {
      const url = `/audio/speaking/${voiceGender}/${exercise.audioSentenceId}.mp3`;
      const el = new Audio(url);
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
      if (!ex || analyzingLockRef.current) return;
      if (fsmRef.current.getState() !== 'LISTENING') return;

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

        // Continuous practice loop: move automatically after showing feedback briefly
        if (res.status === 'scored' && (res.sentenceScore ?? 0) >= 0.72) {
          autoNextTimerRef.current = window.setTimeout(() => {
            if (fsmRef.current.getState() === 'FEEDBACK') {
              advanceToNextExercise();
            }
          }, 3600);
        } else {
          autoNextTimerRef.current = window.setTimeout(() => {
            if (fsmRef.current.getState() === 'FEEDBACK') {
              vadRef.current.reset();
              setStateSafe('LISTENING', 'auto_retry');
            }
          }, 3200);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal menganalisis ucapan.');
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

    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        throw new Error('Browser ini tidak mendukung akses mikrofon lokal.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
          channelCount: 1,
        },
        video: false,
      });
      streamRef.current = stream;

      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      await ctx.audioWorklet.addModule('/worklets/pcm-capture-processor.js');

      const source = ctx.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(ctx, 'nola-pcm-capture', {
        processorOptions: { targetSampleRate: 16000, frameSize: 512 },
      });
      workletNodeRef.current = worklet;
      calibFramesRef.current = [];
      frameCounterRef.current = 0;

      // Lazy-start local phoneme model download in parallel without blocking mic capture
      void acousticEngine.loadModel(true);

      setStateSafe('CALIBRATING', 'mic_ready');

      worklet.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        const state = fsmRef.current.getState();
        if (state === 'PAUSED' || state === 'STOPPED' || state === 'IDLE') return;

        const frame = new Float32Array(event.data);
        frameCounterRef.current += 1;

        // Run real DSP every 4th frame (~128ms) for smooth real-time F1/F2 vowel tracking
        if (frameCounterRef.current % 4 === 0) {
          const dsp = analyzeAcousticFrame(frame, 16000);
          setMicLevelDb(dsp.rmsDb);
          if (dsp.f1Hz && dsp.f2Hz && dsp.formantConfidence >= 0.5 && dsp.rmsDb > -40) {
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
          if (calibFramesRef.current.length >= 18) {
            // ~575 ms ambient noise floor calibration
            const total = calibFramesRef.current.reduce((s, f) => s + f.length, 0);
            const merged = new Float32Array(total);
            let off = 0;
            for (const f of calibFramesRef.current) {
              merged.set(f, off);
              off += f.length;
            }
            const rmsArr: number[] = [];
            for (let i = 0; i + 512 <= merged.length; i += 512) {
              let sq = 0;
              for (let k = 0; k < 512; k++) sq += merged[i + k] * merged[i + k];
              rmsArr.push(20 * Math.log10(Math.max(Math.sqrt(sq / 512), 1e-6)));
            }
            rmsArr.sort((a, b) => a - b);
            const floor = rmsArr[Math.floor(rmsArr.length * 0.35)] ?? -52;
            vadRef.current.setNoiseFloorDb(floor);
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
            setErrorMsg('Belum terdengar suara. Ucapkan kalimat di atas atau tekan Ulangi.');
            vadRef.current.reset();
          }
        }
      };

      source.connect(worklet);
      // Do NOT connect worklet to destination (prevents feedback echo!)
    } catch (err) {
      stopSessionResources();
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Izin mikrofon ditolak. Izinkan mikrofon di browser untuk memulai sesi live.'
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
  const weakList = getWeakestPhonemes(profile, 4);
  const autoDiff = selectAutoDifficulty(profile);

  return (
    <div className="space-y-5">
      {/* Main Continuous Practice Stage */}
      <div className="overflow-hidden rounded-3xl border border-[#E7DFD3] bg-white shadow-[0_8px_28px_rgba(11,26,51,0.05)]">
        {/* Top live status strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE7DA] bg-[#FBF6EE]/70 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-extrabold ${
                fsmState === 'LISTENING'
                  ? 'bg-emerald-100 text-emerald-800'
                  : fsmState === 'ANALYZING' || fsmState === 'CALIBRATING'
                    ? 'bg-blue-100 text-blue-800'
                    : fsmState === 'ERROR'
                      ? 'bg-red-100 text-red-800'
                      : 'bg-white text-[#0B1A33] border border-[#E7DFD3]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  fsmState === 'LISTENING'
                    ? 'animate-pulse bg-emerald-500'
                    : fsmState === 'ANALYZING'
                      ? 'bg-blue-500'
                      : 'bg-slate-400'
                }`}
              />
              {getStateLabel(fsmState, uiLang)}
            </span>

            <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#64748B] border border-[#E7DFD3]">
              {DIFF_LABEL[autoDiff]}
            </span>

            {sessionId && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF4FF] px-2.5 py-0.5 text-[11px] font-bold text-[#165DFC]">
                <Activity className="h-3 w-3" /> Kelas Live
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px] font-semibold text-[#64748B]">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            <span>Audio 100% lokal</span>
          </div>
        </div>

        {/* Active Sentence Display */}
        <div className="p-5 sm:p-6">
          {exercise && (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                  {exercise.topic}
                </span>
                <div className="ml-auto flex flex-wrap items-center gap-1">
                  {exercise.targetPhonemes.map((tp) => (
                    <button
                      key={tp}
                      type="button"
                      onClick={() => {
                        setSelectedIpa(tp);
                        setStudioTab('articulation');
                      }}
                      className="rounded-full bg-[#FFF3EB] px-2 py-0.5 font-mono text-[11px] font-bold text-[#B94100] hover:bg-[#FF6B1A] hover:text-white transition"
                      title="Lihat panduan artikulasi bunyi ini"
                    >
                      /{tp}/
                    </button>
                  ))}
                </div>
              </div>

              <p
                lang={exercise.language}
                className="font-sans text-2xl font-black leading-snug tracking-tight text-[#0B1A33] sm:text-3xl"
              >
                {exercise.text}
              </p>

              <p className="mt-2 text-sm text-[#64748B]">
                {uiLang === 'en'
                  ? exercise.translationEn
                  : uiLang === 'de'
                    ? exercise.translationDe
                    : exercise.translationId}
              </p>
            </>
          )}

          {/* Live mic energy meter */}
          {isActive && (
            <div className="mt-4 flex items-center gap-3">
              <Mic className="h-4 w-4 shrink-0 text-[#FF6B1A]" />
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#EFE7DA]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-[#FF6B1A] transition-all duration-75"
                  style={{ width: `${micMeterPct}%` }}
                />
              </div>
              <span className="w-12 text-right font-mono text-[11px] font-bold tabular-nums text-[#64748B]">
                {Math.round(micLevelDb)} dB
              </span>
            </div>
          )}

          {/* Local phoneme model progress bar (lazy-loaded on demand) */}
          {(modelStatus.phase === 'loading_runtime' ||
            modelStatus.phase === 'loading_model' ||
            modelStatus.phase === 'fallback_wasm') && (
            <div className="mt-4 rounded-2xl border border-blue-200 bg-blue-50/70 p-3">
              <div className="mb-1 flex items-center justify-between text-xs font-bold text-blue-900">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {modelStatus.message}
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

          {/* Primary controls */}
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {!isActive && fsmState !== 'PAUSED' ? (
              <button
                type="button"
                onClick={() => void startLiveSession()}
                className="nola-btn-primary inline-flex min-h-[44px] items-center gap-2 px-6"
              >
                <Mic className="h-4 w-4" />
                <span>Mulai Sesi Live Adaptif</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handlePauseToggle}
                  className="inline-flex h-11 items-center gap-1.5 rounded-full border border-[#0B1A33] bg-white px-4 text-xs font-extrabold text-[#0B1A33] hover:bg-[#FBF6EE]"
                >
                  {fsmState === 'PAUSED' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                  <span>{fsmState === 'PAUSED' ? 'Lanjutkan' : 'Jeda'}</span>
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
                  <SkipForward className="h-4 w-4" /> Lewati
                </button>
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex h-11 items-center gap-1.5 rounded-full bg-red-600 px-4 text-xs font-extrabold text-white hover:bg-red-700"
                >
                  <Square className="h-3.5 w-3.5" /> Berhenti
                </button>
              </>
            )}

            {/* Reference Supertonic 3 INT8 MP3 button */}
            <div className="ml-auto flex items-center gap-1.5">
              <div className="flex rounded-full border border-[#E7DFD3] bg-[#FBF6EE] p-0.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setVoiceGender('female')}
                  className={`rounded-full px-2 py-1 ${voiceGender === 'female' ? 'bg-white text-[#0B1A33] shadow-2xs' : 'text-[#64748B]'}`}
                >
                  Cewek
                </button>
                <button
                  type="button"
                  onClick={() => setVoiceGender('male')}
                  className={`rounded-full px-2 py-1 ${voiceGender === 'male' ? 'bg-white text-[#0B1A33] shadow-2xs' : 'text-[#64748B]'}`}
                >
                  Cowok
                </button>
              </div>
              <button
                type="button"
                onClick={playReferenceAudio}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-white px-3.5 text-xs font-bold text-[#0B1A33] hover:bg-[#FFF3EB]"
              >
                <Volume2 className={`h-4 w-4 text-[#FF6B1A] ${playingSample ? 'animate-pulse' : ''}`} />
                <span>Contoh</span>
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="mt-4 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Backend badge */}
          <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#64748B]">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#FBF6EE] px-2.5 py-1">
              <Cpu className="h-3 w-3 text-[#165DFC]" />
              {modelStatus.phase === 'ready'
                ? `Model Fonem: ${modelStatus.backend?.toUpperCase()} (wav2vec2-espeak)`
                : modelStatus.phase === 'error'
                  ? 'Model fonem belum siap (DSP lokal tetap aktif)'
                  : 'Model fonem dimuat otomatis saat Mulai (opsional ~188–303 MB cache)'}
            </span>
            <span className="rounded-full bg-[#FBF6EE] px-2.5 py-1">
              DSP: {dspKind === 'rust_wasm' ? 'Rust/WASM' : 'TypeScript'}
            </span>
          </div>

          {/* Assessment Feedback Card */}
          {lastResult && (
            <div className="mt-5 space-y-3 rounded-2xl border border-[#E7DFD3] bg-[#FBF6EE]/60 p-4">
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-bold ${SUMMARY_COPY[lastResult.summaryKey].tone}`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4" />
                  {SUMMARY_COPY[lastResult.summaryKey].text}
                </span>
                {lastResult.sentenceScore !== null && (
                  <span className="font-mono text-sm font-black tabular-nums">
                    {Math.round(lastResult.sentenceScore * 100)}%
                  </span>
                )}
              </div>

              {/* Word & phoneme breakdown */}
              {lastResult.isPhonemeLevel && lastResult.words.some((w) => w.phonemes.length > 0) && (
                <div className="flex flex-wrap gap-2">
                  {lastResult.words.map((w, idx) => (
                    <div
                      key={`${w.word}-${idx}`}
                      className={`rounded-xl border px-2.5 py-1.5 ${
                        w.status === 'correct'
                          ? 'border-emerald-200 bg-emerald-50/70'
                          : w.status === 'uncertain'
                            ? 'border-slate-200 bg-white'
                            : 'border-amber-200 bg-amber-50'
                      }`}
                    >
                      <p className="text-xs font-extrabold text-[#0B1A33]">{w.word}</p>
                      <div className="mt-0.5 flex flex-wrap gap-0.5 font-mono text-[10px]">
                        {w.phonemes.map((ph, pIdx) => (
                          <button
                            key={`${ph.target}-${pIdx}`}
                            type="button"
                            onClick={() => {
                              setSelectedIpa(ph.target);
                              setStudioTab('articulation');
                            }}
                            title={ph.hint || `Target /${ph.target}/`}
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

              {/* Fluency & confidence telemetry */}
              <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-[#64748B]">
                <span>Keyakinan: {Math.round(lastResult.confidence * 100)}%</span>
                <span>Tempo: {lastResult.fluency.wordsPerMinute} kata/mnt</span>
                <span>Jeda: {lastResult.fluency.pauseCount}</span>
                <span>Kualitas Audio: {lastResult.audioQuality.flag}</span>
                <span>Latensi lokal: {lastResult.inferenceMs} ms</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Compact Adaptive Learner Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-[#E7DFD3] bg-white p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">Estimasi Level</p>
          <p className="mt-0.5 text-lg font-black tabular-nums text-[#0B1A33]">
            {Math.round(profile.abilityEstimate * 100)}%
          </p>
        </div>
        <div className="rounded-2xl border border-[#E7DFD3] bg-white p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">Latihan Selesai</p>
          <p className="mt-0.5 text-lg font-black tabular-nums text-[#0B1A33]">
            {profile.totalExercises}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E7DFD3] bg-white p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">Minimal Pairs</p>
          <p className="mt-0.5 text-lg font-black tabular-nums text-[#165DFC]">
            {profile.minimalPairAttempts > 0 ? `${Math.round(profile.minimalPairAccuracy * 100)}%` : '—'}
          </p>
        </div>
        <div className="rounded-2xl border border-[#E7DFD3] bg-white p-3.5">
          <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">Fokus Berikutnya</p>
          <p className="mt-0.5 truncate font-mono text-sm font-black text-[#B94100]">
            {weakList.length > 0 ? weakList.map((w) => `/${w.phoneme}/`).join(' ') : 'Seimbang'}
          </p>
        </div>
      </div>

      {/* Progressive Disclosure Studio Tabs (Vowel Space, 3D Articulation, Lip Camera, Minimal Pairs) */}
      <div className="space-y-3">
        <div
          role="tablist"
          aria-label="Alat visualisasi pelafalan"
          className="flex gap-1.5 overflow-x-auto rounded-full border border-[#E7DFD3] bg-white p-1 shadow-2xs"
        >
          {(
            [
              { id: 'vowel', label: 'Ruang Vokal', icon: Activity },
              { id: 'articulation', label: 'Artikulasi 3D/2D', icon: Box },
              { id: 'pairs', label: 'Minimal Pairs', icon: Layers },
              { id: 'lip', label: 'Kamera Bibir', icon: Camera },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = studioTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStudioTab(tab.id)}
                className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-extrabold transition ${
                  active ? 'bg-[#0B1A33] text-white' : 'text-[#64748B] hover:text-[#0B1A33]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {studioTab === 'vowel' && (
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
        )}

        {studioTab === 'articulation' && (
          <ArticulationViewer
            selectedIpa={selectedIpa}
            onSelectIpa={setSelectedIpa}
            cameraLipMetrics={cameraLipMetrics}
          />
        )}

        {studioTab === 'pairs' && (
          <MinimalPairsStudio
            language={language}
            onSelectContrastPhoneme={(ipa) => setSelectedIpa(ipa)}
            onPracticePairResult={(correct) => {
              const next = updateMinimalPairOutcome(profileRef.current, correct);
              profileRef.current = next;
              setProfile(next);
              saveLearnerProfile(next);
            }}
          />
        )}

        {studioTab === 'lip' && (
          <LipTrackerPanel onMetricsUpdate={setCameraLipMetrics} />
        )}
      </div>
    </div>
  );
}
