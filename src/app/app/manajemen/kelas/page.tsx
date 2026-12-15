'use client';

import { EntityManagerPage } from '@/components/manajemen/EntityManagerPage';

export default function ManajemenKelasPage() {
  return (
    <EntityManagerPage
      entity="classes"
      title="Kelola Kelas"
      subtitle="Buat kelas baru lengkap dengan kode gabung otomatis serta atur guru pengampu."
      addLabel="Tambah Kelas"
    />
  );
}
