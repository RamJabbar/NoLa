'use client';

import { EntityManagerPage } from '@/components/manajemen/EntityManagerPage';

export default function ManajemenGuruPage() {
  return (
    <EntityManagerPage
      entity="teachers"
      title="Kelola Akun Guru"
      subtitle="Tambah guru manual atau kelola daftar guru berdasarkan mata pelajaran (ID, EN, DE)."
      addLabel="Tambah Guru"
    />
  );
}
