// Halaman "Nilai SKD 2024": ambang aman, nilai tertinggi, dan analisis peluang per formasi.
import { norm, parsePendidikan, SEMUA_JURUSAN } from './pendidikan.js';
import { jejakJurusan } from './jejak.js';
import { saringD3 } from './aman.js';

const DEFAULT_JURUSAN = 'D-III TEKNOLOGI KOMPUTER';
const LS = { jurusan: 'sscasn.jurusan', skd: 'sscasn.skd', mineOnly: 'sscasn.skd.mineOnly' };
const PAGE = 100;
const AX = [250, 500];                 // skala garis nilai

const $ = (id) => document.getElementById(id);
const fmt = (n) => Number(n).toLocaleString('id-ID');
const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const lsSet = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
const quant = (a, q) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const titleCase = (s) => s.toLowerCase().replace(/(^|[\s(/-])(\p{L})/gu, (m, p, c) => p + c.toUpperCase())
  // jenjang tetap kapital: D-III, D-IV, S-1
  .replace(/\b([SD])-(i{1,3}|iv|\d)\b/gi, (m, j, n) => `${j.toUpperCase()}-${n.toUpperCase()}`);

const S = {
  D: null, items: [], filtered: [],
  mine: norm(lsGet(LS.jurusan, DEFAULT_JURUSAN)),
  score: lsGet(LS.skd, { twk: null, tiu: null, tkp: null, tot: null }),
  f: { q: '', ins: '', jf: '', mine: lsGet(LS.mineOnly, true), nol: false },
  sort: { key: 'amb', dir: 1 },
  limit: PAGE, group: 'ins',
};

/* ------------------------------------------------------------------ data */

function decode(d) {
  const D = d.dict;
  const items = d.rows.map((r, idx) => {
    const o = Object.fromEntries(d.fields.map((k, i) => [k, r[i]]));
    const integ = !!o.integ;
    const s = o.s;                                   // nilai peserta lolos PG (BIN: peserta SKB), urut turun
    const amb = integ ? (s.length ? s[s.length - 1] : null) : (o.pl > 0 ? s[o.pl - 1] : null);
    const aman = s.length >= o.q ? s[o.q - 1] : amb;
    const ped = d.psets[o.ps].map((j) => D.jur[j]);
    return {
      idx, integ, s, amb, aman, ped,
      insFull: D.ins[o.ins], ins: d.insShort[o.ins], ins26: d.ins26[o.ins],
      jab: D.jab[o.jab], lok: D.lok[o.lok], jf: D.jf[o.jf],
      q: o.q, n: o.n, hadir: o.hadir, pg: o.pg, pl: o.pl, max: o.max,
      jr: o.jr, sub: o.sub, fail: o.fail, y23: o.y23, skb: o.skb,
      kursi: integ || !o.q ? null : o.n / o.q,
    };
  });
  return { D, items, pg: d.pg };
}

const acceptsMine = (it) => {
  const semua = `${parsePendidikan(S.mine).jenjang} ${SEMUA_JURUSAN}`;
  return it.ped.some((p) => p === S.mine || p === semua);
};

/* ------------------------------------------------------- nilai pengguna */

function myScore() {
  const { twk, tiu, tkp, tot } = S.score;
  const subs = [twk, tiu, tkp].every((x) => Number.isFinite(x));
  const total = subs ? twk + tiu + tkp : (Number.isFinite(tot) ? tot : null);
  return { total, subs, twk, tiu, tkp };
}

// Passing grade 2024 berlaku untuk formasi UMUM; formasi khusus memakai aturan lain.
function pgFail(it, me) {
  if (!me.subs || it.jf !== 'UMUM') return null;
  const g = S.D.pg, f = [];
  if (me.twk < g.twk) f.push(`TWK < ${g.twk}`);
  if (me.tiu < g.tiu) f.push(`TIU < ${g.tiu}`);
  if (me.tkp < g.tkp) f.push(`TKP < ${g.tkp}`);
  return f.length ? f : null;
}

// Status satu formasi seandainya nilai pengguna dipakai di 2024.
function status(it, me = myScore()) {
  if (me.total == null) return null;
  if (pgFail(it, me)) return { k: 'pg', t: 'Tidak lolos PG' };
  if (!it.integ && it.n === 0) return { k: 'nol', t: 'Tanpa pelamar' };
  if (it.amb == null) return { k: 'buka', t: 'Tanpa pesaing' };
  const rank = it.s.filter((v) => v > me.total).length + 1;
  if (me.total >= it.amb) return rank <= it.q ? { k: 'kuota', t: 'Dalam kuota', rank } : { k: 'skb', t: 'Masuk SKB', rank };
  return { k: 'bawah', t: `Kurang ${it.amb - me.total}`, rank };
}

/* ------------------------------------------------------------- saringan */

function applyFilters() {
  const f = S.f, q = f.q.trim().toLowerCase();
  S.filtered = S.items.filter((it) =>
    (!f.ins || it.ins === f.ins) && (!f.jf || it.jf === f.jf) &&
    (!f.mine || acceptsMine(it)) && (!f.nol || it.integ || it.n > 0) &&
    (!q || `${it.jab} ${it.lok} ${it.insFull} ${it.ins}`.toLowerCase().includes(q)));
  const { key, dir } = S.sort;
  const v = (it) => it[key];
  S.filtered.sort((a, b) => {
    const x = v(a), y = v(b);
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    const c = typeof x === 'string' ? x.localeCompare(y, 'id') : x - y;
    return c * dir || (b.n - a.n);
  });
}

function options(sel, values, current, allLabel, order) {
  const counts = new Map();
  for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  const keys = [...counts.keys()].sort(order ?? ((a, b) => a.localeCompare(b, 'id')));
  sel.innerHTML = `<option value="">${allLabel}</option>` +
    keys.map((k) => `<option value="${esc(k)}"${k === current ? ' selected' : ''}>${esc(k)} (${fmt(counts.get(k))})</option>`).join('');
  return keys.includes(current) ? current : '';
}

/* ------------------------------------------- pilihan instansi + pencarian */

const INS = { list: [], shown: [], active: -1, open: false };

// daftar instansi (singkatan) + nama lengkap + jumlah formasi, dihitung sekali
function insList() {
  if (INS.list.length) return INS.list;
  const m = new Map();
  for (const x of S.items) {
    const e = m.get(x.ins) ?? m.set(x.ins, { name: x.ins, full: x.insFull, n: 0 }).get(x.ins);
    e.n++;
  }
  INS.list = [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'id'));
  for (const e of INS.list) e.key = `${e.name} ${e.full}`.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  return INS.list;
}

