'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  Terminal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';
import {
  ManajemenShell,
  type ManajemenOverviewData,
} from '@/components/manajemen/ManajemenShell';
import type { MapelCode } from '@/types';

export type EntityKind = 'teachers' | 'students' | 'classes' | 'admins';

interface EntityManagerPageProps {
  entity: EntityKind;
  title: string;
  subtitle: string;
  addLabel: string;
}

export function EntityManagerPage({
  entity,
  title,
  subtitle,
  addLabel,
}: EntityManagerPageProps) {
  const { messages } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const [formNama, setFormNama] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formMapel, setFormMapel] = useState<MapelCode>('DE');
  const [formKelas, setFormKelas] = useState('10A');
  const [formNis, setFormNis] = useState('');
  const [formTeacherId, setFormTeacherId] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <ManajemenShell>
      {({ overview, reloadOverview }) => {
        const isSuperAdmin = overview.actor.isSuperAdmin;

        if (entity === 'admins' && !isSuperAdmin) {
          return (
            <div className="nola-card p-8 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
                <ShieldAlert className="h-6 w-6" aria-hidden="true" />
              </div>
              <h1 className="mt-4 text-xl font-extrabold text-[#0B1A33]">
                Khusus Superadmin
              </h1>
              <p className="mt-1.5 text-sm text-[#64748B]">
                Hanya Superadmin yang memiliki akses untuk mengelola akun Admin.
              </p>
              <Link href="/app/manajemen" className="nola-btn-primary mt-5">
                <span>Kembali ke Ringkasan</span>
              </Link>
            </div>
          );
        }

        const handleCreate = async (e: FormEvent<HTMLFormElement>) => {
          e.preventDefault();
          setError(null);
          setNotice(null);
          setCreating(true);

          try {
            const payload =
              entity === 'classes'
                ? {
                    type: 'class' as const,
                    name: formNama.trim(),
                    language: formMapel.toLowerCase(),
                    teacherId: formTeacherId || undefined,
                  }
                : {
                    type: 'account' as const,
                    role:
                      entity === 'admins'
                        ? ('admin' as const)
                        : entity === 'teachers'
                          ? ('teacher' as const)
                          : ('student' as const),
                    nama: formNama.trim(),
                    email: formEmail.trim() || undefined,
                    password: formPassword,
                    mapel: formMapel,
                    kelas: formKelas.trim(),
                    nis: formNis.trim(),
                  };

            const res = await fetch('/api/admin/manage', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify(payload),
            });
            const data = (await res.json().catch(() => ({}))) as {
              error?: string;
              result?: { detail: string };
            };
            if (!res.ok) {
              setError(data.error ?? 'Gagal menambahkan data.');
              return;
            }
            setNotice(data.result?.detail ?? 'Data berhasil ditambahkan.');
            setFormNama('');
            setFormEmail('');
            setFormPassword('');
            setFormNis('');
            setModalOpen(false);
            await reloadOverview();
          } catch {
            setError(messages.common.error);
          } finally {
            setCreating(false);
          }
        };

        const handleDelete = async (id: string) => {
          setError(null);
          setNotice(null);
          const typeMap = {
            admins: 'admin',
            teachers: 'teacher',
            students: 'student',
            classes: 'class',
          } as const;
          const res = await fetch('/api/admin/manage', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ entityType: typeMap[entity], id }),
          });
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          if (!res.ok) {
            setError(data.error ?? 'Gagal menghapus item.');
            return;
          }
          setNotice('Data berhasil dihapus.');
          await reloadOverview();
        };

        return (
          <EntityInnerView
            entity={entity}
            title={title}
            subtitle={subtitle}
            addLabel={addLabel}
            overview={overview}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            onOpenAdd={() => {
              setError(null);
              setModalOpen(true);
            }}
            onDelete={handleDelete}
            error={error}
            notice={notice}
            modalOpen={modalOpen}
            onCloseModal={() => setModalOpen(false)}
            onSubmitCreate={handleCreate}
            formNama={formNama}
            setFormNama={setFormNama}
            formEmail={formEmail}
            setFormEmail={setFormEmail}
            formPassword={formPassword}
            setFormPassword={setFormPassword}
            showPassword={showPassword}
            setShowPassword={setShowPassword}
            formMapel={formMapel}
            setFormMapel={setFormMapel}
            formKelas={formKelas}
            setFormKelas={setFormKelas}
            formNis={formNis}
            setFormNis={setFormNis}
            formTeacherId={formTeacherId}
            setFormTeacherId={setFormTeacherId}
            creating={creating}
            closeLabel={messages.common.close}
          />
        );
      }}
    </ManajemenShell>
  );
}

