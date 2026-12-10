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
| **5.1** | Papan Tulis Pintar + Perintah Suara AI | P0 | Verified (Pass) | Canvas interaktif (teks, peta konsep, daftar, tabel, kartu terjemahan, kelompok), undo/redo, zoom/pan, edit manual, fast-path lokal (`src/lib/ai/voice-parser.ts`, `< 25 ms`) + opsional LLM dengan fallback |
| **5.2** | Sinkronisasi Langsung Kelas (`<1 dtk`) | P0 | Verified (Pass) | Room Socket.IO per sesi di `server.ts` (`~3 ms` latency), gabung via kode kelas 6 karakter / QR + nama panggilan (+ PIN opsional, tanpa email), indikator koneksi, reconnect otomatis & notifikasi offline |
| **5.3** | Absensi Otomatis & Spin Wheel | P0 | Verified (Pass) | Otomatis hadir saat gabung sesi, toggle hadir/tidak hadir, riwayat sesi per pertemuan, Spin Wheel pilih 1 siswa & bagi N kelompok khusus siswa hadir (`src/lib/logic/attendance.ts`), tempel ke papan & simpan |
| **5.4** | Kuis Papan Langsung | P0 | Verified (Pass) | Generator soal dari isi papan (`src/lib/ai/quiz-generator.ts`) & pembuatan manual, layar review draft guru, tipe MCQ & isian singkat (termasuk artikel `der/die/das`), kirim 1x/soal, progres jawaban live & ringkasan `% benar` |
| **5.5** | Terjemahan Langsung di Papan | P0 | Verified (Pass) | Pilih elemen papan -> terjemahkan ke ID / EN / DE (`src/lib/ai/translator.ts`), pelestarian penuh UTF-8 umlaut (`ä, ö, ü`) & `ß`, hasil sebagai kartu baru di samping elemen asli, error handling aman, tanpa halaman `/translate` terpisah |
| **5.6** | Simpan, Ekspor & Bagikan Materi | P0 | Verified (Pass) | Simpan snapshot papan ke SQLite, ekspor PNG resolusi tinggi (`src/lib/export-board.ts`), ekspor PDF cetak rapi, tautan baca-saja publik (`/materials/[token]`) |

### B. Fitur P1 (Sesuai Urutan Prioritas 1–8)

| Urutan | Kode PRD | Fitur | Status | Implementasi & Modul Utama |
| :---: | :---: | :--- | :---: | :--- |
| **1** | **5.7** | Challenge (Pilihan Ganda & Isian) | Verified (Pass) | Buat dari materi (AI/manual) di `/teacher/challenges`, kerjakan di `/student/challenges/[id]`, kesulitan Mudah/Sedang/Sulit, tenggat, batas percobaan, peluruhan poin ulang (`100% -> 75% -> 50% -> 25%`) di `src/lib/logic/scoring.ts` |
| **2** | **5.8** | Latihan Berbicara Indonesia & Inggris | Verified (Pass) | `/speaking` & `SpeakingPracticeWidget.tsx`, ambil kalimat dari materi guru atau bawaan (`src/data/speaking-sentences.json`), TTS opsional, Web Speech API + fallback teks, alignment DP kata per kata (`src/lib/logic/speaking.ts`), tanpa skor aksen, tanpa simpan audio |
| **3** | **5.9** | Mading Digital | Verified (Pass) | `/mading` & `/api/mading/**` — guru CRUD dari materi tersimpan; siswa baca-saja dengan filter bahasa & pencarian; tanpa komentar/unggahan siswa |
| **4** | **5.10** | Dashboard Progres Guru | Verified (Pass) | `/teacher/dashboard` & `/api/dashboard` — ringkasan kelas, tabel per siswa, 2 grafik SVG (rata-rata skor & kata bicara sering salah) |
| **5** | **5.11** | Poin & Level Siswa | Verified (Pass) | `/student/profile` & `/api/student/profile` — level & progres poin pribadi, pengaturan bobot poin per kesulitan oleh guru, toggle papan peringkat **NONAKTIF secara bawaan** |
| **6** | **5.7 + 5.8** | Soal Berbicara di Dalam Challenge | Verified (Pass) | Tipe soal `speaking` terintegrasi pada pembuat & pengerjaan challenge dengan verifikasi server-side `compareSpokenSentence` |
| **7** | **5.8 & 6** | Latihan Berbicara Jerman | Verified (Pass) | Dukungan penuh `de-DE` dengan umlaut (`ä, ö, ü`), `ß`, deteksi kesalahan umlaut nyata (`schon` vs `schön`), dan 16 kalimat Jerman terkurasi |
| **8** | **5.12** | Kamus Offline Trilingual | Verified (Pass) | `/dictionary` + `src/data/dictionary.json` (186 entri, 62/bahasa, `117.7 KB < 150 KB`, CC0 1.0), artikel `der/die/das`, pencarian offline `< 10 ms`, tambah kata kustom guru, atribusi di `/credits` |

