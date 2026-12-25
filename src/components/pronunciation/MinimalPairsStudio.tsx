'use client';

import { useState } from 'react';
import {
  Anchor,
  Clock,
  Crown,
  DoorClosed,
  DoorOpen,
  Droplets,
  HelpCircle,
  Home,
  Heart,
  KeyRound,
  Mic,
  PawPrint,
  Share2,
  Sparkles,
  Sun,
  Target,
  Volume2,
  Wheat,
} from 'lucide-react';
import { getSpeechLocale } from '@/lib/i18n';
import { getMinimalPairsForLanguage } from '@/lib/pronunciation/minimal-pairs';
import type { LanguageCode } from '@/types';

interface MinimalPairsStudioProps {
  language: LanguageCode;
  onSelectContrastPhoneme?: (ipa: string) => void;
  onPracticePairResult?: (correct: boolean) => void;
}

function renderVisualIcon(key: string) {
  const cls = 'h-8 w-8';
  switch (key) {
    case 'ship': return <Anchor className={cls} />;
    case 'sheep': return <Wheat className={cls} />;
    case 'home': return <Home className={cls} />;
    case 'door_out': return <DoorOpen className={cls} />;
    case 'cup_full': return <Droplets className={cls} />;
    case 'door': return <DoorClosed className={cls} />;
    case 'paw': return <PawPrint className={cls} />;
    case 'clock': return <Clock className={cls} />;
    case 'sparkle': return <Sparkles className={cls} />;
    case 'key': return <KeyRound className={cls} />;
    case 'target': return <Target className={cls} />;
    case 'sun': return <Sun className={cls} />;
    case 'share': return <Share2 className={cls} />;
    case 'heart': return <Heart className={cls} />;
    case 'crown': return <Crown className={cls} />;
    default: return <HelpCircle className={cls} />;
  }
}