// samakan kotak isian dengan instansi terpilih; kembalikan nilai yang sah
function setInstansi(v) {
  const ok = insList().some((e) => e.name === v) ? v : '';
  $('f-ins').value = ok;
  $('f-ins-x').hidden = !ok;
  return ok;
}

function drawInsList(query = '') {
  const q = query.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const words = q.split(/\s+/).filter(Boolean);
  const fold = (t) => t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  // urutan: singkatan diawali kata → singkatan memuat kata → hanya nama lengkap yang cocok
  const rank = (e) => { const n = fold(e.name); return n.startsWith(q) ? 0 : words.every((w) => n.includes(w)) ? 1 : 2; };
  const hit = insList().filter((e) => words.every((w) => e.key.includes(w)))
    .sort((a, b) => (q ? rank(a) - rank(b) : 0));
  INS.shown = [{ name: '', n: S.items.length }, ...hit].filter((e) => !q || e.name);
  INS.active = Math.max(0, INS.shown.findIndex((e) => e.name === S.f.ins && !q));
  const mark = (t) => {
    const i = q ? t.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').indexOf(q) : -1;
    return i < 0 || t.normalize('NFD').length !== t.length ? esc(t) : `${esc(t.slice(0, i))}<mark>${esc(t.slice(i, i + q.length))}</mark>${esc(t.slice(i + q.length))}`;
  };
  $('f-ins-list').innerHTML = hit.length || !q
    ? INS.shown.map((e, i) => `<li role="option" id="f-ins-o${i}" data-i="${i}" aria-selected="${e.name === S.f.ins}"><span>${e.name ? mark(e.name) : 'Semua instansi'}</span><small>${fmt(e.n)}</small></li>`).join('')
    : '<li class="combo__none" role="presentation">Instansi tidak ditemukan</li>';
  markInsActive();
}

function markInsActive() {
  const list = $('f-ins-list');
  list.querySelectorAll('li.is-active').forEach((li) => li.classList.remove('is-active'));
  const li = list.querySelector(`[data-i="${INS.active}"]`);
  if (li) { li.classList.add('is-active'); li.scrollIntoView({ block: 'nearest' }); $('f-ins').setAttribute('aria-activedescendant', li.id); }
  else $('f-ins').removeAttribute('aria-activedescendant');
}

function openIns(query = '') {
  INS.open = true;
  $('f-ins-list').hidden = false;
  $('f-ins').setAttribute('aria-expanded', 'true');
  drawInsList(query);
}

function closeIns() {
  INS.open = false;
  $('f-ins-list').hidden = true;
  $('f-ins').setAttribute('aria-expanded', 'false');
  $('f-ins').removeAttribute('aria-activedescendant');
  $('f-ins').value = S.f.ins;           // teks yang belum dipilih dibuang
}

function pickIns(name) {
  S.f.ins = name;
  closeIns();
  rerender();
}

function bindIns() {
  const inp = $('f-ins'), list = $('f-ins-list');
  // klik/fokus membuka seluruh daftar; mengetik menyaringnya
  inp.addEventListener('focus', () => { if (!INS.open) { openIns(); inp.select(); } });
  // instansi yang sudah dipilih diblok, jadi ketikan berikutnya menggantinya, bukan menempel di belakangnya
  inp.addEventListener('click', () => { if (!INS.open) openIns(); if (S.f.ins && inp.value === S.f.ins) inp.select(); });
  inp.addEventListener('input', () => openIns(inp.value));
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!INS.open) { openIns(); return; }
      const n = INS.shown.length;
      if (n) { INS.active = (INS.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; markInsActive(); }
    } else if (e.key === 'Enter') {
      if (INS.open && INS.shown[INS.active]) { e.preventDefault(); pickIns(INS.shown[INS.active].name); }
    } else if (e.key === 'Escape') {
      if (INS.open) { e.preventDefault(); closeIns(); }
    } else if (e.key === 'Tab') closeIns();
  });
  inp.addEventListener('blur', () => { if (INS.open) closeIns(); });
  list.addEventListener('pointerdown', (e) => e.preventDefault());   // jaga fokus supaya blur tidak menutup daftar sebelum klik
  list.addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) { pickIns(INS.shown[+li.dataset.i].name); inp.blur(); } });
  $('f-ins-x').addEventListener('click', () => { pickIns(''); inp.focus(); });
}

