import { norm, parsePendidikan, SEMUA_JURUSAN } from './pendidikan.js';
import { percentileScores, label, poolSize, POOL_LUAS } from './score.js';
import { firebaseConfig } from './firebase-config.js';
import { buildEstimator, saringD3, terimaD3, savedScore, P_AMAN } from './aman.js';
import { jejakJurusan } from './jejak.js';
import { persaingan, urutKetat } from './pelamar.js';

const DEFAULT_JURUSAN = 'D-III TEKNOLOGI KOMPUTER';
const BARU_MS = 3 * 864e5;
const PAGE = 100;
const POLL_MS = 60_000;
const LS = {
  jurusan: 'sscasn.jurusan',
  bm: 'sscasn.bookmarks',
  read: 'sscasn.lastRead',
  dismissed: 'sscasn.bannerDismissed',
  notif: 'sscasn.notif',
};
const JENJANG_ORDER = ['SD', 'SMP', 'SLTA', 'SMA', 'SMK', 'MADRASAH', 'SUPM', 'D-I', 'D-II', 'D-III', 'AKADEMI', 'D-IV', 'S-1', 'PROFESI', 'S-2', 'S-3'];

const $ = (id) => document.getElementById(id);
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const fmt = (n) => Number(n).toLocaleString('id-ID');
const fmtRasio = (r) => r.toLocaleString('id-ID', { maximumFractionDigits: r >= 10 ? 0 : 2, minimumFractionDigits: r >= 10 ? 0 : 2 });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const time = (iso) => iso ? new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const lsSet = (k, v) => localStorage.setItem(k, JSON.stringify(v));

const S = {
  data: null,
  changes: [],
  meta: null,
  mine: lsGet(LS.jurusan, DEFAULT_JURUSAN),
  view: null,
  filters: { q: '', ev: '', ins: '', jf: '', pg: '', luas: false, bm: false, label: '' },
  sort: { key: 'skor', dir: -1 },
  limit: PAGE,
  group: 'ins',
  bm: new Set(lsGet(LS.bm, [])),
  items: [],
  filtered: [],
  mineIds: new Set(),
  fb: null,
  pel: null,          // pelamar.json: pelamar dan submit per instansi (BKN)
  saing: new Map(),   // persaingan per instansi, dihitung dari pelamar.json dan kuota formasi
  skd: null,          // skd2024.json
  est: null,          // perkiraan nilai aman dari SKD 2024, terisi setelah skd2024.json dimuat
  me: savedScore(),   // nilai SKD yang diisi di halaman Nilai SKD 2024
};
S.view = S.mine;

/* ------------------------------------------------------------------ data */

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

function decode(d) {
  const D = d.dict;
  const rows = d.rows.map((r) => ({
    id: r[0], ev: D.ev[r[1]], ins: D.ins[r[2]], jab: D.jab[r[3]], lok: D.lok[r[4]], jf: D.jf[r[5]],
    q: r[6], ps: r[7], pg: D.pg[r[8]], umin: r[9], umax: r[10], gmin: r[11], gmax: r[12],
  }));
  // jumlah formasi yang menerima tiap jurusan (untuk daftar pilihan)
  const jurCount = new Array(D.jur.length).fill(0);
  for (const r of rows) if (r.ps >= 0) for (const j of d.psets[r.ps]) jurCount[j]++;
  // jumlah jurusan berbeda per jenjang: pool untuk formasi "SEMUA JURUSAN"
  const jenjangSize = {};
  for (const j of D.jur) {
    const p = parsePendidikan(j);
    if (p.jurusan && p.jurusan !== SEMUA_JURUSAN) jenjangSize[p.jenjang] = (jenjangSize[p.jenjang] || 0) + 1;
  }
  const d3 = d.psets.map((ps) => terimaD3(ps.map((i) => D.jur[i])));   // pset yang menerima D-III
  return { ...d, rows, d3, jur: D.jur, jurCount, jenjangSize, jurIndex: new Map(D.jur.map((j, i) => [j, i])) };
}

// Indeks pset yang menerima jurusan target (persis, atau "SEMUA JURUSAN" sejenjang).
function matchingPsets(target) {
  const { jurIndex, psets } = S.data;
  const t = norm(target);
  const ti = jurIndex.get(t);
  const si = jurIndex.get(`${parsePendidikan(t).jenjang} ${SEMUA_JURUSAN}`);
  const out = new Set();
  psets.forEach((p, i) => { if (p.includes(ti) || p.includes(si)) out.add(i); });
  return { set: out, semua: si, target: ti, jenjang: parsePendidikan(t).jenjang };
}

function idsFor(target) {
  const { set } = matchingPsets(target);
  return new Set(S.data.rows.filter((r) => set.has(r.ps)).map((r) => r.id));
}

function compute() {
  const { set, semua, target, jenjang } = matchingPsets(S.view);
  const items = S.data.rows.filter((r) => set.has(r.ps)).map((r) => {
    const p = S.data.psets[r.ps];
    const semuaJurusan = p.includes(semua);
    // "SEMUA JURUSAN" = terbuka untuk seluruh jurusan sejenjang, bukan 1 jurusan.
    const pool = poolSize(p.length, semuaJurusan, S.data.jenjangSize[jenjang]);
    const est = S.est && S.data.d3[r.ps] ? S.est(r.ins, r.jab, r.jf) : null;   // perkiraan hanya untuk formasi D-III
    return { ...r, est, aman: est ? est.aman : null, pool, semuaJurusan, rasio: r.q / pool, luas: pool >= POOL_LUAS || semuaJurusan,
      only: p.length === 1 && p[0] === target, grup: r.jf === 'UMUM' ? 'UMUM' : r.jf };
  });
  const scores = percentileScores(items);
  for (const it of items) { it.skor = scores.get(it); it.label = label(it.skor, it.luas); }
  // peringkat dalam kelompok
  const byGroup = {};
  for (const it of items) (byGroup[it.grup] ||= []).push(it);
  for (const list of Object.values(byGroup)) {
    list.sort((a, b) => b.rasio - a.rasio).forEach((it, i) => { it.rank = i + 1; it.groupSize = list.length; });
  }
  S.items = items;
  S.mineIds = S.view === S.mine ? new Set(items.map((i) => i.id)) : idsFor(S.mine);
}

function applyFilters() {
  const f = S.filters;
  const q = f.q.trim().toLowerCase();
  S.filtered = S.items.filter((it) =>
    (!f.ev || it.ev === f.ev) && (!f.ins || it.ins === f.ins) && (!f.jf || it.jf === f.jf) && (!f.pg || it.pg === f.pg) &&
    (!f.luas || !it.luas) && (!f.bm || S.bm.has(it.id)) && (!f.label || it.label === f.label) &&
    (!q || `${it.jab} ${it.lok} ${it.ins}`.toLowerCase().includes(q)));
  const { key, dir } = S.sort;
  const val = (it) => it[key] ?? (dir > 0 ? Infinity : -Infinity);
  S.filtered.sort((a, b) => {
    const x = val(a), y = val(b);
    const c = typeof x === 'string' ? x.localeCompare(y, 'id') : x - y;
    return c * dir || b.rasio - a.rasio;
  });
}

