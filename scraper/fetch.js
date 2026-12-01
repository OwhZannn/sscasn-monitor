import { readFile } from 'node:fs/promises';

// Sama dengan portal: daftar event di /event, lalu formasi tiap event di /spf/{event_id}.
// (Alamat lama /spf tanpa id sudah tidak ada: gateway BKN menjawab 404 "Cannot GET /api/spf".)
export const API_BASE = 'https://api-rekrutmen.bkn.go.id/portal/api';

const HEADERS = {
  accept: 'application/json',
  'user-agent': 'sscasn-personal-monitor/2.0 (pemantau formasi pribadi, 1 request/15 menit)',
};

// SSCASN_FILE: pakai berkas JSON lokal (untuk uji tanpa memanggil API). Isinya {data:[...]}.
export async function fetchFormasi({ base = API_BASE, file = process.env.SSCASN_FILE, retries = 2 } = {}) {
  if (file) return unwrap(JSON.parse(await readFile(file, 'utf8')));

  const events = unwrap(await fetchJson(`${base}/event`, retries, 30_000)).filter((e) => e?.event_id);
  if (events.length === 0) throw new Error('Daftar event kosong');

  // Satu per satu, dan gagal total jika salah satu event gagal: hasil parsial akan terbaca
  // sebagai ribuan "formasi hilang" pada perbandingan berikutnya.
  const rows = [];
  for (const ev of events) {
    const part = unwrap(await fetchJson(`${base}/spf/${encodeURIComponent(ev.event_id)}`, retries, 120_000), true);
    for (const r of part) rows.push(r);
  }
  if (rows.length === 0) throw new Error('API mengembalikan 0 formasi');
  return rows;
}

function unwrap(json, allowEmpty = false) {
  if (!json || json.error !== false || !Array.isArray(json.data)) {
    throw new Error(`Respons API tidak sesuai: ${json?.message ?? 'format tidak dikenal'}`);
  }
  if (!allowEmpty && json.data.length === 0) throw new Error('API mengembalikan data kosong');
  return json.data;
}

async function fetchJson(url, retries, timeoutMs) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (attempt >= retries) throw new Error(`Gagal mengambil ${url.replace(API_BASE, '')}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 10_000));
    }
  }
}