function renderFilters() {
  const f = S.f, it = S.items;
  f.ins = setInstansi(f.ins);
  f.jf = options($('f-jf'), it.map((x) => x.jf), f.jf, 'Semua jenis');
  $('mine-name').textContent = titleCase(S.mine);
  const anyMine = it.some(acceptsMine);
  $('f-mine').checked = f.mine && anyMine;
  $('f-mine').disabled = !anyMine;
  if (!anyMine) f.mine = false;
  $('f-nol').checked = f.nol;
  const n = ['ins', 'jf', 'nol'].filter((k) => f[k]).length + (f.mine ? 1 : 0);
  $('f-count').hidden = !n; $('f-count').textContent = n;
}

/* ---------------------------------------------------------- garis nilai */

const X = (v, w = 200) => Math.max(0, Math.min(w, ((v - AX[0]) / (AX[1] - AX[0])) * w));

function strip(it, me) {
  const w = 200;
  let band = '';
  if (it.amb != null) {
    const x1 = X(it.amb), x2 = Math.max(X(it.max), x1 + 4);
    band = `<rect class="strip__band" x="${x1}" y="7" width="${x2 - x1}" height="10" rx="5"/>`;
    if (it.aman != null && it.aman !== it.amb) band += `<line class="strip__aman" x1="${X(it.aman)}" x2="${X(it.aman)}" y1="4" y2="20"/>`;
  } else if (it.max != null) {
    band = `<circle class="strip__lone" cx="${X(it.max)}" cy="12" r="3.5"/>`;
  }
  const mark = me.total != null
    ? `<line class="strip__me" x1="${X(me.total)}" x2="${X(me.total)}" y1="1" y2="23"/>` : '';
  const empty = it.amb == null ? ' strip--empty' : '';
  return `<svg class="strip${empty}" viewBox="0 0 ${w} 24" preserveAspectRatio="none" aria-hidden="true"><line class="strip__track" x1="0" x2="${w}" y1="12" y2="12"/>${band}${mark}</svg>`;
}

/* ---------------------------------------------------------------- render */

function renderAll() {
  renderFilters();
  applyFilters();
  renderVerdict();
  renderInsights();
  renderTable();
  renderSummary();
}

function rerender() {
  S.limit = PAGE;
  renderFilters();
  applyFilters();
  renderVerdict();
  renderInsights();
  renderTable();
  renderSummary();
  $('rows').parentElement.scrollTop = 0;
}

function renderVerdict() {
  const me = myScore();
  const L = S.filtered;
  const el = $('verdict');
  const scope = S.f.mine ? `untuk ${titleCase(S.mine)}` : 'pada saringan ini';
  if (!L.length) { el.innerHTML = `<p class="eyebrow">Hasil</p><p class="verdict__text">Tidak ada formasi ${scope}.</p>`; return; }
  const amb = L.map((x) => x.amb).filter((x) => x != null);
  if (me.total == null) {
    el.innerHTML = `
      <p class="eyebrow">Ambang aman ${scope}</p>
      <p class="verdict__big">${amb.length ? fmt(median(amb)) : '—'}<small>median</small></p>
      <p class="verdict__text">${amb.length ? `Separuh formasi punya ambang antara <b>${fmt(quant(amb, 0.25))}</b> dan <b>${fmt(quant(amb, 0.75))}</b>. Terendah ${fmt(Math.min(...amb))}, tertinggi ${fmt(Math.max(...amb))}.` : 'Belum ada formasi dengan peserta SKB.'}</p>`;
    $('pg-note').hidden = true;
    return;
  }
  const st = L.map((x) => status(x, me));
  const c = (k) => st.filter((x) => x?.k === k).length;
  const terisi = L.filter((x) => x.amb != null).length;
  const masuk = c('skb') + c('kuota');
  const pgf = c('pg');
  el.innerHTML = `
    <p class="eyebrow">Dengan total ${fmt(me.total)}, ${scope}</p>
    <p class="verdict__big">${fmt(masuk)}<small>dari ${fmt(terisi)} formasi terisi</small></p>
    <p class="verdict__text">masuk SKB kalau nilai ini dipakai di 2024${c('kuota') ? `, <b>${fmt(c('kuota'))}</b> di antaranya masih di dalam kuota` : ''}.
    ${c('buka') + c('nol') ? `Ada juga <b>${fmt(c('buka') + c('nol'))}</b> formasi yang tidak punya peserta SKB sama sekali.` : ''}</p>`;
  const fails = pgFail({ jf: 'UMUM' }, me);
  $('pg-note').hidden = !fails;
  if (fails) $('pg-note').innerHTML = `Nilai ini <b>tidak lolos passing grade</b> formasi umum (${fails.join(', ')}). ${fmt(pgf)} formasi umum ditandai "Tidak lolos PG".`;
}

