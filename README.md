# NoLa — Papan Tulis Pintar Berbasis AI untuk Pembelajaran Bahasa

**NoLa** (*kNOwledge LAnguage*) adalah aplikasi web **papan tulis digital kolaboratif berbasis AI** yang dirancang khusus untuk pembelajaran bahasa (**Bahasa Indonesia**, **Bahasa Inggris**, dan **Bahasa Jerman**).

> **Live Demo Production:** **https://nola-study.vercel.app** (hosted di Vercel + Firebase Realtime Database).

### Apa Masalah yang Diselesaikan NoLa?
- Di kelas bahasa tradisional, guru sering harus bolak-balik antara papan tulis fisik, kamus, slide presentasi, kuis, dan catatan presensi.
- Siswa kesulitan mengikuti penjelasan cepat lintas bahasa (misalnya struktur **SPOK** Indonesia, **SVO** Inggris, **V2** Jerman, artikel **`der/die/das`**, serta pelafalan umlaut **`ä, ö, ü, ß`**) dan tidak memiliki arsip interaktif setelah jam pelajaran selesai.
- Banyak alat AI pendidikan mengharuskan siswa membuat email pribadi atau mengunggah rekaman suara ke cloud—berisiko untuk privasi anak sekolah.

### Bagaimana NoLa Bekerja?
1. **Guru membuka Papan Tulis Full-Screen (`100dvh`)** → berbicara atau mengetik perintah (mis. *"buat kartu kosakata tema makanan bahasa Jerman"*, *"bedah kalimat: Adik membaca buku di perpustakaan"*, atau *"buat sebuah gambar neural network"*).
2. **AI Agent (`@google/adk` + `gemini-3.5-flash-lite`)** menyusun materi bahasa terstruktur **atau menggambar diagram SVG `640×360` langsung ke papan** dengan animasi **kursor bergaya Computer-Use** (tersedia mode **`Auto`** langsung gambar maupun mode **`Izin`** pratinjau dulu).
3. **Siswa bergabung instan lewat kode kelas / QR** (atau login akun NIS/Email untuk multi-kelas), langsung otomatis tercatat **Hadir**, melihat papan tersinkronisasi **real-time (`< 1 dtk`)**, menjawab **Kuis Live**, meminta **Izin Edit Terkendali** (maks. 1 siswa pada satu waktu), dan mengerjakan **Tantangan & Latihan Bicara** secara mandiri.
4. **Satu ekosistem kelas lengkap tanpa pindah-pindah aplikasi:** Mading digital baca-saja, ekspor **PNG/PDF** resolusi tinggi, **Kamus Offline Trilingual** (`75.000+` entri), **Dasbor Analitik Guru** (skor & kata yang paling sering salah diucapkan), **Profil Progres Siswa**, serta **Portal Manajemen RBAC** (Superadmin/Admin).

---

## Ringkasan Mode & Akses Peran

