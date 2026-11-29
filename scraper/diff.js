// Bandingkan snapshot lama dengan data baru.
// prev, curr: { [id]: { ins, ev, jab, lok, jf, q, ph } }
// Mengembalikan daftar perubahan. Formasi milik instansi/event yang baru muncul
// tidak dicatat satu per satu, cukup diringkas dalam satu entri instansi_baru/event_baru.
const FIELDS = [
  ['q', 'kuota'],
  ['ph', 'pendidikan'],
  ['lok', 'lokasi'],
  ['jf', 'jenis_formasi'],
];

export function diff(prev, curr, t) {
  const changes = [];
  if (!prev || Object.keys(prev).length === 0) return changes; // run pertama: hanya baseline

  const prevIns = new Set(Object.values(prev).map((r) => r.ins));
  const prevEv = new Set(Object.values(prev).map((r) => r.ev));
  const currIns = new Set(Object.values(curr).map((r) => r.ins));

  const summarize = (key, value) => {
    const rows = Object.values(curr).filter((r) => r[key] === value);
    return { n: rows.length, q: rows.reduce((s, r) => s + r.q, 0) };
  };

  for (const ev of new Set(Object.values(curr).map((r) => r.ev))) {
    if (!prevEv.has(ev)) changes.push({ t, type: 'event_baru', ev, ...summarize('ev', ev) });
  }
  for (const ins of currIns) {
    if (!prevIns.has(ins)) changes.push({ t, type: 'instansi_baru', ins, ...summarize('ins', ins) });
  }
  for (const ins of prevIns) {
    if (!currIns.has(ins)) changes.push({ t, type: 'instansi_hilang', ins });
  }

  for (const [id, c] of Object.entries(curr)) {
    const p = prev[id];
    if (!p) {
      if (prevIns.has(c.ins) && prevEv.has(c.ev)) {
        changes.push({ t, type: 'formasi_baru', id, ins: c.ins, jab: c.jab, lok: c.lok, q: c.q });
      }
      continue;
    }
    for (const [k, field] of FIELDS) {
      if (p[k] !== c[k]) {
        changes.push({
          t, type: 'ubah', field, id, ins: c.ins, jab: c.jab, lok: c.lok,
          from: k === 'ph' ? null : p[k], to: k === 'ph' ? null : c[k],
        });
      }
    }
  }
  for (const [id, p] of Object.entries(prev)) {
    if (!curr[id] && currIns.has(p.ins)) {
      changes.push({ t, type: 'formasi_hilang', id, ins: p.ins, jab: p.jab, lok: p.lok, q: p.q });
    }
  }
  return changes;
}
