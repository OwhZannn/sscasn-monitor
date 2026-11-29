// Logika pencocokan pendidikan, mengikuti skrip portal SSCASN (DaftarFormasi.*.js).
// Dipakai bersama oleh scraper (Node) dan dashboard (browser).

export const SEMUA_JURUSAN = 'SEMUA JURUSAN';

// Pecah pada "|" atau "/" yang tidak berada di dalam kurung.
export function splitPendidikan(s) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of String(s ?? '')) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if ((ch === '|' || ch === '/') && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

export function norm(s) {
  return String(s ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
}

export function parsePendidikan(s) {
  const t = norm(s);
  const i = t.indexOf(' ');
  return i === -1 ? { jenjang: t, jurusan: '' } : { jenjang: t.slice(0, i), jurusan: t.slice(i + 1).trim() };
}

// Satu item formasi cocok dengan satu item pendidikan pelamar.
export function matchItem(a, b) {
  const x = norm(a);
  const y = norm(b);
  if (x === y) return true;
  const p = parsePendidikan(x);
  const q = parsePendidikan(y);
  return p.jenjang === q.jenjang && (p.jurusan === SEMUA_JURUSAN || q.jurusan === SEMUA_JURUSAN);
}

// Formasi (nama_pendidikan) menerima pendidikan pelamar?
export function accepts(namaPendidikan, target) {
  if (!namaPendidikan) return false;
  const items = splitPendidikan(namaPendidikan);
  return splitPendidikan(target).some((t) => items.some((i) => matchItem(i, t)));
}

export function isSemuaJurusan(item) {
  return parsePendidikan(item).jurusan === SEMUA_JURUSAN;
}