- **Tamu (tanpa login):** Hanya dapat mengakses **Beranda (`/app`)**, **Kamus Offline (`/app/dictionary`)**, dan **Mading Digital (`/app/mading`)** (plus `/app/login` dan `/app/join`). Halaman Latihan Bicara terkunci untuk pengguna login.
- **Mode Kelas Live (Guru — `/app/teacher`, `/app/teacher/class/[id]`, `/app/teacher/students`, `/app/teacher/students/[id]`):** Papan tulis full-screen `100dvh` dengan dock kiri vertikal (Presensi, Kuis, Akses Edit, Tantangan inline, **Lafal** live diagnostics + remediasi AI ADK, Pena 5 warna, Bentuk, `+ Kartu`, dan Hapus), menu `⋯` (Kode kelas, QR, Bahasa papan, Sesi baru, Ekspor PNG/PDF, Simpan materi, **Hapus Papan / Sesi Ini**), hapus kelas aman (konfirmasi ketik ulang kode kelas), serta **daftar & pratinjau profil lengkap seluruh siswa** (`/app/teacher/students` & `/app/teacher/students/[id]`).
- **Mode Kelas Live (Siswa — `/app/student/classes` & `/app/class/[id]`):** Hub multi-kelas responsif (siswa dapat bergabung & berpindah banyak kelas dengan URL berbasis `classId` acak yang tidak mudah ditebak), gesture geser papan lancar di atas kartu/diagram/sketsa, sinkronisasi real-time, modal kuis live, pengumuman spin wheel, dan tombol `Minta Edit`.
- **Mode Mandiri & Live Pronunciation (`/app/speaking`):** Latihan pelafalan adaptif kontinu (**ID / EN / DE**) dengan **default otomatis `Prana E2EE`** (`Daffaadityp/prana` HF Space — enkripsi end-to-end `ECDH P-256 + HKDF-SHA256 + AES-256-GCM`), **Rust/WASM DSP (`public/wasm/nola_dsp.wasm`, 12 KB)** untuk pelacakan pitch YIN & ruang vokal LPC F1–F3 real-time, diagram penampang samping mulut & otot lidah anatomi IPA (dengan animasi aliran udara & perbandingan 1-klik `Tür vs Tier`, `sheep vs ship`, `schön vs a`, `ng vs th`), latihan **minimal pairs**, kamera bibir opsional lokal (`@mediapipe/tasks-vision@0.10.18`), serta opsi **Unduh Model Offline (~188 MB)** yang diutamakan untuk **Laptop/PC** di dalam *Detail Teknis & Privasi*. Tersedia pula challenge belajar mandiri, mading baca-saja, profil progres siswa (`/app/student/profile`), dan dasbor analitik guru (`/app/teacher/dashboard`).
- **Portal Manajemen (`/app/manajemen/*`):** Konsol khusus **Superadmin** dan **Admin** untuk mengelola akun guru, siswa, kelas, serta perencanaan skrip administrasi.

### Keunggulan AI Papan Tulis (`@google/adk`)

- **Agen papan berbasis Google ADK (`src/lib/ai/board/`)** dapat merancang hingga 6 elemen materi dalam satu permintaan, membaca konteks papan yang ada (`inspect_board`), memvalidasi skema via `Type.OBJECT` + Zod, serta menyusun SVG aman tanpa injeksi HTML.
- **10 tipe elemen papan tulis:** `text`, `concept_map` (kurva bezier), `list`, `table`, `translation`, `groups`, `vocab_card`, `sentence_analysis`, `language_compare`, dan **`sketch`** (coretan pena, bentuk vektor, & ilustrasi SVG dari AI ADK).
- **Mode `Auto` vs `Izin`:** Guru dapat memilih agar agen langsung menggambar secara bertahap dengan **kursor Computer-Use** (`Auto`) atau menampilkan pratinjau untuk disetujui dulu (`Izin`).
- **Gemini 3.5 Flash-Lite (`gemini-3.5-flash-lite`)** menjadi model default terpadu (`NOLA_BOARD_MODEL` / `NOLA_AI_MODEL`), dengan fallback parser lokal deterministik apabila `GEMINI_API_KEY` belum diisi atau jaringan terganggu.
- **Standar Keamanan & UX:** Auth tunggal HS256 JWT (`nola_auth_token`), **sliding 7-day offline session + device binding** untuk Guru & Siswa (`POST /api/auth/offline-session`, Admin/Superadmin tetap wajib online), proteksi ambil-alih akun siswa di `/api/auth/student/join`, disambiguasi nickname otomatis untuk akun bernama sama, reset password **OTP 6 digit via email HTML** (masa berlaku 10 menit, countdown kirim ulang 60s), dan rate limit pada endpoint AI serta PIN.

### Mode Offline Penuh (PWA + WebRTC QR Hotspot + Suara + AI On-Device Opsional)

