import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diff } from './diff.js';

const row = (o = {}) => ({ ins: 'A', ev: 'E', jab: 'J', lok: 'L', jf: 'UMUM', q: 5, ph: 'h1', ...o });
const T = '2026-11-29T00:00:00Z';

test('run pertama tidak menghasilkan perubahan', () => {
  assert.deepEqual(diff({}, { 1: row() }, T), []);
});

test('tanpa perubahan', () => {
  assert.deepEqual(diff({ 1: row() }, { 1: row() }, T), []);
});

test('perubahan kuota dan pendidikan', () => {
  const c = diff({ 1: row() }, { 1: row({ q: 3, ph: 'h2' }) }, T);
  assert.deepEqual(c.map((x) => x.field), ['kuota', 'pendidikan']);
  assert.equal(c[0].from, 5);
  assert.equal(c[0].to, 3);
  assert.equal(c[1].from, null);
});

test('instansi baru diringkas, formasinya tidak dicatat satu per satu', () => {
  const c = diff({ 1: row() }, { 1: row(), 2: row({ ins: 'B', q: 2 }), 3: row({ ins: 'B', q: 4 }) }, T);
  assert.equal(c.length, 1);
  assert.deepEqual(c[0], { t: T, type: 'instansi_baru', ins: 'B', n: 2, q: 6 });
});

test('event baru dan formasi baru di instansi lama', () => {
  const c = diff({ 1: row() }, { 1: row(), 2: row({ ev: 'E2' }), 3: row({ jab: 'K' }) }, T);
  assert.deepEqual(c.map((x) => x.type).sort(), ['event_baru', 'formasi_baru']);
});

test('formasi hilang vs instansi hilang', () => {
  const c = diff({ 1: row(), 2: row({ jab: 'K' }), 3: row({ ins: 'B' }) }, { 1: row() }, T);
  assert.deepEqual(c.map((x) => x.type).sort(), ['formasi_hilang', 'instansi_hilang']);
});
