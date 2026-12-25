'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Sparkles,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  ClassroomDiagnosticsSnapshot,
  RemediationProposal,
} from '@/lib/pronunciation/types';
import type { LanguageCode } from '@/types';

interface ClassroomDiagnosticsPanelProps {
  sessionId: string;
  language: LanguageCode;
  /** Invoked ONLY when the teacher explicitly clicks Approve. */
  onApproveToWhiteboard: (proposal: RemediationProposal) => void;
}

export function ClassroomDiagnosticsPanel({
  sessionId,
  language,
  onApproveToWhiteboard,
}: ClassroomDiagnosticsPanelProps) {
  const [snapshot, setSnapshot] = useState<ClassroomDiagnosticsSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [proposal, setProposal] = useState<RemediationProposal | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchDiagnostics = useCallback(async () => {
    if (!sessionId) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(sessionId)}/pronunciation?language=${encodeURIComponent(language)}`,
        { credentials: 'include', cache: 'no-store' }
      );
      if (res.ok) {
        const data = (await res.json()) as ClassroomDiagnosticsSnapshot;
        setSnapshot(data);
      }
    } catch {
      // keep previous snapshot
    } finally {
      setLoading(false);
    }
  }, [sessionId, language]);

  useEffect(() => {
    void fetchDiagnostics();
    const timer = window.setInterval(() => void fetchDiagnostics(), 6000);
    return () => window.clearInterval(timer);
  }, [fetchDiagnostics]);

  const requestRemediationPlan = async (previousAttemptFailed = false) => {
    if (!snapshot) return;
    setPlanning(true);
    setNotice(null);
    try {
      const res = await fetch('/api/ai/board-agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          mode: 'remediation',
          sessionId,
          language,
          diagnostics: snapshot,
          previousAttemptFailed,
        }),
      });
      const data = (await res.json()) as { proposal?: RemediationProposal; error?: string };
      if (!res.ok || !data.proposal) {
        throw new Error(data.error || 'Gagal menyusun usulan remediasi.');
      }
      setProposal(data.proposal);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal terhubung ke planner ADK.');
    } finally {
      setPlanning(false);
    }
  };

  const handleApprove = () => {
    if (!proposal) return;
    onApproveToWhiteboard({
      ...proposal,
      stage: 'EXECUTE',
      approvedAt: new Date().toISOString(),
    });
    setNotice(`Materi remediasi /${proposal.targetPhonemes.join('/, /')}/ ditambahkan ke papan.`);
    setProposal(null);
  };

  const totalLearners = snapshot
    ? snapshot.abilityDistribution.developing +
      snapshot.abilityDistribution.steady +
      snapshot.abilityDistribution.proficient
    : 0;

  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 font-extrabold text-[#0B1A33]">
          <Activity className="h-3.5 w-3.5 text-[#FF6B1A]" />
          Diagnostik Pelafalan
        </span>
        <button
          type="button"
          onClick={() => void fetchDiagnostics()}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded-full border border-[#E7DFD3] px-2.5 py-1 text-[10px] font-bold text-[#64748B] hover:text-[#0B1A33]"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          Segarkan
        </button>
      </div>

      {/* Compact privacy banner */}
      <p className="rounded-xl bg-emerald-50 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-800">
        Hanya metadata anonim per fonem — audio & video siswa tetap 100% di perangkat siswa.
      </p>

      {/* Summary metrics */}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl border border-[#EFE7DA] bg-[#FBF6EE] p-2">
          <Users className="mx-auto mb-0.5 h-3.5 w-3.5 text-[#165DFC]" />
          <p className="text-sm font-black tabular-nums text-[#0B1A33]">
            {snapshot?.joinedParticipants ?? 0}
          </p>
          <p className="text-[10px] text-[#64748B]">Siswa</p>
        </div>
        <div className="rounded-xl border border-[#EFE7DA] bg-[#FBF6EE] p-2">
          <p className="text-sm font-black tabular-nums text-[#0B1A33]">
            {snapshot?.completedEvents ?? 0}
          </p>
          <p className="text-[10px] text-[#64748B]">Sampel</p>
        </div>
        <div className="rounded-xl border border-[#EFE7DA] bg-[#FBF6EE] p-2">
          <p className="text-sm font-black tabular-nums text-amber-700">
            {snapshot?.uncertainEvents ?? 0}
          </p>
          <p className="text-[10px] text-[#64748B]">Ragu-ragu</p>
        </div>
      </div>

      {/* Ability distribution bar */}
      {totalLearners > 0 && snapshot && (
        <div>
          <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
            Distribusi Kemampuan
          </p>
          <div className="flex h-2.5 overflow-hidden rounded-full bg-[#EFE7DA]">
            <div
              className="bg-amber-400"
              style={{
                width: `${(snapshot.abilityDistribution.developing / totalLearners) * 100}%`,
              }}
              title="Perlu latihan"
            />
            <div
              className="bg-[#165DFC]"
              style={{
                width: `${(snapshot.abilityDistribution.steady / totalLearners) * 100}%`,
              }}
              title="Berkembang"
            />
            <div
              className="bg-emerald-500"
              style={{
                width: `${(snapshot.abilityDistribution.proficient / totalLearners) * 100}%`,
              }}
              title="Lancar"
            />
          </div>
        </div>
      )}

      {/* Phoneme heatmap list */}
      <div className="space-y-1.5">
        <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
          Peta Kesalahan Fonem ({language.toUpperCase()})
        </p>
        {snapshot && snapshot.phonemes.length > 0 ? (
          snapshot.phonemes.slice(0, 6).map((b) => {
            const pct = Math.round(b.errorRate * 100);
            const barColor =
              pct >= 50 ? 'bg-red-500' : pct >= 30 ? 'bg-amber-500' : 'bg-emerald-500';
            return (
              <div key={b.phoneme} className="rounded-xl border border-[#EFE7DA] bg-white p-2">
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-mono font-bold text-[#0B1A33]">/{b.phoneme}/</span>
                  <span className="font-bold tabular-nums text-[#475569]">
                    {pct}% salah ({b.errors}/{b.correct + b.errors})
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-[#F4EDE3]">
                  <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                </div>
                {b.deltaImprovement !== null && (
                  <p
                    className={`mt-1 text-[10px] font-bold ${
                      b.deltaImprovement > 0 ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    Uji transfer: {b.deltaImprovement > 0 ? 'Membaik' : 'Belum berubah'} (
                    {b.deltaImprovement > 0 ? '+' : ''}
                    {Math.round(b.deltaImprovement * 100)} poin)
                  </p>
                )}
              </div>
            );
          })
        ) : (
          <p className="rounded-xl border border-dashed border-[#E7DFD3] p-3 text-center text-[11px] text-[#64748B]">
            Belum ada data pelafalan siswa di sesi ini.
          </p>
        )}
      </div>

      {/* ADK Remediation action */}
      <button
        type="button"
        onClick={() => void requestRemediationPlan(false)}
        disabled={planning || !snapshot}
        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-[#0B1A33] px-3 text-xs font-extrabold text-white hover:bg-[#1E293B] disabled:opacity-50"
      >
        {planning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-[#FF6B1A]" />}
        <span>Usulkan Remediasi (ADK)</span>
      </button>

      {notice && (
        <p className="rounded-xl bg-[#FFF3EB] px-2.5 py-1.5 text-[11px] font-semibold text-[#B94100]">
          {notice}
        </p>
      )}

      {/* Human-in-the-loop teacher approval preview */}
      {proposal && (
        <div className="space-y-2 rounded-2xl border-2 border-[#FF6B1A] bg-[#FFF3EB]/60 p-3">
          <div className="flex items-center justify-between">
            <span className="rounded-full bg-[#FF6B1A] px-2 py-0.5 text-[10px] font-extrabold text-white">
              Menunggu Persetujuan Guru
            </span>
            <span className="text-[10px] font-bold text-[#64748B]">
              {proposal.source === 'adk' ? `ADK (${proposal.model})` : 'Rule-based'}
            </span>
          </div>
          <p className="font-bold text-[#0B1A33]">{proposal.whiteboardTitle}</p>
          <p className="text-[11px] leading-snug text-[#334155]">{proposal.diagnosisSummary}</p>
          <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-xl bg-white p-2 font-sans text-[11px] text-[#0B1A33]">
            {proposal.whiteboardBody}
          </pre>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleApprove}
              className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-full bg-emerald-600 text-[11px] font-extrabold text-white hover:bg-emerald-700"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Setujui & Pasang
            </button>
            <button
              type="button"
              onClick={() => setProposal(null)}
              className="inline-flex h-8 items-center justify-center gap-1 rounded-full border border-[#E7DFD3] bg-white px-3 text-[11px] font-bold text-[#475569]"
            >
              <XCircle className="h-3.5 w-3.5" /> Tolak
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