function renderInsights() {
  const L = S.filtered.filter((x) => !x.integ);
  const cards = [];
  // berapa lulusan jurusan Anda yang ikut seleksi 2024 (seluruh data, tidak ikut saringan)
  const { tot } = jejakJurusan(S.raw, S.mine);
  if (tot.ins || tot.insInteg) {
    const name = titleCase(S.mine);
    const a = tot.ins ? `<b>${fmt(tot.ikut)}</b> lulusan ${esc(name)} ikut SKD di ${fmt(tot.ins)} instansi; <b>${fmt(tot.pg)}</b> lolos passing grade dan <b>${fmt(tot.skb)}</b> masuk SKB.` : '';
    const b = tot.insInteg ? ` Di ${fmt(tot.insInteg)} instansi integrasi: <b>${fmt(tot.integSkb)}</b> peserta SKB, <b>${fmt(tot.integLulus)}</b> lulus akhir.` : '';
    cards.push({ tag: 'Jurusan Anda di 2024', big: fmt(tot.ins ? tot.ikut : tot.integSkb), text: (a + b).trim() });
  }
  if (L.length >= 5) {
    const kos = L.filter((x) => x.pl === 0), nol = kos.filter((x) => x.n === 0).length;
    cards.push({
      tag: 'Formasi kosong', big: `${pct(kos.length, L.length)}%`,
      text: `<b>${fmt(kos.length)}</b> dari ${fmt(L.length)} formasi tidak menghasilkan satu pun peserta SKB: ${fmt(nol)} tanpa pelamar, ${fmt(kos.length - nol)} tanpa peserta lolos passing grade.`,
      act: { label: 'Tampilkan', fn: () => { S.sort = { key: 'n', dir: 1 }; markSort(); rerender(); document.getElementById('results').scrollIntoView({ behavior: 'smooth' }); } },
    });
    const um = L.filter((x) => x.jf === 'UMUM');
    const f = [0, 1, 2].map((i) => um.reduce((a, x) => a + x.fail[i], 0));
    const tot = f[0] + f[1] + f[2];
    if (tot > 20) {
      const names = ['TWK', 'TIU', 'TKP'], g = S.D.pg, lim = [g.twk, g.tiu, g.tkp];
      const top = f.indexOf(Math.max(...f));
      cards.push({
        tag: 'Penggugur utama', big: names[top],
        text: `Peserta formasi umum yang gugur passing grade: ${names.map((n, i) => `${n} di bawah ${lim[i]} <b>${fmt(f[i])}</b>`).join(', ')} orang. Satu orang bisa gugur di lebih dari satu subtes.`,
      });
    }
    const lo = L.filter((x) => x.amb != null && x.kursi <= 10).map((x) => x.amb);
    const hi = L.filter((x) => x.amb != null && x.kursi > 30).map((x) => x.amb);
    if (lo.length >= 5 && hi.length >= 5) {
      cards.push({
        tag: 'Persaingan', big: `+${fmt(median(hi) - median(lo))}`,
        text: `Median ambang <b>${fmt(median(lo))}</b> di formasi dengan ≤10 pelamar per kursi, <b>${fmt(median(hi))}</b> di formasi dengan lebih dari 30. Pelamar per kursi paling menentukan ambang.`,
      });
    }
    const one = L.filter((x) => x.amb != null && x.ped.length === 1).map((x) => x.amb);
    const many = L.filter((x) => x.amb != null && x.ped.length >= 5).map((x) => x.amb);
    if (one.length >= 5 && many.length >= 5) {
      const d = median(many) - median(one);
      cards.push({
        tag: 'Jumlah jurusan', big: `${d > 0 ? '+' : ''}${fmt(d)}`,
        text: `Median ambang formasi satu jurusan <b>${fmt(median(one))}</b>, formasi lima jurusan atau lebih <b>${fmt(median(many))}</b>. ${Math.abs(d) < 8 ? 'Banyaknya jurusan hampir tidak mengubah ambang, jadi skor kursi per jurusan di halaman 2026 perlu dibaca bersama data ini.' : 'Selisih ini cukup besar untuk diperhitungkan.'}`,
      });
    }
    const byJf = new Map();
    for (const x of L) if (x.amb != null) (byJf.get(x.jf) ?? byJf.set(x.jf, []).get(x.jf)).push(x.amb);
    const um2 = byJf.get('UMUM');
    const khusus = [...byJf].filter(([k, v]) => k !== 'UMUM' && v.length >= 5);
    if (um2?.length && khusus.length) {
      cards.push({
        tag: 'Jenis formasi', big: fmt(median(um2)),
        text: `Median ambang formasi umum. Formasi khusus: ${khusus.map(([k, v]) => `${titleCase(k)} <b>${fmt(median(v))}</b>`).join(', ')}.`,
      });
    }
  }
  $('insights').innerHTML = cards.map((c, i) => `
    <article class="insight card">
      <p class="eyebrow">${c.tag}</p>
      <p class="insight__big">${c.big}</p>
      <p class="insight__text">${c.text}</p>
      ${c.act ? `<button class="link" data-act="${i}">${c.act.label} <svg class="ico" aria-hidden="true"><use href="#i-arrow"/></svg></button>` : ''}
    </article>`).join('');
  $('insights').hidden = !cards.length;
  $('insights').querySelectorAll('[data-act]').forEach((b) => { b.onclick = cards[b.dataset.act].act.fn; });
}