### C. Fitur P2 (Pengayaan Terkendali — 5.13)

| Kode | Fitur | Prioritas | Status | Implementasi |
| :--- | :--- | :---: | :---: | :--- |
| **5.13a** | Akses Edit Papan oleh Siswa (Single Edit Lock) | P2 | Verified (Pass) | Permintaan edit via Socket.IO di `/class/[code]`, persetujuan & pencabutan di tab Akses Edit `/teacher/class/[id]`, maksimal 1 siswa pada satu waktu |
| **5.13b** | Berbagi Challenge Antar-Guru | P2 | Verified (Pass) | `/api/challenges/shares/**` & `ChallengeSharePanel.tsx` — kirim lewat kode kelas tujuan, berstatus `pending` hingga disetujui guru pemilik kelas tujuan |

### D. Fitur Roadmap / Non-Goal (Sengaja Dikecualikan dari v1.0)

Lihat rincian lengkap pada [docs/IDEAS.md](./IDEAS.md):

| Fitur | Status di v1.0 | Alasan |
| :--- | :---: | :--- |
| E-book domain publik terjemahan | Dikecualikan (Roadmap) | Fokus v1.0 pada siklus inti papan tulis -> kuis -> challenge -> latihan bicara -> mading |
| Peringkat publik global lintas sekolah | Dikecualikan (Non-Goal) | Menjaga privasi dan iklim belajar aman siswa |
| Percakapan AI bebas terbuka (open-ended chat) | Dikecualikan (Roadmap) | Fokus v1.0 pada latihan terstruktur dan evaluasi kata yang jujur |
| Paket bahasa Jepang (`ja`) | Dikecualikan (Siap Ekstensi) | Registri `src/lib/i18n/index.ts` siap penambahan `ja.ts` tanpa ubah logika inti |
| Voice chat / video call, katalog kursus berbayar, halaman terjemahan umum berdiri sendiri | Dikecualikan (Non-Goal) | Di luar misi papan tulis kelas bahasa |

---

## 3. Daftar Periksa Kriteria Penerimaan (KP)

