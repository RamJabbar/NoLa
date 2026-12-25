'use client';

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Award,
  CheckCircle2,
  Flame,
  GraduationCap,
  Loader2,
  Mail,
  Mic,
  Sparkles,
  Star,
  Target,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import { ScrollReveal } from '@/components/MotionPrimitives';
import type { Difficulty, LanguageCode } from '@/types';

type ProfileTab = 'all' | 'challenges' | 'speaking';

interface TeacherStudentProfileData {
  student: {
    id: string;
    nickname: string;
    classId: string;
    className: string;
    classCode: string;
    language: LanguageCode;
    joinedAt: string;
    totalPoints: number;
    level: number;
    currentLevelMin: number;
    nextLevelMin: number;
    progressPercent: number;
    classRank: number | null;
    classSize: number;
    account: {
      linked: boolean;
      fullName: string | null;
      nis: string | null;
      kelas: string | null;
      email: string | null;
      createdAt: string | null;
    };
  };
  otherEnrollments: Array<{
    studentId: string;
    classId: string;
    className: string;
    classCode: string;
  }>;
  summary: {
    completedChallenges: number;
    totalSubmissions: number;
    avgChallengeScore: number;
    bestChallengeScore: number;
    speakingAttempts: number;
    avgSpeakingAccuracy: number;
    topMissedWords: Array<{ word: string; count: number }>;
  };
  submissions: Array<{
    id: string;
    challengeId: string;
    challengeTitle: string;
    difficulty: Difficulty;
    language: LanguageCode;
    attemptNumber: number;
    score: number;
    maxScore: number;
    pointsAwarded: number;
    submittedAt: string;
  }>;
  speakingSummary: {
    totalAttempts: number;
    avgAccuracy: number;
    recentAttempts: Array<{
      id: string;
      language: LanguageCode;
      targetSentence: string;
      spokenText: string;
      accuracy: number;
      wrongWords: string[];
      feedbackKey: string;
      createdAt: string;
    }>;
  };
}

const DIFF_LABEL: Record<Difficulty, { text: string; tone: string }> = {
  easy: { text: 'Mudah', tone: 'bg-emerald-50 text-emerald-800' },
  medium: { text: 'Sedang', tone: 'bg-amber-50 text-amber-800' },
  hard: { text: 'Sulit', tone: 'bg-red-50 text-red-800' },
};