function renderTable() {
  const L = S.filtered, me = myScore();
  $('results-title').textContent = `${fmt(L.length)} formasi`;
  if (!L.length) {
    $('rows').innerHTML = `<div class="empty"><b>Tidak ada formasi yang cocok</b>Longgarkan saringan atau matikan "Hanya yang menerima jurusan saya".</div>`;
    $('more').hidden = true;
    return;
  }
  const ji = S.D.D.jur.indexOf(S.mine);   // jurusan pelamar yang sama dengan jurusan pilihan
  const jurName = esc(titleCase(S.mine));
  $('rows').innerHTML = L.slice(0, S.limit).map((it) => {
    const st = status(it, me);
    // [jurusan, pelamar, lolos PG, P/L, hadir]; berkas integrasi hanya memuat peserta SKB
    const e = it.jr.find((x) => x[0] === ji);
    const ikut = e ? (it.integ ? e[1] : e[4]) : 0;
    const tes = it.integ ? 'SKB' : 'SKD';
    const ambTxt = it.amb != null ? fmt(it.amb) : '—';
    const sub = st ? `<span class="st st--${st.k}">${esc(st.t)}</span>` : (it.amb == null ? `<span class="st st--muted">${it.integ ? 'tanpa data' : it.n ? 'tanpa P/L' : 'tanpa pelamar'}</span>` : '');
    const kursi = it.kursi == null ? '—' : it.kursi.toLocaleString('id-ID', { maximumFractionDigits: it.kursi < 10 ? 1 : 0 });
    return `<div class="tr row" role="row" tabindex="0" data-i="${it.idx}">
      <div class="td amb" role="cell"><b>${ambTxt}</b>${sub}</div>
      <div class="td" role="cell">
        <div class="jab">${esc(it.jab)}</div>
        <div class="ins"><span>${esc(it.ins)}</span>${it.jf !== 'UMUM' ? `<span class="tag">${esc(titleCase(it.jf))}</span>` : ''}${it.integ ? '<span class="tag">SKD+SKB</span>' : ''}</div>
        <div class="lok">${esc(it.lok)}</div>
        <div class="ikut${ikut ? '' : ' ikut--0'}"><b>${fmt(ikut)}</b> orang ${jurName} ikut ${tes}</div>
        <div class="nums-m"><span>Kuota ${fmt(it.q)}</span><span>${it.kursi == null ? '' : `${kursi} pelamar/kursi`}</span><span>${it.max != null ? `Tertinggi ${fmt(it.max)}` : ''}</span></div>
      </div>
      <div class="td" role="cell">${strip(it, me)}</div>
      <div class="td num" role="cell">${fmt(it.q)}</div>
      <div class="td num" role="cell">${kursi}</div>
      <div class="td num" role="cell">${it.max != null ? fmt(it.max) : '—'}</div>
    </div>`;
  }).join('');
  $('more').hidden = L.length <= S.limit;
}

function renderSummary() {
  const L = S.filtered;
  const out = [];
  let hint = '';
  if (S.group === 'jur') {
    hint = 'Jurusan pelamar di formasi yang tampil. Persentase = pelamar yang masuk SKB.';
    const g = new Map();
    for (const it of L) for (const [j, n, p, l] of it.jr) {
      const k = S.D.D.jur[j];
      const a = g.get(k) ?? g.set(k, [0, 0, 0]).get(k);
      a[0] += n; a[1] += p; a[2] += l;
    }
    const rows = [...g].filter(([k]) => k !== '?').sort((a, b) => (b[0] === S.mine) - (a[0] === S.mine) || b[1][0] - a[1][0]).slice(0, 200);
    const maxN = Math.max(1, ...rows.map(([, a]) => a[0]));
    for (const [k, [n, p, l]] of rows) {
      out.push(`<li${k === S.mine ? ' class="mine"' : ''}><div class="sum">
        <div class="name">${esc(titleCase(k))}</div>
        <div class="stats">${fmt(n)} pelamar · ${fmt(p)} lolos PG · <b>${fmt(l)}</b> masuk SKB</div>
        <div class="progress"><div class="bar"><i style="width:${(100 * n) / maxN}%"></i></div><b>${pct(l, n)}%</b></div></div></li>`);
    }
  } else {
    const key = S.group === 'ins' ? (x) => x.ins : (x) => `${x.jab}\u0001${x.ins}`;
    hint = S.group === 'ins' ? 'Klik untuk menyaring. Persentase = formasi tanpa peserta SKB.' : 'Jabatan yang sama digabung lintas lokasi. Klik untuk mencari.';
    const g = new Map();
    for (const it of L) (g.get(key(it)) ?? g.set(key(it), []).get(key(it))).push(it);
    const rows = [...g].map(([k, xs]) => {
      const amb = xs.map((x) => x.amb).filter((x) => x != null);
      const q = xs.reduce((a, x) => a + x.q, 0), n = xs.filter((x) => !x.integ).reduce((a, x) => a + x.n, 0);
      const kos = xs.filter((x) => x.amb == null).length;
      return { k, xs, q, n, kos, med: median(amb), mx: Math.max(-1, ...xs.map((x) => x.max ?? -1)) };
    }).sort((a, b) => b.q - a.q).slice(0, 200);
    for (const r of rows) {
      const [jab, ins] = r.k.split('\u0001');
      const name = S.group === 'ins' ? r.k : jab;
      const integ = r.xs.every((x) => x.integ);
      out.push(`<li><button data-v="${esc(S.group === 'ins' ? r.k : jab)}">
        <div class="name">${esc(name)}${ins ? ` <span class="muted">· ${esc(ins)}</span>` : ''}</div>
        <div class="stats">${fmt(r.xs.length)} formasi · kuota ${fmt(r.q)}${integ ? '' : ` · ${fmt(Math.round(r.n / Math.max(1, r.q)))} pelamar/kursi`}</div>
        <div class="stats">Ambang median <b>${r.med != null ? fmt(r.med) : '—'}</b> · tertinggi ${r.mx >= 0 ? fmt(r.mx) : '—'}</div>
        <div class="progress"><div class="bar bar--clay"><i style="width:${pct(r.kos, r.xs.length)}%"></i></div><b>${pct(r.kos, r.xs.length)}%</b></div>
      </button></li>`);
    }
  }
  $('summary-hint').textContent = hint;
  $('summary').innerHTML = out.join('') || '<li class="bell__empty">Tidak ada data.</li>';
}

