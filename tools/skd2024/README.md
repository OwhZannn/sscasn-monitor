# Data nilai SKD 2024

Membuat `web/data/skd2024.json` dari PDF hasil SKD CPNS 2024 (Panselnas BKN).

```bash
python3 -m venv .venv && .venv/bin/pip install pymupdf
.venv/bin/python -I tools/skd2024/parse_skd.py /tmp/skd_raw.json /path/ke/*.pdf
.venv/bin/python -I tools/skd2024/build_skd.py /tmp/skd_raw.json web/data/skd2024.json
```

- `parse_skd.py` membaca halaman rekap (kuota, peserta, hadir, lolos PG, nilai tertinggi) dan halaman rincian
  (TWK, TIU, TKP, total, keterangan, jurusan tiap peserta). Halaman rekap BIN berformat integrasi SKD+SKB.
- `build_skd.py` hanya menyimpan angka per formasi dan per jurusan. **Nama dan nomor peserta tidak pernah disimpan.**
  Jangan commit PDF atau `skd_raw.json`.
- Keterangan: P/L = lolos passing grade dan masuk SKB; P = lolos passing grade tetapi kalah peringkat;
  TL = tidak lolos passing grade; TH = tidak hadir. Pada BIN, P/L = lulus akhir.
- Ambang aman = nilai terendah peserta P/L. Nilai dalam kuota = nilai di peringkat ke-[kuota].
- Pemeriksaan 4 Des 2026: 4.182 formasi dari 6 PDF; jumlah peserta, jumlah P/L, dan nilai tertinggi hasil
  rincian cocok 100% dengan halaman rekap.

Menambah instansi: jalankan ulang kedua skrip dengan semua PDF, lalu tambahkan nama instansinya ke `INS26`
(nama instansi di data 2026) dan `SHORT` (singkatan) di `build_skd.py`.