const isBaru = (ins) => {
  const t = S.data.firstSeen?.ins?.[ins];
  return t && Date.now() - new Date(t).getTime() < BARU_MS;
};

/* ------------------------------------------------------------ cincin skor */

const TONE = { longgar: 'tone-longgar', sedang: 'tone-sedang', ketat: 'tone-ketat', 'terbuka luas': 'tone-luas' };
const icon = (name, cls = 'ico') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// Cincin progres: panjang busur = skor (0–100).
function ring(it, { draw = false } = {}) {
  const r = 50, len = 2 * Math.PI * r, off = len * (1 - Math.max(it.skor, 2) / 100);
  return `<svg class="ring ${TONE[it.label]}${draw ? ' is-drawn' : ''}" viewBox="0 0 120 120" role="img" aria-label="Skor ${it.skor}, ${it.label}" style="--len:${len.toFixed(1)}">
    <circle class="ring__track" cx="60" cy="60" r="${r}" stroke-width="9"/>
    <circle class="ring__fill" cx="60" cy="60" r="${r}" stroke-width="9" stroke-dasharray="${len.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/>
    <text class="ring__num" x="60" y="66" text-anchor="middle">${it.skor}</text>
    <text class="ring__word" x="60" y="83" text-anchor="middle">${it.label === 'terbuka luas' ? 'luas' : it.label}</text>
  </svg>`;
}

function chip(it) {
  const r = 17, len = 2 * Math.PI * r, off = len * (1 - Math.max(it.skor, 3) / 100);
  return `<span class="mini ${TONE[it.label]}" aria-label="Skor ${it.skor}, ${it.label}"><svg viewBox="0 0 42 42" aria-hidden="true">
    <circle cx="21" cy="21" r="${r}" fill="none" stroke="var(--mist)" stroke-width="4"/>
    <circle cx="21" cy="21" r="${r}" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-dasharray="${len.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 21 21)"/>
    <text x="21" y="25.5" text-anchor="middle"${it.skor >= 100 ? ' style="font-size:11px"' : ''}>${it.skor}</text></svg><span>${it.luas ? 'luas' : it.label}</span></span>`;
}

/* ----------------------------------------------------------------- render */

function renderAll() {
  compute();
  renderFilters();
  renderHero();
  renderJejak();
  renderTable();
  renderLegend();
  renderSummary();
  renderLog();
  renderBell();
  renderBanner();
}

function renderTable() {
  applyFilters();
  renderRows();
  document.querySelectorAll('.sort').forEach((b) => {
    if (b.dataset.sort === S.sort.key) b.setAttribute('aria-sort', S.sort.dir > 0 ? 'ascending' : 'descending');
    else b.removeAttribute('aria-sort');
  });
}

function renderHero() {
  $('jurusan-value').textContent = S.view;
  $('jurusan-hint').textContent = S.view === S.mine ? 'Ganti' : 'Pilih';
  $('viewing').hidden = S.view === S.mine;
  const it = S.items;
  if (!it.length) {
    $('hero-lede').innerHTML = `Belum ada formasi yang menerima <b>${esc(S.view)}</b>. Pastikan nama jurusan sama persis dengan ijazah, atau pilih jurusan lain.`;
    $('hero-best').hidden = true;
    return;
  }
  const only = it.filter((x) => x.only).length;
  const kuota = it.reduce((s, x) => s + x.q, 0);
  const ins = new Set(it.map((x) => x.ins)).size;
  $('hero-lede').innerHTML =
    `<b>${fmt(it.length)}</b> formasi menerima jurusan ini${only ? `, dan <b>${fmt(only)}</b> di antaranya hanya menerima jurusan ini` : ''}. ` +
    `Total kuota <b>${fmt(kuota)}</b> di <b>${fmt(ins)}</b> instansi.`;
  const best = [...it].filter((x) => x.grup === 'UMUM' && !x.luas).sort((a, b) => b.rasio - a.rasio)[0] ?? [...it].sort((a, b) => b.rasio - a.rasio)[0];
  $('hero-best').hidden = false;
  $('best-stamp').innerHTML = ring(best);
  $('best-jab').textContent = best.jab;
  $('best-meta').textContent = `${best.ins} · kuota ${fmt(best.q)} · ${best.pool} jurusan`;
  $('best-open').onclick = () => openDetail(best);
}

/* ---- jejak 2024: berapa peserta jurusan ini yang ikut SKD/SKB ---- */

function renderJejak() {
  const box = $('jejak');
  if (!S.skd) { box.hidden = true; return; }
  const { tot, byIns } = jejakJurusan(S.skd, S.view);
  box.hidden = false;
  const nIns = new Set(S.skd.insShort.map((x) => x.replace(/:.*/, ''))).size;   // Kemdikbudristek dipecah 3, tetap 1 instansi
  if (!byIns.length) {
    $('jejak-lede').innerHTML = `Tidak ada peserta berijazah <b>${esc(S.view)}</b> di hasil SKD 2024 yang sudah terkumpul (${fmt(nIns)} instansi).`;
    $('jejak-funnel').innerHTML = ''; $('jejak-ins').innerHTML = ''; $('jejak-note').textContent = '';
    return;
  }
  const parts = [];
  if (tot.ins) parts.push(`<b>${fmt(tot.ikut)}</b> peserta mengikuti SKD di ${fmt(tot.ins)} instansi`);
  if (tot.insInteg) parts.push(`<b>${fmt(tot.integSkb)}</b> peserta SKB di ${fmt(tot.insInteg)} instansi lain`);
  $('jejak-lede').innerHTML = `Lulusan <b>${esc(S.view)}</b> pada seleksi CPNS 2024: ${parts.join(', dan ')}.`;
  const steps = tot.ins ? [
    ['Mendaftar SKD', tot.daftar, `${fmt(tot.daftar - tot.ikut)} tidak hadir`],
    ['Ikut SKD', tot.ikut, 'hadir saat tes'],
    ['Lolos passing grade', tot.pg, tot.ikut ? `${pct(tot.pg, tot.ikut)}% dari yang ikut` : ''],
    ['Masuk SKB', tot.skb, tot.ikut ? `${pct(tot.skb, tot.ikut)}% dari yang ikut` : ''],
  ] : [];
  if (tot.insInteg) steps.push(['Peserta SKB', tot.integSkb, `${fmt(tot.insInteg)} instansi integrasi`, true], ['Lulus akhir', tot.integLulus, `${pct(tot.integLulus, tot.integSkb)}% peserta SKB`]);
  $('jejak-funnel').innerHTML = steps.map(([k, v, sub, gap]) => `<li${gap && tot.ins ? ' class="funnel__gap"' : ''}><span class="funnel__k">${k}</span><b>${fmt(v)}</b><small>${sub}</small></li>`).join('');
  const max = Math.max(...byIns.map((g) => g.integ ? g.integSkb : g.ikut), 1);
  $('jejak-ins').innerHTML = `<div class="ji ji--h" role="row"><span role="columnheader">Instansi 2024</span><span role="columnheader">Ikut SKD</span><span role="columnheader">Lolos PG</span><span role="columnheader">Masuk SKB</span><span role="columnheader" class="sr-only">Proporsi</span></div>` +
    byIns.map((g) => {
      const base = g.integ ? g.integSkb : g.ikut, hit = g.integ ? g.integLulus : g.skb;
      return `<div class="ji" role="row">
        <span role="cell" class="ji__name">${esc(g.short)}${g.integ ? ' <small>integrasi</small>' : ''}</span>
        <span role="cell">${g.integ ? '—' : fmt(g.ikut)}</span>
        <span role="cell">${g.integ ? '—' : fmt(g.pg)}</span>
        <span role="cell">${g.integ ? `${fmt(g.integSkb)} <small>lulus ${fmt(g.integLulus)}</small>` : fmt(g.skb)}</span>
        <span role="cell" class="ji__bar" title="${fmt(hit)} dari ${fmt(base)}"><i style="width:${(100 * base / max).toFixed(1)}%"><i style="width:${base ? (100 * hit / base).toFixed(1) : 0}%"></i></i></span>
      </div>`;
    }).join('');
  $('jejak-note').textContent = `Dihitung dari jurusan di ijazah peserta, di formasi mana pun ia melamar. Hanya mencakup ${fmt(nIns)} instansi yang PDF hasil SKD 2024-nya sudah terkumpul. Instansi integrasi hanya merilis peserta SKB, jadi jumlah peserta SKD-nya tidak diketahui. Bar: panjang = jumlah peserta, bagian gelap = yang masuk SKB (atau lulus).`;
}

