// Perkiraan "nilai aman" SKD untuk formasi 2026 dari ambang formasi serupa di 2024.
//
// Ambang 2024 = nilai SKD terendah peserta yang masuk SKB (P/L), atau untuk berkas
// integrasi, SKD terendah peserta SKB. Untuk tiap formasi 2026 dicari kelompok formasi
// 2024 yang paling mirip, dari yang paling khusus:
//   1. instansi + jabatan + jenis formasi        (minimal 2 formasi)
//   2. jabatan + jenis formasi, lintas instansi   (minimal 3)
//   3. instansi + jenjang jabatan + jenis formasi (minimal 5)
//   4. jenjang jabatan + jenis formasi            (minimal 8)
//   5. jenis formasi                              (minimal 8)
//   6. semua formasi
// Nilai aman = persentil ke-85 ambang kelompok itu; median ikut ditampilkan.
// Uji silang pada 5.132 formasi 2024 (tools/skd2024/README.md): nilai aman berada di atas
// ambang sebenarnya pada 81% formasi (82% bila instansinya disembunyikan), dan median
// meleset rata-rata 23 poin. Ambang memang menyebar lebar, bahkan di satker dan jabatan yang sama.

export const P_AMAN = 0.85;

// Penilaian SKD 2024 hanya memakai formasi yang menerima D-III (permintaan 15 Des 2026).
// Berkas datanya tetap lengkap; yang disaring hanya yang dipakai di sini.
export const terimaD3 = (pendidikan) => pendidikan.some((j) => j.startsWith('D-III '));

export function saringD3(d) {
  const ok = d.psets.map((ps) => terimaD3(ps.map((j) => d.dict.jur[j])));
  const i = d.fields.indexOf('ps');
  return { ...d, rows: d.rows.filter((r) => ok[r[i]]) };
}

const LEVELS = ['AHLI UTAMA', 'AHLI MADYA', 'AHLI MUDA', 'AHLI PERTAMA', 'PENYELIA', 'MAHIR', 'TERAMPIL', 'PEMULA'];
const up = (s) => String(s).toUpperCase().replace(/\s+/g, ' ').trim();
export const jenjangJabatan = (jab) => LEVELS.find((k) => up(jab).includes(k)) ?? 'PELAKSANA';

function quant(sorted, p) {
  const k = (sorted.length - 1) * p, f = Math.floor(k), c = Math.min(f + 1, sorted.length - 1);
  return sorted[f] + (sorted[c] - sorted[f]) * (k - f);
}

// Ambang satu baris skd2024.json; null bila tidak ada peserta SKB.
export function ambang(d, r) {
  const F = d.fields;
  const s = r[F.indexOf('s')] || [], pl = r[F.indexOf('pl')], integ = r[F.indexOf('integ')];
  return integ ? (s.length ? s[s.length - 1] : null) : (pl > 0 && pl <= s.length ? s[pl - 1] : null);
}

export function buildEstimator(d) {
  const F = d.fields, D = d.dict;
  const col = (r, k) => r[F.indexOf(k)];
  const groups = Array.from({ length: 6 }, () => new Map());
  const keys = (ins, jab, jf) => {
    const lv = jenjangJabatan(jab);
    return [`${ins}|${jab}|${jf}`, `${jab}|${jf}`, `${ins}|${lv}|${jf}`, `${lv}|${jf}`, jf, ''];
  };
  for (const r of d.rows) {
    const a = ambang(d, r);
    if (a == null) continue;
    const ks = keys(d.ins26[col(r, 'ins')], up(D.jab[col(r, 'jab')]), D.jf[col(r, 'jf')]);
    ks.forEach((k, L) => { const g = groups[L].get(k); if (g) g.push(a); else groups[L].set(k, [a]); });
  }
  for (const m of groups) for (const xs of m.values()) xs.sort((a, b) => a - b);
  const MIN = [2, 3, 5, 8, 8, 1];
  const ins24 = new Set(d.ins26);
  const short = new Map(d.ins26.map((n, i) => [n, d.insShort[i]]));
  const cache = new Map();

  // { aman, med, lo, hi, n, level (1–6), ins24 (instansi ada di data 2024), short }
  return function estimate(ins, jab, jf) {
    const ck = `${ins}|${jab}|${jf}`;
    if (cache.has(ck)) return cache.get(ck);
    const ks = keys(ins, up(jab), jf);
    let out = null;
    for (let L = 0; L < 6 && !out; L++) {
      const xs = groups[L].get(ks[L]);
      if (xs && xs.length >= MIN[L]) {
        out = { aman: Math.round(quant(xs, P_AMAN)), med: Math.round(quant(xs, 0.5)), lo: xs[0], hi: xs[xs.length - 1],
          n: xs.length, level: L + 1, lv: jenjangJabatan(jab), ins24: ins24.has(ins), short: short.get(ins) };
      }
    }
    cache.set(ck, out);
    return out;
  };
}

// Nilai SKD yang diisi di halaman "Nilai SKD 2024" (disimpan di localStorage).
export function savedScore() {
  try {
    const s = JSON.parse(localStorage.getItem('sscasn.skd')) || {};
    const subs = [s.twk, s.tiu, s.tkp].every((x) => Number.isFinite(x));
    const t = subs ? s.twk + s.tiu + s.tkp : s.tot;
    return Number.isFinite(t) ? t : null;
  } catch { return null; }
}
