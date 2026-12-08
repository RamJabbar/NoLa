# Audit Repositori & Status Fitur NoLa

Dokumen ini mencatat hasil audit awal repositori sesuai **Aturan 0.1** dan **Bagian 11 PRD NoLa** (*"Jika NoLa adalah repo baru, audit ulang dari awal"*), status implementasi seluruh cakupan P0/P1/P2, fitur yang sengaja dikecualikan, serta daftar periksa **Kriteria Penerimaan (KP)**.

---

## 1. Hasil Audit Awal Repositori

- **Lokasi Repositori**: `/home/antigravity/daffa-aditya-p/NoLa` (`https://github.com/daffa-aditya-p/NoLa`)
- **Temuan Audit Awal**: Repositori dimulai sebagai **repositori Git kosong** pada branch `main` dengan **0 commit** dan **tidak terdapat basis kode Trido maupun proyek lama di dalamnya**.
- **Keputusan Arsitektur (PRD Bagian 11)**: Karena NoLa adalah repositori baru dari nol, seluruh arsitektur dibangun bersih khusus untuk kebutuhan papan tulis pintar pembelajaran bahasa (Indonesia, Inggris, Jerman) dengan stack ringan siap-jalan tanpa infrastruktur eksternal:
  - **Frontend & API**: Next.js 15 (App Router, React 19, TypeScript), Tailwind CSS v4
  - **Sinkronisasi Real-Time**: Custom Node HTTP server (`server.ts`) dengan Socket.IO pada port tunggal
  - **Persistensi**: SQLite lokal via `better-sqlite3` (mode WAL, Foreign Key aktif, demo seed idempoten)
  - **Suara & Privasi**: Browser W3C Web Speech API (`SpeechRecognition` & `SpeechSynthesis`) 100% di sisi klien — nol rekaman audio disimpan
  - **AI & Fast-Path**: Parser perintah suara deterministik lokal, penerjemah glosarium trilingual, dan pembuat kuis dari isi papan (`<50 ms`, berjalan tanpa API key), dilengkapi kait opsional LLM server-side (`OPENAI_API_KEY` / `GEMINI_API_KEY`) dengan fallback otomatis
  - **Pengujian Otomatis**: Vitest (unit test untuk scoring, absensi/spin wheel, evaluasi bicara ID/EN/DE, dan mesin AI)

---

## 2. Matriks Status Fitur Lengkap

### A. Fitur P0 (Wajib Inti — 5.1 s.d. 5.6)

| Kode | Fitur | Prioritas | Status | Implementasi & Modul Utama |
| :--- | :--- | :---: | :---: | :--- |
| **5.1** | Papan Tulis Pintar + Perintah Suara AI | P0 | Planned / Built Fresh | Canvas interaktif (teks, peta konsep, daftar, tabel, kartu terjemahan, kelompok), undo/redo, zoom/pan, edit manual, fast-path lokal (`src/lib/ai/voice-parser.ts`) + opsional LLM dengan fallback |
| **5.2** | Sinkronisasi Langsung Kelas (`<1 dtk`) | P0 | Planned / Built Fresh | Room Socket.IO per sesi di `server.ts`, gabung via kode kelas 6 karakter / QR + nama panggilan (+ PIN opsional, tanpa email), indikator koneksi & notifikasi offline |
| **5.3** | Absensi Otomatis & Spin Wheel | P0 | Planned / Built Fresh | Otomatis hadir saat gabung sesi, toggle hadir/tidak hadir, riwayat sesi, Spin Wheel pilih 1 siswa & bagi N kelompok khusus siswa hadir (`src/lib/logic/attendance.ts`), tempel ke papan & simpan |
| **5.4** | Kuis Papan Langsung | P0 | Planned / Built Fresh | Generator soal dari isi papan (`src/lib/ai/quiz-generator.ts`) & pembuatan manual, layar review draft guru, tipe MCQ & isian singkat (termasuk artikel `der/die/das`), progres jawaban live & ringkasan persentase |
| **5.5** | Terjemahan Langsung di Papan | P0 | Planned / Built Fresh | Pilih elemen papan -> terjemahkan ke ID / EN / DE (`src/lib/ai/translator.ts`), pelestarian penuh UTF-8 umlaut (`ä, ö, ü`) & `ß`, hasil sebagai kartu terpisah tanpa mengubah elemen asli, error handling aman |
| **5.6** | Simpan, Ekspor & Bagikan Materi | P0 | Planned / Built Fresh | Simpan snapshot papan ke SQLite, ekspor PNG resolusi tinggi (canvas client-side), ekspor PDF cetak rapi, tautan baca-saja bertoken unik (`/m/[shareToken]`) |

