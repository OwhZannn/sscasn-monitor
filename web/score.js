// Skor keketatan struktural. Dipakai bersama oleh dashboard dan tes.
// rasio = kuota ÷ jumlah jurusan yang diterima; skor = persentil rasio
// di antara formasi dalam kelompok yang sama (umum vs tiap jenis formasi khusus).

export const POOL_LUAS = 100;

// Jumlah jurusan pesaing. Formasi "SEMUA JURUSAN" terbuka untuk seluruh jurusan
// sejenjang, jadi pool-nya = jumlah jurusan sejenjang yang dikenal di data.
export function poolSize(itemCount, semuaJurusan, jenjangSize) {
  return semuaJurusan ? Math.max(itemCount, jenjangSize || 1) : itemCount;
}

export function label(skor, terbukaLuas) {
  if (terbukaLuas) return 'terbuka luas';
  if (skor >= 75) return 'longgar';
  if (skor >= 40) return 'sedang';
  return 'ketat';
}

// items: [{ rasio, grup, ... }] → mengembalikan Map(item → skor 0..100)
export function percentileScores(items) {
  const byGroup = new Map();
  for (const it of items) {
    if (!byGroup.has(it.grup)) byGroup.set(it.grup, []);
    byGroup.get(it.grup).push(it);
  }
  const scores = new Map();
  for (const list of byGroup.values()) {
    const n = list.length;
    const sorted = list.map((x) => x.rasio).sort((a, b) => a - b);
    for (const it of list) {
      if (n === 1) {
        scores.set(it, 100);
        continue;
      }
      const below = lowerBound(sorted, it.rasio);
      const equal = upperBound(sorted, it.rasio) - below;
      scores.set(it, Math.round(((below + (equal - 1) / 2) / (n - 1)) * 100));
    }
  }
  return scores;
}

function lowerBound(a, v) {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v) lo = m + 1; else hi = m; }
  return lo;
}
function upperBound(a, v) {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= v) lo = m + 1; else hi = m; }
  return lo;
}
