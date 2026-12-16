# Impor data SQLite ke Firebase Realtime Database

Importer mengambil snapshot konsisten dari seluruh tabel di berkas SQLite yang dipilih. Jalankan dengan Node.js 22.13 atau lebih baru.

```sh
node scripts/migrate-sqlite-to-firebase.mjs --source data/nola.db
```

Jalankan perintah ini pada salinan database dari lingkungan yang hendak dimigrasi. Periksa jumlah baris dan tabel. Berkas lama bisa belum punya tabel yang ditambahkan setelah berkas tersebut terakhir dipakai. Importer tidak menambahkan tabel atau data demo ke sumber.

Untuk mengirim snapshot, siapkan `FIREBASE_DATABASE_URL` dan `FIREBASE_DATABASE_ACCESS_TOKEN` di environment lokal. Token OAuth harus punya akses RTDB. Importer juga menerima `FIREBASE_DATABASE_SECRET` jika instance masih memakai kredensial lama. Deploy aturan RTDB yang menolak akses klien ke `/nola_private_data` sebelum impor karena snapshot memuat data akun, hash kredensial, dan draf guru. Aturan bawaan proyek menolak baca dan tulis langsung dari klien.

```sh
node --env-file=.env.local scripts/migrate-sqlite-to-firebase.mjs --source data/nola.db --apply
```

Importer menulis ke `/nola_private_data/v1` secara kondisional dengan ETag. Jika tujuan sudah berisi snapshot identik, perintah memverifikasi data tanpa menulis ulang. Data tujuan yang berbeda tidak ditimpa. Selepas unggah, importer membaca kembali data dan membandingkan SHA-256. Snapshot memuat metadata kolom dan jumlah baris, serta record dengan kunci yang dibentuk dari primary key asli. Kolom yang tidak hadir berarti SQL NULL, payload JSON tetap berupa string, dan relasi tetap memakai nilai ID asli.

Impor hanya menyalin data. SQLite tetap aktif sampai backend RTDB dipilih di deployment. Uji mode RTDB pada staging, termasuk login dan OTP, join kelas, sinkronisasi papan, kuis, materi, challenge, serta penghapusan data yang berelasi. Saat cutover produksi, hentikan penulisan SQLite sebelum mengambil snapshot akhir.

## Tahap aplikasi yang sudah tersedia

Setelah impor terverifikasi, `NOLA_DICTIONARY_STORE=firebase` mengalihkan baca dan tulis entri kamus kustom serta baca glosarium penerjemah. Mode ini memakai `FIREBASE_DATABASE_URL` dan `FIREBASE_DATABASE_SECRET` di server. Kamus bawaan tetap berasal dari aset aplikasi. Dalam mode kamus saja, SQLite masih memeriksa identitas dan kepemilikan kelas. Gunakan mode ini untuk uji coba terpisah dari cutover penuh.

Import adalah snapshot awal. Setelah backend Firebase menerima entri baru, data di kedua penyimpanan tidak lagi sama. Jangan berpindah kembali ke SQLite tanpa memindahkan perubahan terlebih dahulu. Jumlah baris di metadata snapshot mencatat keadaan saat impor.

## Kontrak repository untuk migrasi aplikasi

`src/lib/db/firebase-store.ts` menyediakan baca tabel, baca record berdasarkan primary key, dan transaksi ETag untuk perubahan lintas tabel. Callback transaksi harus sinkron dan bisa dijalankan ulang. Kirim email, publish realtime, dan efek eksternal lain setelah transaksi berhasil.

Transaksi lintas tabel membaca dan menulis snapshot versi 1 secara utuh. Gunakan hanya bila perubahan harus atomik di beberapa tabel. Jalur dengan volume besar perlu indeks dan transaksi yang lebih terlokalisasi sebelum cutover produksi. Snapshot untuk mode penuh harus memuat semua 17 tabel skema saat ini. Jika sumber lama belum lengkap, jalankan migrasi skema SQLite pada salinan sumber sebelum impor.

`NOLA_DATA_STORE=firebase` memilih backend RTDB untuk jalur aplikasi dan custom server. Aktifkan pada staging setelah snapshot terverifikasi dan jalankan pemeriksaan sebelum memilih mode tersebut di produksi. Token OAuth dapat dipakai melalui `FIREBASE_DATABASE_ACCESS_TOKEN` dan harus disediakan atau diperbarui oleh lingkungan pemanggil sebelum kedaluwarsa.
