'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  Loader2,
  QrCode,
  ScanLine,
  ShieldAlert,
  Smartphone,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { OfflineClassSummary, OfflineSessionRecord } from '@/lib/offline/db';
import { ensureOfflineSession, type EnsureOfflineResult } from '@/lib/offline/session-sync';

interface OfflineModePanelProps {
  role: 'teacher' | 'student';
  /** Live class list (online). Falls back to classes stored in the offline session. */
  classes?: OfflineClassSummary[];
  /** 'card' = section inside an online page, 'fallback' = full screen when the device is offline. */
  variant?: 'card' | 'fallback';
}

const STEPS = {
  teacher: [
    { icon: Wifi, title: 'Nyalakan hotspot HP guru', desc: 'Tanpa kuota pun bisa. Minta siswa menyambung ke Wi-Fi hotspot itu.' },
    { icon: QrCode, title: 'Buka Papan Offline → "Tambah Siswa"', desc: 'Muncul QR bergerak (beberapa frame). Tunjukkan ke siswa.' },
    { icon: Smartphone, title: 'Siswa memindai, lalu menampilkan QR balasan', desc: 'HP siswa otomatis membuat QR balasan setelah QR guru terbaca penuh.' },
    { icon: ScanLine, title: 'Klik "Scan QR Siswa"', desc: 'Arahkan kamera guru ke HP siswa. Terhubung! Ulangi untuk siswa berikutnya.' },
  ],
  student: [
    { icon: Wifi, title: 'Sambung ke hotspot HP guru', desc: 'Pastikan HP-mu terhubung ke Wi-Fi yang dinyalakan guru.' },
    { icon: ScanLine, title: 'Buka Papan Offline → pindai QR guru', desc: 'Tahan kamera ke QR bergerak di layar guru sampai 100%.' },
    { icon: QrCode, title: 'Tunjukkan QR balasan ke guru', desc: 'QR balasan muncul otomatis. Tahan stabil sampai guru selesai memindai.' },
    { icon: CheckCircle2, title: 'Terhubung', desc: 'Papan, kuis, presensi, dan izin bicara tersinkron lewat HP guru.' },
  ],
} as const;

function boardHref(role: 'teacher' | 'student', cls?: OfflineClassSummary): string {
  if (!cls) return '/app/offline/board';
  const back = role === 'teacher' ? `/app/teacher/class/${cls.id}` : '/app/student/classes';
  return `/app/offline/board?classId=${encodeURIComponent(cls.id)}&classCode=${encodeURIComponent(
    cls.classCode
  )}&back=${encodeURIComponent(back)}`;
}

