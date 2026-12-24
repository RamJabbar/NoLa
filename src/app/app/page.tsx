'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  GraduationCap,
  LayoutDashboard,
  Newspaper,
  QrCode,
  ShieldCheck,
  Sparkles,
  Trophy,
  User,
} from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';
import { ScrollReveal } from '@/components/MotionPrimitives';
import type { AdminSessionUser, StudentSessionUser, TeacherSessionUser } from '@/types';

export default function WorkspacePage() {
  const { lang, messages: m } = useI18n();
  const [authReady, setAuthReady] = useState(false);
  const [teacher, setTeacher] = useState<TeacherSessionUser | null>(null);
  const [student, setStudent] = useState<StudentSessionUser | null>(null);
  const [admin, setAdmin] = useState<AdminSessionUser | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const syncAuth = async (reset = false) => {
      const reqId = ++reqIdRef.current;
      if (reset) {
        setAuthReady(false);
        setTeacher(null);
        setStudent(null);
        setAdmin(null);
      }
      try {
        const res = await fetch('/api/auth/me', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (reqId !== reqIdRef.current) return;
        if (!res.ok) return;
        const data = (await res.json()) as {
          role?: string | null;
          teacher?: TeacherSessionUser | null;
          student?: StudentSessionUser | null;
          admin?: AdminSessionUser | null;
        };
        if (reqId !== reqIdRef.current) return;
        const role = data.role ?? (data.admin ? data.admin.role : data.teacher ? 'teacher' : data.student ? 'student' : null);
        if (role === 'admin' || role === 'superadmin') {
          setAdmin(data.admin ?? null);
          setTeacher(null);
          setStudent(null);
        } else if (role === 'teacher') {
          setTeacher(data.teacher ?? null);
          setStudent(null);
          setAdmin(null);
        } else if (role === 'student') {
          setStudent(data.student ?? null);
          setTeacher(null);
          setAdmin(null);
        } else {
          setTeacher(null);
          setStudent(null);
          setAdmin(null);
        }
      } catch {
        // Ignore offline check error
      } finally {
        if (reqId === reqIdRef.current) {
          setAuthReady(true);
        }
      }
    };
    void syncAuth(false);
    const onAuthChanged = () => void syncAuth(true);
    window.addEventListener('nola-auth-changed', onAuthChanged);
    return () => window.removeEventListener('nola-auth-changed', onAuthChanged);
  }, []);

  const copy = {
    id: {
      dictDesc: '186+ entri trilingual ID / EN / DE siap offline',
      speakingDesc: 'Latihan membaca & koreksi per kata tanpa simpan audio',
      madingDesc: 'Arsip materi baca-saja yang dipublikasikan guru',
      teacherHint: 'Kelola kelas, papan suara live, kuis, dan materi',
      studentHint: 'Masuk atau daftar akun siswa (NIS / Email) untuk ikut banyak kelas & simpan progres',
      teacherClassesTitle: 'Kelas Saya',
      teacherClassesDesc: 'Buka kelas aktif, papan tulis live, dan sesi belajar',
      teacherChallengesDesc: 'Buat & bagikan tantangan kosakata atau kalimat ke kelas',
      teacherProgressTitle: 'Dasbor Progres',
      teacherProgressDesc: 'Pantau analitik kelas, skor siswa, & kata yang sering salah',
      studentClassTitle: 'Kelasku',
      studentClassDesc: 'Masuk ke papan tulis live dan aktivitas kelas aktif',
      studentChallengesDesc: 'Kerjakan tugas kelas & kumpulkan poin pengalaman',
      studentProfileTitle: 'Profil & Progres',
      studentProfileDesc: 'Lihat level, total poin, dan riwayat belajarmu',
    },
    en: {
      dictDesc: '186+ trilingual ID / EN / DE entries ready offline',
      speakingDesc: 'Reading practice & word-by-word feedback with zero stored audio',
      madingDesc: 'Read-only class material archive published by teachers',
      teacherHint: 'Manage classes, live voice whiteboard, quizzes, and materials',
      studentHint: 'Sign in or create a student account (NIS / Email) to join multiple classes & save progress',
      teacherClassesTitle: 'My Classes',
      teacherClassesDesc: 'Open your classes, live whiteboard, and active sessions',
      teacherChallengesDesc: 'Create & share vocabulary or speaking challenges',
      teacherProgressTitle: 'Progress Dashboard',
      teacherProgressDesc: 'Review class analytics, student scores, & missed words',
      studentClassTitle: 'My Class',
      studentClassDesc: 'Open your live whiteboard and classroom activities',
      studentChallengesDesc: 'Complete class assignments & earn experience points',
      studentProfileTitle: 'Profile & Progress',
      studentProfileDesc: 'View your level, points, and learning history',
    },
    de: {
      dictDesc: '186+ dreisprachige ID / EN / DE-Einträge offline verfügbar',
      speakingDesc: 'Leseübung & wortgenaues Feedback ohne gespeicherte Audioaufnahmen',
      madingDesc: 'Schreibgeschütztes Materialarchiv deiner Lehrkräfte',
      teacherHint: 'Klassen, Live-Sprachtafel, Quizze und Materialien verwalten',
      studentHint: 'Schülerkonto (NIS / E-Mail) anmelden oder erstellen für mehrere Klassen & Fortschritt',
      teacherClassesTitle: 'Meine Klassen',
      teacherClassesDesc: 'Aktive Klassen, Live-Tafel und Lernsitzungen öffnen',
      teacherChallengesDesc: 'Aufgaben erstellen & mit deinen Klassen teilen',
      teacherProgressTitle: 'Fortschritts-Dashboard',
      teacherProgressDesc: 'Klassenanalysen, Ergebnisse & schwierige Wörter prüfen',
      studentClassTitle: 'Meine Klasse',
      studentClassDesc: 'Live-Tafel und aktuelle Klassenaktivitäten öffnen',
      studentChallengesDesc: 'Klassenaufgaben lösen & Erfahrungspunkte sammeln',
      studentProfileTitle: 'Profil & Fortschritt',
      studentProfileDesc: 'Level, Punkte und deinen Lernverlauf ansehen',
    },
  }[lang];

  const studyLinks = [
    {
      href: '/app/dictionary',
      label: m.nav.dictionary,
      desc: copy.dictDesc,
      icon: BookOpen,
      tone: 'bg-[#EEF4FF] text-[#165DFC]',
    },
    {
      href: '/app/mading',
      label: m.nav.mading,
      desc: copy.madingDesc,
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

      {/* Primary Role Entry — waits for /api/auth/me so stale/wrong role cards never flash */}
      {!authReady ? (
        <div className="mt-8 grid gap-4 md:grid-cols-3" aria-busy="true">
          <div className="h-44 animate-pulse rounded-[1.5rem] border border-[#E7DFD3] bg-white/70" />
          <div className="h-44 animate-pulse rounded-[1.5rem] border border-[#E7DFD3] bg-white/70" />
          <div className="h-44 animate-pulse rounded-[1.5rem] border border-[#E7DFD3] bg-white/70" />
        </div>
      ) : admin ? (
        <div className="mt-6 grid gap-4 sm:mt-8 sm:grid-cols-2 sm:gap-5">
          <ScrollReveal delay={50} className="h-full sm:col-span-2">
            <Link
              href="/app/manajemen"
              className="group relative flex h-full items-center gap-4 overflow-hidden rounded-[1.5rem] border-2 border-[#0B1A33] bg-[#0B1A33] px-5 py-5 text-white shadow-[0_6px_0_#FF6B1A] transition-[transform,box-shadow] duration-200 hover:-translate-y-1 active:translate-y-0.5 sm:px-6 sm:py-6"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#FF6B1A] text-white">
                <ShieldCheck aria-hidden="true" size={24} />
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-base font-extrabold sm:text-lg">
                  {admin.isSuperAdmin ? 'Superadmin' : 'Admin'} ({admin.name}) —{' '}
                  {lang === 'de'
                    ? 'Verwaltungskonsole'
                    : lang === 'en'
                      ? 'Management Console'
                      : 'Dasbor Manajemen'}
                </span>
                <span className="mt-0.5 block text-xs font-medium text-slate-300">
                  {lang === 'de'
                    ? 'Klassen, Lehrkräfte, Schüler, Admins und AI Agent verwalten'
                    : lang === 'en'
                      ? 'Manage classes, teachers, students, admins, and AI Agent sandbox'
                      : 'Kelola kelas, akun guru, siswa, admin, dan AI Agent JS Sandbox'}
                </span>
              </div>
              <ArrowRight aria-hidden="true" size={18} className="ml-auto shrink-0" />
            </Link>
          </ScrollReveal>
        </div>
      ) : teacher ? (
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          <ScrollReveal delay={50} className="h-full">
            <Link
              href="/app/teacher"
              className="group relative flex h-full flex-col justify-between gap-4 overflow-hidden rounded-[1.5rem] border-2 border-[#0B1A33] bg-gradient-to-br from-[#FF7B2E] via-[#FF6B1A] to-[#EA580C] p-5 text-white shadow-[inset_0_2px_0_rgba(255,255,255,0.34),0_6px_0_#0B1A33,0_14px_28px_rgba(255,107,26,0.24)] transition-all duration-200 hover:-translate-y-1 hover:shadow-[inset_0_2px_0_rgba(255,255,255,0.4),0_8px_0_#0B1A33,0_18px_34px_rgba(255,107,26,0.3)] active:translate-y-0.5"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/25 bg-white/20 backdrop-blur-xs transition-transform duration-200 group-hover:scale-105 group-hover:-rotate-3">
                  <LayoutDashboard aria-hidden="true" size={22} />
                </span>
                <span className="max-w-[9rem] truncate rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-bold text-white">
                  {teacher.name}
                </span>
              </div>
              <div>
                <span className="block text-base font-extrabold sm:text-lg">
                  {copy.teacherClassesTitle}
                </span>
                <span className="mt-1 block text-xs font-medium leading-relaxed text-orange-50/90">
                  {copy.teacherClassesDesc}
                </span>
              </div>
              <div className="flex items-center justify-end">
                <ArrowRight
                  aria-hidden="true"
                  size={18}
                  className="transition-transform duration-200 group-hover:translate-x-1"
                />
              </div>
            </Link>
          </ScrollReveal>

          <ScrollReveal delay={90} className="h-full">
            <Link
              href="/app/teacher/challenges"
              className="nola-card-interactive group flex h-full flex-col justify-between gap-4 p-5 text-[#0B1A33]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFF3EB] text-[#FF6B1A] transition-transform duration-200 group-hover:scale-105">
                <Trophy aria-hidden="true" size={22} />
              </span>
              <div>
                <span className="block text-base font-extrabold group-hover:text-[#165DFC] sm:text-lg">
                  {m.nav.challenges}
                </span>
                <span className="mt-1 block text-xs font-medium leading-relaxed text-[#64748B]">
                  {copy.teacherChallengesDesc}
                </span>
              </div>
              <div className="flex items-center justify-end">
                <ArrowRight
                  aria-hidden="true"
                  size={18}
                  className="text-[#64748B] transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[#165DFC]"
                />
              </div>
            </Link>
          </ScrollReveal>

          <ScrollReveal delay={130} className="h-full">
            <Link
              href="/app/teacher/dashboard"
              className="nola-card-interactive group flex h-full flex-col justify-between gap-4 p-5 text-[#0B1A33]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#EEF4FF] text-[#165DFC] transition-transform duration-200 group-hover:scale-105">
                <BarChart3 aria-hidden="true" size={22} />
              </span>
              <div>
                <span className="block text-base font-extrabold group-hover:text-[#165DFC] sm:text-lg">
                  {copy.teacherProgressTitle}
                </span>
                <span className="mt-1 block text-xs font-medium leading-relaxed text-[#64748B]">
                  {copy.teacherProgressDesc}
                </span>
              </div>
              <div className="flex items-center justify-end">
                <ArrowRight
                  aria-hidden="true"
                  size={18}
                  className="text-[#64748B] transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[#165DFC]"
                />
              </div>
            </Link>
          </ScrollReveal>
        </div>
      ) : student ? (
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          <ScrollReveal delay={50} className="h-full">
            <Link
              href="/app/student/classes"
              className="group relative flex h-full flex-col justify-between gap-4 overflow-hidden rounded-[1.5rem] border-2 border-[#0B1A33] bg-gradient-to-br from-[#2563EB] via-[#165DFC] to-[#1D4ED8] p-5 text-white shadow-[inset_0_2px_0_rgba(255,255,255,0.28),0_6px_0_#0B1A33,0_14px_28px_rgba(22,93,252,0.24)] transition-all duration-200 hover:-translate-y-1 hover:shadow-[inset_0_2px_0_rgba(255,255,255,0.34),0_8px_0_#0B1A33,0_18px_34px_rgba(22,93,252,0.3)] active:translate-y-0.5"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/25 bg-white/15 backdrop-blur-xs transition-transform duration-200 group-hover:scale-105 group-hover:-rotate-3">
                  {student.classCode ? (
                    <GraduationCap aria-hidden="true" size={22} />
                  ) : (
                    <QrCode aria-hidden="true" size={22} />
                  )}
                </span>
                {student.classCode && (
                  <span className="rounded-full border border-white/25 bg-white/15 px-2.5 py-0.5 font-mono text-[11px] font-extrabold tracking-wide text-white">
                    {student.classCode}
                  </span>
                )}
              </div>
              <div>
                <span className="block text-base font-extrabold sm:text-lg">
                  {student.classCode ? copy.studentClassTitle : m.nav.joinClass}
                </span>
                <span className="mt-1 block text-xs font-medium leading-relaxed text-blue-50/90">
                  {student.classCode ? copy.studentClassDesc : copy.studentHint}
                </span>
              </div>
              <div className="flex items-center justify-end">
                <ArrowRight
                  aria-hidden="true"
                  size={18}
                  className="transition-transform duration-200 group-hover:translate-x-1"
                />
              </div>
            </Link>
          </ScrollReveal>

          <ScrollReveal delay={90} className="h-full">
            <Link
              href="/app/student/challenges"
              className="nola-card-interactive group flex h-full flex-col justify-between gap-4 p-5 text-[#0B1A33]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFF3EB] text-[#FF6B1A] transition-transform duration-200 group-hover:scale-105">
                <Trophy aria-hidden="true" size={22} />
              </span>
              <div>
                <span className="block text-base font-extrabold group-hover:text-[#165DFC] sm:text-lg">
                  {m.nav.challenges}
                </span>
                <span className="mt-1 block text-xs font-medium leading-relaxed text-[#64748B]">
                  {copy.studentChallengesDesc}
                </span>
              </div>
              <div className="flex items-center justify-end">
                <ArrowRight
                  aria-hidden="true"
                  size={18}
                  className="text-[#64748B] transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[#165DFC]"
                />
              </div>
            </Link>
          </ScrollReveal>

          <ScrollReveal delay={130} className="h-full">
            <Link
              href="/app/student/profile"
              className="nola-card-interactive group flex h-full flex-col justify-between gap-4 p-5 text-[#0B1A33]"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#EEF4FF] text-[#165DFC] transition-transform duration-200 group-hover:scale-105">
                  <User aria-hidden="true" size={22} />
                </span>
                <span className="max-w-[9rem] truncate rounded-full bg-[#EEF4FF] px-2.5 py-0.5 text-[11px] font-bold text-[#165DFC]">
                  {student.nickname}
                </span>
              </div>
              <div>
                <span className="block text-base font-extrabold group-hover:text-[#165DFC] sm:text-lg">
                  {copy.studentProfileTitle}
                </span>
                <span className="mt-1 block text-xs font-medium leading-relaxed text-[#64748B]">
                  {copy.studentProfileDesc}
                </span>
              </div>
              <div className="flex items-center justify-end">
                <ArrowRight
                  aria-hidden="true"
                  size={18}
                  className="text-[#64748B] transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[#165DFC]"
                />
              </div>
            </Link>
          </ScrollReveal>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:mt-8 sm:grid-cols-2 sm:gap-5">
          <ScrollReveal delay={50} className="h-full">
            <Link
              href="/app/login?role=teacher"
              className="group relative flex h-full items-center gap-4 overflow-hidden rounded-[1.5rem] border-2 border-[#0B1A33] bg-gradient-to-br from-[#FF7B2E] via-[#FF6B1A] to-[#EA580C] px-5 py-5 text-white shadow-[inset_0_2px_0_rgba(255,255,255,0.34),0_6px_0_#0B1A33,0_14px_28px_rgba(255,107,26,0.24)] transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-[inset_0_2px_0_rgba(255,255,255,0.4),0_8px_0_#0B1A33,0_18px_34px_rgba(255,107,26,0.3)] active:translate-y-0.5 sm:px-6 sm:py-6"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/25 bg-white/20 backdrop-blur-xs transition-transform duration-200 group-hover:scale-105 group-hover:-rotate-3">
                <GraduationCap aria-hidden="true" size={24} />
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-base font-extrabold sm:text-lg">
                  {m.landing.startAsTeacher}
                </span>
                <span className="mt-0.5 block text-xs font-medium text-orange-50/90">
                  {copy.teacherHint}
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
              className="nola-card-interactive group flex h-full items-center gap-4 px-5 py-5 text-[#0B1A33] sm:px-6 sm:py-6"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0B1A33] text-white transition-all duration-200 group-hover:scale-105 group-hover:rotate-3 group-hover:bg-[#165DFC]">
                <User aria-hidden="true" size={24} />
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-base font-extrabold group-hover:text-[#165DFC] sm:text-lg">
                  {m.landing.joinAsStudent}
                </span>
                <span className="mt-0.5 block text-xs font-medium text-[#64748B]">
                  {copy.studentHint}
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

      {/* Self-Study Tools */}
      <ScrollReveal delay={160}>
        <div className="mt-9 sm:mt-12">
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
                  <span
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${tone} transition-transform duration-200 group-hover:scale-105`}
                  >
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