export default function TeacherStudentProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [data, setData] = useState<TeacherStudentProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ProfileTab>('all');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/teacher/students/${encodeURIComponent(id)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => ({}))) as TeacherStudentProfileData & {
        error?: string;
      };
      if (!res.ok) {
        setError(json.error ?? 'Gagal memuat profil siswa.');
        return;
      }
      setData(json);
    } catch {
      setError('Gagal terhubung ke server.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center gap-2 text-sm text-[#64748B]">
        <Loader2 className="h-5 w-5 animate-spin text-[#165DFC]" />
        <span>Memuat profil siswa...</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <div className="nola-card p-8">
          <AlertCircle className="mx-auto h-10 w-10 text-red-500" />
          <h1 className="mt-4 text-lg font-extrabold text-[#0B1A33]">
            Profil siswa tidak dapat dibuka
          </h1>
          <p className="mt-2 text-sm text-[#4A5568]">
            {error ?? 'Data siswa tidak ditemukan.'}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Link href="/app/teacher/students" className="nola-btn-primary">
              Kembali ke Daftar Siswa
            </Link>
            <Link href="/app/teacher/dashboard" className="nola-btn-secondary">
              Dasbor Progres
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { student, summary, submissions, speakingSummary, otherEnrollments } = data;
  const initial = (student.account.fullName || student.nickname || 'S')
    .trim()
    .charAt(0)
    .toUpperCase();

  const badges = [
    summary.completedChallenges >= 1 && {
      label: 'Tantangan Pertama',
      icon: Sparkles,
      tone: 'bg-blue-50 text-blue-800 border-blue-200',
    },
    summary.completedChallenges >= 3 && {
      label: 'Penantang Aktif',
      icon: Flame,
      tone: 'bg-orange-50 text-orange-800 border-orange-200',
    },
    summary.avgSpeakingAccuracy >= 80 && summary.speakingAttempts >= 1 && {
      label: 'Pembicara Jelas',
      icon: Mic,
      tone: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    },
    student.level >= 2 && {
      label: `Bintang Level ${student.level}`,
      icon: Star,
      tone: 'bg-amber-50 text-amber-900 border-amber-200',
    },
  ].filter(Boolean) as Array<{ label: string; icon: typeof Star; tone: string }>;

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:pb-12">
      {/* Top navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/app/teacher/students"
            className="inline-flex items-center gap-1 rounded-full border border-[#E7DFD3] bg-white px-3 py-1.5 text-xs font-bold text-[#4A5568] hover:border-[#165DFC] hover:text-[#165DFC]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Daftar Siswa</span>
          </Link>
          <Link
            href={`/app/teacher/dashboard?classId=${encodeURIComponent(student.classId)}`}
            className="inline-flex items-center gap-1 rounded-full border border-[#E7DFD3] bg-white px-3 py-1.5 text-xs font-bold text-[#4A5568] hover:border-[#165DFC] hover:text-[#165DFC]"
          >
            <span>Dasbor Kelas</span>
          </Link>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FBF6EE] px-3 py-1 text-xs font-bold text-[#4A5568]">
          <Users className="h-3.5 w-3.5 text-[#165DFC]" />
          Mode Pratinjau Guru (Hanya Baca)
        </span>
      </div>

      {/* Hero Profile Card — mirrors /app/student/profile */}
      <ScrollReveal>
        <section className="nola-card overflow-hidden">
          <div className="bg-gradient-to-br from-[#0B1A33] via-[#132B52] to-[#165DFC] px-5 py-6 text-white sm:px-8 sm:py-7">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 border-white/30 bg-white/15 text-2xl font-black text-white backdrop-blur-xs sm:h-20 sm:w-20 sm:text-3xl">
                  {initial}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-bold">
                      {student.className} ({student.classCode})
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        student.account.linked
                          ? 'bg-emerald-400/20 text-emerald-100'
                          : 'bg-white/15 text-white/80'
                      }`}
                    >
                      <UserCheck className="h-3 w-3" />
                      {student.account.linked ? 'Akun Terdaftar' : 'Tamu (Kode Kelas)'}
                    </span>
                  </div>
                  <h1 className="font-editorial mt-2 truncate text-2xl font-normal text-white sm:text-3xl">
                    {student.account.fullName || student.nickname}
                  </h1>
                  {student.account.fullName && student.account.fullName !== student.nickname && (
                    <p className="text-xs text-white/75">
                      Nama di papan kelas: <strong>{student.nickname}</strong>
                    </p>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-3">
                {student.classRank !== null && (
                  <div className="rounded-2xl border border-white/20 bg-white/10 px-4 py-2.5 text-center">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-white/75">
                      Peringkat
                    </p>
                    <p className="text-xl font-black tabular-nums">
                      #{student.classRank}
                      <span className="text-xs font-semibold text-white/70">/{student.classSize}</span>
                    </p>
                  </div>
                )}
                <div className="rounded-2xl border border-white/20 bg-white/10 px-4 py-2.5 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-white/75">
                    Level {student.level}
                  </p>
                  <p className="text-xl font-black tabular-nums text-[#FFB17A]">
                    {student.totalPoints} <span className="text-xs font-bold text-white/80">poin</span>
                  </p>
                </div>
              </div>
            </div>

            {/* XP Progress Bar */}
            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-white/85">
                <span>Progres Level {student.level} → {student.level + 1}</span>
                <span className="tabular-nums">
                  {student.totalPoints} / {student.nextLevelMin} XP ({student.progressPercent}%)
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full rounded-full bg-[#FF6B1A] transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, student.progressPercent))}%` }}
                />
              </div>
            </div>
          </div>

          {/* Account details bar */}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#E7DFD3] bg-[#FBF6EE] px-5 py-3.5 text-xs text-[#334155] sm:px-8">
            <span className="inline-flex items-center gap-1.5">
              <GraduationCap className="h-4 w-4 text-[#165DFC]" />
              <strong>Kelas Sekolah:</strong> {student.account.kelas || '—'}
            </span>
            <span className="font-mono">
              <strong>NIS:</strong> {student.account.nis || '—'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5 text-[#64748B]" />
              {student.account.email || 'Email tidak ditautkan'}
            </span>
            <span>
              <strong>Bergabung:</strong> {formatDate(student.joinedAt)}
            </span>
          </div>

          {/* Multi-class switcher inside same teacher's classes */}
          {otherEnrollments.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[#EFE7DA] bg-white px-5 py-3 text-xs sm:px-8">
              <span className="font-bold text-[#64748B]">Kelas lain yang diikuti siswa ini:</span>
              {otherEnrollments.map((en) => (
                <Link
                  key={en.studentId}
                  href={`/app/teacher/students/${encodeURIComponent(en.studentId)}`}
                  className="rounded-full border border-[#165DFC]/30 bg-[#EEF4FF] px-3 py-1 font-bold text-[#165DFC] hover:bg-[#165DFC] hover:text-white"
                >
                  {en.className} ({en.classCode})
                </Link>
              ))}
            </div>
          )}
        </section>
      </ScrollReveal>

      {/* 4 Summary KPI Cards */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        <div className="nola-card p-4 sm:p-5">
          <p className="flex items-center gap-1.5 text-xs font-bold text-[#64748B]">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Tantangan Selesai
          </p>
          <p className="mt-2 text-2xl font-black tabular-nums text-[#0B1A33]">
            {summary.completedChallenges}
          </p>
          <p className="mt-0.5 text-[11px] text-[#64748B]">
            {summary.totalSubmissions} percobaan
          </p>
        </div>
        <div className="nola-card p-4 sm:p-5">
          <p className="flex items-center gap-1.5 text-xs font-bold text-[#64748B]">
            <Trophy className="h-4 w-4 text-[#FF6B1A]" />
            Rata-rata Skor
          </p>
          <p className="mt-2 text-2xl font-black tabular-nums text-[#0B1A33]">
            {summary.avgChallengeScore}%
          </p>
          <p className="mt-0.5 text-[11px] text-[#64748B]">
            Terbaik: {summary.bestChallengeScore}%
          </p>
        </div>
        <div className="nola-card p-4 sm:p-5">
          <p className="flex items-center gap-1.5 text-xs font-bold text-[#64748B]">
            <Mic className="h-4 w-4 text-[#165DFC]" />
            Latihan Bicara
          </p>
          <p className="mt-2 text-2xl font-black tabular-nums text-[#0B1A33]">
            {summary.speakingAttempts}
          </p>
          <p className="mt-0.5 text-[11px] text-[#64748B]">rekaman tersimpan</p>
        </div>
        <div className="nola-card p-4 sm:p-5">
          <p className="flex items-center gap-1.5 text-xs font-bold text-[#64748B]">
            <Target className="h-4 w-4 text-[#7C3AED]" />
            Akurasi Bicara
          </p>
          <p className="mt-2 text-2xl font-black tabular-nums text-[#0B1A33]">
            {summary.avgSpeakingAccuracy}%
          </p>
          <p className="mt-0.5 text-[11px] text-[#64748B]">rata-rata latihan</p>
        </div>
      </section>

      {/* Badges & Top Missed Words */}
      {(badges.length > 0 || summary.topMissedWords.length > 0) && (
        <section className="grid gap-4 md:grid-cols-2">
          <div className="nola-card p-5">
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#0B1A33]">
              <Award className="h-4 w-4 text-[#FF6B1A]" />
              Lencana Pencapaian
            </h2>
            {badges.length === 0 ? (
              <p className="mt-3 text-xs text-[#64748B]">
                Belum ada lencana terbuka — siswa dapat memperolehnya dari tantangan dan latihan bicara.
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                {badges.map((b) => {
                  const Icon = b.icon;
                  return (
                    <span
                      key={b.label}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${b.tone}`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {b.label}
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          <div className="nola-card p-5">
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#0B1A33]">
              <Target className="h-4 w-4 text-[#165DFC]" />
              Fokus Pelafalan Siswa
            </h2>
            {summary.topMissedWords.length === 0 ? (
              <p className="mt-3 text-xs text-[#64748B]">
                Belum ada kata salah yang tercatat dari latihan bicara siswa ini.
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {summary.topMissedWords.map((mw) => (
                  <span
                    key={mw.word}
                    className="rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900"
                  >
                    {mw.word} <span className="font-mono opacity-70">×{mw.count}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Activity Tabs */}
      <section className="space-y-4">
        <div className="inline-flex rounded-full border border-[#E7DFD3] bg-[#FBF6EE] p-1 text-xs font-bold">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'challenges', label: `Tantangan (${submissions.length})` },
              { id: 'speaking', label: `Bicara (${speakingSummary.recentAttempts.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-full px-4 py-1.5 transition ${
                activeTab === tab.id
                  ? 'bg-[#0B1A33] text-white shadow-2xs'
                  : 'text-[#4A5568] hover:text-[#0B1A33]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {(activeTab === 'all' || activeTab === 'challenges') && (
          <div className="nola-card overflow-hidden">
            <div className="border-b border-[#EFE7DA] bg-[#FBF6EE] px-5 py-3">
              <h2 className="text-sm font-extrabold text-[#0B1A33]">
                Riwayat Tantangan
              </h2>
            </div>
            {submissions.length === 0 ? (
              <p className="p-6 text-center text-sm text-[#64748B]">
                Belum ada tantangan yang dikerjakan di kelas ini.
              </p>
            ) : (
              <div className="divide-y divide-[#EFE7DA]">
                {submissions.map((sub) => {
                  const diff = DIFF_LABEL[sub.difficulty] ?? DIFF_LABEL.easy;
                  return (
                    <div
                      key={sub.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-extrabold text-[#0B1A33]">
                            {sub.challengeTitle}
                          </p>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${diff.tone}`}>
                            {diff.text}
                          </span>
                          <span className="rounded-md bg-[#EEF4FF] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#165DFC]">
                            {sub.language}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#64748B]">
                          Percobaan #{sub.attemptNumber} · {formatDate(sub.submittedAt)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-black tabular-nums text-emerald-800">
                          {sub.score}%
                        </span>
                        <span className="text-xs font-extrabold tabular-nums text-[#FF6B1A]">
                          +{sub.pointsAwarded} poin
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {(activeTab === 'all' || activeTab === 'speaking') && (
          <div className="nola-card overflow-hidden">
            <div className="border-b border-[#EFE7DA] bg-[#FBF6EE] px-5 py-3">
              <h2 className="text-sm font-extrabold text-[#0B1A33]">
                Riwayat Latihan Bicara
              </h2>
            </div>
            {speakingSummary.recentAttempts.length === 0 ? (
              <p className="p-6 text-center text-sm text-[#64748B]">
                Belum ada riwayat latihan bicara yang tercatat.
              </p>
            ) : (
              <div className="divide-y divide-[#EFE7DA]">
                {speakingSummary.recentAttempts.map((att) => (
                  <div key={att.id} className="space-y-1.5 px-5 py-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="mr-2 rounded-md bg-[#EEF4FF] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#165DFC]">
                          {att.language}
                        </span>
                        <span className="text-sm font-bold text-[#0B1A33]">
                          {att.targetSentence}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-black tabular-nums ${
                          att.accuracy >= 80
                            ? 'bg-emerald-50 text-emerald-800'
                            : att.accuracy >= 55
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-red-50 text-red-800'
                        }`}
                      >
                        {att.accuracy}%
                      </span>
                    </div>
                    {att.spokenText && (
                      <p className="text-xs text-[#4A5568]">
                        Terucap: <span className="italic">&ldquo;{att.spokenText}&rdquo;</span>
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B]">
                      <div className="flex flex-wrap gap-1">
                        {att.wrongWords.slice(0, 6).map((w, i) => (
                          <span
                            key={`${att.id}-${w}-${i}`}
                            className="rounded bg-red-50 px-1.5 py-0.5 font-semibold text-red-800"
                          >
                            {w}
                          </span>
                        ))}
                      </div>
                      <span>{formatDate(att.createdAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
