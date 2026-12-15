# Data nilai SKD 2024

Membuat `web/data/skd2024.json` dari PDF hasil SKD CPNS 2024 (Panselnas BKN).

```bash
python3 -m venv .venv && .venv/bin/pip install pymupdf
.venv/bin/python -I tools/skd2024/parse_skd.py /tmp/skd_raw.json /path/ke/*.pdf
.venv/bin/python -I tools/skd2024/ocr_skd.py /tmp/skd_ocr.json /path/ke/pindaian-BNN.pdf   # hanya untuk PDF hasil pindaian
.venv/bin/python -I tools/skd2024/build_skd.py /tmp/skd_raw.json web/data/skd2024.json
```

- `parse_skd.py` membaca halaman rekap (kuota, peserta, hadir, lolos PG, nilai tertinggi) dan halaman rincian
  (TWK, TIU, TKP, total, keterangan, jurusan tiap peserta). Berkas integrasi SKD+SKB (BIN, BPS, MA: tabel; Kemenkes: satu kartu per peserta) juga dibaca.
- `build_skd.py` hanya menyimpan angka per formasi dan per jurusan. **Nama dan nomor peserta tidak pernah disimpan.**
  Jangan commit PDF atau `skd_raw.json`.
- Keterangan: P/L = lolos passing grade dan masuk SKB; P = lolos passing grade tetapi kalah peringkat;
  TL = tidak lolos passing grade; TH = tidak hadir. Pada berkas integrasi, P/L (termasuk P/L-U3, P/L-E1, dst.) = lulus akhir, dan semua barisnya adalah peserta SKB.
- Ambang aman = nilai terendah peserta P/L. Nilai dalam kuota = nilai di peringkat ke-[kuota].
- Pemeriksaan 4 Des 2026: 4.182 formasi dari 6 PDF; jumlah peserta, jumlah P/L, dan nilai tertinggi hasil
  rincian cocok 100% dengan halaman rekap. Tambahan integrasi: BPS 196 dan MA 37 formasi (cocok 100%),
  Kemenkes 2.697 formasi (2.695 cocok; 2 formasi berkunci kembar tergabung).
- 14 Des 2026: PDF Kemdikbudristek "(extract)" (halaman 14.022–17.792 saja) diganti file lengkap dari
  `casn.kemendikdasmen.go.id/s3/unduh?bn=renada2024&fn=Hasil+Seleksi+Kompetensi+Dasar+%28SKD%29+Seleksi+Penerimaan+CPNS+Kemdikbudristek+TA+2024.pdf`
  (17.798 halaman, 7.934 formasi, kuota 12.843; peserta, P/L, dan nilai tertinggi cocok 100% dengan rekap).
  `build_skd.py` hanya menyimpan formasi yang menerima SLTA sampai S-1 (1.606 formasi). Formasi khusus
  S-2/S-3/spesialis (dosen) dibuang. Instansinya dipecah per unit eselon I:
  PTN → Kemendiktisaintek, Ditjen Kebudayaan → Kementerian Kebudayaan, lainnya → Kemendikdasmen.
- mahkamahagung.go.id kini menolak unduhan otomatis (403). Baris MA dibawa dari build sebelumnya:
  `build_skd.py RAW.json OUT.json --carry OLD_OUT.json "Mahkamah Agung RI"`. Total 7.418 formasi.
- 15 Des 2026: ditambah 31 instansi pusat lagi. Semua cocok 100% dengan rekap. Totalnya 21.060 formasi dari
  40 instansi. Sumber tiap PDF ada di `SOURCES.md`. Bila ada berkas SKD, berkas itu yang dipakai karena
  memuat semua pelamar. Berkas integrasi hanya dipakai bila tidak ada berkas SKD.

- 15 Des 2026: ditambah ATR/BPN, Bappenas, BKKBN, dan BNN (total 22.028 formasi, 44 instansi). Bappenas
  menyimpan tiap huruf terpisah; `parse_skd.py` menyusunnya lagi. BNN hasil pindaian, dibaca `ocr_skd.py`
  (macOS Vision + tesseract) lalu dicocokkan dengan 17 baris rekapnya: jumlah, lolos PG, peserta SKB, nilai
  tertinggi dan terendah sama persis. Acuan rekap dan koreksi di skrip itu khusus untuk berkas BNN tersebut.
