# Asumsi Teknis & Desain NoLa

Dokumen ini mencatat asumsi rekayasa minimal yang diambil selama pengembangan **NoLa (Papan Tulis Pintar untuk Pembelajaran Bahasa)** sesuai **Aturan 0.6** dan **Bagian 11 PRD**.

---

## 1. Stack Teknis Nol-Konfigurasi

- **Pilihan Stack**: Next.js 15 (App Router, React 19, TypeScript), Tailwind CSS v4, custom Node HTTP server (`server.ts`) dengan Socket.IO, serta SQLite (`better-sqlite3`).
- **Alasan**: Tidak memerlukan layanan eksternal seperti PostgreSQL, Redis, atau broker WebSocket terpisah. Juri, penguji, maupun sekolah cukup menjalankan `npm install` lalu `npm run dev` (atau `npm run build && npm start`) untuk langsung mencoba seluruh fitur secara lokal dengan basis data `data/nola.db` yang ter-seed otomatis.
- **Performa Perangkat Rendah**: Dependensi dijaga tetap ramping, aset kamus offline di bawah 150 KB, dan antarmuka dirancang mobile-first dengan kontras tinggi (`>= 4.5:1`) agar ringan di ponsel Android spesifikasi rendah.

## 2. Autentikasi & Privasi Siswa

- **Akun Guru**: Menggunakan email + kata sandi yang di-hash dengan `crypto.scrypt` serta sesi cookie HTTP-only bertanda tangan `HMAC-SHA256`. Tersedia pula tombol **Masuk Demo Guru (1 Klik)** (`guru@nola.edu` / `nola2026`) dengan kelas contoh (`NOLA26`), materi, mading, dan tantangan siap uji.
- **Akses Siswa Tanpa Email**: Siswa bergabung ke kelas hanya dengan **kode kelas acak 6 karakter** (tanpa huruf/angka membingungkan seperti `0/O/1/I`) atau **tautan/QR**, **nama panggilan**, dan **PIN 4 digit opsional** untuk menjaga progres lintas perangkat. Tidak ada kolom email, nomor telepon, atau pelacakan lintas sekolah yang dikumpulkan.

## 3. Pemrosesan Suara & Nol Penyimpanan Audio

- **Sisi Klien**: Perintah suara papan tulis dan Latihan Bicara memanfaatkan **W3C Web Speech API** (`SpeechRecognition` & `SpeechSynthesis`) langsung di browser perangkat pengguna.
- **Nol Audio Disimpan**: Tidak ada file audio maupun blob suara yang diunggah ke server atau disimpan di SQLite. Hanya hasil evaluasi teks kata per kata (akurasi dan kata yang meleset) yang disimpan untuk membantu analitik guru.
- **Fallback Andal**: Apabila mikrofon ditolak, tidak tersedia, atau browser tidak mendukung Web Speech API, pengguna tetap dapat mengetik perintah papan maupun kalimat latihan bicara melalui input teks cadangan.

## 4. Arsitektur AI Hibrida & Fallback Otomatis

- **Fast-Path Lokal (`<50 ms`, 0 API Key)**: Parser perintah suara (`src/lib/ai/voice-parser.ts`), penerjemah glosarium trilingual (`src/lib/ai/translator.ts`), dan generator kuis dari isi papan (`src/lib/ai/quiz-generator.ts`) berjalan deterministik secara lokal sehingga demonstrasi dan penggunaan sekolah selalu cepat dan tidak bergantung pada kunci API eksternal.
- **Peningkatan LLM Opsional**: Jika `OPENAI_API_KEY` atau `GEMINI_API_KEY` dikonfigurasi pada variabel lingkungan server, jalur LLM server-side dapat membantu perintah atau terjemahan kompleks dengan batas waktu (`AbortController` 4 detik) dan pembatasan laju (*sliding-window rate limit*).
- **Fallback Transparan**: Saat panggilan LLM gagal atau melewati batas waktu, sistem otomatis beralih kembali ke jalur lokal cepat (atau menampilkan pesan galat tanpa mengubah konten asli papan) disertai pemberitahuan jelas kepada guru.

## 5. Ekspor Materi (PNG & PDF)

- **Ekspor PNG**: Dirender langsung di sisi klien melalui HTML5 Canvas beresolusi tinggi (high-DPI) dari elemen papan tulis agar tidak memerlukan Chrome/Puppeteer berat di server.
- **Ekspor PDF**: Menggunakan tata letak cetak bersih (`@media print` / print-to-PDF) yang mempertahankan tipografi, struktur peta konsep, tabel, dan karakter UTF-8 Jerman (`ä, ö, ü, ß`) dengan akurat.

## 6. Cakupan Offline Jujur (PWA)

NoLa menyatakan cakupan offline secara terbuka di antarmuka, kebijakan privasi, dan service worker (`public/sw.js`):
- **Berjalan Offline (Perangkat Tunggal)**: Papan tulis guru lokal, latihan kuis lokal, kamus kelas offline (`src/data/dictionary.json`), dan latihan bicara teks/browser.
- **Membutuhkan Koneksi Jaringan**: Sinkronisasi papan tulis langsung antar perangkat (Socket.IO), absensi & spin wheel live, pembaruan Mading Kelas, dan sinkronisasi poin/pengumpulan Tantangan ke server.

## 7. Catatan Integritas & Kebersihan Repositori

- Repositori `daffa-aditya-p/NoLa` diawali dalam keadaan kosong (branch `main`, nol commit awal).
- Seluruh kode sumber, skema basis data, antarmuka, kamus (`NoLa Open Classroom Lexicon`, CC0 1.0), dan rangkaian uji ditulis bersih dari awal khusus untuk NoLa tanpa menyalin kode Trido atau proyek pihak ketiga lainnya.