function renderRows() {
  const list = S.filtered.slice(0, S.limit);
  $('results-title').textContent = S.filtered.length === S.items.length
    ? `${fmt(S.items.length)} formasi`
    : `${fmt(S.filtered.length)} dari ${fmt(S.items.length)} formasi`;
  $('more').hidden = S.filtered.length <= S.limit;
  if (!list.length) {
    $('rows').innerHTML = S.items.length
      ? '<div class="empty"><b>Tidak ada formasi yang sesuai saringan</b>Ubah atau hapus saringan di atas.</div>'
      : `<div class="empty"><b>Tidak ada formasi untuk jurusan ini</b>Pilih jurusan lain lewat kolom kualifikasi pendidikan.</div>`;
    return;
  }
  $('rows').innerHTML = list.map((it) => `
    <div class="tr row" role="row" tabindex="0" data-id="${esc(it.id)}">
      <div class="td" role="cell">${chip(it)}</div>
      <div class="td" role="cell">
        <div class="jab" title="${esc(it.jab)}">${esc(it.jab)}</div>
        <div class="ins"><span>${esc(it.ins)}</span>${it.jf !== 'UMUM' ? `<span class="tag">${esc(it.jf)}</span>` : ''}${S.data.dict.pg.length > 1 ? `<span class="tag">${esc(it.pg)}</span>` : ''}${isBaru(it.ins) ? '<span class="tag tag--baru">Baru</span>' : ''}${it.only ? '<span class="tag">Hanya jurusan ini</span>' : ''}${it.semuaJurusan ? '<span class="tag">Semua jurusan</span>' : ''}</div>
        <div class="nums-m"><span>Kuota ${fmt(it.q)}</span><span>${it.pool} jurusan</span><span>${fmtRasio(it.rasio)} kursi/jurusan</span>${it.aman != null ? `<span>Nilai aman ≈ <b>${fmt(it.aman)}</b>${S.me != null ? ` · ${vsText(it)}` : ''}</span>` : ''}</div>
      </div>
      <div class="td lok" role="cell" title="${esc(it.lok)}">${esc(it.lok)}</div>
      <div class="td num" role="cell">${fmt(it.q)}</div>
      <div class="td num" role="cell">${fmt(it.pool)}</div>
      <div class="td num" role="cell">${fmtRasio(it.rasio)}</div>
      <div class="td num aman-c" role="cell">${amanCell(it)}</div>
      <div class="td" role="cell"><button class="star" data-star="${esc(it.id)}" aria-pressed="${S.bm.has(it.id)}" aria-label="${S.bm.has(it.id) ? 'Hapus dari simpanan' : 'Simpan formasi'}"><svg aria-hidden="true"><use href="#i-heart"/></svg></button></div>
    </div>`).join('');
}

const BASIS = ['', 'jabatan ini di instansi ini', 'jabatan ini di instansi lain', 'jenjang jabatan ini di instansi ini',
  'jenjang jabatan ini di semua instansi', 'jenis formasi ini', 'semua formasi'];
const vsText = (it) => (S.me >= it.aman ? 'aman' : `kurang ${fmt(it.aman - S.me)}`);

function amanCell(it) {
  if (!S.est) return '<span class="aman-c__wait" aria-label="Memuat">·</span>';
  if (it.aman == null) return '—';
  const e = it.est;
  const tip = `Perkiraan dari ${e.n} formasi 2024 (${BASIS[e.level]}). Median ambang ${e.med}.`;
  const vs = S.me != null ? `<small class="vs vs--${S.me >= it.aman ? 'ok' : 'low'}">${vsText(it)}</small>` : '';
  return `<b class="${e.level >= 3 ? 'rough' : ''}" title="${esc(tip)}">${e.level >= 3 ? '~' : ''}${fmt(it.aman)}</b>${vs}`;
}

function options(sel, values, current, allLabel, decorate = (v) => v) {
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  const keys = [...counts.keys()].sort((a, b) => a.localeCompare(b, 'id'));
  sel.innerHTML = `<option value="">${allLabel}</option>` +
    keys.map((k) => `<option value="${esc(k)}"${k === current ? ' selected' : ''}>${esc(decorate(k))} (${fmt(counts.get(k))})</option>`).join('');
  return keys.includes(current) ? current : '';
}

function renderFilters() {
  const f = S.filters, it = S.items;
  f.ev = options($('f-ev'), it.map((x) => x.ev), f.ev, 'Semua seleksi');
  f.ins = options($('f-ins'), it.map((x) => x.ins), f.ins, 'Semua instansi', (v) => isBaru(v) ? `${v} · BARU` : v);
  f.jf = options($('f-jf'), it.map((x) => x.jf), f.jf, 'Semua jenis');
  f.pg = options($('f-pg'), it.map((x) => x.pg), f.pg, 'Semua pengadaan');
  $('f-pg').closest('.f').hidden = new Set(it.map((x) => x.pg)).size < 2;  // hanya satu jenis: saringan tidak berguna
  renderFilterCount();
}

