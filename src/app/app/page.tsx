'use client';

import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  GraduationCap,
  Mic,
  Newspaper,
  QrCode,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';

export default function WorkspacePage() {
  const { messages: m } = useI18n();
  const studyLinks = [
    {
      href: '/app/dictionary',
      label: m.nav.dictionary,
      desc: '186+ entri trilingual ID / EN / DE siap offline',
      icon: BookOpen,
    },
    {
      href: '/app/speaking',
      label: m.nav.speaking,
      desc: 'Latihan membaca & koreksi per kata tanpa simpan audio',
      icon: Mic,
    },
    {
      href: '/app/mading',
      label: m.nav.mading,
      desc: 'Arsip materi baca-saja yang dipublikasikan guru',
      icon: Newspaper,
    },
  ];

  return (
    <div className="mx-auto max-w-5xl px-5 py-10 sm:px-10 sm:py-14">
      <div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#EBE3D9] bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#F25C05] shadow-2xs">
          <Sparkles className="h-3 w-3" aria-hidden="true" />
          NoLa App
        </span>
        <h1 className="mt-3 font-sans text-4xl font-black tracking-tight text-[#0F172A] sm:text-5xl">
          {m.landing.workspace}
        </h1>
        <p className="mt-2 max-w-xl text-sm text-[#64748B] sm:text-base">
          {m.landing.heroSubtitle}
        </p>
      </div>

      {/* Primary Role Entry */}
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Link
          href="/app/teacher"
          className="group flex items-center gap-4 rounded-2xl bg-[#F25C05] px-6 py-5 text-white shadow-[0_8px_24px_rgba(242,92,5,0.22)] transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#E05200]"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20">
            <GraduationCap aria-hidden="true" size={22} />
          </span>
          <span className="text-base font-extrabold sm:text-lg">
            {m.landing.startAsTeacher}
          </span>
          <ArrowRight
            aria-hidden="true"
            size={18}
            className="ml-auto shrink-0 transition-transform duration-150 group-hover:translate-x-1"
          />
        </Link>

        <Link
          href="/app/join"
          className="group flex items-center gap-4 rounded-2xl border border-[#EBE3D9] bg-white px-6 py-5 text-[#0F172A] shadow-xs transition-all duration-150 hover:-translate-y-0.5 hover:border-[#2563EB]/40 hover:bg-[#EFF6FF]/40"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0F172A] text-white transition-colors group-hover:bg-[#2563EB]">
            <QrCode aria-hidden="true" size={22} />
          </span>
          <span className="text-base font-extrabold sm:text-lg">
            {m.landing.joinAsStudent}
          </span>
          <ArrowRight
            aria-hidden="true"
            size={18}
            className="ml-auto shrink-0 text-[#64748B] transition-transform duration-150 group-hover:translate-x-1 group-hover:text-[#2563EB]"
          />
        </Link>
      </div>

      {/* Self-Study Tools */}
      <div className="mt-12">
        <h2 className="inline-block rounded-lg bg-[#FFF4EB] px-3 py-1 font-serif text-2xl italic text-[#EA580C]">
          {m.landing.selfStudy}
        </h2>
        <ul className="nola-card mt-3 divide-y divide-[#EBE3D9] overflow-hidden">
          {studyLinks.map(({ href, label, desc, icon: Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className="group flex min-h-16 items-center gap-4 px-5 py-4 transition-colors hover:bg-[#FAF5EE]"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#2563EB]">
                  <Icon aria-hidden="true" size={19} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-[#0F172A] group-hover:text-[#2563EB]">
                    {label}
                  </p>
                  <p className="text-xs text-[#64748B]">{desc}</p>
                </div>
                <ArrowRight
                  aria-hidden="true"
                  size={17}
                  className="ml-auto shrink-0 text-[#64748B] transition-transform duration-150 group-hover:translate-x-1 group-hover:text-[#2563EB]"
                />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
