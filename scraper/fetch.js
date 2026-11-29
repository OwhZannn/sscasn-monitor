import { readFile } from 'node:fs/promises';

export const API_URL = 'https://api-rekrutmen.bkn.go.id/portal/api/spf';

// SSCASN_FILE: pakai berkas JSON lokal (untuk uji tanpa memanggil API).
export async function fetchFormasi({ url = API_URL, file = process.env.SSCASN_FILE, retries = 1 } = {}) {
  const json = file ? JSON.parse(await readFile(file, 'utf8')) : await fetchJson(url, retries);
  if (!json || json.error !== false || !Array.isArray(json.data)) {
    throw new Error(`Respons API tidak sesuai: ${json?.message ?? 'format tidak dikenal'}`);
  }
  if (json.data.length === 0) throw new Error('API mengembalikan 0 formasi');
  return json.data;
}

async function fetchJson(url, retries) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          accept: 'application/json',
          'user-agent': 'sscasn-personal-monitor/2.0 (pemantau formasi pribadi, 1 request/15 menit)',
        },
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (attempt >= retries) throw new Error(`Gagal mengambil API SSCASN: ${e.message}`);
      await new Promise((r) => setTimeout(r, 10_000));
    }
  }
}