/* ------------------------------------------------------------- detail */

function hist(it, me) {
  const s = it.s;
  if (!s.length) return '<p class="hist__empty">Tidak ada peserta yang lolos passing grade.</p>';
  const lo = Math.floor(Math.min(...s, me.total ?? Infinity, it.amb ?? Infinity) / 10) * 10;
  const hi = Math.floor(Math.max(...s, me.total ?? 0) / 10) * 10;
  const bins = [];
  for (let b = lo; b <= hi; b += 10) bins.push({ b, n: 0 });
  for (const v of s) bins[Math.floor(v / 10) - lo / 10].n++;
  const W = 640, H = 168, pad = { l: 18, r: 18, t: 40, b: 26 };
  const bw = (W - pad.l - pad.r) / bins.length;
  const top = Math.max(...bins.map((x) => x.n));
  const y = (n) => H - pad.b - (n / top) * (H - pad.t - pad.b);
  const xv = (v) => pad.l + ((v - lo) / 10) * bw;
  const bars = bins.map((x, i) => {
    if (!x.n) return '';
    const yy = y(x.n), cls = it.amb != null && x.b + 9 >= it.amb ? 'hist__bar hist__bar--in' : 'hist__bar';
    const h = H - pad.b - yy;
    return `<g class="hist__hit" data-tip="${x.b}–${x.b + 9}: ${fmt(x.n)} peserta"><rect x="${pad.l + i * bw}" y="${pad.t}" width="${bw}" height="${H - pad.t - pad.b}" fill="transparent"/>
      <path class="${cls}" d="M${pad.l + i * bw + 1},${H - pad.b} v${-(h - 4)} q0,-4 4,-4 h${Math.max(0, bw - 10)} q4,0 4,4 v${h - 4} z"/></g>`;
  }).join('');
  const ticks = bins.filter((x, i) => i % Math.ceil(bins.length / 8) === 0)
    .map((x) => `<text class="hist__tick" x="${xv(x.b)}" y="${H - 8}">${x.b}</text>`).join('');
  // label di dua baris berbeda supaya tidak saling tindih; jangkar menyesuaikan tepi
  const marker = (v, cls, label, row) => {
    if (v == null) return '';
    const x = xv(v), anchor = x < 90 ? 'start' : x > W - 90 ? 'end' : 'middle';
    const ly = row ? 30 : 13;
    return `<line class="${cls}" x1="${x}" x2="${x}" y1="${ly + 4}" y2="${H - pad.b}"/><text class="hist__label" x="${x}" y="${ly}" text-anchor="${anchor}">${label}</text>`;
  };
  return `<svg class="hist__svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Sebaran ${fmt(s.length)} nilai, ambang ${it.amb ?? '—'}">
    <line class="hist__base" x1="${pad.l}" x2="${W - pad.r}" y1="${H - pad.b}" y2="${H - pad.b}"/>
    ${bars}${ticks}
    ${marker(it.amb, 'hist__amb', `ambang ${it.amb}`, 0)}
    ${marker(me.total, 'hist__me', `Anda ${me.total}`, 1)}
  </svg>
  <p class="hist__key"><i class="sw sw--in"></i>masuk SKB <i class="sw sw--out"></i>lolos PG, tidak masuk SKB</p>`;
}

