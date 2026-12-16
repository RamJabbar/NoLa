'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BookOpen,
  GraduationCap,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';
import { NolaLogo } from '@/components/NolaLogo';
import type { AdminSessionUser, MapelCode } from '@/types';

export interface ManajemenOverviewData {
  actor: AdminSessionUser;
  superadminCount: number;
  maxSuperadminCount: number;
  counts: {
    admins: number;
    teachers: number;
    students: number;
    classes: number;
  };
  admins: Array<{ id: string; name: string; email: string; role: string; created_at: string }>;
  teachers: Array<{ id: string; name: string; email: string; mapel: MapelCode; created_at: string }>;
  students: Array<{ id: string; nama: string; kelas: string; email: string | null; nis: string; created_at: string }>;
  classes: Array<{ id: string; name: string; class_code: string; language: string; teacher_name: string | null; student_count: number }>;
}

interface ManajemenShellProps {
  children: (ctx: {
    overview: ManajemenOverviewData;
    reloadOverview: () => Promise<void>;
  }) => ReactNode;
}

export function ManajemenShell({ children }: ManajemenShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { messages } = useI18n();

  const [loading, setLoading] = useState(true);
  const [unauthorized, setUnauthorized] = useState(false);
  const [overview, setOverview] = useState<ManajemenOverviewData | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const reloadOverview = useCallback(async () => {
    setFetchError(null);
    try {
      const res = await fetch('/api/admin/manage', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        setUnauthorized(true);
        setOverview(null);
        return;
      }
      if (!res.ok) {
        setFetchError('Gagal memuat data manajemen.');
        return;
      }
      const data = (await res.json()) as ManajemenOverviewData;
      setUnauthorized(false);
      setOverview(data);
    } catch {
      setFetchError('Gagal terhubung ke server manajemen.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadOverview();
  }, [reloadOverview]);

  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [pathname]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ role: 'all' }),
      });
      try {
        window.sessionStorage.removeItem('nola_jwt');
      } catch {
        // Ignore storage errors
      }
      notifyAuthChanged();
      router.push('/app');
    } finally {
      setLoggingOut(false);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center gap-2 text-sm font-semibold text-[#64748B]">
        <Loader2 className="h-5 w-5 animate-spin text-[#FF6B1A]" aria-hidden="true" />
        <span>{messages.common.loading}</span>
      </div>
    );
  }

  if (unauthorized || !overview) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center sm:px-6">
        <div className="nola-card p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FFF3EB] text-[#FF6B1A]">
            <ShieldAlert className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="mt-4 text-2xl font-extrabold text-[#0B1A33]">
            Wajib Login Akun Manajemen
          </h1>
          <p className="mt-2 text-sm text-[#64748B]">
            Akses portal manajemen khusus untuk <strong>Superadmin</strong> dan <strong>Admin</strong>.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link href="/app/manajemen/login" className="nola-btn-primary">
              <span>Masuk Sebagai Manajemen</span>
            </Link>
            <Link href="/app" className="nola-btn-secondary">
              <span>Kembali</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isSuperAdmin = overview.actor.isSuperAdmin;

  const navGroups = [
    {
      href: '/app/manajemen',
      label: 'Ringkasan',
      icon: LayoutDashboard,
      count: undefined as number | undefined,
    },
    {
      href: '/app/manajemen/guru',
      label: 'Kelola Guru',
      icon: GraduationCap,
      count: overview.counts.teachers,
    },
    {
      href: '/app/manajemen/siswa',
      label: 'Kelola Siswa',
      icon: Users,
      count: overview.counts.students,
    },
    {
      href: '/app/manajemen/kelas',
      label: 'Kelola Kelas',
      icon: BookOpen,
      count: overview.counts.classes,
    },
    ...(isSuperAdmin
      ? [
          {
            href: '/app/manajemen/admin',
            label: 'Kelola Admin',
            icon: ShieldCheck,
            count: overview.counts.admins,
          },
        ]
      : []),
  ];

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        {/* Brand & Role Distinction Badge */}
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#EBE3D9]">
          <Link href="/app/manajemen" className="inline-flex items-center">
            <NolaLogo />
          </Link>
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(false)}
            aria-label={messages.common.close}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F7F1E6] lg:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Distinct Superadmin vs Admin Panel Pill */}
        <div
          className={`mt-4 rounded-2xl border p-3 ${
            isSuperAdmin
              ? 'border-[#0B1A33] bg-[#0B1A33] text-white'
              : 'border-[#BFDBFE] bg-[#EEF4FF] text-[#0B1A33]'
          }`}
        >
          <div className="flex items-center gap-2">
            <ShieldCheck
              className={`h-4 w-4 shrink-0 ${isSuperAdmin ? 'text-[#FF6B1A]' : 'text-[#165DFC]'}`}
              aria-hidden="true"
            />
            <span className="text-[11px] font-black uppercase tracking-wider">
              {isSuperAdmin ? 'SUPERADMIN' : 'ADMIN PORTAL'}
            </span>
          </div>
          <p className={`mt-1 text-[11px] ${isSuperAdmin ? 'text-slate-300' : 'text-[#4A5568]'}`}>
            {isSuperAdmin
              ? `Akses Penuh (${overview.superadminCount}/${overview.maxSuperadminCount} akun)`
              : 'Kelola Guru, Siswa & Kelas'}
          </p>
        </div>

        {/* Main Navigation Items */}
        <nav aria-label="Menu Manajemen" className="mt-5 space-y-1">
          <p className="px-3 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
            Menu Utama
          </p>
          {navGroups.map(({ href, label, icon: Icon, count }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-bold transition-all ${
                  active
                    ? 'bg-[#0B1A33] text-white shadow-xs'
                    : 'text-[#4A5568] hover:bg-[#F7F1E6] hover:text-[#0B1A33]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[#FF6B1A]' : 'text-[#64748B]'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{label}</span>
                </span>
                {count !== undefined && (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                      active
                        ? 'bg-white/15 text-white'
                        : 'bg-[#F7F1E6] text-[#0B1A33]'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </Link>
            );
          })}

          <div className="pt-3">
            <p className="px-3 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-[#64748B]">
              Otomatisasi
            </p>
            <Link
              href="/app/manajemen/scripting"
              aria-current={pathname === '/app/manajemen/scripting' ? 'page' : undefined}
              className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-bold transition-all ${
                pathname === '/app/manajemen/scripting'
                  ? 'bg-[#FF6B1A] text-white shadow-xs'
                  : 'text-[#4A5568] hover:bg-[#FFF3EB] hover:text-[#B94100]'
              }`}
            >
              <Terminal
                className={`h-4 w-4 shrink-0 ${
                  pathname === '/app/manajemen/scripting' ? 'text-white' : 'text-[#FF6B1A]'
                }`}
                aria-hidden="true"
              />
              <span>AI &amp; Scripting</span>
            </Link>
          </div>
        </nav>
      </div>

      {/* Bottom Account + Logout */}
      <div className="mt-6 space-y-2 border-t border-[#EBE3D9] pt-4 pb-[env(safe-area-inset-bottom)] lg:pb-0">
        <div className="rounded-xl bg-[#FBF6EE] px-3 py-2.5">
          <p className="truncate text-xs font-extrabold text-[#0B1A33]">{overview.actor.name}</p>
          <p className="truncate text-[11px] text-[#64748B]">{overview.actor.email}</p>
        </div>
        <button
          type="button"
          onClick={() => void handleLogout()}
          disabled={loggingOut}
          className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#EBE3D9] bg-white px-3 py-2 text-xs font-bold text-[#4A5568] transition-all hover:border-red-300 hover:bg-red-50 hover:text-red-600 active:scale-[0.97] lg:min-h-0"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{messages.nav.logout}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-[#FBF6EE]">
      {/* Desktop Left Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 border-r border-[#EBE3D9] bg-white lg:sticky lg:top-0 lg:block lg:h-dvh">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Top Compact Bar + Drawer */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-[#0B1A33]/40 backdrop-blur-xs lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileDrawerOpen(false);
          }}
        >
          <aside className="h-full w-72 border-r border-[#EBE3D9] bg-white shadow-xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Header Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#EBE3D9] bg-white/95 px-4 py-2.5 backdrop-blur-md lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Buka menu sidebar"
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#EBE3D9] bg-[#FBF6EE] text-[#0B1A33] transition-transform duration-150 active:scale-[0.97]"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <NolaLogo />
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider ${
              isSuperAdmin ? 'bg-[#0B1A33] text-[#FF6B1A]' : 'bg-[#EEF4FF] text-[#165DFC]'
            }`}
          >
            {isSuperAdmin ? 'SUPERADMIN' : 'ADMIN'}
          </span>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {fetchError && (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700"
            >
              {fetchError}
            </div>
          )}
          {children({ overview, reloadOverview })}
        </main>
      </div>
    </div>
  );
}
