export async function telegram(text) {
  const { TELEGRAM_TOKEN: token, TELEGRAM_CHAT_ID: chat } = process.env;
  if (!token || !chat) {
    console.log('[telegram dilewati: token belum diset]\n' + text);
    return;
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: text.slice(0, 4000), disable_web_page_preview: true }),
  });
  if (!res.ok) console.error('Telegram gagal:', res.status, await res.text());
}

const fmt = (n) => Number(n).toLocaleString('id-ID');

// Pilih perubahan yang relevan untuk pemilik lalu susun pesannya.
// cocok(ins) → jumlah formasi instansi itu yang menerima jurusan saya.
export function buildMessage(changes, { jurusan, bookmarks = [], cocokInstansi, cocokFormasi, dashboardUrl }) {
  const bm = new Set(bookmarks);
  const lines = [];
  for (const c of changes) {
    if (c.type === 'event_baru') {
      lines.push(`📣 Seleksi baru: ${c.ev}\n${fmt(c.n)} formasi · kuota ${fmt(c.q)}`);
    } else if (c.type === 'instansi_baru') {
      const m = cocokInstansi(c.ins);
      lines.push(`🏛️ Instansi baru: ${c.ins}\n${fmt(c.n)} formasi · kuota ${fmt(c.q)} · ${m} cocok untuk ${jurusan}`);
    } else if (c.type === 'formasi_baru' && cocokFormasi(c.id)) {
      lines.push(`🆕 Formasi baru untuk ${jurusan}\n${c.jab} — ${c.ins} (${c.lok}), kuota ${fmt(c.q)}`);
    } else if (bm.has(c.id) && c.type === 'ubah') {
      const detail = c.from === null ? 'berubah' : `${c.from} → ${c.to}`;
      lines.push(`🔔 Formasi tersimpan berubah\n${c.jab} — ${c.ins}\n${c.field}: ${detail}`);
    } else if (bm.has(c.id) && c.type === 'formasi_hilang') {
      lines.push(`⚠️ Formasi tersimpan dihapus dari portal\n${c.jab} — ${c.ins}`);
    }
  }
  if (!lines.length) return null;
  const shown = lines.slice(0, 12);
  const more = lines.length > shown.length ? `\n\n…dan ${lines.length - shown.length} perubahan lain.` : '';
  const link = dashboardUrl ? `\n\nBuka dashboard: ${dashboardUrl}` : '';
  return shown.join('\n\n') + more + link;
}
