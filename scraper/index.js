import { mkdir, readFile, writeFile, appendFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchFormasi } from './fetch.js';
import { toSnapshotRow, buildPublicData, dataHash } from './transform.js';
import { diff } from './diff.js';
import { telegram, buildMessage } from './notify.js';
import { accepts } from '../web/pendidikan.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const STATE_DIR = process.env.STATE_DIR || join(HERE, 'state');
const DATA_DIR = process.env.DATA_DIR || join(HERE, '..', 'web', 'data');
const DEFAULT_JURUSAN = process.env.MY_JURUSAN || 'D-III TEKNOLOGI KOMPUTER';
const HISTORY_MAX = 300;
// v2: BKN memindahkan data ke /spf/{event_id} (per event); isinya jauh lebih banyak dari snapshot lama.
const SUMBER_DATA = 'v2';
const ALERT_COOLDOWN_MS = 6 * 3600_000;
// Hanya jenis pengadaan ini yang dipantau (pisahkan dengan koma; kosongkan untuk semua).
const PENGADAAN = (process.env.PENGADAAN ?? 'CPNS').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return fallback; }
}

async function firestore() {
  const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!sa) return null;
  const { default: admin } = await import('firebase-admin');
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(sa)) });
  return { db: admin.firestore(), FieldValue: admin.firestore.FieldValue };
}

async function main() {
  const now = new Date().toISOString();
  await mkdir(STATE_DIR, { recursive: true });
  await mkdir(DATA_DIR, { recursive: true });

  const filterKey = PENGADAAN.join(',');
  // Naikkan SUMBER_DATA bila cara mengambil/mengenali formasi berubah: run berikutnya jadi baseline diam-diam.
  const stateKey = `${filterKey}|${SUMBER_DATA}`;
  let state = await readJson(join(STATE_DIR, 'state.json'), null);
  // Snapshot lama dibuat dengan saringan lain: mulai dari baseline baru supaya tidak muncul ribuan "formasi dihapus".
  if (!state || state.filter !== stateKey) state = { hash: null, updatedAt: null, rows: {}, firstSeen: { ins: {}, ev: {} } };
  const history = await readJson(join(STATE_DIR, 'changes.json'), []);

  const all = await fetchFormasi();
  const raw = PENGADAAN.length ? all.filter((r) => PENGADAAN.includes(String(r.jenis_pengadaan).toUpperCase())) : all;
  if (!raw.length) throw new Error(`Tidak ada formasi dengan jenis pengadaan ${filterKey || '(semua)'}; periksa PENGADAAN atau format API.`);
  const hash = dataHash(raw);
  const curr = Object.fromEntries(raw.map((r) => [r.id, toSnapshotRow(r)]));
  const baseline = Object.keys(state.rows).length === 0;

  // Catat kapan instansi/event pertama kali terlihat (null = sudah ada sejak baseline).
  const firstSeen = state.firstSeen;
  for (const r of Object.values(curr)) {
    if (!(r.ins in firstSeen.ins)) firstSeen.ins[r.ins] = baseline ? null : now;
    if (!(r.ev in firstSeen.ev)) firstSeen.ev[r.ev] = baseline ? null : now;
  }

  const changes = diff(state.rows, curr, now);
  const changed = baseline || hash !== state.hash;
  const updatedAt = changed ? now : state.updatedAt;
  console.log(`Pengadaan ${filterKey || 'semua'}: ${raw.length} dari ${all.length} formasi`);
  console.log(`Formasi: ${raw.length} · hash ${hash} · ${baseline ? 'baseline' : `${changes.length} perubahan`}`);

  const allHistory = [...changes, ...history].slice(0, HISTORY_MAX);
  const activeIns = new Set(Object.values(curr).map((r) => r.ins));
  const activeEv = new Set(Object.values(curr).map((r) => r.ev));
  const publicFirstSeen = {
    ins: Object.fromEntries(Object.entries(firstSeen.ins).filter(([k]) => activeIns.has(k))),
    ev: Object.fromEntries(Object.entries(firstSeen.ev).filter(([k]) => activeEv.has(k))),
  };

  if (changed) {
    await writeFile(join(DATA_DIR, 'formasi.json'), JSON.stringify(buildPublicData(raw, { firstSeen: publicFirstSeen, updatedAt })));
    await writeFile(join(DATA_DIR, 'changes.json'), JSON.stringify(allHistory));
  }
  const meta = { hash, updatedAt, checkedAt: now, total: raw.length,
    instansiBaru: changes.filter((c) => c.type === 'instansi_baru').map((c) => c.ins) };
  await writeFile(join(DATA_DIR, 'meta.json'), JSON.stringify(meta));
  await writeFile(join(STATE_DIR, 'state.json'), JSON.stringify({ hash, updatedAt, rows: curr, firstSeen, filter: stateKey }));
  await writeFile(join(STATE_DIR, 'changes.json'), JSON.stringify(allHistory));
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);

  // Firestore: sinyal realtime untuk dashboard + baca pengaturan pemilik.
  const fs = await firestore();
  let owner = {};
  if (fs) {
    await fs.db.doc('meta/latest').set({ ...meta, writtenAt: fs.FieldValue.serverTimestamp() });
    owner = (await fs.db.doc('config/owner').get()).data() ?? {};
  }

  if (changes.length) {
    const jurusan = owner.jurusan || DEFAULT_JURUSAN;
    const byId = new Map(raw.map((r) => [r.id, r]));
    const text = buildMessage(changes, {
      jurusan,
      bookmarks: owner.bookmarks ?? [],
      cocokInstansi: (ins) => raw.filter((r) => r.instansi === ins && accepts(r.nama_pendidikan, jurusan)).length,
      cocokFormasi: (id) => accepts(byId.get(id)?.nama_pendidikan, jurusan),
      dashboardUrl: process.env.DASHBOARD_URL,
    });
    if (text) await telegram(text);
  }

  // Pulih setelah gagal: kabari sekali, lalu reset penanda error.
  const alertFile = join(STATE_DIR, 'alert.json');
  if (await readJson(alertFile, null)) {
    await rm(alertFile, { force: true });
    await telegram(`✅ Pemantau SSCASN pulih: ${raw.length.toLocaleString('id-ID')} formasi terbaca lagi.`).catch(() => {});
  }
}

main().catch(async (e) => {
  console.error(e);
  // Satu pesan per rangkaian kegagalan (ulang tiap 6 jam), bukan tiap 15 menit.
  try {
    const alertFile = join(STATE_DIR, 'alert.json');
    const last = await readJson(alertFile, null);
    if (!last || Date.now() - last.at > ALERT_COOLDOWN_MS) {
      await mkdir(STATE_DIR, { recursive: true });
      await writeFile(alertFile, JSON.stringify({ at: Date.now() }));
      await telegram(`⚠️ Pemantau SSCASN gagal: ${e.message}\nKegagalan berikutnya tidak dikabarkan lagi sampai pulih (atau 6 jam).`);
    }
  } catch {}
  process.exit(1);
});