function renderFilterCount() {
  const f = S.filters;
  const n = [f.ev, f.ins, f.jf, f.pg, f.luas, f.bm, f.label].filter(Boolean).length;
  $('f-count').hidden = !n;
  $('f-count').textContent = n;
}

function renderSaingan() {
  const note = $('summary-note');
  const list = urutKetat(S.saing);
  if (!list.length) {
    note.hidden = true;
    $('summary').innerHTML = '<li class="bell__empty">Data pelamar belum tersedia.</li>';
    return;
  }
  const tgl = new Date(S.pel.tanggal).toLocaleString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
  note.hidden = false;
  note.textContent = `Submit per kursi = pelamar yang sudah submit ÷ total kuota instansi. Data BKN ${tgl} WIB. Rasio per formasi bisa jauh berbeda.`;
  const max = list[0].submitPerKursi;
  const cocok = new Map();
  for (const it of S.items) cocok.set(it.ins, (cocok.get(it.ins) || 0) + 1);
  $('summary').innerHTML = list.map((g) => `
    <li><button data-group-value="${esc(g.ins)}"${cocok.has(g.ins) ? '' : ' disabled'}>
      <div class="name">${esc(g.ins)}</div>
      <div class="stats">kuota ${fmt(g.kuota)} · pelamar ${fmt(g.pelamar)} · submit ${fmt(g.submit)}</div>
      <div class="stats">${cocok.has(g.ins) ? `${fmt(cocok.get(g.ins))} formasi cocok untuk ${esc(S.view)}` : `tidak ada formasi untuk ${esc(S.view)}`}</div>
      <div class="progress" title="Submit per kursi: ${fmtRasio(g.submitPerKursi)} (pelamar per kursi: ${fmtRasio(g.perKursi)})"><div class="bar"><i style="width:${(g.submitPerKursi / max) * 100}%"></i></div><b>${fmtRasio(g.submitPerKursi)} : 1</b></div>
    </button></li>`).join('');
}

function renderSummary() {
  if (S.group === 'saing') return renderSaingan();
  $('summary-note').hidden = true;
  const key = S.group;
  const groups = new Map();
  for (const it of S.items) {
    const g = groups.get(it[key]) || { name: it[key], n: 0, q: 0, best: 0 };
    g.n++; g.q += it.q; g.best = Math.max(g.best, it.skor);
    groups.set(it[key], g);
  }
  const list = [...groups.values()].sort((a, b) => b.best - a.best || b.q - a.q);
  const totalQ = Math.max(1, list.reduce((s, g) => s + g.q, 0));
  $('summary').innerHTML = list.length ? list.slice(0, 60).map((g) => `
    <li><button data-group-value="${esc(g.name)}">
      <div class="name">${esc(g.name)}${key === 'ins' && isBaru(g.name) ? ' <span class="tag tag--baru">Baru</span>' : ''}</div>
      <div class="stats">${fmt(g.n)} formasi · kuota ${fmt(g.q)} · skor terbaik ${g.best}</div>
      <div class="progress" title="Bagian dari total kuota untuk jurusan ini"><div class="bar"><i style="width:${(g.q / totalQ) * 100}%"></i></div><b>${Math.round((g.q / totalQ) * 100)}%</b></div>
    </button></li>`).join('') : '<li class="bell__empty">Belum ada data.</li>';
}

/* ------------------------------------------------------- perubahan & notif */

function cocokIns(ins) {
  return S.data.rows.filter((r) => r.ins === ins && S.mineIds.has(r.id)).length;
}

function describe(c) {
  const where = c.jab ? `${c.jab} — ${c.ins}` : c.ins;
  switch (c.type) {
    case 'event_baru': return { kind: 'Seleksi baru', text: `${c.ev}: ${fmt(c.n)} formasi, kuota ${fmt(c.q)}` };
    case 'instansi_baru': return { kind: 'Instansi baru', text: `${c.ins}: ${fmt(c.n)} formasi, kuota ${fmt(c.q)}, ${fmt(cocokIns(c.ins))} cocok untuk ${S.mine}` };
    case 'instansi_hilang': return { kind: 'Instansi dihapus', text: `${c.ins} tidak lagi ada di portal` };
    case 'formasi_baru': return { kind: 'Formasi baru', text: `${where}, kuota ${fmt(c.q)}` };
    case 'formasi_hilang': return { kind: 'Formasi dihapus', text: where };
    case 'ubah':
      if (c.field === 'kuota') return { kind: 'Kuota berubah', text: `${where}: ${fmt(c.from)} → ${fmt(c.to)}` };
      if (c.field === 'pendidikan') return { kind: 'Syarat pendidikan berubah', text: where };
      if (c.field === 'lokasi') return { kind: 'Lokasi berubah', text: `${where}: ${c.from} → ${c.to}` };
      return { kind: 'Jenis formasi berubah', text: `${where}: ${c.from} → ${c.to}` };
    default: return { kind: 'Perubahan', text: where };
  }
}

function relevant(c) {
  if (['event_baru', 'instansi_baru', 'instansi_hilang'].includes(c.type)) return true;
  return S.bm.has(c.id) || S.mineIds.has(c.id);
}

function renderLog() {
  const list = S.changes.slice(0, 40);
  $('log').innerHTML = list.length ? list.map((c) => {
    const d = describe(c);
    return `<li><span class="kind">${esc(d.kind)}</span><div>${esc(d.text)}</div><time datetime="${esc(c.t)}">${time(c.t)}</time></li>`;
  }).join('') : '<li class="bell__empty">Belum ada perubahan sejak pemantauan dimulai.</li>';
}

function renderBell() {
  const lastRead = lsGet(LS.read, null);
  const list = S.changes.filter(relevant).slice(0, 50);
  const unread = list.filter((c) => !lastRead || c.t > lastRead).length;
  $('bell-count').hidden = unread === 0;
  $('bell-count').textContent = unread > 99 ? '99+' : unread;
  $('bell-list').innerHTML = list.length ? list.map((c) => {
    const d = describe(c);
    return `<li class="${!lastRead || c.t > lastRead ? 'unread' : ''}"><strong>${esc(d.kind)}</strong><div>${esc(d.text)}</div><time datetime="${esc(c.t)}">${time(c.t)}</time></li>`;
  }).join('') : '<li class="bell__empty">Belum ada pemberitahuan. Instansi baru, seleksi baru, dan perubahan pada formasi untuk jurusan Anda akan muncul di sini.</li>';
  const n = $('notif-enable');
  if (!('Notification' in window)) n.hidden = true;
  else if (Notification.permission === 'granted' && lsGet(LS.notif, false)) { n.textContent = 'Notifikasi browser aktif · matikan'; }
  else if (Notification.permission === 'denied') { n.textContent = 'Notifikasi browser diblokir di pengaturan browser'; n.disabled = true; }
  else n.textContent = 'Tampilkan juga sebagai notifikasi browser';
}