export function OfflineModePanel({ role, classes, variant = 'card' }: OfflineModePanelProps) {
  const [state, setState] = useState<EnsureOfflineResult | null>(null);

  useEffect(() => {
    let alive = true;
    void ensureOfflineSession().then((r) => {
      if (alive) setState(r);
    });
    return () => {
      alive = false;
    };
  }, []);

  const session: OfflineSessionRecord | null = state?.status === 'ready' ? state.session : null;
  const list: OfflineClassSummary[] =
    classes && classes.length > 0 ? classes : session?.classes ?? [];
  const expiry = session
    ? new Date(session.offlineExpiresAt).toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;
  const userName = session
    ? session.role === 'teacher'
      ? (session.user as { name?: string }).name
      : (session.user as { nickname?: string }).nickname
    : null;

  const statusBadge = !state ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700">
      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
      Menyiapkan akses offline...
    </span>
  ) : session ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
      Siap offline sampai {expiry}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900">
      <ShieldAlert className="h-3 w-3" aria-hidden="true" />
      {state.status === 'device_mismatch'
        ? 'Akses offline milik browser lain'
        : state.status === 'expired'
          ? 'Akses offline kedaluwarsa (7 hari)'
          : 'Belum tersimpan di perangkat ini'}
    </span>
  );

  const body = (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#B94100]">
            <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
            Mode Offline · Tanpa Internet
          </p>
          <h2 className="mt-1 text-lg font-extrabold text-[#0B1A33]">
            {variant === 'fallback' ? 'Kamu sedang offline' : 'Kelas tanpa internet lewat hotspot'}
          </h2>
          <p className="mt-0.5 max-w-xl text-sm text-[#4A5568]">
            {variant === 'fallback'
              ? `Akun ${userName ? `"${userName}" ` : ''}tetap bisa dipakai. Buka papan offline lalu hubungkan perangkat dengan QR.`
              : role === 'teacher'
                ? 'HP guru jadi pusat kelas. Siswa terhubung dengan saling memindai QR, tanpa server dan tanpa kuota.'
                : 'Ikut kelas guru tanpa internet. Cukup sambung ke hotspot guru lalu saling pindai QR.'}
          </p>
        </div>
        {statusBadge}
      </div>

      <ol className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS[role].map((step, idx) => {
          const Icon = step.icon;
          return (
            <li key={step.title} className="rounded-2xl border border-[#E7DFD3] bg-white p-3">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0B1A33] text-[11px] font-extrabold text-white">
                  {idx + 1}
                </span>
                <Icon className="h-4 w-4 text-[#FF6B1A]" aria-hidden="true" />
              </div>
              <p className="mt-2 text-[13px] font-extrabold leading-snug text-[#0B1A33]">{step.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-[#64748B]">{step.desc}</p>
            </li>
          );
        })}
      </ol>

      {!session && state && state.status !== 'device_mismatch' && (
        <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          {state.status === 'offline_no_session' || state.status === 'expired'
            ? 'Sambungkan internet sekali dan login sebagai guru/siswa. Akses offline tersimpan otomatis selama 7 hari dan diperpanjang setiap kamu membuka NoLa saat online.'
            : 'Login sebagai guru atau siswa untuk mengaktifkan mode offline.'}
        </p>
      )}
      {state?.status === 'device_mismatch' && (
        <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          {state.message}
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        {list.length > 0 ? (
          list.map((cls) => (
            <Link
              key={cls.id}
              href={boardHref(role, cls)}
              aria-disabled={!session}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border-2 border-[#0B1A33] px-3.5 text-xs font-extrabold transition ${
                session
                  ? 'bg-[#0B1A33] text-white hover:bg-[#162D54]'
                  : 'pointer-events-none bg-white text-slate-400 opacity-60'
              }`}
            >
              <WifiOff className="h-3.5 w-3.5 text-[#FF6B1A]" aria-hidden="true" />
              Papan Offline · {cls.name}
              <span className="font-mono text-[10px] opacity-70">{cls.classCode}</span>
            </Link>
          ))
        ) : (
          <Link
            href={boardHref(role)}
            aria-disabled={!session}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border-2 border-[#0B1A33] px-3.5 text-xs font-extrabold ${
              session ? 'bg-[#0B1A33] text-white hover:bg-[#162D54]' : 'pointer-events-none bg-white text-slate-400 opacity-60'
            }`}
          >
            <WifiOff className="h-3.5 w-3.5 text-[#FF6B1A]" aria-hidden="true" />
            Buka Papan Offline
          </Link>
        )}
        {variant === 'fallback' && !session && (
          <Link
            href="/app/login"
            className="inline-flex min-h-[40px] items-center rounded-xl border-2 border-[#E7DFD3] bg-white px-3.5 text-xs font-extrabold text-[#0B1A33]"
          >
            Login (butuh internet)
          </Link>
        )}
      </div>
    </>
  );

  if (variant === 'fallback') {
    return (
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
        <section className="rounded-3xl border-2 border-[#0B1A33] bg-[#FFFCF7] p-5 shadow-[0_6px_0_#0B1A33] sm:p-6">
          {body}
        </section>
      </div>
    );
  }

  return (
    <section className="rounded-3xl border border-[#E7DFD3] bg-[#FFFCF7] p-5 shadow-2xs sm:p-6">{body}</section>
  );
}
