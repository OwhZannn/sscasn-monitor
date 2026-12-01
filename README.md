# Pantau Formasi CASN

Dashboard pribadi untuk memantau formasi di portal SSCASN dan mencari formasi yang paling longgar untuk satu jurusan. Semua komponennya berjalan di layanan gratis: GitHub Actions, Firebase Spark, dan Telegram.

## Cara kerjanya

1. **Pengambilan data.** Setiap 15 menit, GitHub Actions memanggil `https://api-rekrutmen.bkn.go.id/portal/api/event` (daftar event), lalu `.../portal/api/spf/{event_id}` untuk tiap event. Keduanya dipakai halaman Daftar Formasi SSCASN. Alamat lama `/spf` tanpa id sudah dihapus BKN (menjawab 404), jadi scraper mengikuti cara portal sekarang.
2. **Perbandingan.** `scraper/` membandingkan hasilnya dengan snapshot sebelumnya (disimpan di cache GitHub) lalu menulis tiga berkas:
   - `web/data/formasi.json`: data ringkas, sekitar 3,7 MB atau 790 KB setelah gzip (21 ribu formasi CPNS per 1 Des 2026);
   - `changes.json`: riwayat perubahan;
   - `meta.json`: waktu pengecekan dan pembaruan terakhir.
3. **Deploy dan notifikasi.** Kalau data berubah, `web/` di-deploy ulang ke Firebase Hosting. Dokumen Firestore `meta/latest` diperbarui di setiap run, dan Telegram dikirimi pesan untuk:
   - instansi baru;
   - seleksi baru;
   - formasi baru yang menerima jurusan Anda;
   - perubahan pada formasi yang Anda simpan.
4. **Dashboard.** Dashboard memantau `meta/latest` dan memuat ulang data sendiri saat ada perubahan. Tanpa Firebase, dashboard memeriksa `data/meta.json` setiap 60 detik.

## Skor keketatan

- **Rumus:** `kuota ÷ jumlah jurusan yang diterima`, lalu diubah menjadi persentil 0–100 di antara formasi yang menerima jurusan yang sama.
- **Label:** longgar (≥75), sedang (40–74), ketat (<40).
- **Formasi umum dan khusus** (Papua, disabilitas, lulusan terbaik) dibandingkan dalam kelompok masing-masing.
- **Formasi "SEMUA JURUSAN"** dihitung menerima seluruh jurusan pada jenjangnya. Formasi ini, dan formasi yang menerima 100 jurusan atau lebih, diberi label **terbuka luas**.
- **Pencocokan jurusan dibuat persis**, sama seperti portal: "D-III TEKNIK KOMPUTER" tidak sama dengan "D-III TEKNOLOGI KOMPUTER".

Skor ini **bukan peluang lulus**. Portal tidak menampilkan jumlah pelamar, dan nilai SKD tidak diketahui.

## Menjalankan di komputer sendiri

```bash
cd scraper
npm install
npm test                 # tes pencocokan jurusan, skor, dan diff
node index.js            # ambil data asli → web/data/*.json
cd ../web && npx serve . # buka http://localhost:3000
```

Dashboard langsung bisa dipakai tanpa Firebase (mode lokal). Jurusan bawaan adalah D-III TEKNOLOGI KOMPUTER, dan bisa diganti lewat kolom "Kualifikasi pendidikan".

## Menyiapkan versi online

1. **Repositori.** Jadikan folder `sscasn-monitor/` sebagai root repositori GitHub.
2. **Firebase (paket Spark)**: buat project, lalu:
   - aktifkan Firestore, Hosting, dan Authentication (provider Google);
   - salin config web app ke `web/firebase-config.js`;
   - masuk sekali di dashboard, salin UID Anda dari Authentication → Users ke `OWNER_UID` di `firestore.rules`;
   - jalankan `firebase deploy --only firestore:rules,hosting`.
3. **Service account**: Project settings → Service accounts → Generate new private key.
4. **Bot Telegram**: buat lewat @BotFather. Kirim satu pesan ke bot, lalu ambil chat id dari `https://api.telegram.org/bot<TOKEN>/getUpdates`.
5. **Pengaturan GitHub** (Settings → Secrets and variables → Actions):
   - Secrets: `FIREBASE_SERVICE_ACCOUNT` (isi JSON service account), `TELEGRAM_TOKEN`, `TELEGRAM_CHAT_ID`.
   - Variables: `FIREBASE_PROJECT_ID`, `DASHBOARD_URL`.
6. **Uji pertama**: buka tab Actions → pantau-formasi → Run workflow. Run pertama hanya membuat baseline, jadi belum ada notifikasi.

## Catatan

- **Hanya CPNS.** Scraper menyaring `jenis_pengadaan` sebelum membandingkan data. Untuk memantau jenis lain, set variabel `PENGADAAN` (misalnya `CPNS,PPPK Guru`; kosong = semua). Mengubahnya membuat baseline baru tanpa notifikasi.

- **Notifikasi browser** hanya muncul selama dashboard terbuka di salah satu tab. Untuk peringatan saat tab tertutup, Telegram yang dipakai.
- **Cron GitHub Actions** bisa terlambat beberapa menit, dan otomatis berhenti setelah 60 hari tanpa aktivitas di repositori publik.
- **Beban ke server BKN** dijaga tetap kecil: empat request (1 daftar event + 3 event, sekitar 60 MB) setiap 15 menit, sama dengan masa cache portal itu sendiri. Kalau BKN mengubah atau menutup endpoint, scraper gagal dan mengirim satu pesan error ke Telegram (tidak berulang tiap 15 menit; ada pesan "pulih" saat berhasil lagi).
- **Tautan langsung ke satu formasi**: `…/#f=<id formasi>`.
