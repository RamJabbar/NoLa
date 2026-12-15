'use client';

import { useState } from 'react';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Code2,
  Loader2,
  Play,
  Sparkles,
  Terminal,
} from 'lucide-react';

interface AgentReport {
  ok: boolean;
  script: string;
  logs: string[];
  summary: {
    totalOperations: number;
    created: number;
    skipped: number;
    errors: number;
  };
  results: Array<{ action: string; status: string; detail: string }>;
  durationMs: number;
}

interface JsSandboxPanelProps {
  isSuperAdmin: boolean;
  onSuccess?: () => Promise<void> | void;
}

export function JsSandboxPanel({ isSuperAdmin, onSuccess }: JsSandboxPanelProps) {
  const [agentPrompt, setAgentPrompt] = useState('');
  const [sandboxScript, setSandboxScript] = useState(
    `// Contoh JS Sandbox cepat — buat 10 akun siswa kelas 10A\nconst startNis = 20265001;\nfor (let i = 0; i < 10; i++) {\n  createStudent({\n    nama: \`Siswa \${pad(i + 1, 2)}\`,\n    kelas: "10A",\n    nis: String(startNis + i),\n    password: "siswa2026",\n  });\n}`
  );
  const [agentSummary, setAgentSummary] = useState<string | null>(null);
  const [agentReport, setAgentReport] = useState<AgentReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const quickPrompts = [
    ...(isSuperAdmin
      ? [
          {
            label: 'Buat 3 Admin (X, Y, Z)',
            text: 'Buatkan akun admin dengan nama X, Y, Z dan masing masing passwordnya 12836183',
          },
        ]
      : []),
    {
      label: 'Buat 30 Siswa 10A',
      text: 'Buatkan 30 akun siswa kelas 10A dari NIS 20261001 password siswa2026',
    },
    {
      label: 'Buat Guru EN (Alya, Bagas)',
      text: 'Buatkan akun guru bernama Alya, Bagas mapel EN password guru2026',
    },
    {
      label: 'Buat Kelas 11A & 11B',
      text: 'Buatkan kelas bernama Jerman 11A, Jerman 11B mapel DE',
    },
  ];

  const handlePlan = async () => {
    if (!agentPrompt.trim()) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await fetch('/api/admin/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ mode: 'plan', prompt: agentPrompt }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        plan?: { script: string; summary: string };
      };
      if (!res.ok || !data.plan) {
        setError(data.error ?? 'AI Agent gagal menyusun script.');
        return;
      }
      setSandboxScript(data.plan.script);
      setAgentSummary(data.plan.summary);
      setAgentReport(null);
    } catch {
      setError('Gagal terhubung ke server AI Agent.');
    } finally {
      setBusy(false);
    }
  };

  const handleRun = async (mode: 'run' | 'execute') => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const payload =
        mode === 'run'
          ? { mode: 'run', prompt: agentPrompt }
          : { mode: 'execute', script: sandboxScript };

      const res = await fetch('/api/admin/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        plan?: { script: string; summary: string } | null;
        report?: AgentReport;
      };
      if (!res.ok || !data.report) {
        setError(data.error ?? 'Gagal mengeksekusi script JS Sandbox.');
        return;
      }
      if (data.plan) {
        setSandboxScript(data.plan.script);
        setAgentSummary(data.plan.summary);
      }
      setAgentReport(data.report);
      setNotice(
        `Selesai dalam ${data.report.durationMs}ms: ${data.report.summary.created} dibuat, ${data.report.summary.skipped} dilewati, ${data.report.summary.errors} error.`
      );
      await onSuccess?.();
    } catch {
      setError('Gagal menjalankan script sandbox.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-red-300 bg-red-50 p-3.5 text-sm font-semibold text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 p-3.5 text-sm font-semibold text-emerald-800"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {/* AI Command Box */}
      <div className="nola-card p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#0B1A33] text-[#FF6B1A]">
              <Bot className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="text-base font-extrabold text-[#0B1A33]">
              Perintah AI Agent
            </h2>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-[#EBE3D9] bg-[#FBF6EE] px-3 py-1 font-mono text-[11px] font-bold text-[#0B1A33]">
            <Terminal className="h-3.5 w-3.5 text-[#165DFC]" aria-hidden="true" />
            node:vm · maks 500 ops
          </span>
        </div>

        <textarea
          rows={3}
          value={agentPrompt}
          onChange={(e) => setAgentPrompt(e.target.value)}
          placeholder='Contoh: "Buatkan akun admin dengan nama X, Y, Z dan masing masing passwordnya 12836183" atau "Buatkan 50 akun siswa kelas 10A dari NIS 20261001 password siswa2026"'
          className="w-full rounded-xl border-2 border-[#E7DFD3] bg-[#FBF6EE]/60 p-3 text-sm text-[#0B1A33] focus:border-[#165DFC] focus:bg-white focus:outline-none"
        />

        <div className="flex flex-wrap gap-2">
          {quickPrompts.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => setAgentPrompt(item.text)}
              className="inline-flex items-center gap-1 rounded-full border border-[#EBE3D9] bg-[#FBF6EE] px-3 py-1 text-xs font-bold text-[#0B1A33] transition-colors hover:border-[#FF6B1A] hover:bg-[#FFF3EB] hover:text-[#B94100]"
            >
              <Sparkles className="h-3 w-3 text-[#FF6B1A]" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => void handlePlan()}
            disabled={busy || !agentPrompt.trim()}
            className="nola-btn-secondary !min-h-10 !px-4 !text-sm"
          >
            <Code2 className="h-4 w-4 text-[#165DFC]" aria-hidden="true" />
            <span>Susun Script AI</span>
          </button>
          <button
            type="button"
            onClick={() => void handleRun('run')}
            disabled={busy || !agentPrompt.trim()}
            className="nola-btn-primary !min-h-10 !px-5 !text-sm"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Susun &amp; Jalankan Langsung</span>
          </button>
        </div>

        {agentSummary && (
          <p className="rounded-xl border border-[#BFDBFE] bg-[#EEF4FF] px-3.5 py-2 text-xs font-semibold text-[#1D4ED8]">
            Plan AI: {agentSummary}
          </p>
        )}
      </div>

      {/* JS Sandbox Editor Card */}
      <div className="nola-card p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[#0B1A33]">
              JS Sandbox Editor
            </h2>
            <p className="text-xs text-[#64748B]">
              Fungsi tersedia: <code className="font-mono">createTeacher</code>,{' '}
              <code className="font-mono">createStudent</code>,{' '}
              <code className="font-mono">createClass</code>
              {isSuperAdmin ? (
                <>
                  , <code className="font-mono">createAdmin</code>
                </>
              ) : null}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleRun('execute')}
            disabled={busy || !sandboxScript.trim()}
            className="nola-btn-primary !min-h-10 !px-4 !text-xs"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Jalankan Script Ini</span>
          </button>
        </div>

        <textarea
          rows={9}
          value={sandboxScript}
          onChange={(e) => setSandboxScript(e.target.value)}
          spellCheck={false}
          className="w-full rounded-2xl border-2 border-[#0B1A33] bg-[#0B1A33] p-4 font-mono text-xs leading-relaxed text-emerald-300 focus:outline-none"
        />

        {agentReport && (
          <div className="rounded-xl border border-[#EBE3D9] bg-[#FBF6EE] p-3.5 text-xs">
            <div className="flex flex-wrap items-center gap-4 font-bold text-[#0B1A33]">
              <span>Dibuat: {agentReport.summary.created}</span>
              <span>Dilewati: {agentReport.summary.skipped}</span>
              <span>Error: {agentReport.summary.errors}</span>
              <span className="ml-auto font-mono text-[#64748B]">{agentReport.durationMs}ms</span>
            </div>
            {agentReport.results.length > 0 && (
              <ul className="mt-2.5 max-h-40 space-y-1 overflow-y-auto text-[11px] text-[#4A5568]">
                {agentReport.results.slice(0, 30).map((item, idx) => (
                  <li key={idx}>
                    [{item.status.toUpperCase()}] {item.detail}
                  </li>
                ))}
                {agentReport.results.length > 30 && (
                  <li className="font-semibold">
                    ... dan {agentReport.results.length - 30} entitas lainnya.
                  </li>
                )}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
