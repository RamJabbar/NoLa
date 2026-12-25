'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Loader2,
  Mic,
  Search,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import { ScrollReveal } from '@/components/MotionPrimitives';
import type { LanguageCode } from '@/types';

interface ClassOption {
  id: string;
  name: string;
  classCode: string;
  language: LanguageCode;
}

interface TeacherStudentItem {
  studentId: string;
  nickname: string;
  classId: string;
  className: string;
  classCode: string;
  language: LanguageCode;
  joinedAt: string;
  level: number;
  totalPoints: number;
  completedChallenges: number;
  totalSubmissions: number;
  avgScore: number;
  speakingAttempts: number;
  avgSpeakingAccuracy: number;
  account: {
    linked: boolean;
    accountId: string | null;
    fullName: string | null;
    nis: string | null;
    kelas: string | null;
    email: string | null;
  };
}

export default function TeacherStudentsPage() {
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [students, setStudents] = useState<TeacherStudentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unauthenticated, setUnauthenticated] = useState(false);

  const [classFilter, setClassFilter] = useState('');
  const [accountFilter, setAccountFilter] = useState<'all' | 'registered' | 'guest'>('all');
  const [search, setSearch] = useState('');

  const loadStudents = useCallback(async (selectedClassId: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = selectedClassId ? `?classId=${encodeURIComponent(selectedClassId)}` : '';
      const res = await fetch(`/api/teacher/students${qs}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401) {
        setUnauthenticated(true);
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        classes?: ClassOption[];
        students?: TeacherStudentItem[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? 'Gagal memuat daftar siswa.');
        return;
      }
      setClasses(data.classes ?? []);
      setStudents(data.students ?? []);
    } catch {
      setError('Gagal terhubung ke server. Periksa koneksi internetmu.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStudents(classFilter);
  }, [classFilter, loadStudents]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((st) => {
      if (accountFilter === 'registered' && !st.account.linked) return false;
      if (accountFilter === 'guest' && st.account.linked) return false;
      if (!q) return true;
      const hay = [
        st.nickname,
        st.className,
        st.classCode,
        st.account.fullName ?? '',
        st.account.nis ?? '',
        st.account.kelas ?? '',
        st.account.email ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [students, accountFilter, search]);

  const registeredCount = useMemo(
    () => students.filter((s) => s.account.linked).length,
    [students]
  );

  if (unauthenticated) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <div className="nola-card p-8">
          <Users className="mx-auto h-10 w-10 text-[#165DFC]" />
          <h1 className="mt-4 text-xl font-extrabold text-[#0B1A33]">
            Masuk sebagai Guru
          </h1>
          <p className="mt-2 text-sm text-[#4A5568]">
            Halaman daftar &amp; profil siswa khusus untuk akun guru yang sudah masuk.
          </p>
          <Link href="/app/login?role=teacher" className="nola-btn-primary mt-6 inline-flex">
            Masuk Akun Guru
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:pb-12">
      <header className="flex flex-col justify-between gap-4 border-b border-[#E7DFD3] pb-5 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/app/teacher"
              className="inline-flex items-center gap-1 rounded-full border border-[#E7DFD3] bg-white px-3 py-1 text-xs font-bold text-[#4A5568] hover:border-[#165DFC] hover:text-[#165DFC]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Kelas Saya</span>
            </Link>
            <Link
              href="/app/teacher/dashboard"
              className="inline-flex items-center gap-1 rounded-full border border-[#E7DFD3] bg-white px-3 py-1 text-xs font-bold text-[#4A5568] hover:border-[#165DFC] hover:text-[#165DFC]"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>Dasbor Progres</span>
            </Link>
          </div>
          <h1 className="font-editorial mt-3 text-3xl font-normal text-[#0B1A33] sm:text-4xl">
            Daftar &amp; Profil Siswa
          </h1>
          <p className="mt-1 text-sm text-[#4A5568]">
            Pilih siswa mana saja untuk membuka halaman profil lengkap: identitas akun, level, poin, tantangan, dan riwayat bicara.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs font-bold">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF4FF] px-3 py-1.5 text-[#165DFC]">
            <Users className="h-3.5 w-3.5" />
            {students.length} siswa
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-emerald-800">
            <UserCheck className="h-3.5 w-3.5" />
            {registeredCount} terdaftar
          </span>
        </div>
      </header>

      {/* Filters */}
      <section className="nola-card flex flex-col gap-3 p-4 md:flex-row md:items-center">
        <div className="relative flex-1 min-w-0">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama siswa, NIS, email, atau kode kelas..."
            className="min-h-11 w-full rounded-full border border-[#D5CBBF] bg-[#FBF6EE] py-2 pr-4 pl-10 text-sm text-[#0B1A33] placeholder:text-[#94A3B8] focus:border-[#165DFC] focus:bg-white focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter kelas"
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="min-h-11 w-full min-w-0 max-w-full rounded-full border border-[#D5CBBF] bg-white px-4 py-2 text-sm font-bold text-[#0B1A33] focus:border-[#165DFC] focus:outline-none md:w-auto md:max-w-[260px]"
        >
          <option value="">Semua Kelas ({classes.length})</option>
          {classes.map((cls) => (
            <option key={cls.id} value={cls.id}>
              {cls.name} ({cls.classCode})
            </option>
          ))}
        </select>

        <div className="inline-flex rounded-full border border-[#E7DFD3] bg-[#FBF6EE] p-1 text-xs font-bold">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'registered', label: 'Akun' },
              { id: 'guest', label: 'Tamu' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setAccountFilter(tab.id)}
              className={`rounded-full px-3 py-1.5 transition ${
                accountFilter === tab.id
                  ? 'bg-[#0B1A33] text-white shadow-2xs'
                  : 'text-[#4A5568] hover:text-[#0B1A33]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-[var(--nola-danger)]/35 bg-[var(--nola-danger-soft)] p-3 text-sm font-semibold text-[var(--nola-danger)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-[#64748B]">
          <Loader2 className="h-5 w-5 animate-spin text-[#165DFC]" />
          <span>Memuat daftar siswa...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="nola-card border-dashed p-10 text-center">
          <Users className="mx-auto h-10 w-10 text-[#94A3B8]" />
          <h2 className="mt-3 text-base font-extrabold text-[#0B1A33]">
            {students.length === 0
              ? 'Belum ada siswa di kelasmu'
              : 'Tidak ada siswa yang cocok dengan filter'}
          </h2>
          <p className="mt-1 text-sm text-[#64748B]">
            Bagikan kode kelas atau QR kepada siswa agar mereka muncul di sini.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((st, idx) => {
            const initial = (st.account.fullName || st.nickname || 'S')
              .trim()
              .charAt(0)
              .toUpperCase();
            return (
              <ScrollReveal key={st.studentId} delay={Math.min(idx * 25, 200)}>
                <Link
                  href={`/app/teacher/students/${encodeURIComponent(st.studentId)}`}
                  className="nola-card group flex h-full flex-col justify-between p-5 transition hover:-translate-y-0.5 hover:border-[#165DFC]/50 hover:shadow-[0_14px_30px_rgba(22,93,252,0.09)]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border-2 border-[#0B1A33] bg-[#EEF4FF] font-sans text-lg font-black text-[#165DFC]">
                          {initial}
                        </div>
                        <div className="min-w-0">
                          <h2 className="truncate text-base font-extrabold text-[#0B1A33] group-hover:text-[#165DFC]">
                            {st.nickname}
                          </h2>
                          <p className="truncate text-xs font-semibold text-[#64748B]">
                            {st.className} · <span className="font-mono">{st.classCode}</span>
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          st.account.linked
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-[#F7F1E6] text-[#64748B]'
                        }`}
                      >
                        {st.account.linked ? 'Terdaftar' : 'Tamu'}
                      </span>
                    </div>

                    {st.account.linked && (
                      <div className="mt-3 rounded-xl bg-[#FBF6EE] px-3 py-2 text-xs text-[#334155]">
                        <p className="truncate font-bold text-[#0B1A33]">
                          {st.account.fullName}
                          {st.account.kelas ? ` · ${st.account.kelas}` : ''}
                        </p>
                        {(st.account.nis || st.account.email) && (
                          <p className="truncate font-mono text-[11px] text-[#64748B]">
                            {st.account.nis ? `NIS ${st.account.nis}` : ''}
                            {st.account.nis && st.account.email ? ' · ' : ''}
                            {st.account.email ?? ''}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl border border-[#EFE7DA] bg-white px-2 py-2">
                        <p className="text-[10px] font-bold text-[#64748B]">Level</p>
                        <p className="text-sm font-black tabular-nums text-[#0B1A33]">
                          Lv.{st.level}
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#EFE7DA] bg-white px-2 py-2">
                        <p className="flex items-center justify-center gap-0.5 text-[10px] font-bold text-[#64748B]">
                          <Trophy className="h-3 w-3 text-[#FF6B1A]" /> Skor
                        </p>
                        <p className="text-sm font-black tabular-nums text-[#0B1A33]">
                          {st.avgScore}%
                        </p>
                      </div>
                      <div className="rounded-xl border border-[#EFE7DA] bg-white px-2 py-2">
                        <p className="flex items-center justify-center gap-0.5 text-[10px] font-bold text-[#64748B]">
                          <Mic className="h-3 w-3 text-[#165DFC]" /> Bicara
                        </p>
                        <p className="text-sm font-black tabular-nums text-[#0B1A33]">
                          {st.speakingAttempts}×
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-[#EFE7DA] pt-3 text-xs font-extrabold">
                    <span className="text-[#FF6B1A]">{st.totalPoints} poin</span>
                    <span className="inline-flex items-center gap-1 text-[#165DFC]">
                      Lihat Profil
                      <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </Link>
              </ScrollReveal>
            );
          })}
        </div>
      )}
    </div>
  );
}