function openDetail(it) {
  const me = myScore(), st = status(it, me);
  $('d-amb').innerHTML = `<span>${it.amb != null ? fmt(it.amb) : '—'}</span><small>ambang aman</small>`;
  $('d-eyebrow').textContent = `${it.ins} · ${titleCase(it.jf)}${it.integ ? ' · hasil integrasi SKD+SKB' : ''}`;
  $('d-jab').textContent = it.jab;
  $('d-ins').textContent = it.lok;
  const stEl = $('d-status');
  stEl.hidden = !st;
  if (st) {
    const why = {
      kuota: `Nilai ${me.total} berada di peringkat ${st.rank} dari ${fmt(it.s.length)}: masuk SKB dan masih di dalam kuota ${it.q}.`,
      skb: `Nilai ${me.total} berada di peringkat ${st.rank}: masuk SKB, tetapi di luar kuota ${it.q}. Hasil akhir ditentukan bersama nilai SKB.`,
      bawah: `Nilai ${me.total} kurang ${it.amb - me.total} poin dari ambang ${it.amb}.`,
      buka: 'Tidak ada peserta yang lolos passing grade di formasi ini. Pada 2024, siapa pun yang lolos PG akan masuk SKB.',
      nol: 'Formasi ini tidak punya pelamar pada 2024.',
      pg: `Nilai ini tidak lolos passing grade (${(pgFail(it, me) || []).join(', ')}).`,
    }[st.k];
    stEl.className = `d-status st--${st.k}`;
    stEl.innerHTML = `<b>${esc(st.t)}</b> ${esc(why)}`;
  }
  const facts = it.integ ? [
    ['Kuota', fmt(it.q)], ['Peserta SKB', fmt(it.n)], ['Hadir SKB', fmt(it.hadir)],
    ['Lulus akhir', fmt(it.pl)], ['SKD terendah peserta SKB', it.amb != null ? fmt(it.amb) : '—'], ['SKD tertinggi', it.max != null ? fmt(it.max) : '—'],
  ] : [
    ['Kuota', fmt(it.q)], ['Pelamar', fmt(it.n)], ['Hadir', `${fmt(it.hadir)} (${pct(it.hadir, it.n)}%)`],
    ['Lolos passing grade', `${fmt(it.pg)} (${pct(it.pg, it.hadir)}%)`], ['Masuk SKB (P/L)', fmt(it.pl)],
    ['Pelamar per kursi', it.kursi == null ? '—' : it.kursi.toLocaleString('id-ID', { maximumFractionDigits: 1 })],
    ['Ambang aman', it.amb != null ? fmt(it.amb) : '—'], ['Nilai dalam kuota', it.aman != null ? fmt(it.aman) : '—'],
    ['Tertinggi', it.max != null ? fmt(it.max) : '—'],
  ];
  if (it.skb) {
    const [n, low, high, minPassed] = it.skb;
    const score = (value) => value.toLocaleString('id-ID', { maximumFractionDigits: 3 });
    facts.push(['Peserta dengan nilai SKB', fmt(n)], ['Rentang nilai SKB', `${score(low)}–${score(high)}`]);
    if (minPassed != null) facts.push(['SKB terendah peserta lulus akhir', score(minPassed)]);
  }
  $('d-facts').innerHTML = facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  $('d-hist').innerHTML = hist(it, me);
  const sub = it.sub.every((x) => x != null) ? `Subtes terendah di antara peserta ${it.integ ? 'lulus akhir' : 'SKB'}: TWK <b>${it.sub[0]}</b> · TIU <b>${it.sub[1]}</b> · TKP <b>${it.sub[2]}</b>.` : '';
  const fail = it.fail.some(Boolean) ? ` Gugur passing grade: TWK ${fmt(it.fail[0])}, TIU ${fmt(it.fail[1])}, TKP ${fmt(it.fail[2])} orang.` : '';
  const y23 = it.y23 ? ` ${fmt(it.y23)} peserta SKB memakai nilai SKD 2023.` : '';
  $('d-sub').innerHTML = sub + fail + y23;
  $('d-jr-n').textContent = `(${fmt(it.jr.length)})`;
  $('d-jr').innerHTML = `<div class="jr__r jr__h" role="row"><span role="columnheader">Jurusan</span><span role="columnheader">Pelamar</span><span role="columnheader">${it.integ ? 'Peserta SKB' : 'Lolos PG'}</span><span role="columnheader">${it.integ ? 'Lulus' : 'SKB'}</span></div>` +
    it.jr.map(([j, n, p, l]) => {
      const k = S.D.D.jur[j];
      return `<div class="jr__r${k === S.mine ? ' mine' : ''}" role="row"><span role="cell">${esc(titleCase(k))}</span><span role="cell">${fmt(n)}</span><span role="cell">${fmt(p)}</span><span role="cell">${l ? `<b>${fmt(l)}</b>` : '0'}</span></div>`;
    }).join('');
  const semua = `${parsePendidikan(S.mine).jenjang} ${SEMUA_JURUSAN}`;
  const ped = [...it.ped].sort((a, b) => ((b === S.mine || b === semua) - (a === S.mine || a === semua)) || a.localeCompare(b, 'id'));
  $('d-pool').textContent = `(${fmt(ped.length)})`;
  $('d-jurusan').innerHTML = ped.map((j) => `<li class="${j === S.mine || j === semua ? 'mine' : ''}">${esc(j)}</li>`).join('');
  const link = $('d-2026');
  link.hidden = !it.ins26;
  link.href = `index.html#${new URLSearchParams({ q: it.jab, ins: it.ins26 || '' })}`;
  $('detail').showModal();
  $('detail').querySelector('.detail__inner').scrollTop = 0;
}

