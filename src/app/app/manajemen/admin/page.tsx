'use client';

import { EntityManagerPage } from '@/components/manajemen/EntityManagerPage';

export default function ManajemenAdminPage() {
  return (
    <EntityManagerPage
      entity="admins"
      title="Kelola Akun Admin"
      subtitle="Khusus Superadmin: buat dan kelola akun Admin (Superadmin tetap terkunci maksimal 2 akun)."
      addLabel="Tambah Admin"
    />
  );
}