### B. Fitur P1 (Sesuai Urutan Prioritas 1–8)

| Urutan | Kode PRD | Fitur | Status | Implementasi & Modul Utama |
| :---: | :---: | :--- | :---: | :--- |
| **1** | **5.7** | Tantangan (Challenge) Kelas | Planned / Built Fresh | Buat dari materi papan atau manual, kesulitan Mudah/Sedang/Sulit, tenggat, batas percobaan, peluruhan poin ulang (`100% -> 75% -> 50% -> 25%`) di `src/lib/logic/scoring.ts` |
| **2** | **5.8** | Latihan Bicara Jujur Tanpa Skor Aksen | Planned / Built Fresh | 48 kalimat terkurasi (`src/data/speaking-sentences.json`, 16 ID / 16 EN / 16 DE), contoh TTS, rekam Web Speech API + fallback teks, alignment DP kata per kata (`src/lib/logic/speaking.ts`), tanpa skor aksen, tanpa simpan audio |
| **3** | **5.9** | Mading Kelas Digital | Planned / Built Fresh | Guru CRUD & terbitkan langsung dari materi tersimpan + pin kiriman; siswa baca-saja dengan filter bahasa & pencarian |
| **4** | **5.10** | Dasbor Analitik Guru | Planned / Built Fresh | Ringkasan kelas, rata-rata skor, siswa aktif, tabel progres per siswa, dan daftar kata bicara yang paling sering meleset |
| **5** | **5.11** | Gamifikasi Sehat (Poin, Level, Bobot & Leaderboard Opsional) | Planned / Built Fresh | Konfigurasi bobot poin per kesulitan (bawaan 100/200/300), progres level di profil siswa, toggle papan peringkat kelas (NONAKTIF secara bawaan) |
| **6** | **5.7 + 5.8** | Soal Latihan Bicara di Dalam Tantangan | Planned / Built Fresh | Dukungan tipe soal `speaking` pada tantangan dengan evaluasi otomatis kecocokan kata (`accuracy >= 0.75`) |
| **7** | **5.12** | Kamus Kelas Offline Trilingual | Planned / Built Fresh | 186 entri bawaan (`src/data/dictionary.json`, 62 ID / 62 EN / 62 DE, <150 KB, CC0 1.0), artikel `der/die/das`, pencarian & filter offline, tambah kata kustom guru |
| **8** | **Sec. 6 & NFR** | i18n Ekstensibel, PWA Offline Jujur, Privasi & Kredit | Planned / Built Fresh | Sistem registri i18n (`src/lib/i18n/*`), manifest & service worker dengan cakupan offline jujur, halaman Kebijakan Privasi & Kredit/Lisensi |

### C. Fitur P2 (Pengayaan Terkendali — 5.13)

| Kode | Fitur | Prioritas | Status | Implementasi |
| :--- | :--- | :---: | :---: | :--- |
| **5.13a** | Izin Edit Papan Siswa (Single Edit Lock) | P2 | Planned / Built Fresh | Siswa mengirim permintaan edit via Socket.IO; guru menyetujui atau mencabut; maksimal 1 siswa memegang kunci edit pada satu waktu |
| **5.13b** | Berbagi Tantangan Antar Kelas | P2 | Planned / Built Fresh | Guru membagikan tantangan ke kelas lain via kode/permintaan; hanya masuk ke kelas tujuan setelah disetujui guru kelas tujuan |