function renderBanner() {
  const dismissed = new Set(lsGet(LS.dismissed, []));
  const items = S.changes.filter((c) => (c.type === 'instansi_baru' || c.type === 'event_baru') &&
    Date.now() - new Date(c.t).getTime() < BARU_MS && !dismissed.has(`${c.type}:${c.ins ?? c.ev}`)).slice(0, 3);
  $('banner').hidden = !items.length;
  $('banner').innerHTML = items.map((c) => {
    const key = `${c.type}:${c.ins ?? c.ev}`;
    const text = c.type === 'instansi_baru'
      ? `<strong>${esc(c.ins)}</strong> membuka ${fmt(c.n)} formasi (kuota ${fmt(c.q)}), ${fmt(cocokIns(c.ins))} cocok untuk ${esc(S.mine)}.`
      : `Seleksi <strong>${esc(c.ev)}</strong> dibuka: ${fmt(c.n)} formasi, kuota ${fmt(c.q)}.`;
    return `<div class="note-card">
      <span class="note-card__icon">${icon(c.type === 'instansi_baru' ? 'building' : 'bell')}</span>
      <div class="note-card__body"><strong>${c.type === 'instansi_baru' ? 'Instansi baru' : 'Seleksi baru'}</strong>${text.replace(/<strong>/g, '<b>').replace(/<\/strong>/g, '</b>')}</div>
      <div class="note-card__actions">
        <button class="btn btn--primary btn--sm" data-banner-show="${esc(key)}">Lihat formasinya</button>
        <button class="note-card__close" data-banner-close="${esc(key)}" aria-label="Tutup">${icon('x')}</button>
      </div></div>`;
  }).join('');
}

function notifyBrowser(newChanges) {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !lsGet(LS.notif, false)) return;
  for (const c of newChanges.filter(relevant).slice(0, 3)) {
    const d = describe(c);
    const n = new Notification(d.kind, { body: d.text, tag: `${c.type}:${c.id ?? c.ins ?? c.ev}` });
    n.onclick = () => window.focus();
  }
}

/* ------------------------------------------------------------ interaksi */

function rerender() { S.limit = PAGE; renderTable(); renderFilterCount(); renderLegend(); $('rows').parentElement.scrollTop = 0; }

const LEGEND = [
  ['longgar', 'Skor 75–100'],
  ['sedang', 'Skor 40–74'],
  ['ketat', 'Skor 0–39'],
  ['terbuka luas', 'Menerima ≥100 jurusan atau semua jurusan'],
];

function renderLegend() {
  const counts = {};
  for (const it of S.items) counts[it.label] = (counts[it.label] || 0) + 1;
  const total = Math.max(1, S.items.length);
  $('legend').innerHTML = LEGEND.map(([l, desc]) => `
    <button class="lg ${TONE[l]}" data-label="${l}" aria-pressed="${S.filters.label === l}">
      <span class="lg__dot" aria-hidden="true"></span>
      <span class="lg__text"><b>${l[0].toUpperCase() + l.slice(1)}</b><small>${desc}</small></span>
      <span class="lg__n">${fmt(counts[l] || 0)}</span>
      <span class="lg__bar" aria-hidden="true"><i style="width:${((counts[l] || 0) / total) * 100}%"></i></span>
    </button>`).join('');
}

function setView(jurusan, { save = false } = {}) {
  S.view = jurusan;
  if (save) {
    S.mine = jurusan;
    lsSet(LS.jurusan, jurusan);
    saveOwner();
  }
  S.limit = PAGE;
  renderAll();
}

function toggleBookmark(id) {
  S.bm.has(id) ? S.bm.delete(id) : S.bm.add(id);
  lsSet(LS.bm, [...S.bm]);
  saveOwner();
  renderRows();
  renderBell();
}

function openDetail(it) {
  $('d-stamp').innerHTML = ring(it, { draw: true });
  $('d-ev').textContent = it.ev;
  $('d-jab').textContent = it.jab;
  $('d-ins').textContent = it.ins;
  const usia = it.umin == null && it.umax == null ? '—' : `${it.umin ?? '?'}–${it.umax ?? '?'} tahun`;
  const gaji = it.gmin || it.gmax ? [it.gmin, it.gmax].filter(Boolean).map((g) => `Rp${fmt(g)}`).join(' – ') : '—';
  const facts = [
    ['Kuota', fmt(it.q)],
    ['Jurusan diterima', it.semuaJurusan ? `Semua (${fmt(it.pool)})` : fmt(it.pool)],
    ['Kursi per jurusan', fmtRasio(it.rasio)],
    ['Peringkat', `${it.rank} dari ${it.groupSize}`],
    ...(S.saing.get(it.ins) ? [['Persaingan instansi', `${fmtRasio(S.saing.get(it.ins).submitPerKursi)} submit per kursi`]] : []),
    ['Jenis formasi', it.jf, true],
    ['Pengadaan', it.pg, true],
    ['Usia', usia, true],
    ['Estimasi penghasilan', gaji, true],
    ['Lokasi', it.lok, true],
  ];
  $('d-facts').innerHTML = facts.map(([k, v, text]) => `<div><dt>${k}</dt><dd${text ? ' class="text"' : ''}>${esc(v)}</dd></div>`).join('');
  const jur = S.data.psets[it.ps].map((i) => S.data.jur[i]);
  const target = norm(S.view);
  const semua = `${parsePendidikan(target).jenjang} ${SEMUA_JURUSAN}`;
  jur.sort((a, b) => ((b === target || b === semua) - (a === target || a === semua)) || a.localeCompare(b, 'id'));
  $('d-pool').textContent = `(${fmt(jur.length)})`;
  $('d-jurusan').innerHTML = jur.map((j) => `<li class="${j === target || j === semua ? 'mine' : ''}">${esc(j)}</li>`).join('');
  const bmBtn = $('d-bm');
  const sync = () => { bmBtn.textContent = S.bm.has(it.id) ? 'Hapus dari simpanan' : 'Simpan formasi'; };
  sync();
  bmBtn.onclick = () => { toggleBookmark(it.id); sync(); };
  renderPast(it);
  $('detail').showModal();
}

/* ---- jejak SKD 2024 untuk jabatan yang sama di instansi yang sama ---- */

