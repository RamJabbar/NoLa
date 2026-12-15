'use client';

import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  Bot,
  GraduationCap,
  ShieldCheck,
  Terminal,
  Users,
} from 'lucide-react';
import { ManajemenShell } from '@/components/manajemen/ManajemenShell';

export default function ManajemenOverviewPage() {
  return (
    <ManajemenShell>
      {({ overview }) => {
        const isSuperAdmin = overview.actor.isSuperAdmin;

        const metricCards = [
          {
            href: '/app/manajemen/guru',
            label: 'Total Guru',
            value: overview.counts.teachers,
            hint: 'Kelola & tambah akun guru (EN / ID / DE)',
            icon: GraduationCap,
            badgeClass: 'bg-[#FFF3EB] text-[#FF6B1A]',
          },
          {
            href: '/app/manajemen/siswa',
            label: 'Total Siswa',
            value: overview.counts.students,
            hint: 'Kelola & tambah akun siswa berdasarkan NIS',
            icon: Users,
            badgeClass: 'bg-[#EEF4FF] text-[#165DFC]',
          },
          {
            href: '/app/manajemen/kelas',
            label: 'Total Kelas',
            value: overview.counts.classes,
            hint: 'Kelola kelas & kode gabung otomatis',
            icon: BookOpen,
            badgeClass: 'bg-[#F7F1E6] text-[#0B1A33]',
          },
          ...(isSuperAdmin
            ? [
                {
                  href: '/app/manajemen/admin',
                  label: 'Total Admin & Superadmin',
                  value: overview.counts.admins,
                  hint: `Superadmin tetap ${overview.superadminCount}/${overview.maxSuperadminCount} akun`,
                  icon: ShieldCheck,
                  badgeClass: 'bg-[#0B1A33] text-[#FF6B1A]',
                },
              ]
            : []),
        ];

        return (
          <div className="space-y-6">
            <div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-black uppercase tracking-wider ${
                  isSuperAdmin
                    ? 'bg-[#0B1A33] text-[#FF6B1A]'
                    : 'border border-[#BFDBFE] bg-[#EEF4FF] text-[#165DFC]'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {isSuperAdmin ? 'Console Superadmin' : 'Portal Admin'}
              </span>
              <h1 className="mt-3 font-sans text-2xl font-black tracking-tight text-[#0B1A33] sm:text-3xl">
                Selamat datang, {overview.actor.name}
              </h1>
              <p className="mt-1 text-sm text-[#64748B]">
                Pilih menu di sidebar sebelah kiri untuk mengelola setiap entitas secara terpisah dan rapi.
              </p>
            </div>

            {/* Clean Navigation Cards */}
            <div className="grid gap-4 sm:grid-cols-2">
              {metricCards.map(({ href, label, value, hint, icon: Icon, badgeClass }) => (
                <Link
                  key={href}
                  href={href}
                  className="nola-card-interactive group flex items-center gap-4 p-5"
                >
                  <span
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${badgeClass}`}
                  >
                    <Icon className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
                      {label}
                    </p>
                    <p className="text-2xl font-black text-[#0B1A33] tabular-nums">{value}</p>
                    <p className="mt-0.5 text-xs text-[#64748B]">{hint}</p>
                  </div>
                  <ArrowRight
                    className="h-5 w-5 shrink-0 text-[#64748B] transition-transform group-hover:translate-x-1 group-hover:text-[#FF6B1A]"
                    aria-hidden="true"
                  />
                </Link>
              ))}
            </div>

            {/* Direct CTA Card to Dedicated AI & Scripting Page */}
            <div className="nola-card flex flex-wrap items-center justify-between gap-4 border-2 border-[#0B1A33] bg-white p-6">
              <div className="flex items-start gap-3.5">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0B1A33] text-[#FF6B1A]">
                  <Bot className="h-6 w-6" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-[#0B1A33]">
                    Butuh buat ratusan akun atau kelas secara cepat?
                  </h2>
                  <p className="mt-0.5 max-w-xl text-xs leading-relaxed text-[#64748B]">
                    Gunakan halaman khusus <strong>AI &amp; Scripting (JS Sandbox)</strong> untuk menulis atau menyuruh AI Agent membuat banyak akun Guru, Siswa{isSuperAdmin ? ', Admin,' : ''} maupun Kelas dalam hitungan milidetik.
                  </p>
                </div>
              </div>

              <Link href="/app/manajemen/scripting" className="nola-btn-primary">
                <Terminal className="h-4 w-4" aria-hidden="true" />
                <span>Buka Scripting AI</span>
              </Link>
            </div>
          </div>
        );
      }}
    </ManajemenShell>
  );
}