- **Login permanen sliding 7 hari (Guru & Siswa):** Setelah login sekali saat online, sesi offline (nama, NISN/email, kelas, `deviceName`, `fpHash` stabil) disimpan di **IndexedDB** (`nola_offline_db`) dan otomatis diperpanjang **`+7 hari`** setiap membuka NoLa saat online. Jika tidak aktif > 7 hari, wajib login ulang online. **Admin/Superadmin tetap wajib online (`403 ADMIN_ONLINE_ONLY`).**
- **PWA Full-Cache (`nola-offline-v21`):** [public/manifest.json](public/manifest.json) memakai icon PNG asli (`192×192`, `512×512`). Service Worker [public/sw.js](public/sw.js) otomatis mem-cache 8 halaman utama (`/`, `/app`, `/app/teacher`, `/app/offline/board`, `/app/dictionary`, `/app/speaking`, `/app/login`, `/app/student/classes`), seluruh chunk `/_next/static/*` JS/CSS/font (cache-first), serta `/wasm/*`, `/workers/*`, dan `/worklets/*` (network-first + fallback cache) sehingga tetap terbuka normal meski di-refresh tanpa internet. Saat versi cache berubah, SW hanya menghapus cache `nola-offline-*` lama agar model AI yang sudah diunduh tidak ikut terhapus.
- **Papan Tulis Offline (`/app/offline/board`) + WebRTC Star Topology:**
  - Guru menyalakan hotspot HP (boleh tanpa kuota/internet), siswa konek ke Wi-Fi, lalu **saling memindai QR animasi multi-frame** (`CompressionStream('deflate-raw')` + base64url + CRC16, `3/5/7 FPS`, scanner kamera `jsqr`).
  - Mendukung papan tulis penuh (pena transparan tanpa frame kartu, bentuk, kartu, undo/redo), **izin edit 1 siswa**, **presensi otomatis**, **spin wheel**, dan **kuis live offline** lewat WebRTC DataChannel.
  - **Fitur Suara (Minta Mic / Tunjuk Bicara):** Transceiver audio di-preallocate sejak handshake awal (tanpa scan QR ulang). Default **2 arah Guru ↔ 1 Siswa**, dilengkapi toggle **"Siarkan suara ke semua siswa"** untuk broadcast relay.
  - **Antrean Sinkronisasi Otomatis (`sync_queue`):** Perubahan papan, presensi, dan kuis offline disimpan sementara di IndexedDB lalu **otomatis dikirim ke server & dihapus dari IndexedDB** begitu internet kembali.
- **AI On-Device Opsional (Hugging Face → OPFS, nol beban Vercel):**
  - Guru dapat memilih mengunduh model langsung dari Hugging Face ke browser (**Qwen 3 0.6B ONNX q4f16 ~555 MB** via `@huggingface/transformers@4` ke Cache API `transformers-cache`, mode non-thinking, auto-pilih WebGPU `shader-f16`/WASM, atau **Gemma 4 E2B Web ~2.28 GiB** `gemma-4-E2B-it-gpu.litertlm` via `@litert-lm/core@0.21` WebGPU ke OPFS). Jika perangkat terbatas, tidak wajib diunduh — parser perintah lokal instan tetap berjalan.
- **Panduan & Akses Cepat:** Kartu **`Mode Offline · Tanpa Internet`** (4 langkah hotspot + status masa berlaku offline + tombol langsung `Papan Offline · <Nama Kelas>`) tersedia langsung di `/app/teacher` dan `/app/student/classes`.

Dokumentasi teknis request/response agen ada di [docs/board-agent.md](docs/board-agent.md).

---

## Rute aplikasi

Buka `/` untuk pengenalan NoLa atau `/app` untuk ruang belajar. Tautan kelas dan materi lama dialihkan ke rute baru.