let skdPromise = null;
function loadSkd() {
  skdPromise ??= fetch('data/skd2024.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return skdPromise;
}

async function renderPast(it) {
  const box = $('d-past');
  box.hidden = true;
  const all = await loadSkd();
  if (!all || $('d-jab').textContent !== it.jab || !S.data.d3[it.ps]) return;
  const d = saringD3(all);
  S.est ??= buildEstimator(d);
  const e = S.est(it.ins, it.jab, it.jf);
  const F = d.fields, D = d.dict;
  const col = (r, k) => r[F.indexOf(k)];
  const jab = norm(it.jab);   // 2026 memakai huruf judul, PDF 2024 huruf kapital
  const rows = d.rows.filter((r) => d.ins26[col(r, 'ins')] === it.ins && norm(D.jab[col(r, 'jab')]) === jab);
  let html = '';
  if (e) {
    const me = S.me;
    const vs = me == null
      ? `<a href="skd.html">Isi nilai SKD Anda</a> untuk membandingkan.`
      : me >= e.aman ? `Nilai Anda <b>${fmt(me)}</b> berada di atas perkiraan ini.`
        : me >= e.med ? `Nilai Anda <b>${fmt(me)}</b> di atas median, tetapi <b>${fmt(e.aman - me)}</b> poin di bawah perkiraan aman.`
          : `Nilai Anda <b>${fmt(me)}</b> berada <b>${fmt(e.med - me)}</b> poin di bawah median ambang.`;
    const dasar = e.level === 1 ? `${fmt(e.n)} formasi ${esc(it.jab)} di ${esc(e.short)} 2024`
      : `${fmt(e.n)} formasi 2024: ${BASIS[e.level]}${e.level === 2 ? '' : ` (${e.lv.toLowerCase()})`}`;
    html += `
    <h3 class="detail__sub" id="d-past-title">Perkiraan nilai aman 2026</h3>
    <div class="est">
      <div class="est__big"><span>${e.level >= 3 ? '~' : ''}${fmt(e.aman)}</span><small>nilai aman</small></div>
      <div>
        <p>Pada ${Math.round(P_AMAN * 100)}% formasi serupa, ambang masuk SKB ada di bawah nilai ini. Median ambangnya <b>${fmt(e.med)}</b>, rentang ${fmt(e.lo)}–${fmt(e.hi)}.</p>
        <p class="est__basis">Dasar: ${dasar}.${e.level >= 3 ? ' Belum ada jabatan yang sama di data 2024, jadi perkiraan ini kasar.' : ''}</p>
        <p>${vs}</p>
      </div>
    </div>`;
  }
  if (rows.length) {
    const amb = [], max = [];
    let q = 0, n = 0, kosong = 0;
    for (const r of rows) {
      const s = col(r, 's'), pl = col(r, 'pl'), integ = col(r, 'integ');
      const a = integ ? (s.length ? s[s.length - 1] : null) : (pl > 0 ? s[pl - 1] : null);
      if (a == null) kosong++; else amb.push(a);
      if (col(r, 'max') != null) max.push(col(r, 'max'));
      q += col(r, 'q'); if (!integ) n += col(r, 'n');
    }
    amb.sort((a, b) => a - b);
    const short = d.insShort[col(rows[0], 'ins')];
    html += `
    <h3 class="detail__sub">Jejak SKD 2024</h3>
    <p>${esc(it.jab)} di ${esc(short)} 2024: <b>${fmt(rows.length)}</b> formasi, kuota ${fmt(q)}${n ? `, ${fmt(n)} pelamar (${fmt(Math.round(n / Math.max(1, q)))} per kursi)` : ''}.
    ${amb.length ? `Ambang terendah ${fmt(amb[0])}, tertinggi ${fmt(amb[amb.length - 1])}; nilai SKD tertinggi ${fmt(Math.max(...max))}.` : ''}
    ${kosong ? `<b>${fmt(kosong)}</b> formasi tanpa peserta SKB.` : ''}</p>
    <a class="link" href="skd.html#${new URLSearchParams({ q: D.jab[col(rows[0], 'jab')], ins: short })}">Lihat rincian nilai 2024 ${icon('arrow')}</a>`;
  }
  if (!html) return;
  box.innerHTML = html;
  box.hidden = false;
}

/* ---- pemilih jurusan ---- */

const PK = { jenjang: '', selected: null, list: [] };

function openPicker() {
  const { jur, jurCount } = S.data;
  const jenjangSet = new Map();
  jur.forEach((j, i) => {
    const p = parsePendidikan(j);
    if (!p.jurusan || p.jurusan === SEMUA_JURUSAN) return;
    jenjangSet.set(p.jenjang, (jenjangSet.get(p.jenjang) || 0) + jurCount[i]);
  });
  const order = (j) => { const i = JENJANG_ORDER.indexOf(j); return i < 0 ? 99 : i; };
  const jenjangs = [...jenjangSet.keys()].sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  PK.jenjang = parsePendidikan(S.view).jenjang;
  if (!jenjangSet.has(PK.jenjang)) PK.jenjang = jenjangs[0];
  $('pk-jenjang').innerHTML = jenjangs.map((j) => `<option value="${esc(j)}"${j === PK.jenjang ? ' selected' : ''}>${esc(j)}</option>`).join('');
  $('pk-q').value = '';
  PK.selected = null;
  renderPickerList();
  $('picker').showModal();
  $('pk-q').focus();
}

function renderPickerList() {
  const { jur, jurCount } = S.data;
  const q = $('pk-q').value.trim().toUpperCase();
  PK.list = jur.map((j, i) => ({ j, n: jurCount[i], p: parsePendidikan(j) }))
    .filter((x) => x.p.jenjang === PK.jenjang && x.p.jurusan && x.p.jurusan !== SEMUA_JURUSAN && (!q || x.p.jurusan.includes(q)))
    .sort((a, b) => a.p.jurusan.localeCompare(b.p.jurusan, 'id'));
  $('pk-list').innerHTML = PK.list.length ? PK.list.map((x, i) =>
    `<li role="option" id="pk-o${i}" data-i="${i}" aria-selected="${x.j === PK.selected}">${esc(x.p.jurusan)}<small>${fmt(x.n)} formasi</small></li>`).join('')
    : '<li aria-disabled="true">Jurusan tidak ditemukan di formasi mana pun pada jenjang ini.</li>';
  $('pk-view').disabled = $('pk-save').disabled = !PK.selected;
}

function pickIndex(i) {
  const x = PK.list[i];
  if (!x) return;
  PK.selected = x.j;
  renderPickerList();
  const el = $(`pk-o${i}`);
  el?.scrollIntoView({ block: 'nearest' });
  $('pk-q').setAttribute('aria-activedescendant', `pk-o${i}`);
}

/* ---- CSV ---- */

function exportCsv() {
  const head = ['Skor', 'Label', 'Jabatan', 'Instansi', 'Lokasi', 'Jenis formasi', 'Pengadaan', 'Seleksi', 'Kuota', 'Jurusan diterima', 'Kursi per jurusan', 'Perkiraan nilai aman', 'Median ambang 2024', 'Dasar perkiraan', 'ID formasi'];
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = S.filtered.map((it) => [it.skor, it.label, it.jab, it.ins, it.lok, it.jf, it.pg, it.ev, it.q, it.pool, fmtRasio(it.rasio), it.aman, it.est?.med, it.est ? `${it.est.n} formasi: ${BASIS[it.est.level]}` : '', it.id].map(cell).join(';'));
  const blob = new Blob(['﻿' + [head.map(cell).join(';'), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `formasi-${S.view.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv` });
  a.click();
  URL.revokeObjectURL(a.href);
}

/* ------------------------------------------------------------- realtime */

function setLive(state, text) {
  $('live').dataset.state = state;
  $('live-text').textContent = text;
}

async function refresh() {
  const before = S.changes[0]?.t ?? '';
  const [d, c, pel] = await Promise.all([getJson('data/formasi.json'), getJson('data/changes.json').catch(() => []), S.pel ? S.pel : getJson('data/pelamar.json').catch(() => null)]);
  S.pel = pel;
  S.data = decode(d);
  S.changes = c;
  S.saing = persaingan(S.pel, S.data.rows);
  renderAll();
  notifyBrowser(c.filter((x) => x.t > before));
}

function onMeta(meta) {
  S.meta = meta;
  setLive('live', `Dicek ${time(meta.checkedAt)}`);
  if (S.data && meta.updatedAt && meta.updatedAt !== S.data.updatedAt) {
    refresh().catch((e) => setLive('error', `Gagal memuat data baru: ${e.message}`));
  }
}

function startPolling() {
  const tick = () => getJson('data/meta.json').then(onMeta).catch(() => setLive('error', 'Tidak bisa memeriksa pembaruan'));
  tick();
  setInterval(tick, POLL_MS);
}

async function startFirebase() {
  const v = '10.12.5';
  const [{ initializeApp }, fs, au] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${v}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${v}/firebase-firestore.js`),
    import(`https://www.gstatic.com/firebasejs/${v}/firebase-auth.js`),
  ]);
  const app = initializeApp(firebaseConfig);
  const db = fs.getFirestore(app);
  const auth = au.getAuth(app);
  S.fb = { db, auth, fs, au, user: null };

  fs.onSnapshot(fs.doc(db, 'meta', 'latest'), (snap) => snap.exists() && onMeta(snap.data()),
    () => { setLive('error', 'Koneksi realtime terputus, beralih ke pengecekan berkala'); startPolling(); });

  const btn = $('auth-btn');
  btn.hidden = false;
  btn.onclick = async () => {
    if (S.fb.user) return au.signOut(auth);
    try { await au.signInWithPopup(auth, new au.GoogleAuthProvider()); }
    catch (e) { toast(e.message, 'Gagal masuk', false); }
  };
  au.onAuthStateChanged(auth, async (user) => {
    S.fb.user = user;
    btn.innerHTML = user ? 'Keluar' : 'Masuk<span class="hide-s"> untuk sinkron</span>';
    if (!user) return;
    try {
      const snap = await fs.getDoc(fs.doc(db, 'config', 'owner'));
      const o = snap.data() ?? {};
      if (o.jurusan) { S.mine = o.jurusan; lsSet(LS.jurusan, o.jurusan); if (S.view !== S.mine) S.view = S.mine; }
      for (const id of o.bookmarks ?? []) S.bm.add(id);
      lsSet(LS.bm, [...S.bm]);
      await saveOwner();
      if (S.data) renderAll();
      toast('Jurusan dan formasi tersimpan kini tersinkron dengan akun Anda.', 'Tersinkron');
    } catch {
      toast('Akun ini tidak punya akses ke pengaturan pemilik. Periksa OWNER_UID di firestore.rules.', 'Akses ditolak', false);
      au.signOut(auth);
    }
  });
}

