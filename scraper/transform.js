import { createHash } from 'node:crypto';
import { splitPendidikan, norm } from '../web/pendidikan.js';

export const ROW_FIELDS = ['id', 'ev', 'ins', 'jab', 'lok', 'jf', 'q', 'ps', 'pg', 'umin', 'umax', 'gmin', 'gmax'];

const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);

function dict() {
  const list = [];
  const idx = new Map();
  return {
    list,
    add(v) {
      const k = v ?? '';
      if (!idx.has(k)) { idx.set(k, list.length); list.push(k); }
      return idx.get(k);
    },
  };
}

// Baris API mentah → bentuk ringkas untuk diff.
export function toSnapshotRow(r) {
  const items = splitPendidikan(r.nama_pendidikan).map(norm);
  return {
    ins: r.instansi ?? '',
    ev: r.nama_event ?? '',
    jab: r.nama_jabatan ?? '',
    lok: r.lokasi_formasi ?? '',
    jf: r.jenis_formasi ?? '',
    q: Number(r.jumlah) || 0,
    ph: items.length ? hash(items.join('|')) : '',
  };
}

// Baris API mentah → formasi.json ringkas (kamus + indeks).
export function buildPublicData(raw, { firstSeen, updatedAt }) {
  const d = { ev: dict(), ins: dict(), jab: dict(), lok: dict(), jf: dict(), pg: dict(), jur: dict() };
  const psets = [];
  const psetIdx = new Map();
  const rows = [];

  for (const r of raw) {
    const items = splitPendidikan(r.nama_pendidikan).map(norm);
    let ps = -1;
    if (items.length) {
      const key = items.join('|');
      if (!psetIdx.has(key)) {
        psetIdx.set(key, psets.length);
        psets.push(items.map((i) => d.jur.add(i)));
      }
      ps = psetIdx.get(key);
    }
    rows.push([
      r.id,
      d.ev.add(r.nama_event),
      d.ins.add(r.instansi),
      d.jab.add(r.nama_jabatan),
      d.lok.add(r.lokasi_formasi),
      d.jf.add(r.jenis_formasi),
      Number(r.jumlah) || 0,
      ps,
      d.pg.add(r.jenis_pengadaan),
      r.usia_min ?? null,
      r.usia_max ?? null,
      r.penghasilan_min ? Number(r.penghasilan_min) : null,
      r.penghasilan_max ? Number(r.penghasilan_max) : null,
    ]);
  }

  return {
    v: 1,
    updatedAt,
    total: rows.length,
    fields: ROW_FIELDS,
    dict: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.list])),
    psets,
    firstSeen,
    rows,
  };
}

export function dataHash(raw) {
  const h = createHash('sha1');
  for (const r of [...raw].sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
    const s = toSnapshotRow(r);
    h.update(`${r.id}|${s.ins}|${s.ev}|${s.jab}|${s.lok}|${s.jf}|${s.q}|${s.ph}\n`);
  }
  return h.digest('hex').slice(0, 16);
}
