const { parse } = require('node-html-parser');
const { mkdir, readFile, writeFile, rename } = require('node:fs/promises');
const path = require('node:path');
const { request } = require('./sources');

const { topic, addImage, pageOrder } = require('./pictures');

function lastPage(html) {
  const pages = parse(html).querySelectorAll('[rel="last"], .ipsPagination_last a').map(el =>
    Number(el.getAttribute('data-page') || el.getAttribute('href')?.match(/\/page\/(\d+)/)?.[1])
  ).filter(Number.isSafeInteger);
  if (!pages.length) throw new Error('Missing Prodota pagination');
  return Math.max(...pages);
}

function images(html) {
  const root = parse(html);
  const result = new Map();
  const selector = root.querySelector('[data-role="commentContent"]')
    ? '[data-role="commentContent"] img' : 'article .ipsType_richText:not(.ipsSignature) img';
  for (const img of root.querySelectorAll(selector)) {
    if (img.closest('blockquote, .ipsQuote, .ipsEmoji, .ipsEmoticon')) continue;
    const src = img.getAttribute('data-full-image') || img.getAttribute('data-src') || img.getAttribute('src');
    addImage(result, src);
  }
  return [...result.entries()].reverse();
}

function createProdota({ directory = process.env.PD_HISTORY_DIR || path.join(__dirname, 'data'),
                         get = request, random = Math.random } = {}) {
  const pending = new Map();
  const cache = new Map();
  const unavailable = new Map();

  async function cached(url, parse) {
    const entry = cache.get(url);
    if (entry && entry.expires > Date.now()) return entry.value;
    const value = await get(url, 5000).then(parse);
    if (cache.size >= 30) cache.delete(cache.keys().next().value);
    cache.set(url, { value, expires: Date.now() + 120000 });
    return value;
  }

  async function send(ctx) {
    await mkdir(directory, { recursive: true });
    const file = path.join(directory, String(ctx.chat.id) + '.json');
    let history = [];
    try {
      history = JSON.parse(await readFile(file, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const seen = new Set(history);
    const last = await cached(topic, lastPage);
    let attempts = 0;
    let failures = 0;
    for (const page of pageOrder(last, random)) {
      let candidates;
      try {
        candidates = await cached(topic + 'page/' + page + '/', images);
      } catch (error) {
        if (++failures >= 2) throw error;
        continue;
      }
      candidates = candidates.filter(([key]) => !seen.has(key) && !(unavailable.get(key) > Date.now()));
      while (candidates.length) {
        const index = Math.floor(random() ** 2 * candidates.length);
        const [[key, url]] = candidates.splice(index, 1);
        seen.add(key);
        try {
          await ctx.replyWithPhoto(url);
        } catch (error) {
          if (error.code !== 400) throw error;
          if (unavailable.size >= 500) unavailable.delete(unavailable.keys().next().value);
          unavailable.set(key, Date.now() + 3600000);
          if (++attempts >= 6) throw error;
          continue;
        }
        await writeFile(file + '.tmp', JSON.stringify([...history.slice(-499), key]));
        await rename(file + '.tmp', file);
        return;
      }
    }
    throw new Error('No unseen Prodota photos');
  }

  return async function prodota(ctx) {
    const id = ctx.chat.id;
    const task = (pending.get(id) || Promise.resolve()).catch(() => {}).then(() => send(ctx));
    pending.set(id, task);
    try {
      await task;
    } finally {
      if (pending.get(id) === task) pending.delete(id);
    }
  };
}

module.exports = { topic, images, lastPage, pageOrder, createProdota };