async function saveOwner() {
  if (!S.fb?.user) return;
  const { fs, db } = S.fb;
  await fs.setDoc(fs.doc(db, 'config', 'owner'), { jurusan: S.mine, bookmarks: [...S.bm], updatedAt: fs.serverTimestamp() }, { merge: true })
    .catch((e) => toast(e.message, 'Gagal menyimpan ke akun', false));
}

function toast(text, title, ok = true) {
  document.querySelector('.toast')?.remove();
  const t = Object.assign(document.createElement('div'), { className: `toast note-card${ok ? '' : ' note-card--warn'}` });
  t.setAttribute('role', 'status');
  t.innerHTML = `<span class="note-card__icon">${icon(ok ? 'check' : 'x')}</span>
    <div class="note-card__body"><strong>${esc(title)}</strong>${esc(text)}</div>
    <button class="note-card__close" aria-label="Tutup">${icon('x')}</button>`;
  t.querySelector('button').onclick = () => t.remove();
  document.body.append(t);
  setTimeout(() => t.remove(), 5000);
}

/* ---------------------------------------------------------------- events */

function bind() {
  $('jurusan-btn').onclick = openPicker;
  $('make-mine').onclick = () => setView(S.view, { save: true });
  $('back-mine').onclick = () => setView(S.mine);

  $('pk-jenjang').onchange = (e) => { PK.jenjang = e.target.value; PK.selected = null; renderPickerList(); };
  $('pk-q').oninput = () => { PK.selected = null; renderPickerList(); };
  $('pk-q').onkeydown = (e) => {
    const i = PK.list.findIndex((x) => x.j === PK.selected);
    if (e.key === 'ArrowDown') { e.preventDefault(); pickIndex(Math.min(i + 1, PK.list.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); pickIndex(Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (PK.selected) $('pk-save').click(); else pickIndex(0); }
  };
  $('pk-list').onclick = (e) => { const li = e.target.closest('li[data-i]'); if (li) pickIndex(Number(li.dataset.i)); };
  $('pk-view').onclick = () => { $('picker').close(); setView(PK.selected); };
  $('pk-save').onclick = () => { $('picker').close(); setView(PK.selected, { save: true }); toast(`Jurusan Anda sekarang ${PK.selected}.`, 'Jurusan disimpan'); };

  const bindFilter = (id, key, prop = 'value') => { $(id).addEventListener(prop === 'checked' ? 'change' : 'input', (e) => { S.filters[key] = e.target[prop]; rerender(); }); };
  bindFilter('f-q', 'q'); bindFilter('f-ev', 'ev'); bindFilter('f-ins', 'ins'); bindFilter('f-jf', 'jf'); bindFilter('f-pg', 'pg');
  bindFilter('f-luas', 'luas', 'checked'); bindFilter('f-bm', 'bm', 'checked');

  document.querySelectorAll('.sort').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.sort;
    S.sort = S.sort.key === k ? { key: k, dir: -S.sort.dir } : { key: k, dir: ['jab', 'lok', 'aman'].includes(k) ? 1 : -1 };
    rerender();
  }));

  $('rows').addEventListener('click', (e) => {
    const star = e.target.closest('[data-star]');
    if (star) { e.stopPropagation(); toggleBookmark(star.dataset.star); return; }
    const row = e.target.closest('.row');
    if (row) openDetail(S.items.find((x) => x.id === row.dataset.id));
  });
  $('rows').addEventListener('keydown', (e) => {
    const row = e.target.closest('.row');
    if (row && e.target === row && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDetail(S.items.find((x) => x.id === row.dataset.id)); }
  });
  $('more-btn').onclick = () => { S.limit += PAGE; renderRows(); };
  // Muat otomatis saat baris terakhir hampir terlihat.
  new IntersectionObserver(([e]) => { if (e.isIntersecting && !$('more').hidden) $('more-btn').click(); }, { rootMargin: '300px' }).observe($('more'));
  $('legend').addEventListener('click', (e) => {
    const b = e.target.closest('[data-label]');
    if (!b) return;
    S.filters.label = S.filters.label === b.dataset.label ? '' : b.dataset.label;
    rerender();
  });
  $('csv-btn').onclick = exportCsv;

  document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
    S.group = b.dataset.group;
    document.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-selected', x === b));
    renderSummary();
  }));
  $('summary').addEventListener('click', (e) => {
    const b = e.target.closest('[data-group-value]');
    if (!b) return;
    if (S.group === 'ins' || S.group === 'saing') { S.filters.ins = b.dataset.groupValue; $('f-ins').value = S.filters.ins; }
    else { S.filters.q = b.dataset.groupValue; $('f-q').value = S.filters.q; }
    rerender();
    document.querySelector('.results').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });

  // Saringan lain: terbuka di layar lebar, tertutup di ponsel.
  const setAdv = (open) => { $('f-adv').hidden = !open; $('f-more').setAttribute('aria-expanded', open); };
  setAdv(!matchMedia('(max-width: 760px)').matches);
  $('f-more').onclick = () => setAdv($('f-adv').hidden);

  // Navigasi bawah (ponsel)
  const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  const navBtns = [...document.querySelectorAll('.bottom-nav button')];
  const setCurrent = (btn) => navBtns.forEach((b) => b.setAttribute('aria-current', b === btn));
  navBtns.forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.nav;
    if (t === 'saved') {
      S.filters.bm = !S.filters.bm;
      $('f-bm').checked = S.filters.bm;
      rerender();
      $('results').scrollIntoView({ behavior: smooth() });
      setCurrent(S.filters.bm ? b : navBtns[1]);
      return;
    }
    setCurrent(b);
    if (t === 'top') window.scrollTo({ top: 0, behavior: smooth() });
    else $(t).scrollIntoView({ behavior: smooth() });
  }));

  // Tanda halaman aktif di navigasi bawah mengikuti posisi gulir.
  let spyFrame = 0;
  const spy = () => {
    spyFrame = 0;
    if (!matchMedia('(max-width: 760px)').matches) return;
    const y = scrollY + innerHeight * 0.35;
    const at = (id) => $(id).getBoundingClientRect().top + scrollY;
    let cur = navBtns[0];
    if (y >= at('results')) cur = S.filters.bm ? navBtns[3] : navBtns[1];
    if (y >= at('summary-panel')) cur = navBtns[2];
    setCurrent(cur);
  };
  addEventListener('scroll', () => { spyFrame ||= requestAnimationFrame(spy); }, { passive: true });

  $('d-close').onclick = () => $('detail').close();
  $('detail').addEventListener('click', (e) => { if (e.target === $('detail')) $('detail').close(); });

  const panel = $('bell-panel');
  $('bell-btn').onclick = (e) => {
    e.stopPropagation();
    panel.hidden = !panel.hidden;
    $('bell-btn').setAttribute('aria-expanded', !panel.hidden);
  };
  document.addEventListener('click', (e) => { if (!panel.hidden && !e.target.closest('.bell')) { panel.hidden = true; $('bell-btn').setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { panel.hidden = true; $('bell-btn').focus(); } });
  $('bell-read').onclick = () => { lsSet(LS.read, new Date().toISOString()); renderBell(); };
  $('notif-enable').onclick = async () => {
    if (lsGet(LS.notif, false) && Notification.permission === 'granted') { lsSet(LS.notif, false); renderBell(); return; }
    const p = await Notification.requestPermission();
    lsSet(LS.notif, p === 'granted');
    renderBell();
    if (p === 'granted') new Notification('Notifikasi browser aktif', { body: 'Instansi baru dan perubahan formasi untuk jurusan Anda akan muncul di sini selama dashboard terbuka.' });
  };

  $('banner').addEventListener('click', (e) => {
    const show = e.target.closest('[data-banner-show]');
    const close = e.target.closest('[data-banner-close]');
    const key = (show || close)?.dataset.bannerShow ?? close?.dataset.bannerClose;
    if (!key) return;
    const [type, value] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    if (show) {
      if (type === 'instansi_baru') { S.filters.ins = value; $('f-ins').value = value; }
      else { S.filters.ev = value; $('f-ev').value = value; }
      rerender();
      document.querySelector('.results').scrollIntoView({ behavior: 'smooth' });
    }
    lsSet(LS.dismissed, [...new Set([...lsGet(LS.dismissed, []), key])]);
    renderBanner();
  });
}

