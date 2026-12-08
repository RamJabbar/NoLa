# Ide Roadmap & Fitur Di Luar Cakupan v1.0

Sesuai **Aturan 0.5 PRD NoLa**, dokumen ini mencatat ide fitur masa depan (*roadmap*) dan fitur bukan tujuan (*non-goals*) yang **secara sadar tidak dibangun pada NoLa v1.0** agar produk tetap fokus, ringan, dan andal di kelas nyata.

---

## 1. Ide Roadmap Pasca-v1.0

### A. Paket Bahasa Jepang (`ja`)
- **Status**: Tidak termasuk paket data v1.0; **arsitektur siap ekstensi**.
- **Kesiapan Teknis**: Sistem i18n NoLa (`src/lib/i18n/index.ts`) menggunakan registri tunggal `LANGUAGE_REGISTRY`. Menambahkan bahasa Jepang kelak cukup dengan:
  1. Membuat `src/lib/i18n/ja.ts` sesuai tipe `Messages`.
  2. Menambahkan satu entri `{ code: 'ja', label: 'Japanese', nativeLabel: '日本語', speechLocale: 'ja-JP', messages: ja }` di `src/lib/i18n/index.ts`.
  3. Menambahkan entri kosakata dan kalimat latihan bicara berformat UTF-8 (Hiragana/Katakana/Kanji + furigana) pada korpus data.

### B. E-Book Domain Publik Terjemahan Paralel
- **Konsep**: Pembaca teks cerita pendek domain publik berdampingan (mis. teks Jerman–Indonesia atau Inggris–Indonesia) dengan klik kata untuk melihat arti dari kamus kelas.
- **Alasan Ditunda**: Pengolahan korpus buku panjang, hak cipta terjemahan per wilayah, serta anotasi bacaan berjenjang berada di luar alur papan tulis kelas harian v1.0.

### C. Mitra Percakapan AI Terbuka (*Open-Ended AI Conversation Partner*)
- **Konsep**: Simulasi dialog peran bebas (*roleplay* restoran, bandara, wawancara) berbasis LLM dengan evaluasi tata bahasa kontekstual.
- **Alasan Ditunda**: Membutuhkan moderasi keamanan konten anak yang ketat, koneksi internet stabil, serta biaya inferensi API eksternal — bertolak belakang dengan prinsip v1.0 yang harus berjalan instan dengan nol API key dan evaluasi kata yang transparan.

---

## 2. Bukan Tujuan (*Non-Goals* — Sengaja Ditolak)

| Ide yang Ditolak | Alasan Penolakan |
| :--- | :--- |
| **Peringkat Publik Global / Lintas Sekolah** | Bertentangan dengan prinsip privasi siswa tanpa email dan gamifikasi sehat. NoLa hanya menyediakan papan peringkat opsional di dalam satu kelas yang **nonaktif secara bawaan**. |
| **Voice Chat / Video Call Bawaan** | NoLa dirancang untuk kelas tatap muka (proyektor/layar kelas + ponsel siswa) atau mendampingi alat konferensi yang sudah ada; menambahkan WebRTC media server akan membebani perangkat rendah dan jaringan sekolah. |
| **Katalog Kursus / Langganan Berbayar / Marketplace** | NoLa adalah alat bantu mengajar terbuka untuk guru dan siswa di kelasnya sendiri, bukan platform MOOC atau toko kursus. |
| **Halaman Terjemahan Umum Berdiri Sendiri (Klon Google Translate)** | Terjemahan di NoLa sengaja terintegrasi di dalam papan tulis agar selalu terhubung dengan konteks materi pelajaran, kartu kosakata, dan kuis kelas. |
| **Skor Aksen Otomatis (*Accent Scoring*)** | Pengenalan suara browser tidak akurat untuk menilai aksen secara adil dan berisiko menurunkan kepercayaan diri siswa. NoLa tetap berpegang pada umpan balik kecocokan kata yang jujur dan ramah. |
