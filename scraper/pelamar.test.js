import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { persaingan, urutKetat } from '../web/pelamar.js';

test('persaingan: rasio dihitung dari total kuota instansi', () => {
  const pel = { ins: { A: [1000, 500], B: [300, 100], C: [10, 5] } };
  const rows = [{ ins: 'A', q: 40 }, { ins: 'A', q: 10 }, { ins: 'B', q: 3 }];
  const m = persaingan(pel, rows);
  assert.equal(m.size, 2, 'instansi tanpa formasi (C) dilewati');
  assert.deepEqual(m.get('A'), { ins: 'A', pelamar: 1000, submit: 500, kuota: 50, formasi: 2, perKursi: 20, submitPerKursi: 10 });
  assert.deepEqual(urutKetat(m).map((x) => x.ins), ['B', 'A'], 'B: 33,3 submit per kursi, A: 10');
});

test('persaingan: tanpa data pelamar hasilnya kosong', () => {
  assert.equal(persaingan(null, [{ ins: 'A', q: 1 }]).size, 0);
});

test('pelamar.json: angka masuk akal dan submit <= pelamar', () => {
  const pel = JSON.parse(readFileSync(new URL('../web/data/pelamar.json', import.meta.url)));
  assert.ok(!Number.isNaN(Date.parse(pel.tanggal)));
  const e = Object.entries(pel.ins);
  assert.equal(e.length, 23);
  for (const [n, [p, s]] of e) assert.ok(Number.isInteger(p) && Number.isInteger(s) && s > 0 && s <= p, n);
  assert.equal(e.reduce((t, [, [p]]) => t + p, 0), 1653481);
  assert.equal(e.reduce((t, [, [, s]]) => t + s, 0), 861931);
});