/* ------------------------------------------------------------- interaksi */

function markSort() {
  document.querySelectorAll('.sort[data-sort]').forEach((b) => {
    if (b.dataset.sort === S.sort.key) b.setAttribute('aria-sort', S.sort.dir > 0 ? 'ascending' : 'descending');
    else b.removeAttribute('aria-sort');
  });
}

function readScore() {
  const v = (id) => { const x = $(id).value.trim(); return x === '' ? null : Number(x); };
  S.score = { twk: v('s-twk'), tiu: v('s-tiu'), tkp: v('s-tkp'), tot: v('s-tot') };
  const me = myScore();
  if (me.subs) $('s-tot').value = me.total;
  $('s-tot').readOnly = me.subs;
  lsSet(LS.skd, S.score);
}

function bind() {
  for (const [k, id] of [['twk', 's-twk'], ['tiu', 's-tiu'], ['tkp', 's-tkp'], ['tot', 's-tot']]) {
    $(id).value = S.score[k] ?? '';
    let t;
    $(id).addEventListener('input', () => { readScore(); clearTimeout(t); t = setTimeout(rerender, 180); });
  }
  readScore();
  let tq;
  $('f-q').addEventListener('input', (e) => { S.f.q = e.target.value; clearTimeout(tq); tq = setTimeout(rerender, 150); });
  bindIns();
  $('f-jf').addEventListener('change', (e) => { S.f.jf = e.target.value; rerender(); });
  $('f-mine').addEventListener('change', (e) => { S.f.mine = e.target.checked; lsSet(LS.mineOnly, S.f.mine); rerender(); });
  $('f-nol').addEventListener('change', (e) => { S.f.nol = e.target.checked; rerender(); });
  const adv = $('f-adv'), more = $('f-more');
  const small = matchMedia('(max-width: 760px)').matches;
  adv.hidden = small; more.setAttribute('aria-expanded', String(!small));
  more.addEventListener('click', () => { adv.hidden = !adv.hidden; more.setAttribute('aria-expanded', String(!adv.hidden)); });

  document.querySelectorAll('.sort[data-sort]').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.sort;
    S.sort = S.sort.key === k ? { key: k, dir: -S.sort.dir } : { key: k, dir: k === 'jab' || k === 'amb' || k === 'kursi' ? 1 : -1 };
    markSort(); S.limit = PAGE; applyFilters(); renderTable();
  }));
  markSort();

  const rows = $('rows');
  const open = (e) => { const r = e.target.closest('.row'); if (r) openDetail(S.items[+r.dataset.i]); };
  rows.addEventListener('click', open);
  rows.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); } });
  $('more-btn').addEventListener('click', () => { S.limit += PAGE; renderTable(); });
  new IntersectionObserver((es) => { if (es[0].isIntersecting && S.filtered.length > S.limit) { S.limit += PAGE; renderTable(); } }, { root: null, rootMargin: '400px' }).observe($('more'));

  document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
    S.group = b.dataset.group;
    document.querySelectorAll('.seg button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderSummary();
  }));
  $('summary').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    if (S.group === 'ins') { S.f.ins = b.dataset.v; }
    else { S.f.q = b.dataset.v; $('f-q').value = S.f.q; }
    rerender();
    $('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('d-close').addEventListener('click', () => $('detail').close());
  $('detail').addEventListener('click', (e) => { if (e.target === $('detail')) $('detail').close(); });

  // tooltip histogram
  const tip = $('tip');
  document.addEventListener('pointermove', (e) => {
    const g = e.target.closest?.('[data-tip]');
    if (!g) { tip.hidden = true; return; }
    tip.textContent = g.dataset.tip; tip.hidden = false;
    tip.style.left = `${e.clientX}px`; tip.style.top = `${e.clientY - 12}px`;
  });

  // navigasi bawah (ponsel)
  document.querySelectorAll('.bottom-nav button[data-nav]').forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.nav === 'top' ? document.body : $(b.dataset.nav);
    t.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  const navs = [...document.querySelectorAll('.bottom-nav button[data-nav]')];
  addEventListener('scroll', () => {
    if (!matchMedia('(max-width: 760px)').matches) return;
    let cur = navs[0];
    for (const b of navs.slice(1)) if ($(b.dataset.nav).getBoundingClientRect().top < innerHeight * 0.4) cur = b;
    navs.forEach((b) => b.setAttribute('aria-current', String(b === cur)));
  }, { passive: true });
}

async function init() {
  // tautan dari halaman 2026: skd.html#q=<jabatan>&ins=<singkatan instansi>
  const p = new URLSearchParams(location.hash.slice(1));
  if (p.get('q')) { S.f.q = p.get('q'); $('f-q').value = S.f.q; S.f.mine = false; }
  if (p.get('ins')) S.f.ins = p.get('ins');
  bind();
  try {
    const res = await fetch('data/skd2024.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    S.raw = saringD3(await res.json());   // halaman ini hanya menilai formasi D-III
    S.D = decode(S.raw);
    S.items = S.D.items;
  } catch (e) {
    $('rows').innerHTML = `<div class="empty"><b>Data SKD 2024 gagal dimuat</b>${esc(e.message)}. Muat ulang halaman.</div>`;
    return;
  }
  renderAll();
}

init();
