// Berapa peserta dari satu jurusan yang ikut seleksi CPNS 2024, menurut skd2024.json.
//
// Tiap formasi menyimpan, per jurusan pelamar: [jurusan, pelamar, lolos PG, P/L, hadir].
// - Berkas hasil SKD: pelamar = semua yang terdaftar ikut SKD, hadir = yang tidak TH,
//   lolos PG = P + P/L, P/L = masuk peringkat SKB.
// - Berkas integrasi SKD+SKB (hanya memuat peserta SKB): pelamar = peserta SKB,
//   P/L = lulus akhir, hadir = hadir SKB. Jumlah peserta SKD-nya tidak diketahui.
// Jurusan pelamar diambil dari ijazah peserta, jadi peserta dihitung di formasi mana pun ia melamar.

const up = (s) => String(s).toUpperCase().replace(/\s+/g, ' ').trim();

// Peserta per instansi: semua jurusan dan satu jurusan. Untuk instansi berkas SKD yang dihitung adalah
// peserta yang ikut SKD; untuk berkas integrasi, peserta SKB (jumlah SKD-nya tidak diketahui).
// Bagian-bagian Kemdikbudristek digabung menjadi satu baris.
export function pesertaInstansi(d, jurusan) {
  const F = d.fields, ji = d.dict.jur.indexOf(up(jurusan));
  const [cI, cJr, cN, cH, cInteg] = ['ins', 'jr', 'n', 'hadir', 'integ'].map((k) => F.indexOf(k));
  const by = new Map();
  for (const r of d.rows) {
    const nama = d.insShort[r[cI]].replace(/:.*/, '');
    const g = by.get(nama) ?? by.set(nama, { nama, integ: !!r[cInteg], semua: 0, jurusan: 0 }).get(nama);
    const e = ji < 0 ? null : r[cJr].find((x) => x[0] === ji);
    g.semua += g.integ ? r[cN] : r[cH];
    if (e) g.jurusan += g.integ ? e[1] : e[4];
  }
  const semua = [...by.values()].sort((a, b) => b.semua - a.semua);
  return { skd: semua.filter((g) => !g.integ), skb: semua.filter((g) => g.integ) };
}

export function jejakJurusan(d, jurusan) {
  const F = d.fields, ji = d.dict.jur.indexOf(up(jurusan));
  const empty = { daftar: 0, ikut: 0, pg: 0, skb: 0, formasi: 0 };
  const tot = { ...empty, integSkb: 0, integLulus: 0, ins: 0, insInteg: 0 };
  if (ji < 0) return { tot, byIns: [] };
  const col = (k) => F.indexOf(k);
  const cI = col('ins'), cJr = col('jr'), cInteg = col('integ');
  const by = new Map();
  for (const r of d.rows) {
    const e = r[cJr].find((x) => x[0] === ji);
    if (!e) continue;
    const [, n, p, l, h] = e;
    const integ = !!r[cInteg];
    const k = r[cI];
    const g = by.get(k) ?? by.set(k, { ...empty, integ, short: d.insShort[k], ins26: d.ins26[k], integSkb: 0, integLulus: 0 }).get(k);
    g.formasi++;
    if (integ) { g.integSkb += n; g.integLulus += l; } else { g.daftar += n; g.ikut += h ?? n; g.pg += p; g.skb += l; }
  }
  const byIns = [...by.values()].sort((a, b) => (b.ikut + b.integSkb) - (a.ikut + a.integSkb));
  for (const g of byIns) {
    for (const k of ['daftar', 'ikut', 'pg', 'skb', 'formasi', 'integSkb', 'integLulus']) tot[k] += g[k];
    if (g.integ) tot.insInteg++; else tot.ins++;
  }
  return { tot, byIns };
}