Untuk sinkronisasi Firebase RTDB, gunakan instance khusus NoLa, terapkan `database.rules.json`, lalu isi `FIREBASE_DATABASE_URL` dan `FIREBASE_DATABASE_SECRET` di server (lihat panduan lengkap Vercel & troubleshooting error `401` di bawah). Tanpa konfigurasi ini, jalankan custom server NoLa untuk sinkronisasi Socket.IO + SQLite lokal.

### Panduan Deploy di Vercel + Setup Firebase RTDB (Mengatasi Error `401`)

Di **Vercel**, file `.env` / `.env.local` **tidak ikut ter-upload** dari GitHub, dan custom server `server.ts` (Socket.IO) serta file SQLite lokal tidak persisten di serverless. Karena itu di Vercel **wajib** memakai **Firebase Realtime Database (`NOLA_DATA_STORE=firebase`)**.

#### 1. Siapkan Firebase Realtime Database
1. Buka **Firebase Console** → pilih proyek NoLa → **Build → Realtime Database**.
2. Salin **Database URL** persis dari root, tanpa path tambahan:
   - Contoh benar: `https://nama-proyek-default-rtdb.asia-southeast1.firebasedatabase.app`
   - Contoh salah: `https://.../nola_private_data` (akan ditolak validator URL di `firebase-store.ts`)
3. Pada tab **Rules**, terapkan isi [database.rules.json](database.rules.json) (`".read": false`, `".write": false`) agar database tidak terbuka ke publik.
4. Ambil **Database Secret** (untuk akses server-side yang tidak kedaluwarsa):
   - Buka **Project Settings (ikon gerigi) → Service accounts → Database secrets → Show / Copy**.
   - **Penting:** Pastikan snapshot data awal (`/nola_private_data/v1`) sudah ada di RTDB proyek tersebut (jika masih kosong, impor snapshot terlebih dahulu atau gunakan proyek Firebase NoLa yang sudah ter-seed).

#### 2. Isi Environment Variables di Vercel
Buka **Vercel Dashboard → Proyek NoLa → Settings → Environment Variables**, lalu tambahkan variabel berikut untuk **Production** (dan **Preview** jika memakai preview deploy):

| Variabel | Nilai / Keterangan |
| :--- | :--- |
| `NOLA_DATA_STORE` | `firebase` |
| `FIREBASE_DATABASE_URL` | Root HTTPS URL Firebase RTDB (tanpa path di belakang) |
| `FIREBASE_DATABASE_SECRET` | Database Secret dari *Service accounts → Database secrets* |
| `FIREBASE_DATABASE_ACCESS_TOKEN` | **Kosongkan / jangan diisi** jika memakai `FIREBASE_DATABASE_SECRET` (token OAuth hanya berumur ~1 jam) |
| `NOLA_AUTH_SECRET` | String acak minimal 16 karakter (mis. `openssl rand -hex 32`) |
| `GEMINI_API_KEY` | *(Opsional)* API key Gemini untuk AI ADK papan tulis |
| `NOLA_AI_MODEL` | *(Opsional)* Default `gemini-3.5-flash-lite` |
| `NOLA_BOARD_MODEL` | *(Opsional)* Default `gemini-3.5-flash-lite` |

> **Wajib Redeploy!** Setelah menambah atau mengubah Environment Variable di Vercel, buka tab **Deployments → `...` → Redeploy** supaya nilai baru ikut dipakai oleh build/serverless function.