- Sejak 15 Des 2026 halaman SKD dan perkiraan nilai aman hanya memakai formasi yang menerima D-III
  (`saringD3` di `web/aman.js`): kini 6.908 formasi (6.623 dari 55 instansi pusat dan 285 dari 8 pemerintah daerah). Data semua jenjang tetap disimpan.
- 15 Des 2026: ditambah Kemenag, Kemenkeu, Kemensos, Kemenparekraf, Kemenpora, KPU, KPK, Setjen DPR, Setjen DPD,
  dan Setjen Dewan Nasional KEK (54 instansi, 23.744 formasi). Jumlah peserta dan P/L cocok 100% dengan rekap.
  Nama jurusan panjang yang meluber ke kolom sebelah kini digabung kembali.
- 15 Des 2026, dua perbaikan yang juga mengubah instansi lama:
  - PDF PUPR, LKPP, BRIN, dan KPU memuat laporan yang sama dua kali, sehingga PUPR, LKPP, dan BRIN terhitung
    dobel. `parse_skd.py` kini memakai salinan pertama saja bila jumlah kuota tepat dua kali total di kepala
    halaman.
  - Pada berkas integrasi, skor peserta hasil optimalisasi (P/L-U1, P/L-E2, dst.) tidak dipakai untuk ambang,
    karena mereka bersaing di formasi lain. Mereka tetap dihitung lulus. Formasi yang hanya berisi peserta
    seperti itu tidak punya ambang.

- 15 Des 2026: ditambah Kominfo (55 instansi, 25.061 formasi). Semua 1.317 halaman rekap cocok dengan baris
  peserta, dan kuotanya 4.215, sama dengan kepala halaman. Berkasnya salinan dari Scribd yang menyimpan tiap
  huruf terpisah; `parse_skd.py` menyusunnya lagi seperti berkas Bappenas.

- 15 Des 2026: ditambah Kemenperin, Perpusnas, dan Setjen Komisi Yudisial (392 formasi, total 26.385 formasi
  dari 69 instansi). Jumlah peserta, kuota, dan P/L tiap formasi cocok 100% dengan halaman rekap, dan kuota
  per instansi sama dengan kepala halaman (971, 155, 145). Baris instansi lama tidak berubah.
- 15 Des 2026: ditambah Pemerintah Kota Yogyakarta (9 formasi, hanya SKD; kuota 10; peserta, hadir, P/L, dan nilai tertinggi
  cocok 100% dengan rekap), total 26.394 formasi dari 70 instansi. Semua formasinya S-1, jadi halaman D-III tidak berubah.
  Baris lama tidak berubah (dibandingkan setelah dekode kamus).
- 15 Des 2026: ditambah Pemkab Sleman (125 formasi, kuota 147) dan Pemprov Jawa Tengah (146 formasi, kuota 265), keduanya hanya SKD,
  total 26.665 formasi dari 72 instansi. Peserta, hadir, P/L, dan nilai tertinggi cocok 100% dengan rekap di 242 formasi
  yang ada pesertanya. Ada 27 formasi tanpa peserta dan 2 formasi yang semua pesertanya tidak hadir (tanpa nilai).
  Baris lama tidak berubah. Halaman D-III bertambah 70 formasi (26 Sleman, 44 Jawa Tengah).

## Perkiraan nilai aman 2026 (`web/aman.js`)

Angka uji di bawah diukur sebelum saringan D-III.

Untuk tiap formasi 2026 dicari kelompok formasi 2024 yang paling mirip (instansi + jabatan + jenis formasi,
lalu jabatan lintas instansi, lalu jenjang jabatan, lalu jenis formasi). Nilai aman = persentil ke-85 ambang
kelompok itu. Uji silang leave-one-out pada 5.132 formasi 2024 yang punya ambang:

| | MAE median | nilai aman ≥ ambang |
|---|---|---|
| median global saja | 25,4 | – |
| penaksir bertingkat | 22,8 | 81% |
| instansi disembunyikan (meniru instansi tanpa data 2024) | 24,6 | 82% |

