// Kirim satu pesan percobaan. Gagal dengan jelas (exit 1) kalau token atau chat id salah.
const { TELEGRAM_TOKEN: token, TELEGRAM_CHAT_ID: chat, DASHBOARD_URL: url } = process.env;
if (!token || !chat) {
  console.error('Secret TELEGRAM_TOKEN atau TELEGRAM_CHAT_ID belum diisi di GitHub (Settings → Secrets and variables → Actions).');
  process.exit(1);
}
const text = `✅ Tes Telegram berhasil.\nPantau Formasi CASN akan mengirim kabar ke chat ini saat ada instansi baru, seleksi baru, atau perubahan pada formasi Anda.${url ? `\n\nDashboard: ${url}` : ''}`;
const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
});
const body = await res.json().catch(() => ({}));
if (!res.ok || !body.ok) {
  const hint = res.status === 401 ? 'Token bot salah.'
    : /chat not found/i.test(body.description || '') ? 'Chat ID salah, atau Anda belum menekan Start di bot Anda.'
    : /blocked/i.test(body.description || '') ? 'Bot diblokir oleh akun Anda.' : '';
  console.error(`Telegram menolak (HTTP ${res.status}): ${body.description || 'tanpa keterangan'}. ${hint}`);
  process.exit(1);
}
console.log('Pesan percobaan terkirim.');
