'use client';

import Link from 'next/link';
import { ArrowLeft, Terminal } from 'lucide-react';
import { ManajemenShell } from '@/components/manajemen/ManajemenShell';
import { JsSandboxPanel } from '@/components/manajemen/JsSandboxPanel';

export default function ManajemenScriptingPage() {
  return (
    <ManajemenShell>
      {({ overview, reloadOverview }) => (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Terminal className="h-5 w-5 text-[#FF6B1A]" aria-hidden="true" />
                <h1 className="font-sans text-2xl font-black tracking-tight text-[#0B1A33]">
                  AI Agent &amp; JS Sandbox Scripting
                </h1>
              </div>
              <p className="mt-0.5 text-sm text-[#64748B]">
                Buat banyak akun Guru, Siswa{overview.actor.isSuperAdmin ? ', Admin,' : ''} atau Kelas sekaligus dengan eksekusi terisolasi dan cepat.
              </p>
            </div>
            <Link
              href="/app/manajemen"
              className="nola-btn-secondary !min-h-10 !px-4 !text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kembali ke Ringkasan</span>
            </Link>
          </div>

          <JsSandboxPanel
            isSuperAdmin={overview.actor.isSuperAdmin}
            onSuccess={reloadOverview}
          />
        </div>
      )}
    </ManajemenShell>
  );
}
