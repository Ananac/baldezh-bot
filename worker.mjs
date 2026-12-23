import handlers from './commands.js';
import { sources, prodota } from './worker-sources.mjs';

export async function telegram(env, method, body) {
  const response = await fetch('https://api.telegram.org/bot' + env.TOKEN + '/' + method, {
    method: 'POST', signal: AbortSignal.timeout(10000),
    ...(body instanceof FormData ? { body } : {
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }),
  });
  const data = await response.json();
  if (!data.ok) throw Object.assign(new Error(method), { code: data.error_code });
  return data.result;
}

function context(env, message) {
  const { chat, message_thread_id } = message;
  const target = { chat_id: chat.id };
  if (message.is_topic_message) target.message_thread_id = message_thread_id;
  const send = (method, params) => telegram(env, method, { ...target, ...params });
  return {
    chat,
    reply: text => send('sendMessage', { text }),
    replyWithSticker: sticker => send('sendSticker', { sticker }),
    replyWithAnimation: (animation, options) => send('sendAnimation', { animation, ...options }),
    async replyWithPhoto(photo, options) {
      if (typeof photo === 'string') return send('sendPhoto', { photo, ...options });
      if (!(photo instanceof Blob)) {
        const asset = await env.ASSETS.fetch('https://assets.local/' + photo.file);
        if (!asset.ok) throw new Error('Missing asset');
        photo = await asset.blob();
      }
      const form = new FormData();
      for (const [key, value] of Object.entries({ ...target, ...options })) form.set(key, value);
      form.set('photo', photo, 'photo.' + (photo.type.split('/')[1] || 'jpg'));
      return telegram(env, 'sendPhoto', form);
    },
  };
}

export async function handle(env, message) {
  const text = message?.text;
  if (!text || message.from?.is_bot) return;
  const ctx = context(env, message);
  const routes = [];
  const command = name => new RegExp('^/' + name + '(?:@' + env.BOT_USERNAME + ')?(?:\\s|$)', 'i');
  handlers.commands({
    start: fn => routes.push([command('start'), fn]),
    help: fn => routes.push([command('help'), fn]),
    hears: (pattern, fn) => routes.push([pattern, fn]),
  }, {
    random: Math.random, wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
    prodota: ctx => prodota(ctx, env.DB), sources, photo: file => ({ file: file + '.jpg' }), env,
  });
  for (const [pattern, fn] of routes) {
    ctx.match = typeof pattern === 'string' ? text === pattern : pattern.exec(text);
    if (!ctx.match) continue;
    try {
      await fn(ctx);
    } catch (error) {
      console.error('Command failed', error.code || error.name);
      if (error.code !== 403 && error.code !== 429) await ctx.reply('Что-то сломалось');
    }
    break;
  }
}

export function authorized(request, env) {
  const bytes = new TextEncoder();
  const supplied = bytes.encode(request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '');
  const expected = bytes.encode(env.WEBHOOK_SECRET || '');
  return expected.length > 0 && supplied.length === expected.length &&
    crypto.subtle.timingSafeEqual(supplied, expected);
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (path === '/health' && request.method === 'GET') return new Response('OK');
    if (path !== '/telegram' || request.method !== 'POST') return new Response(null, { status: 404 });
    if (!authorized(request, env)) return new Response(null, { status: 403 });
    const update = await request.json().catch(() => null);
    if (!update) return new Response(null, { status: 400 });
    ctx.waitUntil(handle(env, update.message).catch(() => console.error('Update failed')));
    return new Response('OK');
  },
};