### D. Fitur Roadmap / Non-Goal (Sengaja Dikecualikan dari v1.0)

Lihat rincian lengkap pada [docs/IDEAS.md](./IDEAS.md):

| Fitur | Status di v1.0 | Alasan |
| :--- | :---: | :--- |
| E-book domain publik terjemahan | Dikecualikan (Roadmap) | Fokus v1.0 pada siklus inti papan tulis -> kuis -> latihan bicara -> mading |
| Peringkat publik global lintas sekolah | Dikecualikan (Non-Goal) | Menjaga privasi dan iklim belajar aman siswa |
| Percakapan AI bebas terbuka (open-ended chat) | Dikecualikan (Roadmap) | Fokus v1.0 pada latihan terstruktur dan evaluasi kata yang jujur |
| Paket bahasa Jepang (`ja`) | Dikecualikan (Siap Ekstensi) | Registri `src/lib/i18n/index.ts` siap penambahan `ja.ts` tanpa ubah logika inti |
| Voice chat / video call, katalog kursus berbayar, halaman terjemahan umum berdiri sendiri | Dikecualikan (Non-Goal) | Di luar misi papan tulis kelas bahasa |

---

## 3. Daftar Periksa Kriteria Penerimaan (KP)

### KP P0 — Inti Kelas Langsung
- [ ] **KP-P0-01 (Perintah Suara -> Papan)**: Guru mengucapkan atau mengetik *"buat peta konsep siklus air"* dan *"tulis tiga kosakata tentang makanan dalam bahasa Jerman"* menghasilkan elemen terstruktur di papan dengan waktu respons fast-path lokal `< 50 ms`, dan dapat disunting manual, undo/redo, serta zoom/pan.
- [ ] **KP-P0-02 (Fallback AI Aman)**: Ketika kunci API LLM tidak tersedia atau gagal/timeout, aplikasi otomatis menggunakan jalur lokal cepat atau menawarkan sunting manual dengan pesan jelas tanpa crash.
- [ ] **KP-P0-03 (Gabung Siswa Tanpa Email & Sinkronisasi `<1 dtk`)**: Siswa bergabung memakai kode kelas 6 karakter atau QR + nama panggilan (+ PIN opsional) tanpa kolom email; pembaruan papan guru tampil di layar siswa dalam `< 1 detik`.
- [ ] **KP-P0-04 (Absensi & Spin Wheel)**: Siswa yang bergabung otomatis tercatat `Hadir`; guru dapat mengubah status `Hadir`/`Tidak Hadir`; Spin Wheel (pilih 1 siswa & bagi N kelompok seimbang) **tidak pernah** memilih siswa `Tidak Hadir`, serta dapat ditempel ke papan dan disimpan.
- [ ] **KP-P0-05 (Kuis Papan & Review Draft)**: Kuis dapat dibuat otomatis dari isi papan (termasuk soal artikel Jerman `der/die/das`) atau manual; guru meninjau/mengedit draft sebelum meluncurkan live; jumlah siswa yang menjawab dan ringkasan persentase tampil akurat.
- [ ] **KP-P0-06 (Terjemahan di Papan)**: Memilih elemen papan dan menerjemahkannya ke ID, EN, atau DE menghasilkan kartu terjemahan baru dengan karakter UTF-8 (`ä, ö, ü, ß`) terjaga; elemen asli tidak pernah berubah bahkan saat terjemahan gagal.
- [ ] **KP-P0-07 (Simpan, Ekspor & Tautan Baca-Saja)**: Materi dapat disimpan, diekspor ke PNG & PDF, dan dibagikan lewat tautan baca-saja publik tanpa memerlukan login siswa.