#### 3. Troubleshooting Cepat Error `401` di Vercel
Cek urutan berikut jika temanmu mendapat error `401`:
1. **`FIREBASE_DATABASE_SECRET` belum diisi / salah / beda proyek di Vercel** — karena `database.rules.json` mengunci `.read`/`.write` ke `false`, request Firebase tanpa secret yang cocok selalu ditolak **`401 Unauthorized`**.
2. **`FIREBASE_DATABASE_ACCESS_TOKEN` masih terisi padahal sudah kedaluwarsa** — kode server di `src/lib/db/firebase-store.ts` akan mengutamakan `FIREBASE_DATABASE_ACCESS_TOKEN` dan **melewatkan `?auth=secret`** jika token itu tidak kosong. Hapus `FIREBASE_DATABASE_ACCESS_TOKEN` di Vercel bila memakai `FIREBASE_DATABASE_SECRET`.
3. **Belum di-redeploy setelah mengisi env var** — env var baru tidak berlaku ke deployment lama.
4. **Hanya dicentang di *Development*, bukan *Production*** — pastikan scope **Production** (dan **Preview** bila relevan) dicentang.
5. **Bila `401` berasal dari endpoint `/api/*` (mis. `/api/classes`, `/api/sessions/.../stream`, `/api/auth/me`)** — berarti cookie sesi belum login di domain Vercel tersebut (cookie `localhost` tidak berlaku di `*.vercel.app`) atau `NOLA_AUTH_SECRET` belum diisi / berubah antar deploy. Pastikan `NOLA_AUTH_SECRET` diisi tetap (>= 16 karakter), lalu login ulang di domain Vercel.
6. **Cek cepat di Vercel Logs** (*Deployments → Functions / Logs*):
   - `Firebase request failed with HTTP 401` → masalah ada di `FIREBASE_DATABASE_SECRET` / `FIREBASE_DATABASE_ACCESS_TOKEN` / URL proyek Firebase.
   - `401` tanpa pesan Firebase → masalah sesi login / `NOLA_AUTH_SECRET`.

> **Catatan keamanan:** Jangan pernah menaruh `FIREBASE_DATABASE_SECRET`, `NOLA_AUTH_SECRET`, atau `GEMINI_API_KEY` dengan awalan `NEXT_PUBLIC_` dan jangan pernah commit `.env` / `.env.local` ke GitHub.

## Tech Stack

- **Framework:** Next.js 15 (App Router, React 19, TypeScript) + Tailwind CSS v4
- **Real-Time Sync:** Firebase Realtime Database SSE Proxy (`/api/sessions/[id]/stream`, kompatibel Vercel), Socket.IO fallback (`server.ts`), dan **WebRTC Star Hub + QR Animasi (`jsqr`)** untuk mode offline hotspot tanpa internet
- **Database & Offline Storage:** Firebase RTDB (`NOLA_DATA_STORE=firebase`, `/nola_private_data/v1`, **default**), SQLite lokal opsional (`better-sqlite3`), plus **IndexedDB (`nola_offline_db`) + OPFS** untuk sesi offline, sync queue otomatis, dan bobot AI on-device
- **Suara, Live Pronunciation & Privasi:**
  - **Default Prana E2EE (`services/prana-phoneme/`, `Daffaadityp/prana` HF Space):** Inferensi fonem `wav2vec2-lv-60-espeak-cv-ft-ONNX` (`onnx/model_uint8.onnx`) di RAM tanpa disk/log dengan protokol **`nola-e2ee-v1`** (ephemeral **ECDH P-256** forward secrecy per rekaman, **HKDF-SHA256** pemisahan kunci request/response, **AES-256-GCM** + AAD, padding 16 KB, verifikasi SHA-256 fingerprint server, anti-replay `409`, tanpa identitas siswa). Cadangan kode asli Space Prana tersimpan di `backups/hf-prana-original/`.
  - **Rust/WASM DSP (`crates/nola-dsp/`, `public/wasm/nola_dsp.wasm`, 12 KB):** Zero-dep `#![no_std]` crate untuk RMS dBFS, VAD, YIN F0, FFT, dan LPC F1–F3 (`pre-emphasis 0.50`, ring buffer live 2048 sampel) dengan fallback pure-TS yang identik.
  - **TTS Referensi:** Supertonic 3 INT8 statis (`public/audio/speaking/{female|male}/*.mp3`) + Space `Daffaadityp/AxonAI-MX4` (terpisah dari Prana).
  - **Model Lokal Offline Opsional (~188–303 MB):** Khusus diutamakan untuk **Laptop/PC** di dalam *Detail Teknis & Privasi*; kamera pelacak bibir (`@mediapipe/tasks-vision@0.10.18`) berjalan 100% lokal dengan izin pengguna.