export function MinimalPairsStudio({
  language,
  onSelectContrastPhoneme,
  onPracticePairResult,
}: MinimalPairsStudioProps) {
  const pairs = getMinimalPairsForLanguage(language);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [targetSide, setTargetSide] = useState<0 | 1>(0);
  const [detectedSide, setDetectedSide] = useState<0 | 1 | 'uncertain' | null>(null);
  const [listening, setListening] = useState(false);

  const safeIdx = selectedIdx < pairs.length ? selectedIdx : 0;
  const activePair = pairs[safeIdx];

  const speakWord = (word: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(word);
    u.lang = getSpeechLocale(language);
    u.rate = 0.85;
    window.speechSynthesis.speak(u);
  };

  const testMinimalPair = () => {
    if (!activePair || typeof window === 'undefined') return;
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string; confidence?: number }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        maxAlternatives: number;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string; confidence?: number }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
    };
    const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Ctor) {
      setDetectedSide('uncertain');
      return;
    }

    const rec = new Ctor();
    rec.lang = getSpeechLocale(language);
    rec.interimResults = false;
    rec.maxAlternatives = 3;
    setListening(true);
    setDetectedSide(null);

    rec.onresult = (ev) => {
      const alts: string[] = [];
      const first = ev.results?.[0];
      if (first) {
        for (let i = 0; i < first.length; i++) {
          alts.push(String(first[i].transcript || '').toLowerCase().trim());
        }
      }
      const w0 = activePair.pair[0].word.toLowerCase();
      const w1 = activePair.pair[1].word.toLowerCase();
      const hit0 = alts.some((a) => a === w0 || a.split(/\s+/).includes(w0));
      const hit1 = alts.some((a) => a === w1 || a.split(/\s+/).includes(w1));

      if (hit0 && !hit1) {
        setDetectedSide(0);
        onPracticePairResult?.(targetSide === 0);
      } else if (hit1 && !hit0) {
        setDetectedSide(1);
        onPracticePairResult?.(targetSide === 1);
      } else {
        // Honest abstention — never force a guess when ambiguous
        setDetectedSide('uncertain');
      }
    };
    rec.onerror = () => {
      setDetectedSide('uncertain');
      setListening(false);
    };
    rec.onend = () => setListening(false);
    rec.start();
  };

  if (!activePair) return null;

  return (
    <div className="rounded-2xl border border-[#E7DFD3] bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0B1A33]">
            Minimal Pairs Interaktif
          </h3>
          <p className="text-[11px] text-[#64748B]">
            Kontras bunyi yang mengubah makna — pasangan terverifikasi linguistik
          </p>
        </div>
        <span className="rounded-full bg-[#FFF3EB] px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-[#B94100]">
          {activePair.contrastLabel}
        </span>
      </div>

      {/* Pair chips */}
      <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1">
        {pairs.map((mp, idx) => (
          <button
            key={mp.id}
            type="button"
            onClick={() => {
              setSelectedIdx(idx);
              setTargetSide(0);
              setDetectedSide(null);
              onSelectContrastPhoneme?.(mp.contrastPhonemes[0]);
            }}
            className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold transition ${
              idx === safeIdx
                ? 'border-[#0B1A33] bg-[#0B1A33] text-white'
                : 'border-[#E7DFD3] bg-[#FBF6EE] text-[#0B1A33]'
            }`}
          >
            {mp.pair[0].word} / {mp.pair[1].word}
          </button>
        ))}
      </div>

      {/* Reactive meaning cards */}
      <div className="grid grid-cols-2 gap-3">
        {activePair.pair.map((item, idx) => {
          const side = idx as 0 | 1;
          const isTarget = targetSide === side;
          const isMatched = detectedSide === side;
          const isWrongMatch = detectedSide !== null && detectedSide !== 'uncertain' && isMatched && !isTarget;
          return (
            <button
              key={item.word}
              type="button"
              onClick={() => {
                setTargetSide(side);
                setDetectedSide(null);
                onSelectContrastPhoneme?.(item.targetVowelOrConsonant);
              }}
              className={`relative flex flex-col items-center rounded-2xl border-2 p-4 text-center transition ${
                isWrongMatch
                  ? 'border-amber-500 bg-amber-50'
                  : isMatched && isTarget
                    ? 'border-emerald-500 bg-emerald-50'
                    : isTarget
                      ? 'border-[#FF6B1A] bg-[#FFF3EB]/60'
                      : 'border-[#E7DFD3] bg-[#FBF6EE] hover:border-[#0B1A33]/30'
              }`}
            >
              <div
                className={`mb-2 flex h-14 w-14 items-center justify-center rounded-2xl ${
                  isMatched && isTarget
                    ? 'bg-emerald-500 text-white'
                    : isWrongMatch
                      ? 'bg-amber-500 text-white'
                      : 'bg-white text-[#0B1A33] shadow-xs'
                }`}
              >
                {renderVisualIcon(item.visualKey)}
              </div>
              <p className="text-lg font-black text-[#0B1A33]">{item.word}</p>
              <p className="font-mono text-xs text-[#165DFC]">{item.ipa}</p>
              <p className="mt-1 text-[11px] font-medium text-[#64748B]">{item.meaningId}</p>
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  speakWord(item.word);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.stopPropagation();
                    speakWord(item.word);
                  }
                }}
                className="mt-2 inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-[#0B1A33] shadow-2xs hover:bg-[#0B1A33] hover:text-white"
              >
                <Volume2 className="h-3 w-3" /> Dengar
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-[#475569]">{activePair.tipId}</p>
        <button
          type="button"
          onClick={testMinimalPair}
          disabled={listening}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#165DFC] px-4 text-xs font-extrabold text-white transition hover:bg-[#0F4CD4] disabled:opacity-60"
        >
          <Mic className="h-3.5 w-3.5" />
          <span>{listening ? 'Mendengarkan...' : `Uji "${activePair.pair[targetSide].word}"`}</span>
        </button>
      </div>

      {detectedSide !== null && (
        <div
          className={`mt-2.5 rounded-xl px-3 py-2 text-xs font-semibold ${
            detectedSide === targetSide
              ? 'bg-emerald-50 text-emerald-800'
              : detectedSide === 'uncertain'
                ? 'bg-slate-100 text-slate-700'
                : 'bg-amber-50 text-amber-900'
          }`}
        >
          {detectedSide === targetSide &&
            `Tepat! Terdengar seperti "${activePair.pair[targetSide].word}" (${activePair.pair[targetSide].meaningId}).`}
          {detectedSide === 'uncertain' &&
            'Belum yakin membedakan kontras — coba ucapkan ulang lebih dekat ke mikrofon (sistem tidak memaksakan tebakan).'}
          {detectedSide !== 'uncertain' &&
            detectedSide !== targetSide &&
            `Hampir! Terdengar lebih dekat ke "${activePair.pair[detectedSide].word}" (${activePair.pair[detectedSide].meaningId}), bukan "${activePair.pair[targetSide].word}".`}
        </div>
      )}
    </div>
  );
}
