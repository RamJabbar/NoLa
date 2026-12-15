# NoLa — Papan Tulis Pintar untuk Pembelajaran Bahasa

**NoLa** adalah aplikasi web papan tulis digital berbasis AI untuk kelas bahasa (**Bahasa Indonesia**, **Bahasa Inggris**, dan **Bahasa Jerman**). Guru berbicara, papan langsung terbentuk dan tersinkronisasi real-time ke perangkat siswa, lalu materi dapat disimpan, diterjemahkan langsung di papan, dijadikan kuis live, dipajang di mading digital, serta diubah menjadi challenge mandiri dan latihan berbicara.

---

## Ringkasan Mode

- **Mode Kelas (Live):** Papan tulis pintar berbasis suara + sinkronisasi real-time Socket.IO (`< 1 dtk`), gabung siswa lewat kode kelas / QR tanpa email, presensi otomatis, roda putar & bagi kelompok, kuis papan live, terjemahan langsung di papan, ekspor PNG/PDF, dan izin edit siswa terkendali (1 siswa pada satu waktu).
- **Mode Mandiri:** Challenge belajar mandiri (pilihan ganda, isian rumpang, dan soal berbicara), latihan berbicara baca-lalu-dikoreksi tanpa menyimpan audio dan tanpa skor aksen (Indonesia, Inggris, Jerman), mading digital baca-saja, kamus offline trilingual, poin & level pribadi, serta dasbor progres guru.

### Keunggulan AI papan tulis

- **Agen papan berbasis Google ADK** dapat merancang beberapa materi dalam satu permintaan, membaca konteks papan yang sudah ada, dan mencoba memperbaiki rancangan yang gagal validasi.
- **Bisa menggambar komponen SVG sendiri** seperti diagram, garis, bentuk, kurva, dan label. Server menyusun SVG dari geometri yang dibatasi dan tervalidasi.
- **Preview aman untuk guru.** Materi baru berupa draf, penempatannya menghindari kartu yang ada, dan hasil tidak tersimpan atau dipublikasikan otomatis.
- **Gemini 3.1 Flash-Lite** berjalan di server. Tanpa API key, parser lokal tetap dapat menangani perintah papan terstruktur.
- **Batas sumber daya jelas:** hingga enam item, 40 bentuk per SVG, tiga panggilan model, dan timeout inferensi empat detik.

Aktifkan dengan mengisi `GEMINI_API_KEY` dan `NOLA_AUTH_SECRET` di environment server. Dokumentasi request dan response ada di [docs/board-agent.md](docs/board-agent.md). Integrasi tombol dan renderer SVG ke kanvas belum tersedia.

---

## Rute aplikasi

Buka `/` untuk pengenalan NoLa atau `/app` untuk ruang belajar. Tautan kelas dan materi lama dialihkan ke rute baru.

Untuk sinkronisasi Firebase RTDB, gunakan instance khusus NoLa, terapkan `database.rules.json`, lalu isi `FIREBASE_DATABASE_URL` dan `FIREBASE_DATABASE_SECRET` di server. Tanpa konfigurasi ini, jalankan custom server NoLa untuk sinkronisasi Socket.IO. Akun, kelas, dan progres tetap tersimpan di SQLite.

## Tech Stack

- **Framework:** Next.js 15 (App Router, React 19, TypeScript) + Tailwind CSS v4
- **Real-Time Sync:** Custom Node HTTP Server (`server.ts`) + Socket.IO pada satu port
- **Database:** SQLite lokal (`better-sqlite3`, mode WAL, zero-setup dengan demo seed otomatis)
- **Suara & Privasi:** Browser W3C Web Speech API (`SpeechRecognition` & `SpeechSynthesis`) — 100% di perangkat, **tidak pernah menyimpan atau mengunggah rekaman suara**
- **AI Engine:** Jalur cepat deterministik lokal (`< 50 ms`, berjalan tanpa API key untuk demo juri) + dukungan opsional LLM server-side (`OPENAI_API_KEY` atau `GEMINI_API_KEY`) dengan rate limit dan fallback aman
- **Testing:** Vitest (unit & integration test)