- **AI Engine:** Google ADK (`@google/adk` + `@google/genai`, default `gemini-3.5-flash-lite`), **AI On-Device opsional** (`@litert-lm/core` Gemma 4 E2B WebGPU & `@huggingface/transformers` Qwen 3 0.6B ONNX q4f16 dari Hugging Face), + jalur cepat deterministik lokal (`< 50 ms`)
- **UI & Markdown:** Renderer **Pure JSX Markdown (`RichMarkdownText.tsx`)** untuk `**bold**`, `### judul`, `*italic*`, `` `code` ``, dan bullet tanpa `dangerouslySetInnerHTML`; coretan pena transparan langsung di kanvas dengan tombol `Selesai / Batal` & `Escape`; **single floating pill bottom navbar** pada tampilan mobile (`< 768px`) dengan tombol `≡ Menu`
- **Auth & Email OTP:** Single-account HS256 JWT `HttpOnly` cookie (`nola_auth_token`, **7 hari sliding** untuk Guru/Siswa dengan soft device binding stabil, **24 jam online-only** untuk Admin/Superadmin), `scrypt` password hashing, reset password OTP 6 digit via SMTP (`nodemailer`)
- **Testing:** Vitest & Bun Test (unit & integration test)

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
- [x] **5.2 Papan live guru & siswa:** Gabung kode kelas / QR tanpa instal aplikasi (tamu atau akun NIS multi-kelas), sinkronisasi real-time Firebase RTDB + SSE (`< 1 dtk`, fallback lokal Socket.IO), status koneksi & sambung ulang otomatis, zoom & geser nyaman di layar HP, baca-saja default untuk siswa.
- [x] **5.3 Presensi otomatis & roda putar:** Hadir otomatis saat gabung, koreksi manual Hadir/Tidak Hadir, riwayat presensi per pertemuan, roda putar pilih 1 siswa & bagi N kelompok khusus siswa hadir, tampil di papan & tersimpan.
- [x] **5.4 Kuis singkat di papan:** Draft otomatis AI dari isi papan atau manual, tipe pilihan ganda (termasuk artikel Jerman `der/die/das`) & isian rumpang, review & edit guru, kirim 1x per soal (anti-duplikat), jumlah penjawab live & ringkasan `% benar`.
- [x] **5.5 Terjemahan langsung di papan:** Terjemahan ID/EN/DE langsung dari elemen papan menjadi kartu baru di samping teks asli, umlaut (`ä, ö, ü`) & `ß` tampil akurat, tanpa halaman terjemahan terpisah, teks asli tetap aman saat gagal.
- [x] **5.6 Simpan & bagikan materi:** Simpan ke daftar materi guru, ekspor PNG resolusi tinggi & PDF cetak rapi, tautan baca-saja publik `/app/materials/[token]`.