interface EntityInnerViewProps {
  entity: EntityKind;
  title: string;
  subtitle: string;
  addLabel: string;
  overview: ManajemenOverviewData;
  searchQuery: string;
  setSearchQuery: (v: string) => void;
  onOpenAdd: () => void;
  onDelete: (id: string) => Promise<void>;
  error: string | null;
  notice: string | null;
  modalOpen: boolean;
  onCloseModal: () => void;
  onSubmitCreate: (e: FormEvent<HTMLFormElement>) => Promise<void>;
  formNama: string;
  setFormNama: (v: string) => void;
  formEmail: string;
  setFormEmail: (v: string) => void;
  formPassword: string;
  setFormPassword: (v: string) => void;
  showPassword: boolean;
  setShowPassword: (v: (p: boolean) => boolean) => void;
  formMapel: MapelCode;
  setFormMapel: (v: MapelCode) => void;
  formKelas: string;
  setFormKelas: (v: string) => void;
  formNis: string;
  setFormNis: (v: string) => void;
  formTeacherId: string;
  setFormTeacherId: (v: string) => void;
  creating: boolean;
  closeLabel: string;
}

function EntityInnerView(props: EntityInnerViewProps) {
  const q = props.searchQuery.trim().toLowerCase();

  const filteredTeachers = useMemo(
    () =>
      props.overview.teachers.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.email.toLowerCase().includes(q) ||
          t.mapel.toLowerCase().includes(q)
      ),
    [props.overview.teachers, q]
  );

  const filteredStudents = useMemo(
    () =>
      props.overview.students.filter(
        (s) =>
          s.nama.toLowerCase().includes(q) ||
          s.nis.toLowerCase().includes(q) ||
          s.kelas.toLowerCase().includes(q)
      ),
    [props.overview.students, q]
  );

  const filteredClasses = useMemo(
    () =>
      props.overview.classes.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.class_code.toLowerCase().includes(q) ||
          (c.teacher_name ?? '').toLowerCase().includes(q)
      ),
    [props.overview.classes, q]
  );

  const filteredAdmins = useMemo(
    () =>
      props.overview.admins.filter(
        (a) => a.name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q)
      ),
    [props.overview.admins, q]
  );

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-sans text-2xl font-black tracking-tight text-[#0B1A33]">
            {props.title}
          </h1>
          <p className="mt-0.5 text-sm text-[#64748B]">{props.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/app/manajemen/scripting"
            className="nola-btn-secondary !min-h-10 !px-4 !text-xs"
          >
            <Terminal className="h-3.5 w-3.5 text-[#FF6B1A]" aria-hidden="true" />
            <span>Batch via AI Scripting</span>
          </Link>
          <button
            type="button"
            onClick={props.onOpenAdd}
            className="nola-btn-primary !min-h-10 !px-4 !text-xs"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{props.addLabel}</span>
          </button>
        </div>
      </div>

      {props.error && !props.modalOpen && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-2xl border border-red-300 bg-red-50 p-3.5 text-sm font-semibold text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{props.error}</span>
        </div>
      )}

      {props.notice && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-2xl border border-emerald-300 bg-emerald-50 p-3.5 text-sm font-semibold text-emerald-800"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{props.notice}</span>
        </div>
      )}

      {/* Search + Clean Data Table Card */}
      <div className="nola-card overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-[#EBE3D9] bg-[#FBF6EE]/60 px-5 py-3.5">
          <div className="relative w-full sm:w-80">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={props.searchQuery}
              onChange={(e) => props.setSearchQuery(e.target.value)}
              placeholder="Cari data..."
              className="w-full rounded-full border border-[#EBE3D9] bg-white py-1.5 pr-4 pl-9 text-xs text-[#0B1A33] focus:border-[#165DFC] focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto p-5">
          {props.entity === 'teachers' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#EBE3D9] text-[#64748B]">
                  <th className="py-2 pr-3 font-bold">Nama</th>
                  <th className="py-2 pr-3 font-bold">Email</th>
                  <th className="py-2 pr-3 font-bold">Mapel</th>
                  <th className="py-2 text-right font-bold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE3D9]/60">
                {filteredTeachers.map((t) => (
                  <tr key={t.id}>
                    <td className="py-3 pr-3 font-bold text-[#0B1A33]">{t.name}</td>
                    <td className="py-3 pr-3 text-[#4A5568]">{t.email}</td>
                    <td className="py-3 pr-3">
                      <span className="rounded-full bg-[#FFF3EB] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#B94100]">
                        {t.mapel}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void props.onDelete(t.id)}
                        aria-label={`Hapus ${t.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {props.entity === 'students' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#EBE3D9] text-[#64748B]">
                  <th className="py-2 pr-3 font-bold">Nama</th>
                  <th className="py-2 pr-3 font-bold">NIS</th>
                  <th className="py-2 pr-3 font-bold">Kelas</th>
                  <th className="py-2 pr-3 font-bold">Email Reset</th>
                  <th className="py-2 text-right font-bold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE3D9]/60">
                {filteredStudents.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 pr-3 font-bold text-[#0B1A33]">{s.nama}</td>
                    <td className="py-3 pr-3 font-mono font-semibold text-[#165DFC]">{s.nis}</td>
                    <td className="py-3 pr-3 font-medium text-[#0B1A33]">{s.kelas}</td>
                    <td className="py-3 pr-3 text-[#64748B]">{s.email ?? '—'}</td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void props.onDelete(s.id)}
                        aria-label={`Hapus ${s.nama}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {props.entity === 'classes' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#EBE3D9] text-[#64748B]">
                  <th className="py-2 pr-3 font-bold">Nama Kelas</th>
                  <th className="py-2 pr-3 font-bold">Kode Kelas</th>
                  <th className="py-2 pr-3 font-bold">Bahasa</th>
                  <th className="py-2 pr-3 font-bold">Guru Pengampu</th>
                  <th className="py-2 pr-3 font-bold">Peserta</th>
                  <th className="py-2 text-right font-bold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE3D9]/60">
                {filteredClasses.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 pr-3 font-bold text-[#0B1A33]">{c.name}</td>
                    <td className="py-3 pr-3 font-mono font-bold text-[#1D4ED8]">{c.class_code}</td>
                    <td className="py-3 pr-3 uppercase font-bold text-[#4A5568]">{c.language}</td>
                    <td className="py-3 pr-3 text-[#4A5568]">{c.teacher_name ?? '—'}</td>
                    <td className="py-3 pr-3 font-semibold text-[#0B1A33]">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5 text-[#64748B]" />
                        {c.student_count}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void props.onDelete(c.id)}
                        aria-label={`Hapus ${c.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {props.entity === 'admins' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#EBE3D9] text-[#64748B]">
                  <th className="py-2 pr-3 font-bold">Nama</th>
                  <th className="py-2 pr-3 font-bold">Email</th>
                  <th className="py-2 pr-3 font-bold">Role</th>
                  <th className="py-2 text-right font-bold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EBE3D9]/60">
                {filteredAdmins.map((a) => (
                  <tr key={a.id}>
                    <td className="py-3 pr-3 font-bold text-[#0B1A33]">{a.name}</td>
                    <td className="py-3 pr-3 text-[#4A5568]">{a.email}</td>
                    <td className="py-3 pr-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                          a.role === 'superadmin'
                            ? 'bg-[#0B1A33] text-[#FF6B1A]'
                            : 'bg-[#EEF4FF] text-[#165DFC]'
                        }`}
                      >
                        {a.role}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      {a.role === 'superadmin' ? (
                        <span className="text-[11px] font-semibold text-[#64748B]">Terkunci</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void props.onDelete(a.id)}
                          aria-label={`Hapus ${a.name}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748B] hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Add Manual Modal */}
      {props.modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) props.onCloseModal();
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1A33]/45 p-4 backdrop-blur-xs"
        >
          <div className="nola-dropdown-in nola-card w-full max-w-md p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-extrabold text-[#0B1A33]">{props.addLabel}</h2>
              <button
                type="button"
                onClick={props.onCloseModal}
                aria-label={props.closeLabel}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] text-[#4A5568]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {props.error && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-semibold text-red-700"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{props.error}</span>
              </div>
            )}

            <form onSubmit={(e) => void props.onSubmitCreate(e)} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-[#0B1A33]">
                  {props.entity === 'classes' ? 'Nama Kelas' : 'Nama Lengkap'}
                </label>
                <input
                  type="text"
                  required
                  minLength={1}
                  value={props.formNama}
                  onChange={(e) => props.setFormNama(e.target.value)}
                  placeholder={props.entity === 'classes' ? 'Bahasa Jerman 10B' : 'Nama lengkap'}
                  className="mt-1 block w-full rounded-xl border border-[#E7DFD3] bg-[#FBF6EE]/60 px-3 py-2 text-sm text-[#0B1A33]"
                />
              </div>

              {props.entity !== 'classes' && (
                <div>
                  <label className="block text-xs font-bold text-[#0B1A33]">
                    {props.entity === 'students' ? 'Email (Opsional)' : 'Email Unik'}
                  </label>
                  <input
                    type="email"
                    required={props.entity !== 'students'}
                    value={props.formEmail}
                    onChange={(e) => props.setFormEmail(e.target.value)}
                    placeholder="nama@nola.edu"
                    className="mt-1 block w-full rounded-xl border border-[#E7DFD3] bg-[#FBF6EE]/60 px-3 py-2 text-sm text-[#0B1A33]"
                  />
                </div>
              )}

              {props.entity === 'students' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-[#0B1A33]">Kelas / Kode</label>
                    <input
                      type="text"
                      required
                      value={props.formKelas}
                      onChange={(e) => props.setFormKelas(e.target.value)}
                      className="mt-1 block w-full rounded-xl border border-[#E7DFD3] bg-[#FBF6EE]/60 px-3 py-2 text-sm text-[#0B1A33]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#0B1A33]">NIS</label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      value={props.formNis}
                      onChange={(e) => props.setFormNis(e.target.value.replace(/\s+/g, ''))}
                      placeholder="20260123"
                      className="mt-1 block w-full rounded-xl border border-[#E7DFD3] bg-[#FBF6EE]/60 px-3 py-2 font-mono text-sm text-[#0B1A33]"
                    />
                  </div>
                </div>
              )}

              {(props.entity === 'teachers' || props.entity === 'classes') && (
                <div>
                  <label className="block text-xs font-bold text-[#0B1A33]">
                    {props.entity === 'teachers' ? 'Mapel (EN / ID / DE)' : 'Bahasa Utama'}
                  </label>
                  <select
                    value={props.formMapel}
                    onChange={(e) => props.setFormMapel(e.target.value as MapelCode)}
                    className="mt-1 block w-full rounded-xl border border-[#E7DFD3] bg-[#FBF6EE]/60 px-3 py-2 text-sm font-bold text-[#0B1A33]"
                  >
                    <option value="ID">ID — Bahasa Indonesia</option>
                    <option value="EN">EN — English</option>
                    <option value="DE">DE — Deutsch</option>
                  </select>
                </div>
              )}

              {props.entity === 'classes' && (
                <div>
                  <label className="block text-xs font-bold text-[#0B1A33]">Guru Pengampu</label>
                  <select
                    value={props.formTeacherId}
                    onChange={(e) => props.setFormTeacherId(e.target.value)}
                    className="mt-1 block w-full rounded-xl border border-[#E7DFD3] bg-[#FBF6EE]/60 px-3 py-2 text-sm text-[#0B1A33]"
                  >
                    <option value="">Otomatis (Guru pertama)</option>
                    {props.overview.teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.mapel})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {props.entity !== 'classes' && (
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-[#0B1A33]">Password</label>
                    <span
                      className={`text-[11px] font-bold ${
                        props.formPassword.length >= 8 ? 'text-emerald-700' : 'text-[#64748B]'
                      }`}
                    >
                      Min. 8 karakter {props.formPassword.length >= 8 ? '✓' : ''}
                    </span>
                  </div>
                  <div className="relative mt-1">
                    <input
                      type={props.showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={props.formPassword}
                      onChange={(e) => props.setFormPassword(e.target.value)}
                      placeholder="Minimal 8 karakter"
                      className="block w-full rounded-xl border border-[#E7DFD3] bg-[#FBF6EE]/60 py-2 pr-10 pl-3 text-sm text-[#0B1A33]"
                    />
                    <button
                      type="button"
                      onClick={() => props.setShowPassword((p) => !p)}
                      aria-label="Toggle password"
                      className="absolute top-1/2 right-2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-[#64748B]"
                    >
                      {props.showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={props.onCloseModal}
                  className="nola-btn-secondary !min-h-10 !px-4 !text-sm"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={props.creating}
                  className="nola-btn-primary !min-h-10 !px-5 !text-sm"
                >
                  {props.creating && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  <span>Simpan</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
