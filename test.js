const test = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, mkdtempSync } = require('node:fs');
const path = require('node:path');
const { Telegraf } = require('telegraf');
const { register, countdown } = require('./index');
const { images, lastPage, pageOrder, createProdota, topic } = require('./prodota');
const { parseRates, sign } = require('./sources');
const { help, flex, characters } = require('./texts');

function chat(random = () => 0) {
  const calls = [];
  const bot = register(new Telegraf('test'), {
    random, wait: async ms => assert.equal(ms, 3000),
    prodota: async () => calls.push(['pd']),
  });
  bot.botInfo = { id: 1, username: 'test_bot' };
  for (const method of ['reply', 'replyWithPhoto', 'replyWithSticker']) {
    bot.context[method] = async (...args) => calls.push([method, ...args]);
  }
  return async text => {
    calls.length = 0;
    const entities = text.startsWith('/') ? [{ type: 'bot_command', offset: 0, length: text.length }] : [];
    await bot.handleUpdate({ update_id: 1, message: { text, entities, chat: { id: 42 } } });
    return calls[0];
  };
}

test('original replies and triggers', async () => {
  const send = chat();
  for (const [text, reply] of [
    ['/start', 'Дарова!'], ['/help', help], ['Покеда!', 'До свидания'],
    ['до свидания', 'Покеда'], ['Извините', 'Извинил'], ['Да?', 'да'], ['флекс', flex],
  ]) assert.deepEqual(await send(text), ['reply', reply]);
  assert.ok(flex.length <= 4096);
  for (const text of ['Когда?', 'А КУДА?!', 'Правда?']) assert.deepEqual(await send(text), ['reply', 'да']);
  for (const text of ['вирус', 'Айти', 'Когда', 'апдейт', 'да']) assert.equal(await send(text), undefined);
  assert.deepEqual(await send('кинь ПД!'), ['pd']);
  for (const text of ['гироскоп', 'Quakoosha', 'да']) {
    assert.equal((await chat(() => 0.99)(text))[0], 'replyWithSticker');
  }
  for (const text of ['маргинал', 'каво']) assert.ok(existsSync((await send(text))[1].source));
});

test('all images and Naruto captions are reachable', async () => {
  let value = 0;
  const send = chat(() => value);
  for (const [trigger, count] of [['Кто я из Наруто', 27], ['Какой я гендер', 64]]) {
    for (let i = 0; i < count; i++) {
      value = i / count;
      const [, photo, options] = await send(trigger);
      assert.equal(path.basename(photo.source), (i + 1) + '.jpg');
      assert.ok(existsSync(photo.source));
      if (count === 27) assert.equal(options.caption, characters[i]);
    }
  }
});

test('calendar days and declension', () => {
  const now = new Date(2026, 0, 2, 23);
  for (const [day, value] of [['01', '-1 день'], ['02', '0 дней'], ['03', '1 день'], ['05', '3 дня'], ['13', '11 дней']]) {
    assert.equal(countdown('Артем', '2026-01-' + day, now), 'Артем вернется в Коноху через ' + value);
  }
  assert.throws(() => countdown('Денис', '2026-02-31'));
  assert.equal(countdown('Денис', '2025-12-30', now), 'Денис вернется в Коноху через -3 дня');
});

test('zodiac variants and currency pairs independent of table order', () => {
  for (const word of ['ДIВА', 'Діва', 'дева']) assert.equal(sign(word), 'virgo');
  assert.equal(sign('Стрілець'), 'sagittarius');
  assert.equal(parseRates('<table><tr><td>EUR/RUB</td><td>90</td></tr>' +
    '<tr><td><a>USD/RUB</a></td><td>80.2</td></tr></table>'), 'Forex\nUSD 80.2\nEuro 90');
  assert.throws(() => parseRates('<html></html>'));
});

const pagination = '<link rel="last" href="' + topic + 'page/1506/">';
const posts = '<div data-role="commentContent"><img src="/forum/uploads/x.jpg">' +
  '<img src="/forum/uploads/emoticons/s.png"><blockquote><img src="/forum/uploads/q.jpg"></blockquote>' +
  '<img data-src="//img.example/a.png?1" src="/spacer.png"><img src="https://img.example/a.png?2"></div>';

test('Prodota pagination, valid page range and photos only', () => {
  assert.equal(lastPage(pagination), 1506);
  assert.equal(pageOrder(1506, () => 0.2)[0], 1506);
  assert.equal(pageOrder(1506, () => 0)[0], 1);
  assert.deepEqual(pageOrder(1, () => 0.8), [1]);
  assert.deepEqual(images(posts).map(([, url]) => url),
    ['https://img.example/a.png?2', 'https://prodota.ru/forum/uploads/x.jpg']);
});

