# Harness papan NoLa

`POST /api/ai/board-agent` memakai cookie sesi guru NoLa. Set `NOLA_AUTH_SECRET` yang sama dengan aplikasi (minimal 16 karakter), `GEMINI_API_KEY` di server dan, bila diperlukan, `NOLA_BOARD_MODEL` (default `gemini-3.1-flash-lite`). Gunakan Node 24 di Vercel. Endpoint ini tidak memerlukan SQLite, Socket.IO, penulisan berkas atau worker persisten. Sesi login guru tetap harus tersedia.

Contoh dari aplikasi setelah login guru

```js
const response = await fetch('/api/ai/board-agent', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    language: 'id',
    prompt: 'Buat catatan singkat tentang posisi verba V2 dan SVG tiga kotak berlabel Heute, lerne, ich Deutsch. Sorot verba.',
    existingElements: [],
  }),
});
const preview = await response.json();
```

Kirim posisi dan ukuran semua kartu agar penempatan memperhitungkan ruang yang terpakai. Sertakan isDraft, judul dan content.text hanya sesuai kebutuhan. Batas 149 kartu awal dan 1000 karakter perintah. Gemini menerima perintah, bahasa dan, jika agen meminta konteks, maksimal 12 judul serta potongan teks kartu non-draf per pemanggilan. Hindari data pribadi dalam materi.

- `200` mengembalikan `previewOnly: true`, `source`, `elements` (kartu draf NoLa) dan `components` (objek x, y, width, height, title, alt, svg). Keduanya memakai koordinat papan. Tampilkan SVG sebagai gambar Blob bertipe image/svg+xml dan cabut URL objek setelah selesai. Jangan masukkan markup ke DOM.
- `inspect_board` membaca snapshot permintaan. `propose` menghasilkan 1–6 item sekaligus. Server menghitung posisi dan memvalidasi seluruh paket. Batas 40 bentuk per SVG, tiga panggilan model dan empat detik total untuk inferensi. Sesi dibuang setiap permintaan.
- `source: local` berarti parser lokal menangani perintah terstruktur. `reason` bernilai no_key, no_proposal atau agent_unavailable. Mode ini tidak membuat SVG. Jika pratinjau kosong, status 422. Status lain meliputi 400 (input), 401 (sesi), 429 (batas per instans) dan 503 (rahasia sesi).
- Belum ada penyimpanan, publikasi atau renderer di kanvas. Jangan kirim components ke PATCH sesi karena SVG belum menjadi tipe BoardElement. Batas biaya lintas instans mengikuti kuota penyedia model.