/* ------------------------------------------------------------------ mulai */

async function init() {
  bind();
  try {
    await refresh();
    setLive('live', `Data ${time(S.data.updatedAt)}`);
  } catch (e) {
    setLive('error', 'Data belum tersedia');
    $('rows').innerHTML = `<div class="empty"><b>Data formasi belum tersedia</b>Jalankan scraper sekali (<code>node scraper/index.js</code>) untuk membuat web/data/formasi.json. (${esc(e.message)})</div>`;
    return;
  }
  // Tautan langsung: #f=<id formasi>, atau dari halaman SKD 2024: #q=<jabatan>&ins=<instansi>
  const hp = new URLSearchParams(location.hash.slice(1));
  if (hp.get('q') || hp.get('ins')) {
    S.filters.q = hp.get('q') || ''; $('f-q').value = S.filters.q;
    S.filters.ins = hp.get('ins') || '';
    renderFilters(); rerender();
    $('results').scrollIntoView({ block: 'start' });
  }
  const fid = hp.get('f');
  const target = fid && S.items.find((x) => x.id === fid);
  if (target) openDetail(target);

  loadSkd().then((d) => {
    if (!d) return;
    S.skd = d;
    S.est = buildEstimator(saringD3(d));
    compute(); renderTable(); renderJejak();
  });
  addEventListener('storage', (e) => { if (e.key === 'sscasn.skd') { S.me = savedScore(); renderTable(); } });

  if (firebaseConfig) startFirebase().catch((e) => { toast(`${e.message}. Dashboard memakai pengecekan berkala.`, 'Firebase gagal dimuat', false); startPolling(); });
  else startPolling();
}

init();