test('Prodota serializes requests and remembers successful sends per chat across restarts', async () => {
  const directory = mkdtempSync(path.join(require('node:os').tmpdir(), 'pd-test-'));
  const create = () => createProdota({ directory, random: () => 0.2,
    get: async url => url === topic ? pagination : posts });
  const sent = [];
  const ctx = { chat: { id: 1 }, replyWithPhoto: async url => sent.push(url) };
  const send = create();
  await Promise.all([send(ctx), send(ctx)]);
  assert.equal(new Set(sent).size, 2);
  await assert.rejects(create()(ctx), /No unseen/);
  await create()({ ...ctx, chat: { id: 2 } });
  assert.equal(sent[0], sent[2]);
  await send({ chat: { id: 3 }, replyWithPhoto: async url => {
    if (url === sent[0]) throw Object.assign(new Error(), { code: 400 });
    sent.push(url);
  } });
  assert.equal(sent[3], sent[1]);
  await create()({ ...ctx, chat: { id: 3 } });
  assert.equal(sent[4], sent[0]);
});

test('Worker dispatches webhook commands, private assets and group topics', async t => {
  const { handle, default: worker } = await import('./worker.mjs');
  const replies = [];
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    replies.push([url.split('/').pop(), body instanceof FormData ? Object.fromEntries(body) : JSON.parse(body)]);
    return Response.json({ ok: true, result: {} });
  });
  const env = { TOKEN: 'test', BOT_USERNAME: 'test_bot',
    ASSETS: { fetch: async url => new Response(new URL(url).pathname) } };
  const send = text => handle(env, { chat: { id: 5 }, text, is_topic_message: true, message_thread_id: 3 });
  await send('/start@another_bot');
  await send('Айти');
  await send('вирус');
  await send('/start@test_bot');
  await send('каво');
  assert.equal(replies.length, 2);
  assert.deepEqual(replies[0], ['sendMessage', { chat_id: 5, message_thread_id: 3, text: 'Дарова!' }]);
  assert.equal(replies[1][0], 'sendPhoto');
  assert.equal(await replies[1][1].photo.text(), '/kavo.jpg');
  assert.equal((await worker.fetch(new Request('https://test/telegram', { method: 'POST' }), env)).status, 403);
});

test('Стетхем preserves the format and falls back on missing authors', async t => {
  const { quoteFrom, formatQuote, providers } = require('./quotes');
  t.mock.method(console, 'warn', () => {});
  const quote = await quoteFrom(async provider => provider.name === 'Socratify'
    ? ['Без автора', ''] : ['Пример цитаты— Автор', '— Автор']);
  assert.equal(quote, 'Пример цитаты\n\nАвтор');
  assert.throws(() => formatQuote(providers[0], ['English only', 'Author']));
  assert.throws(() => formatQuote(providers[0], ['Я'.repeat(4096), 'Автор']));
  assert.ok(require('./common').quotes.includes(await quoteFrom(async () => { throw Error(); })));
  t.mock.method(globalThis, 'fetch', async () => new Response(
    '<h1 class="b-quote__text">Новая цитата</h1><h2 class="b-quote__category"><a>Автор,\n <small>2&nbsp;830 цитат</small></a></h2>'));
  assert.deepEqual(await chat()('Стетхем'), ['reply', 'Новая цитата\n\nАвтор']);
});

test('pd retries another host after download timeout and uploads a file', async t => {
  const { prodota, preparePhoto } = await import('./worker-sources.mjs');
  const calls = [];
  t.mock.method(console, 'warn', () => {});
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'manual');
    calls.push(url);
    if (calls.length === 1) throw new DOMException('Timeout', 'TimeoutError');
    return new Response('photo', { headers: { 'content-type': 'image/jpeg' } });
  });
  const unknown = 'https://i.imgur.com.example.org/a.jpg';
  assert.equal(await preparePhoto(unknown), unknown);
  const db = { prepare: () => ({ bind: () => ({
    all: async () => ({ results: [] }), run: async () => ({ meta: { changes: 1 } }),
  }) }), batch: async () => {} };
  const sent = [];
  const entries = [['a', 'https://r00.yaplakal.ru/1.jpg'], ['b', 'https://r00.yaplakal.ru/2.jpg'],
    ['c', 'https://cs2.pikabu.ru/3.jpg']];
  await prodota({ chat: { id: 1 }, replyWithPhoto: async photo => sent.push(photo) },
    db, async page => page ? entries : 1, () => 0.2);
  assert.equal(calls.length, 2);
  assert.equal(sent.length, 1);
  assert.equal(await sent[0].text(), 'photo');
});