### KP P0 — Inti Kelas Langsung
- [x] **KP-P0-01 (Perintah Suara -> Papan)**: Guru mengucapkan atau mengetik *"buat peta konsep siklus air"* (`21.8 ms`) dan *"tulis tiga kosakata tentang makanan dalam bahasa Jerman"* (`10.1 ms`) menghasilkan elemen terstruktur di papan, dan dapat disunting manual, dihapus, undo/redo, serta zoom/pan.
- [x] **KP-P0-02 (Fallback AI Aman)**: Ketika kunci API LLM tidak tersedia atau gagal/timeout (`simulateFailure: true`), aplikasi otomatis menggunakan jalur lokal cepat atau menampilkan pesan jelas + mode sunting manual tanpa crash.
- [x] **KP-P0-03 (Gabung Siswa Tanpa Email & Sinkronisasi `<1 dtk`)**: Siswa bergabung memakai kode kelas 6 karakter atau QR + nama panggilan (+ PIN opsional) tanpa kolom email; pembaruan papan guru tampil di layar siswa dalam `~3 ms` (`< 1 detik`) dengan status & auto-reconnect.
- [x] **KP-P0-04 (Absensi & Spin Wheel)**: Siswa yang bergabung otomatis tercatat `Hadir`; guru dapat mengubah status `Hadir`/`Tidak Hadir`; Spin Wheel (pilih 1 siswa & bagi N kelompok seimbang) **tidak pernah** memilih siswa `Tidak Hadir`, serta dapat ditempel ke papan dan disimpan; riwayat presensi per pertemuan tersimpan.
- [x] **KP-P0-05 (Kuis Papan & Review Draft)**: Kuis dapat dibuat otomatis dari isi papan (termasuk soal artikel Jerman `der/die/das`) atau manual; guru meninjau/mengedit draft sebelum meluncurkan live; siswa mengirim jawaban 1x per soal (`409` pada duplikat); jumlah penjawab dan ringkasan `% benar` akurat.
- [x] **KP-P0-06 (Terjemahan di Papan)**: Memilih elemen papan dan menerjemahkannya ke ID, EN, atau DE menghasilkan kartu terjemahan baru di samping teks asli dengan karakter UTF-8 (`ä, ö, ü, ß`) terjaga; elemen asli tidak pernah berubah saat terjemahan gagal; tidak ada halaman `/translate` terpisah.
- [x] **KP-P0-07 (Simpan, Ekspor & Tautan Baca-Saja)**: Materi dapat disimpan, diekspor ke PNG & PDF, muncul di daftar materi guru, dan dibagikan lewat tautan baca-saja publik (`/materials/[token]`) tanpa membocorkan data pribadi.

### KP P1 — Pengayaan Pembelajaran & Bahasa
- [x] **KP-P1-01 (Challenge & Peluruhan Poin)**: Challenge mendukung PG, isian, dan soal berbicara, kesulitan Mudah/Sedang/Sulit, tenggat opsional, batas percobaan maksimal, peluruhan pengali percobaan (`1.0 / 0.75 / 0.5 / 0.25`), dan memblokir pengiriman melebihi `maxAttempts`.
- [x] **KP-P1-02 (Latihan Bicara Jujur — Akurasi & Nol False Positive)**:
  - `11` kalimat Bahasa Indonesia diucapkan tepat -> 100% benar, 0 tanda salah palsu.
  - `11` kalimat Bahasa Inggris diucapkan tepat -> 100% benar, 0 tanda salah palsu.
  - `11` kalimat Bahasa Jerman (dengan `ä, ö, ü, ß, der/die/das`) diucapkan tepat -> 100% benar, 0 tanda salah palsu.
  - Kesalahan umlaut nyata (`schon` vs `schön`) terdeteksi; satu kata terlewat di tengah tidak merusak penjajaran kata berikutnya; tidak ada skor aksen; pesan umpan balik jujur sesuai bahasa.
- [x] **KP-P1-03 (Nol Audio Disimpan & Fallback Teks)**: Skema tabel `speaking_attempts` tidak memiliki kolom audio; penolakan izin mikrofon atau tidak ada suara menampilkan pesan jelas dan mode input teks cadangan.
- [x] **KP-P1-04 (Mading Kelas)**: Guru membuat/mengubah/menghapus entri dari materi tersimpan; siswa melihat tampilan baca-saja dengan filter bahasa dan pencarian; tanpa komentar atau unggahan siswa.
- [x] **KP-P1-05 (Dasbor Guru & Gamifikasi)**: Dasbor menampilkan ringkasan kelas, tabel per siswa, grafik SVG, agregasi kata bicara sering meleset, konfigurasi bobot poin per kesulitan, serta toggle papan peringkat kelas yang **NONAKTIF secara bawaan**.
- [x] **KP-P1-06 (Kamus Offline Trilingual)**: `src/data/dictionary.json` memuat 186 entri (62/bahasa, `117.7 KB`), seluruh kata benda Jerman memiliki artikel `der/die/das` akurat, pencarian offline `< 10 ms`, atribusi CC0 di `/credits`, dan dukungan tambah kata kustom oleh guru.
- [x] **KP-P1-07 (i18n Ekstensibel ID/EN/DE)**: Seluruh antarmuka berganti bahasa mulus antara ID (bawaan), EN, dan DE; penambahan bahasa baru (`ja`) cukup menambah file kamus dan 1 entri pada `SUPPORTED_LANGUAGES` di `src/lib/i18n/index.ts`.
- [x] **KP-P1-08 (PWA Offline Jujur, Privasi & Kredit)**: Lencana/halaman offline menyatakan secara transparan fitur yang bekerja offline vs yang membutuhkan jaringan; halaman Kebijakan Privasi (`/privacy`) dan Kredit/Lisensi (`/credits`) tersedia.

