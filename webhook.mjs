const { TOKEN, WEBHOOK_SECRET, BOT_USERNAME } = process.env;
const base = 'https://baldezh-bot.6ananas9.workers.dev';
const url = base + '/telegram';

async function call(method, data = {}) {
  const res = await fetch('https://api.telegram.org/bot' + TOKEN + '/' + method, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(method + ' failed: ' + res.status);
  return json.result;
}

async function setup() {
  if (!TOKEN || !WEBHOOK_SECRET || !BOT_USERNAME) throw new Error('Missing secrets');
  if ((await call('getMe')).username !== BOT_USERNAME) throw new Error('Unexpected bot');
  const current = await call('getWebhookInfo');
  if (current.url && current.url !== url) throw new Error('A different webhook is active');
  for (const [path, auth, expected] of [['/telegram', false, 403], ['/telegram', true, 200], ['/check/bot', true, 404]]) {
    const res = await fetch(base + path, {
      method: 'POST', redirect: 'error', body: '{}', signal: AbortSignal.timeout(10000),
      headers: auth ? { 'X-Telegram-Bot-Api-Secret-Token': WEBHOOK_SECRET } : {},
    });
    console.log(path, auth, res.status);
    if (res.status !== expected) throw new Error('Unexpected Worker response');
  }
  await call('setWebhook', { url, secret_token: WEBHOOK_SECRET, allowed_updates: ['message'], drop_pending_updates: false });
  const info = await call('getWebhookInfo');
  if (info.url !== url) throw new Error('Webhook verification failed');
  console.log(BOT_USERNAME, info.url, info.pending_update_count, info.allowed_updates);
}

setup().catch(error => {
  console.error(error.message.replaceAll(TOKEN || 'TOKEN', '***').replaceAll(WEBHOOK_SECRET || 'SECRET', '***'));
  process.exitCode = 1;
});