### P1 — Pembelajaran Mandiri & Analitik (Urutan 1–8)
- [x] **1. Challenge (PG & isian):** Dibuat dari materi (AI/manual), kesulitan Mudah/Sedang/Sulit, tenggat opsional, batas percobaan, perhitungan poin otomatis dengan peluruhan percobaan ulang (`100% -> 75% -> 50% -> 25%`), tampilan hasil per siswa.
- [x] **2. Live Pronunciation Indonesia, Inggris, & Jerman:** Evaluasi pelafalan tingkat kalimat, kata, hingga fonem IPA via **Prana E2EE** (`0` rekaman disimpan, lanjut otomatis **≥ 72%**, tanpa skor aksen), panduan **Posisi Lidah & Rahang** real-time (Rust/WASM + Peta F1–F2 mode guru/juri), penampang anatomi **Mulut & Lidah**, **Kata Mirip**, audio contoh Supertonic 3 INT8, dan pelacak bibir lokal opsional.
- [x] **3. Mading digital:** Guru terbitkan/ubah/hapus dari materi tersimpan; siswa baca-saja dengan filter bahasa & pencarian; tanpa komentar atau unggahan siswa.
- [x] **4. Dashboard progres & direktori siswa guru:** Ringkasan kelas, tabel & halaman **Daftar & Profil Siswa** (`/app/teacher/students`), grafik skor rata-rata, kata/fonem yang sering meleset, serta **AI Remediation** berbasis Google ADK.
- [x] **5. Poin & level siswa:** Profil level & progres poin pribadi (`/app/student/profile`), pengaturan bobot poin per tingkat kesulitan oleh guru, papan peringkat opsional **nonaktif secara bawaan** dan hanya dapat dinyalakan guru.
- [x] **6. Soal berbicara di dalam challenge:** Tipe soal `speaking` terintegrasi pada pembuat & pengerjaan challenge dengan verifikasi di server.
- [x] **7. Dukungan penuh Bahasa Jerman:** Dukungan `de-DE` termasuk ketelitian umlaut (`ä, ö, ü`), `ß`, artikel `der/die/das`, dan kontras fonem Jerman (mis. `Tür` vs `Tier`, `ich-Laut`/`ach-Laut`).
- [x] **8. Kamus offline trilingual (`75.443+` entri):** Menggabungkan `186` kosakata inti (`CC0 1.0`), `75.257` entri Langle / Wiktionary (`CC BY-SA 4.0`), artikel Jerman, contoh kalimat, tombol dengar, halaman Kredit/Lisensi, dan tambah kata kustom oleh guru.

### P2 — Kolaborasi Terkendali & Manajemen
- [x] **Akses edit papan oleh siswa:** Siswa meminta akses edit, guru menyetujui/mencabut kapan saja, kunci edit maksimal 1 siswa pada satu waktu (termasuk pada Mode Offline WebRTC).
- [x] **Berbagi challenge antar-guru:** Kirim challenge lewat kode kelas tujuan; hanya masuk ke kelas tujuan setelah disetujui guru pemilik kelas tersebut.
- [x] **Portal Manajemen RBAC (`/app/manajemen/*`):** Konsol Admin & Superadmin untuk pengelolaan akun guru, siswa, dan kelas.

---

## Batasan yang Diketahui & Klaim Offline Jujur

- **Cakupan Offline (PWA `nola-offline-v21`):** Mendukung penuh **Papan Tulis Offline Mode (`/app/offline/board`)** kolaboratif lewat **WebRTC hotspot Wi-Fi lokal tanpa internet** (QR animasi, izin edit 1 siswa, presensi lokal, spin wheel, kuis live offline, voice 2 arah/broadcast), kamus offline `75.443+` entri, Rust/WASM DSP lokal, serta model fonem lokal opsional khusus Laptop/PC (~188–303 MB) dan **AI on-device opsional** (Gemma 4 E2B WebGPU `~2.28 GiB` / Qwen 3 0.6B ONNX q4f16 `~555 MB` dari Hugging Face). Perubahan offline disimpan sementara di IndexedDB lalu **otomatis disinkronkan & dibersihkan** saat internet kembali. *Catatan: pairing WebRTC memerlukan kedua perangkat di Wi-Fi hotspot yang sama tanpa AP Isolation, Gemma 4 E2B memerlukan browser WebGPU (mis. Chrome/Edge), dan Qwen 3 0.6B disarankan di perangkat ber-GPU (`shader-f16`) atau RAM lapang.*
- **Prana E2EE & Keterbatasan Validasi:** Enkripsi `nola-e2ee-v1` melindungi audio & hasil melewati proxy/CDN/edge log, namun container Space `Daffaadityp/prana` tetap mendekripsi audio sementara di RAM untuk menjalankan `wav2vec2` (tanpa penyimpanan disk/log). Kualitas `model_uint8.onnx` belum di-benchmark PER/F1 pada dataset manusia non-native terkurasi, dan uji mikrofon/kamera di perangkat Android/iOS fisik perlu diverifikasi langsung oleh pengguna.
- **Mading digital, penyimpanan permanen cloud, challenge server, dan portal Admin/Superadmin** tetap membutuhkan koneksi internet aktif.
- **Web Speech API (Cadangan):** Perintah suara papan dan cadangan pengenalan suara bergantung pada dukungan browser (Chrome/Edge/Android WebView sangat baik; Firefox/Safari tertentu terbatas). Selalu tersedia jalur input teks cadangan.
- **Database Produksi & Fallback Lokal:** Produksi di Vercel menggunakan **Firebase Realtime Database (`NOLA_DATA_STORE=firebase`)**, sedangkan **SQLite lokal (`better-sqlite3` WAL) + Socket.IO** disediakan sebagai opsi self-hosting mandiri pada server tunggal.
- **Tidak Dibangun (Non-Goal / Roadmap):** Video call massal, katalog kursus berlangganan, halaman translate mandiri, e-book terjemahan, peringkat publik global, percakapan bebas AI, dan paket bahasa Jepang/Mandarin (struktur `src/lib/i18n` sudah siap penambahan bahasa baru tanpa ubah logika inti).