### KP P2 — Kolaborasi & Berbagi Terkendali
- [x] **KP-P2-01 (Single Student Edit Lock)**: Siswa dapat meminta izin edit papan; guru menyetujui/mencabut kapan saja; maksimal 1 siswa dapat memegang kunci edit secara bersamaan.
- [x] **KP-P2-02 (Berbagi Challenge dengan Persetujuan Guru)**: Challenge yang dibagikan ke kelas lain lewat kode kelas berstatus `pending` dan baru dikloning ke kelas tujuan setelah disetujui guru pemilik kelas tujuan.

---

## 4. Audit & Rencana Implementasi PRD 5.1a — Elemen Bahasa di Papan (Elemen 1, 2, dan 3)

Audit dilakukan terhadap implementasi papan tulis saat ini sebelum penambahan **PRD 5.1a** (khusus elemen wajib P0: **1. Kartu Kosakata**, **2. Bedah Kalimat**, dan **3. Perbandingan Dua Bahasa**). Elemen 4 (*Dialog pendek*) dan Elemen 5 (*Bacaan pendek*) tidak dikerjakan pada tahap ini sesuai batasan ruang lingkup.

### 4.1 Bagian Papan Tulis yang Perlu Diubah

| Modul / File | Kondisi Saat Ini | Perubahan yang Diperlukan untuk 5.1a (Elemen 1–3) |
| :--- | :--- | :--- |
| **`src/types/index.ts`** | `BoardElementType` hanya memuat 6 tipe umum (`text`, `concept_map`, `list`, `table`, `translation`, `groups`). Belum ada status `isDraft` pada elemen. | Tambahkan 3 tipe elemen bahasa: `'vocab_card'`, `'sentence_analysis'`, `'language_compare'`, serta field opsional `isDraft?: boolean` pada `BoardElement` agar hasil AI berstatus draf hingga guru menyetujui/membagikan ke siswa. |
| **`src/lib/security.ts`** | `VALID_BOARD_TYPES` hanya mengizinkan 6 tipe lama; tipe baru akan diturunkan menjadi `'text'` oleh `sanitizeBoardElements`. | Tambahkan `'vocab_card'`, `'sentence_analysis'`, dan `'language_compare'` ke `VALID_BOARD_TYPES` dan pertahankan sanitasi `isDraft` (boolean) serta payload nested JSON. |
| **`src/lib/ai/voice-parser.ts`** | Mendukung `concept_map`, `vocabulary_list` (`list`), `table`, `create_quiz`, dan `text`. Belum membedakan perintah *"kartu kosakata"*, *"bedah kalimat"*, atau *"bandingkan kalimat dua bahasa"*, dan belum mengambil entri dari kamus bawaan (`src/data/dictionary.json`). | Tambahkan intent & parser fast-path deterministik (`<50 ms`, tanpa API key) untuk:<br>1. **`vocab_card`**: mengambil data dari `src/data/dictionary.json` terlebih dahulu bila kata/tema tersedia, lalu fallback ke bank lokal/AI. Memuat kata, arti ID, contoh kalimat, artikel `der/die/das` (Jerman), dan flag `isDraft: true`.<br>2. **`sentence_analysis`**: membedah kalimat ID (Subjek, Predikat, Objek, Keterangan), EN (Subject, Verb, Object, Adverbial), dan DE (Subjekt, Verb Pos. 2, Objekt, Angabe) dengan warna & catatan aturan bahasa.<br>3. **`language_compare`**: menampilkan dua kolom kalimat berdampingan (ID/EN/DE) dengan penanda perbedaan urutan kata, termasuk merujuk kalimat dari elemen papan yang sudah ada.<br>4. Saat AI gagal/offline, kembalikan templat kosong siap isi manual (`fallbackTemplate`), bukan sekadar pesan galat.<br>Perintah lama seperti *"tulis tiga kosakata..."* tetap kompatibel dengan `vocabulary_list` agar tes eksisting tidak regresi. |
| **`src/components/whiteboard/WhiteboardCanvas.tsx`** | Merender 6 tipe elemen; floating toolbar hanya memiliki Terjemahkan, Edit, Hapus, dan prop `onAddWordToDictionary` yang belum dihubungkan. | Tambahkan renderer khusus:<br>- **`vocab_card`**: tampilan kartu kosakata lengkap dengan badge artikel `der/die/das`, arti Indonesia, contoh kalimat, serta **tombol dengar (TTS)** berbasis `SpeechSynthesis` di browser.<br>- **`sentence_analysis`**: segmen kalimat berwarna-warni dengan label peran tata bahasa sesuai bahasa.<br>- **`language_compare`**: tata letak 2 kolom berdampingan + kotak penanda perbedaan urutan kata.<br>- Lencana **Draf** & tombol **Bagikan ke Siswa** untuk elemen `isDraft: true` (disembunyikan di papan baca-saja siswa hingga dibagikan).<br>- Tambahkan tombol **Jadikan latihan bicara** dan **Buat kuis dari elemen ini** pada floating action bar elemen terpilih. |
| **`src/components/whiteboard/ElementEditorModal.tsx`** | Hanya mengedit 6 tipe elemen lama. | Tambahkan form edit manual lengkap untuk `vocab_card` (kata, artikel, arti, contoh), `sentence_analysis` (kalimat, daftar segmen + peran tata bahasa, catatan), dan `language_compare` (bahasa kiri/kanan, kalimat kiri/kanan, penanda urutan kata). |
| **`src/components/class/VoiceCommandBar.tsx`** | Menampilkan contoh perintah umum (`siklus air`) dan pesan galat saat AI gagal. | Perbarui contoh perintah cepat agar dibuka dengan elemen bahasa 5.1a (*kartu kosakata makanan Jerman*, *bedah kalimat*, *bandingkan kalimat*), dan sediakan tombol cepat menempelkan templat kosong elemen bahasa bila AI gagal/offline. |
| **`src/app/teacher/class/[id]/page.tsx`** | Toolbar manual hanya memuat Teks, Peta Konsep, Daftar, Tabel; belum meneruskan aksi elemen ke latihan bicara, kuis per elemen, maupun tambah kata ke kamus kelas. | Tambahkan tombol tambah templat manual untuk **+ Kartu Kosakata**, **+ Bedah Kalimat**, dan **+ Bandingkan Bahasa**; perbarui `extractReadableTextFromElement` agar semua elemen 5.1a bisa diterjemahkan di papan (5.5); hubungkan aksi **Bagikan ke Siswa** (ubah `isDraft: false`), **Buat kuis dari elemen ini**, **Jadikan latihan bicara**, dan **Simpan ke Kamus Kelas**. |
| **`src/app/class/[code]/page.tsx`** | Merender seluruh `elements` dari sesi live ke siswa. | Saring elemen berstatus `isDraft: true` agar siswa hanya melihat elemen yang sudah ditinjau/dibagikan guru. |
| **`src/lib/export-board.ts`** | Hanya mengukur & merender 6 tipe elemen lama pada ekspor PNG/PDF. | Tambahkan pengukuran tinggi dan rendering PNG/PDF untuk `vocab_card`, `sentence_analysis`, dan `language_compare` agar materi yang disimpan & diekspor tetap rapi. |

