'use client';

import { EntityManagerPage } from '@/components/manajemen/EntityManagerPage';

export default function ManajemenSiswaPage() {
  return (
    <EntityManagerPage
      entity="students"
      title="Kelola Akun Siswa"
      subtitle="Tambah siswa secara manual berdasarkan NIS atau gunakan AI Scripting untuk data masif."
      addLabel="Tambah Siswa"
    />
  );
}