### KP P1 — Pengayaan Pembelajaran & Bahasa
- [ ] **KP-P1-01 (Tantangan & Peluruhan Poin)**: Tantangan mendukung tingkat kesulitan (Mudah/Sedang/Sulit), tenggat, batas percobaan maksimal, peluruhan pengali percobaan (`1.0 / 0.75 / 0.5 / 0.25`), dan memblokir pengiriman melebihi `maxAttempts`.
- [ ] **KP-P1-02 (Latihan Bicara Jujur — Akurasi & Nol False Positive)**:
  - `>= 10` kalimat Bahasa Indonesia diucapkan tepat -> 100% benar, 0 tanda salah palsu.
  - `>= 10` kalimat Bahasa Inggris diucapkan tepat -> 100% benar, 0 tanda salah palsu.
  - `>= 10` kalimat Bahasa Jerman (dengan `ä, ö, ü, ß, der/die/das`) diucapkan tepat -> 100% benar, 0 tanda salah palsu.
  - Kesalahan umlaut nyata (mis. `schon` vs `schön`) terdeteksi; satu kata terlewat di tengah tidak merusak penjajaran kata berikutnya; tidak ada skor aksen; pesan umpan balik jujur sesuai bahasa (`"Kata ini belum terdengar tepat"` / `"This word didn't sound quite right"` / `"Dieses Wort klang noch nicht ganz richtig"`).
- [ ] **KP-P1-03 (Nol Audio Disimpan & Fallback Teks)**: Skema tabel `speaking_attempts` tidak memiliki kolom audio; penolakan izin mikrofon atau browser tanpa Web Speech API otomatis menampilkan mode input teks cadangan.
- [ ] **KP-P1-04 (Mading Kelas)**: Guru membuat/menerbitkan kiriman dari materi tersimpan; siswa melihat tampilan baca-saja dengan filter bahasa dan pencarian.
- [ ] **KP-P1-05 (Dasbor Guru & Gamifikasi)**: Dasbor menampilkan ringkasan kelas, tabel per siswa, agregasi kata bicara yang sering meleset, konfigurasi bobot poin per kesulitan, serta toggle papan peringkat kelas yang **NONAKTIF secara bawaan**.
- [ ] **KP-P1-06 (Kamus Offline Trilingual)**: `src/data/dictionary.json` memuat `>= 180` entri (aktual: 186 entri, 62 per bahasa, `< 150 KB`), seluruh kata benda Jerman memiliki artikel `der/die/das` akurat, dapat dicari offline, dan mendukung penambahan kata kustom oleh guru.
- [ ] **KP-P1-07 (i18n Ekstensibel ID/EN/DE)**: Seluruh antarmuka berganti bahasa mulus antara ID (bawaan), EN, dan DE; penambahan bahasa baru (`ja`) cukup menambah file kamus dan 1 entri pada `LANGUAGE_REGISTRY` di `src/lib/i18n/index.ts`.
- [ ] **KP-P1-08 (PWA Offline Jujur, Privasi & Kredit)**: Lencana/halaman offline menyatakan secara transparan fitur yang bekerja offline vs yang membutuhkan jaringan; halaman Kebijakan Privasi dan Kredit/Lisensi tersedia dan dapat diakses dari navigasi.

### KP P2 — Kolaborasi & Berbagi Terkendali
- [ ] **KP-P2-01 (Single Student Edit Lock)**: Siswa dapat meminta izin edit papan; guru menyetujui/mencabut; maksimal 1 siswa dapat memegang kunci edit secara bersamaan.
- [ ] **KP-P2-02 (Berbagi Tantangan dengan Persetujuan Guru)**: Tantangan yang dibagikan ke kelas lain berstatus `pending` dan baru muncul di kelas tujuan setelah disetujui guru kelas tersebut.