## Privasi, Keamanan & Kredit Lisensi

- **Privasi:** Siswa dapat masuk cukup dengan nama panggilan (tanpa email) atau memakai Akun Siswa NIS opsional, `0` rekaman suara disimpan ke database/disk, tanpa pelacak pihak ketiga, dan inferensi fonem default lewat `Prana E2EE` (`nola-e2ee-v1`: ephemeral ECDH P-256 + HKDF-SHA256 + AES-256-GCM tanpa PII). Untuk audio 100% di browser tanpa keluar perangkat, gunakan mode offline Laptop/PC atau kamera lokal. Lihat `/app/privacy`.
- **Keamanan:** Sanitasi input, rate limiting pada endpoint AI, kunci API hanya di server, kode kelas acak kriptografis, cookie sesi `HttpOnly` HS256 JWT (`nola_auth_token`), otorisasi kepemilikan ketat pada profil siswa guru (`401`/`403`) dan hapus kelas/sesi papan tulis (`DELETE` + konfirmasi ketik ulang kode kelas + cascade cleanup yang tetap menjaga `student_accounts` global).
- **Lisensi & Atribusi:**
  - *NoLa Open Classroom Lexicon* (`src/data/dictionary.json`, 186 entri) & *NoLa Classroom Speaking Sentences* (`src/data/speaking-sentences.json`, 48 kalimat): karya orisinal / domain publik **CC0 1.0 Universal**.
  - *Langle / Wiktionary Trilingual Dictionary* (`public/data/langle.json`, 75.257 entri): **CC BY-SA 4.0** (atribusi tercatat di `/app/dictionary` dan `/app/credits`).
  - Dependensi open-source (Next.js, React, Firebase RTDB, Google ADK, Rust/WASM, ONNX Runtime, WebRTC, jsqr, MediaPipe, better-sqlite3, Socket.IO, Tailwind CSS, Lucide Icons, Zod, qrcode, Vitest) tercatat lengkap di halaman `/app/credits`.
- Dokumen kerja proyek: [docs/LIVE_PRONUNCIATION_ARCHITECTURE.md](./docs/LIVE_PRONUNCIATION_ARCHITECTURE.md), [docs/MODEL_LICENSES.md](./docs/MODEL_LICENSES.md), [QA_REPORT.md](./QA_REPORT.md), [docs/AUDIT.md](./docs/AUDIT.md), [docs/ASSUMPTIONS.md](./docs/ASSUMPTIONS.md), dan [docs/IDEAS.md](./docs/IDEAS.md).