---

## Cara Menjalankan

### Prasyarat
- Node.js 20+ (diuji pada Node.js 22)
- npm

### Menjalankan Lokal (Mode Development)
```bash
npm install
npm run dev
```
Aplikasi berjalan di `http://localhost:3000`. Database SQLite dibuat otomatis di `data/nola.db` lengkap dengan data demo awal.

### Menjalankan Mode Produksi
```bash
npm run build
npm start
```

### Menjalankan Pengujian Otomatis
```bash
npm run typecheck
npm test
```

### Variabel Lingkungan Opsional (`.env.local`)
Aplikasi **berjalan penuh tanpa API key** menggunakan fast-path lokal. Jika ingin mengaktifkan penyempurnaan LLM opsional di sisi server, salin `.env.example` ke `.env.local`:
- `OPENAI_API_KEY` atau `GEMINI_API_KEY` — hanya dibaca di server (tidak pernah dikirim ke browser)
- `NOLA_AUTH_SECRET` — kunci penandatanganan sesi cookie HMAC-SHA256 (opsional untuk lokal)
- `PORT` — port server (default `3000`)
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` — konfigurasi SMTP untuk pengiriman OTP reset password. Gunakan TLS; port 465 menggunakan TLS langsung, port lain menggunakan STARTTLS. Reset membutuhkan `NOLA_AUTH_SECRET` minimal 16 karakter.

OTP berlaku 10 menit, hanya sekali pakai, dan dibatasi lima percobaan. Database harus persisten dan dibagikan antar instance agar OTP bekerja konsisten. Seed demo otomatis dimatikan di produksi. Data dan kredensial demo yang sudah telanjur tersimpan perlu ditangani secara terpisah. Eksekusi skrip manajemen sementara dinonaktifkan karena celah isolasi; mode perencanaan tetap tersedia.


---

## Panduan Demo 3 Menit (Tanpa Instal & Tanpa API Key)

Akun dan kelas demo otomatis tersedia:
- **Demo Guru (1-klik di `/app/login` atau Ruang Guru di `/app/teacher`):** `guru@nola.edu` / `nola2026`
- **Kode Kelas Demo:** `NOLA26` (*Bahasa Jerman & Inggris 10A*)

Alur uji cepat (mengikuti PRD Bagian 9 — dibuka dengan elemen bahasa 5.1a):
1. Buka `/` -> klik **Masuk Demo Guru** -> buka **Papan Live** kelas `NOLA26` -> klik **QR Kelas** untuk menampilkan kode/QR.
2. Di tab/HP lain, buka `/app/join?code=NOLA26` -> masukkan nama panggilan (tanpa email) -> siswa langsung masuk papan live dan otomatis tercatat **Hadir**.
3. Di papan guru, tekan mikrofon (atau ketik cepat) *"buat kartu kosakata tema makanan, bahasa Jerman"* -> kartu kosakata (artikel `der/die/das`, arti Indonesia, contoh kalimat, tombol dengar) terbentuk sebagai draf -> guru dapat **Edit** lalu klik **Bagikan** agar tampil real-time di layar siswa. Coba juga *"bedah kalimat: Adik membaca buku di perpustakaan"* dan *"bandingkan kalimat ini dalam bahasa Indonesia dan Jerman"*.
4. Klik elemen papan -> pilih **Terjemahkan: DE** -> kartu terjemahan muncul tepat di samping elemen asli dengan karakter Jerman (`ä, ö, ü, ß`) terjaga.
5. Klik **Buat Kuis** pada elemen (atau buka tab **Kuis Papan** -> **Buat Kuis dari Papan (AI)**) -> tinjau/edit -> **Jalankan Live** -> siswa menjawab 1x per soal -> guru menutup kuis dan menampilkan ringkasan `% benar`.
6. Buka tab **Presensi & Roda Putar** -> putar roda (hanya siswa hadir) atau bagi N kelompok lalu klik **Tempel ke Papan & Simpan**.
7. Klik **Simpan Materi** (centang *Publikasikan ke Mading*), coba ekspor **PNG** / **PDF**, dan buka tautan baca-saja `/app/materials/[token]` serta `/app/mading`.
8. Buka `/app/teacher/challenges` -> buat Challenge dari materi (pilihan ganda, isian, dan soal berbicara) -> kerjakan di `/app/student/challenges` -> skor & poin otomatis bertambah.
9. Klik **Latihan Bicara** langsung dari elemen papan (atau buka `/app/speaking` untuk kalimat dari papan/materi guru), cek kamus offline di `/app/dictionary` (dan tombol **Simpan ke Kamus** pada kartu kosakata), lalu lihat progres siswa + kata yang sering salah di `/app/teacher/dashboard`.

---

## Daftar Fitur yang Berfungsi

### P0 — Inti Kelas Live
- [x] **5.1 Papan AI berbasis suara:** Web Speech API (ID/EN/DE) + input teks cadangan, fast-path `< 50 ms`, edit manual semua jenis elemen, hapus, undo/redo (`Ctrl+Z`/`Ctrl+Y`), fallback templat kosong jika AI gagal.
- [x] **5.1a Elemen bahasa di papan (Elemen 1, 2, 3):** Kartu kosakata (mengambil dari kamus bawaan + artikel `der/die/das` + tombol dengar TTS), bedah kalimat berwarna sesuai aturan bahasa (ID SPOK, EN SVO, DE V2), dan perbandingan dua bahasa berdampingan dengan penanda urutan kata; status draf sebelum dibagikan ke siswa; tombol langsung **Latihan Bicara**, **Buat Kuis**, dan **Simpan ke Kamus**.
- [x] **5.2 Papan live guru & siswa:** Gabung kode kelas / QR tanpa instal aplikasi, sinkronisasi Socket.IO `< 1 dtk`, status koneksi & sambung ulang otomatis, zoom & geser nyaman di layar HP, baca-saja default untuk siswa.
- [x] **5.3 Presensi otomatis & roda putar:** Hadir otomatis saat gabung, koreksi manual Hadir/Tidak Hadir, riwayat presensi per pertemuan, roda putar pilih 1 siswa & bagi N kelompok khusus siswa hadir, tampil di papan & tersimpan.
- [x] **5.4 Kuis singkat di papan:** Draft otomatis AI dari isi papan atau manual, tipe pilihan ganda (termasuk artikel Jerman `der/die/das`) & isian rumpang, review & edit guru, kirim 1x per soal (anti-duplikat), jumlah penjawab live & ringkasan `% benar`.
- [x] **5.5 Terjemahan langsung di papan:** Terjemahan ID/EN/DE langsung dari elemen papan menjadi kartu baru di samping teks asli, umlaut (`ä, ö, ü`) & `ß` tampil akurat, tanpa halaman terjemahan terpisah, teks asli tetap aman saat gagal.
- [x] **5.6 Simpan & bagikan materi:** Simpan ke daftar materi guru, ekspor PNG resolusi tinggi & PDF cetak rapi, tautan baca-saja publik `/app/materials/[token]`.

### P1 — Pembelajaran Mandiri & Analitik (Urutan 1–8)
- [x] **1. Challenge (PG & isian):** Dibuat dari materi (AI/manual), kesulitan Mudah/Sedang/Sulit, tenggat opsional, batas percobaan, perhitungan poin otomatis dengan peluruhan percobaan ulang (`100% -> 75% -> 50% -> 25%`), tampilan hasil per siswa.
- [x] **2. Latihan berbicara Indonesia & Inggris:** Baca lalu dikoreksi per kata (`benar`, `salah`, `terlewat`), contoh TTS opsional, umpan balik jujur tanpa skor aksen, tanpa simpan audio, pesan jelas jika mikrofon ditolak / tidak ada suara, fallback ketik.
- [x] **3. Mading digital:** Guru terbitkan/ubah/hapus dari materi tersimpan; siswa baca-saja dengan filter bahasa & pencarian; tanpa komentar atau unggahan siswa.
- [x] **4. Dashboard progres guru:** Ringkasan kelas (rata-rata skor, siswa aktif), tabel per siswa, grafik SVG skor rata-rata & kata yang paling sering salah pada latihan berbicara.
- [x] **5. Poin & level siswa:** Profil level & progres poin pribadi, pengaturan bobot poin per tingkat kesulitan oleh guru, papan peringkat opsional **nonaktif secara bawaan** dan hanya dapat dinyalakan guru.
- [x] **6. Soal berbicara di dalam challenge:** Tipe soal `speaking` terintegrasi pada pembuat & pengerjaan challenge dengan verifikasi kecocokan kata di server.
- [x] **7. Latihan berbicara Jerman:** Dukungan penuh `de-DE` termasuk ketelitian umlaut (`ä, ö, ü`), `ß`, dan artikel `der/die/das`.
- [x] **8. Kamus offline:** 186 entri trilingual terbundel (`< 150 KB`, pencarian `< 10 ms` offline), artikel Jerman, contoh kalimat, tombol dengar, halaman Kredit/Lisensi, dan tambah kata kustom oleh guru.

### P2 — Kolaborasi Terkendali
- [x] **Akses edit papan oleh siswa:** Siswa meminta akses edit, guru menyetujui/mencabut kapan saja, kunci edit maksimal 1 siswa pada satu waktu.
- [x] **Berbagi challenge antar-guru:** Kirim challenge lewat kode kelas tujuan; hanya masuk ke kelas tujuan setelah disetujui guru pemilik kelas tersebut.

---

## Batasan yang Diketahui & Klaim Offline Jujur

- **Cakupan Offline (PWA):** Hanya mencakup papan guru satu perangkat (snapshot lokal), latihan membaca & koreksi kata lokal, kuis lokal, dan kamus offline terbundel. **Papan live real-time, mading digital, penyimpanan challenge, dan poin membutuhkan koneksi jaringan.**
- **Web Speech API:** Ketersediaan pengenalan suara bergantung pada dukungan browser (Chrome/Edge/Android WebView sangat baik; Firefox/Safari tertentu terbatas). Selalu tersedia jalur input teks cadangan di papan suara dan latihan berbicara.
- **Database Lokal:** SQLite lokal cocok untuk demo lomba, server tunggal, dan uji lapangan cepat; untuk skala multi-server produksi diperlukan migrasi ke database terkelola.
- **Tidak Dibangun (Non-Goal / Roadmap):** Video call/chat suara, katalog kursus berlangganan, halaman translate mandiri, e-book terjemahan, peringkat publik global, percakapan bebas AI, dan paket bahasa Jepang (struktur `src/lib/i18n` sudah siap penambahan bahasa baru tanpa ubah logika inti).

-   
## Privasi, Keamanan & Kredit Lisensi

- **Privasi:** Siswa masuk cukup dengan nama panggilan (tanpa email), **tidak ada rekaman suara yang disimpan atau diunggah**, dan tidak ada pelacak pihak ketiga. Lihat `/app/privacy`.
- **Keamanan:** Sanitasi input, rate limiting pada endpoint AI, kunci API hanya di server, kode kelas acak kriptografis, cookie sesi `HttpOnly` bertanda tangan HMAC-SHA256.
- **Lisensi & Atribusi:**
  - *NoLa Open Classroom Lexicon* (`src/data/dictionary.json`, 186 entri) & *NoLa Classroom Speaking Sentences* (`src/data/speaking-sentences.json`, 48 kalimat): karya orisinal / domain publik **CC0 1.0 Universal**.
  - Dependensi open-source (Next.js, React, Socket.IO, better-sqlite3, Tailwind CSS, Lucide Icons, Zod, qrcode, Vitest) tercatat lengkap di halaman `/app/credits`.
- Dokumen kerja proyek: [docs/AUDIT.md](./docs/AUDIT.md), [docs/ASSUMPTIONS.md](./docs/ASSUMPTIONS.md), dan [docs/IDEAS.md](./docs/IDEAS.md).
