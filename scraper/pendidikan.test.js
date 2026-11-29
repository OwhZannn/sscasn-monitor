import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitPendidikan, accepts, parsePendidikan } from '../web/pendidikan.js';
import { percentileScores, label, poolSize } from '../web/score.js';

test('SEMUA JURUSAN dihitung sebagai seluruh jurusan sejenjang, bukan 1', () => {
  assert.equal(poolSize(1, true, 265), 265);
  assert.equal(poolSize(1, false, 265), 1);
  assert.equal(poolSize(6, false, 265), 6);
});

test('pecah pada | dan / di luar kurung', () => {
  assert.deepEqual(splitPendidikan('D-III TEKNOLOGI KOMPUTER | S-1 HUKUM (PIDANA/PERDATA) / S-1 EKONOMI'),
    ['D-III TEKNOLOGI KOMPUTER', 'S-1 HUKUM (PIDANA/PERDATA)', 'S-1 EKONOMI']);
});

test('jenjang dipisah dari jurusan', () => {
  assert.deepEqual(parsePendidikan(' d-iii   teknologi komputer '), { jenjang: 'D-III', jurusan: 'TEKNOLOGI KOMPUTER' });
});

test('pencocokan persis: nama mirip tidak cocok', () => {
  const f = 'D-III TEKNIK KOMPUTER | D-III KOMPUTER | D-III TEKNOLOGI KOMPUTER GRAFIS';
  assert.equal(accepts(f, 'D-III TEKNOLOGI KOMPUTER'), false);
  assert.equal(accepts(f + ' | d-iii teknologi  komputer', 'D-III TEKNOLOGI KOMPUTER'), true);
});

test('SEMUA JURUSAN hanya untuk jenjang yang sama', () => {
  assert.equal(accepts('D-III SEMUA JURUSAN', 'D-III TEKNOLOGI KOMPUTER'), true);
  assert.equal(accepts('S-1 SEMUA JURUSAN', 'D-III TEKNOLOGI KOMPUTER'), false);
});

test('formasi tanpa pendidikan tidak cocok', () => {
  assert.equal(accepts(null, 'D-III TEKNOLOGI KOMPUTER'), false);
});

test('persentil per kelompok', () => {
  const a = { rasio: 1, grup: 'UMUM' }, b = { rasio: 5, grup: 'UMUM' }, c = { rasio: 10, grup: 'UMUM' };
  const d = { rasio: 0.1, grup: 'PAPUA' };
  const s = percentileScores([a, b, c, d]);
  assert.deepEqual([s.get(a), s.get(b), s.get(c), s.get(d)], [0, 50, 100, 100]);
});

test('nilai sama mendapat skor sama', () => {
  const a = { rasio: 2, grup: 'U' }, b = { rasio: 2, grup: 'U' }, c = { rasio: 9, grup: 'U' };
  const s = percentileScores([a, b, c]);
  assert.equal(s.get(a), s.get(b));
});

test('label', () => {
  assert.equal(label(80, false), 'longgar');
  assert.equal(label(50, false), 'sedang');
  assert.equal(label(10, false), 'ketat');
  assert.equal(label(99, true), 'terbuka luas');
});
