'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  GraduationCap,
  Mic,
  Newspaper,
  QrCode,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';
import { ScrollReveal } from '@/components/MotionPrimitives';
import type { AdminSessionUser, StudentSessionUser, TeacherSessionUser } from '@/types';

export default function WorkspacePage() {
  const { lang, messages: m } = useI18n();
  const [teacher, setTeacher] = useState<TeacherSessionUser | null>(null);
  const [student, setStudent] = useState<StudentSessionUser | null>(null);
  const [admin, setAdmin] = useState<AdminSessionUser | null>(null);

  useEffect(() => {
    const syncAuth = async () => {
      try {
        const res = await fetch('/api/auth/me', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          teacher?: TeacherSessionUser | null;
          student?: StudentSessionUser | null;
          admin?: AdminSessionUser | null;
        };
        setTeacher(data.teacher ?? null);
        setStudent(data.student ?? null);
        setAdmin(data.admin ?? null);
      } catch {
        // Ignore offline check error
      }
    };
    void syncAuth();
    window.addEventListener('nola-auth-changed', syncAuth);
    return () => window.removeEventListener('nola-auth-changed', syncAuth);
  }, []);
  const studyCopy = {
    id: {
      dictDesc: '186+ entri trilingual ID / EN / DE siap offline',
      speakingDesc: 'Latihan membaca & koreksi per kata tanpa simpan audio',
      madingDesc: 'Arsip materi baca-saja yang dipublikasikan guru',
      teacherHint: 'Kelola kelas, papan suara live, kuis, dan materi',
      studentHint: 'Masuk kelas cepat lewat kode atau scan QR tanpa email',
    },
    en: {
      dictDesc: '186+ trilingual ID / EN / DE entries ready offline',
      speakingDesc: 'Reading practice & word-by-word feedback with zero stored audio',
      madingDesc: 'Read-only class material archive published by teachers',
      teacherHint: 'Manage classes, live voice whiteboard, quizzes, and materials',
      studentHint: 'Join any classroom fast via code or QR scan—no email required',
    },
    de: {
      dictDesc: '186+ dreisprachige ID / EN / DE-Einträge offline verfügbar',
      speakingDesc: 'Leseübung & wortgenaues Feedback ohne gespeicherte Audioaufnahmen',
      madingDesc: 'Schreibgeschütztes Materialarchiv deiner Lehrkräfte',
      teacherHint: 'Klassen, Live-Sprachtafel, Quizze und Materialien verwalten',
      studentHint: 'Schnell per Code oder QR-Scan beitreten – ohne E-Mail',
    },
  }[lang];

  const studyLinks = [
    {
      href: '/app/dictionary',
      label: m.nav.dictionary,
      desc: studyCopy.dictDesc,
      icon: BookOpen,
      tone: 'bg-[#EEF4FF] text-[#165DFC]',
    },
    {
      href: '/app/speaking',
      label: m.nav.speaking,
      desc: studyCopy.speakingDesc,
      icon: Mic,
      tone: 'bg-[#FFF3EB] text-[#FF6B1A]',
    },
    {
      href: '/app/mading',
      label: m.nav.mading,
      desc: studyCopy.madingDesc,
      icon: Newspaper,
      tone: 'bg-[#EEF4FF] text-[#0B1A33]',
    },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-10 sm:py-14">
      <ScrollReveal>
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FF6B1A]/25 bg-[#FFF3EB] px-3.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#B94100] shadow-2xs">
            <Sparkles className="h-3.5 w-3.5 text-[#FF6B1A]" aria-hidden="true" />
            NoLa App
          </span>
          <h1 className="mt-2.5 font-sans text-3xl font-black tracking-tight text-[#0B1A33] sm:mt-3 sm:text-5xl">
            {m.landing.workspace}
          </h1>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-[#4A5568] sm:mt-2 sm:text-base">
            {m.landing.heroSubtitle}
          </p>
        </div>
      </ScrollReveal>

      {/* Primary Role Entry — routes cleanly according to single active account */}
      {admin ? (
        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          <ScrollReveal delay={50} className="h-full sm:col-span-2">
            <Link
              href="/app/manajemen"
              className="group relative flex h-full items-center gap-4 overflow-hidden rounded-[1.5rem] border-2 border-[#0B1A33] bg-[#0B1A33] px-6 py-6 text-white shadow-[0_6px_0_#FF6B1A] transition-all duration-200 hover:-translate-y-1 active:translate-y-0.5"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FF6B1A] text-white">
                <ShieldCheck aria-hidden="true" size={24} />
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-base font-extrabold sm:text-lg">
                  {admin.isSuperAdmin ? 'Superadmin' : 'Admin'} ({admin.name}) — Dasbor Manajemen
                </span>
                <span className="mt-0.5 block text-xs font-medium text-slate-300">
                  Kelola kelas, akun guru, siswa, admin, dan AI Agent JS Sandbox
                </span>
              </div>
              <ArrowRight aria-hidden="true" size={18} className="ml-auto shrink-0" />
            </Link>
          </ScrollReveal>
        </div>
      ) : teacher ? (
        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          <ScrollReveal delay={50} className="h-full sm:col-span-2">
            <Link
              href="/app/teacher"
              className="group relative flex h-full items-center gap-4 overflow-hidden rounded-[1.5rem] border-2 border-[#0B1A33] bg-gradient-to-br from-[#FF7B2E] via-[#FF6B1A] to-[#EA580C] px-6 py-6 text-white shadow-[inset_0_2px_0_rgba(255,255,255,0.34),0_6px_0_#0B1A33,0_14px_28px_rgba(255,107,26,0.24)] transition-all duration-200 hover:-translate-y-1 active:translate-y-0.5"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/25 bg-white/20 backdrop-blur-xs">
                <GraduationCap aria-hidden="true" size={24} />
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-base font-extrabold sm:text-lg">
                  {teacher.name} — {m.landing.startAsTeacher}
                </span>
                <span className="mt-0.5 block text-xs font-medium text-orange-50/90">
                  {studyCopy.teacherHint}
                </span>
              </div>
              <ArrowRight aria-hidden="true" size={18} className="ml-auto shrink-0" />
            </Link>
          </ScrollReveal>
        </div>
      ) : student ? (
        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          <ScrollReveal delay={50} className="h-full sm:col-span-2">
            <Link
              href={
                student.classCode
                  ? `/app/class/${encodeURIComponent(student.classCode)}`
                  : '/app/join'
              }
              className="nola-card-interactive group flex h-full items-center gap-4 px-6 py-6 text-[#0B1A33]"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#165DFC] text-white">
                <User aria-hidden="true" size={24} />
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-base font-extrabold group-hover:text-[#165DFC] sm:text-lg">
                  {student.nickname} —{' '}
                  {student.classCode
                    ? `${m.nav.joinClass} (${student.classCode})`
                    : m.landing.joinAsStudent}
                </span>
                <span className="mt-0.5 block text-xs font-medium text-[#64748B]">
                  {studyCopy.studentHint}
                </span>
              </div>
              <ArrowRight aria-hidden="true" size={18} className="ml-auto shrink-0 text-[#64748B] group-hover:text-[#165DFC]" />
            </Link>
          </ScrollReveal>
        </div>
      ) : (
        <div className="mt-8 grid gap-5 sm:grid-cols-2">
          <ScrollReveal delay={50} className="h-full">
            <Link
              href="/app/login?role=teacher"
              className="group relative flex h-full items-center gap-4 overflow-hidden rounded-[1.5rem] border-2 border-[#0B1A33] bg-gradient-to-br from-[#FF7B2E] via-[#FF6B1A] to-[#EA580C] px-6 py-6 text-white shadow-[inset_0_2px_0_rgba(255,255,255,0.34),0_6px_0_#0B1A33,0_14px_28px_rgba(255,107,26,0.24)] transition-all duration-200 hover:-translate-y-1 hover:shadow-[inset_0_2px_0_rgba(255,255,255,0.4),0_8px_0_#0B1A33,0_18px_34px_rgba(255,107,26,0.3)] active:translate-y-0.5"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/25 bg-white/20 backdrop-blur-xs transition-transform duration-200 group-hover:scale-105 group-hover:-rotate-3">
                <GraduationCap aria-hidden="true" size={24} />
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-base font-extrabold sm:text-lg">
                  {m.landing.startAsTeacher}
                </span>
                <span className="mt-0.5 block text-xs font-medium text-orange-50/90">
                  {studyCopy.teacherHint}
                </span>
              </div>
              <ArrowRight
                aria-hidden="true"
                size={18}
                className="ml-auto shrink-0 transition-transform duration-200 group-hover:translate-x-1"
              />
            </Link>
          </ScrollReveal>

          <ScrollReveal delay={110} className="h-full">
            <Link
              href="/app/login?role=student"
              className="nola-card-interactive group flex h-full items-center gap-4 px-6 py-6 text-[#0B1A33]"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0B1A33] text-white transition-all duration-200 group-hover:scale-105 group-hover:rotate-3 group-hover:bg-[#165DFC]">
                <QrCode aria-hidden="true" size={24} />
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-base font-extrabold group-hover:text-[#165DFC] sm:text-lg">
                  {m.landing.joinAsStudent}
                </span>
                <span className="mt-0.5 block text-xs font-medium text-[#64748B]">
                  {studyCopy.studentHint}
                </span>
              </div>
              <ArrowRight
                aria-hidden="true"
                size={18}
                className="ml-auto shrink-0 text-[#64748B] transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[#165DFC]"
              />
            </Link>
          </ScrollReveal>
        </div>
      )}

      {/* Masuk Sebagai Manajemen (WAJIB Login Email & Password — Superadmin / Admin) */}
      {!admin && (
        <ScrollReveal delay={140}>
          <div className="mt-4">
            <Link
              href="/app/manajemen/login"
              className="nola-card-interactive group flex items-center gap-4 border-2 border-[#EBE3D9] bg-white/95 px-6 py-4 text-[#0B1A33]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFF3EB] text-[#FF6B1A] transition-colors group-hover:bg-[#FF6B1A] group-hover:text-white">
                <ShieldCheck aria-hidden="true" size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-sm font-extrabold sm:text-base group-hover:text-[#FF6B1A]">
                  {lang === 'de'
                    ? 'Als Management anmelden'
                    : lang === 'en'
                      ? 'Sign In as Management'
                      : 'Masuk Sebagai Manajemen'}
                </span>
                <span className="mt-0.5 block text-xs font-medium text-[#64748B]">
                  {lang === 'de'
                    ? 'Nur für Superadmin & Admin (E-Mail- & Passwort-Login erforderlich)'
                    : lang === 'en'
                      ? 'Superadmin & Admin portal (Email & Password login required)'
                      : 'Portal khusus Superadmin & Admin (Wajib login Email & Password)'}
                </span>
              </div>
              <ArrowRight
                aria-hidden="true"
                size={18}
                className="ml-auto shrink-0 text-[#64748B] transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[#FF6B1A]"
              />
            </Link>
          </div>
        </ScrollReveal>
      )}

      {/* Self-Study Tools */}
      <ScrollReveal delay={160}>
        <div className="mt-12">
          <h2 className="inline-block rounded-full border border-[#FF6B1A]/25 bg-[#FFF4EB] px-4 py-1 font-serif text-xl italic text-[#EA580C]">
            {m.landing.selfStudy}
          </h2>
          <ul className="nola-card mt-4 divide-y divide-[#E7DFD3] overflow-hidden">
            {studyLinks.map(({ href, label, desc, icon: Icon, tone }) => (
              <li key={href}>
                <Link
                  href={href}
                  className="group flex min-h-16 items-center gap-4 px-5 py-4 transition-colors hover:bg-[#FBF6EE]"
                >
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${tone} transition-transform duration-200 group-hover:scale-105`}>
                    <Icon aria-hidden="true" size={20} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-extrabold text-[#0B1A33] transition-colors group-hover:text-[#165DFC]">
                      {label}
                    </p>
                    <p className="text-xs text-[#64748B]">{desc}</p>
                  </div>
                  <ArrowRight
                    aria-hidden="true"
                    size={17}
                    className="ml-auto shrink-0 text-[#64748B] transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[#165DFC]"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </ScrollReveal>
    </div>
  );
}