Uji ulang 15 Des 2026 dengan 15.010 formasi berambang (40 instansi): cakupan 81,8% (instansi
disembunyikan: 80,8%), MAE 22,5. Untuk instansi tanpa data, MAE lintas instansi (25,1) tidak lebih baik
dari median global (24,8). Nilai amannya tetap terkalibrasi, tetapi angka mediannya kurang informatif.

Satker atau unit kerja hampir tidak menambah ketepatan. Ambang di satker dan jabatan yang sama masih
menyebar sekitar ±16 poin. Faktor terkuat adalah jumlah pelamar per kursi, yang tidak diumumkan portal
sebelum SKD.

Menambah instansi: jalankan ulang kedua skrip dengan semua PDF, lalu tambahkan nama instansinya ke `INS26`
(nama instansi di data 2026) dan `SHORT` (singkatan) di `build_skd.py`.

## Menambahkan hasil SKB ketika PDF SKD juga tersedia

Parse PDF SKD dan PDF integrasi ke dua JSON sementara. Pakai `--integrasi` untuk melengkapi data SKD
dengan jumlah peserta yang punya nilai SKB, rentang nilai SKB, dan nilai SKB terendah di antara peserta
lulus akhir. Statistik SKB mengecualikan peserta tidak hadir dan peserta pindahan hasil optimalisasi.

```bash
.venv/bin/python -I tools/skd2024/parse_skd.py /tmp/skd-baru.json /path/ke/hasil-skd.pdf
.venv/bin/python -I tools/skd2024/parse_skd.py /tmp/integrasi-baru.json /path/ke/hasil-integrasi.pdf
.venv/bin/python -I tools/skd2024/build_skd.py /tmp/skd-baru.json /tmp/skd2024-baru.json \
  --integrasi /tmp/integrasi-baru.json --carry web/data/skd2024.json
```

`--carry` tanpa nama instansi membawa data instansi yang tidak ada di input SKD baru. Periksa jumlah
peserta, P/L, dan kuota dengan rekap sumber sebelum mengganti `web/data/skd2024.json`.
- 15 Des 2026: ditambah KemenPANRB (integrasi, 46 formasi), BIG (SKD, 24 formasi), ESDM (SKD, 448 formasi), dan LPSK (SKD, 39 formasi),
  total 27.222 formasi dari 76 instansi. Jumlah peserta, P/L, dan nilai tertinggi cocok 100% dengan rekap (KemenPANRB: peserta SKB,
  TMS, lulus akhir, kuota 61 sama dengan kepala halaman). Kuota ESDM (794) dan LPSK (176) sama dengan kepala halaman. Berkas BIG hanya
  memuat 24 formasi (kuota 82 dari 461). Baris lama tidak berubah (dibandingkan setelah dekode kamus). Halaman D-III bertambah
  71 formasi (ESDM 55, LPSK 9, BIG 5, KemenPANRB 2).
- 15 Des 2026: ditambah Kemenkumham (193 formasi, kuota 9.070), Pemkab Klaten (23), Pemkot Semarang (268), dan Pemkab Deli Serdang (267),
  semuanya hanya SKD; total 27.973 formasi dari 80 instansi. Peserta, hadir, P/L, dan nilai tertinggi cocok 100% dengan rekap tiap formasi,
  dan kuota tiap instansi sama dengan kepala halaman. Baris lama tidak berubah. Kemenkumham dipetakan ke "Kementerian Hukum" untuk 2026
  (instansinya dipecah; formasi HAM 2026 tidak dipisah).
- 15 Des 2026: ditambah Kemendagri (272 formasi, kuota 326), Pemkab Kebumen (236, kuota 335), dan Pemkab Sumenep (34, kuota 46), semuanya hanya SKD;
  total 28.515 formasi dari 83 instansi. Peserta, hadir, P/L, dan nilai tertinggi cocok 100% dengan rekap tiap formasi, dan kuota tiap
  instansi sama dengan kepala halaman. Baris lama tidak berubah. Halaman D-III bertambah 74 formasi (Kebumen 62, Kemendagri 11, Sumenep 1).
