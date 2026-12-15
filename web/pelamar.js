// Persaingan per instansi dari jumlah pelamar dan submit yang diumumkan BKN (data/pelamar.json).
// Rasio = pelamar atau submit dibagi total kuota semua formasi instansi itu (bukan per formasi).

// rows: formasi 2026 hasil decode ({ ins, q }). Mengembalikan Map nama instansi -> angka persaingan.
export function persaingan(pel, rows) {
  const kuota = new Map();
  for (const r of rows) {
    const k = kuota.get(r.ins) || { kuota: 0, formasi: 0 };
    k.kuota += r.q; k.formasi++;
    kuota.set(r.ins, k);
  }
  const out = new Map();
  for (const [ins, [pelamar, submit]] of Object.entries(pel?.ins ?? {})) {
    const k = kuota.get(ins);
    if (!k || !k.kuota) continue;
    out.set(ins, { ins, pelamar, submit, ...k, perKursi: pelamar / k.kuota, submitPerKursi: submit / k.kuota });
  }
  return out;
}

// Urut dari yang paling ketat (submit per kursi terbesar).
export const urutKetat = (m) => [...m.values()].sort((a, b) => b.submitPerKursi - a.submitPerKursi);