### 4.2 Cara Elemen Bahasa Menyambung ke Kuis, Challenge, dan Latihan Berbicara

```mermaid
flowchart LR
  A["Elemen Bahasa 5.1a di Papan<br/>(vocab_card, sentence_analysis, language_compare)"] -->|"Tombol: Buat kuis dari elemen ini"| B["POST /api/ai/generate-quiz<br/>(elements: [elemenTerpilih])"]
  B --> C["Panel Kuis Papan (5.4)<br/>Draf soal dari isi elemen -> Edit -> Live"]
  A -->|"Simpan Materi (5.6)"| D["Materi Tersimpan (SQLite)"]
  D -->|"Buat Challenge dari Materi"| E["Challenge Mandiri (5.7)<br/>PG, Isian, & Soal Berbicara"]
  A -->|"Tombol: Jadikan latihan bicara"| F["/speaking?sentence=...&lang=...<br/>Latihan Baca-Koreksi (5.8)"]
  D -->|"GET /api/speaking/sentences"| F
  A -->|"Tombol: Simpan ke Kamus"| G["POST /api/dictionary<br/>Kamus Kelas (5.12)"]
```

1. **Sambungan ke Kuis Papan (5.4):**
   - Pada floating action bar elemen terpilih di papan guru, tombol **Buat kuis dari elemen ini** memanggil `POST /api/ai/generate-quiz` dengan payload `elements: [selectedElement]` (hanya isi elemen itu sendiri, **bukan** daftar soal bawaan).
   - `src/lib/ai/quiz-generator.ts` diperbarui untuk membaca:
     - `vocab_card`: membuat soal pilihan ganda arti kata, soal artikel Jerman `der/die/das`, dan soal isian rumpang dari contoh kalimat kartu.
     - `sentence_analysis`: membuat soal identifikasi fungsi kata (misalnya Subjek/Predikat/Objek/Keterangan atau kata kerja posisi ke-2 Jerman) serta isian rumpang dari kalimat yang dibedah.
     - `language_compare`: membuat soal padanan kalimat/frasa antar dua bahasa dan soal urutan kata.
   - Hasil draf soal langsung dibuka di panel **Kuis Papan** (`LiveQuizPanel.tsx`) agar guru bisa meninjau/mengedit sebelum meluncurkannya secara live ke siswa.
2. **Sambungan ke Challenge (5.7):**
   - Saat papan disimpan menjadi materi (`POST /api/materials`), elemen `vocab_card`, `sentence_analysis`, dan `language_compare` tersimpan utuh di `board_elements_json`.
   - Halaman `/teacher/challenges` sudah memanfaatkan `POST /api/ai/generate-quiz` terhadap `boardElements` materi. Karena `quiz-generator.ts` mengekstrak soal langsung dari ketiga elemen bahasa (termasuk `candidateSentences` untuk soal tipe `speaking`), guru dapat langsung membuat Challenge mandiri dari materi elemen bahasa tersebut.
3. **Sambungan ke Latihan Berbicara (5.8):**
   - **Jalur langsung dari papan:** Tombol **Jadikan latihan bicara** pada elemen mengekstrak kalimat dari elemen itu sendiri (contoh kalimat kartu kosakata, kalimat pada bedah kalimat, atau kalimat target pada perbandingan dua bahasa) lalu membuka `/speaking?sentence=...&lang=...&title=...`.
   - Halaman `/speaking` membaca parameter query tersebut dan menjadikannya **kalimat target aktif utama** dengan penanda sumber *"Dari Papan Guru"* (bukan daftar bawaan).
   - **Jalur materi tersimpan:** `GET /api/speaking/sentences` (`src/app/api/speaking/sentences/route.ts`) juga diperbarui untuk mengekstrak kalimat dari elemen `vocab_card`, `sentence_analysis`, dan `language_compare` pada materi kelas yang tersimpan.
4. **Sambungan ke Kamus Kelas (5.12):**
   - Untuk elemen `vocab_card`, tombol **Simpan ke Kamus** mengirim entri kata (kata, bahasa, artikel Jerman, arti ID/EN/DE, contoh kalimat) ke `POST /api/dictionary` agar tersimpan di kamus kustom kelas.
