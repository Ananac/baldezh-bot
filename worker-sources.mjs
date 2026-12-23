import quotes from './quotes.js';
import common from './common.js';
import pictures from './pictures.js';

const { topic, pageOrder, addImage } = pictures;

async function parse(url, parser, timeout = 7000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error('Source HTTP ' + response.status);
  await parser.transform(response).body.pipeTo(new WritableStream());
}

async function textBlocks(url, selector, timeout) {
  const parts = [];
  await parse(url, new HTMLRewriter().on(selector, {
    element() { parts.push(''); },
    text(chunk) { parts[parts.length - 1] += chunk.text; },
  }), timeout);
  return parts.map(t => t.trim().replaceAll('&nbsp;', ' ').replaceAll('&amp;', '&'));
}

async function horoscope(slug) {
  const parts = await textBlocks('https://horo.mail.ru/prediction/' + slug + '/today/', '[itemprop="articleBody"] p');
  const text = parts.join('\n\n');
  if (!text || text.length > 4096) throw new Error('Invalid horoscope');
  return text;
}

export async function readQuote({ url, text, author }) {
  const parts = ['', ''];
  const parser = new HTMLRewriter();
  for (const [index, selector] of [text, author].entries()) {
    let count = 0;
    parser.on(selector, {
      element() { count++; },
      text(chunk) { if (count === 1) parts[index] += chunk.text; },
    });
  }
  await parse(url, parser, 2500);
  return parts.map(part => part.replaceAll('&nbsp;', ' ').replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"').replaceAll('&#039;', "'")
    .replaceAll('&mdash;', '—').replaceAll('&laquo;', '«').replaceAll('&raquo;', '»'));
}

function quote() {
  return quotes.quoteFrom(readQuote);
}

async function primaryRates() {
  const prices = {};
  let pair;
  await parse('https://www.profinance.ru/', new HTMLRewriter()
    .on('tr', { element() { pair = null; } })
    .on('a[href="/chart/usdrub/"]', { element() { pair = 'usd'; } })
    .on('a[href="/chart/eurrub/"]', { element() { pair = 'eur'; } })
    .on('tr > td:nth-child(2)', {
      text(chunk) {
        if (pair) prices[pair] = (prices[pair] || '') + chunk.text.trim();
      },
    }), 3500);
  if (![prices.usd, prices.eur].every(p => /^\d+([.,]\d+)?$/.test(p))) throw new Error('Missing rates');
  return 'Forex\nUSD ' + prices.usd + '\nEuro ' + prices.eur;
}

async function rates() {
  try {
    return await primaryRates();
  } catch {
    const { rub } = JSON.parse(await common.request('https://latest.currency-api.pages.dev/v1/currencies/rub.json'));
    if (![rub?.usd, rub?.eur].every(v => Number.isFinite(v) && v > 0)) throw new Error('Missing rates');
    return 'Forex\nUSD ' + (1 / rub.usd).toFixed(4) + '\nEuro ' + (1 / rub.eur).toFixed(4);
  }
}

export const sources = { ...common, horoscope, rates, quote };

const cache = new Map();
export async function forum(page = 0) {
  const hit = cache.get(page);
  if (hit && hit.expires > Date.now()) return hit.data;
  let last = 0;
  const images = new Map();
  const parser = new HTMLRewriter();
  if (!page) {
    parser.on('[rel="last"], .ipsPagination_last a', {
      element(el) {
        const number = el.getAttribute('data-page') || el.getAttribute('href')?.match(/\/page\/(\d+)/)?.[1];
        if (number) last = Math.max(last, Number(number));
      },
    });
  } else {
    let excluded = 0;
    parser.on('blockquote, .ipsQuote', {
      element(el) {
        excluded++;
        el.onEndTag(() => excluded--);
      },
    }).on('[data-role="commentContent"] img', {
      element(el) {
        if (excluded || /ipsEmoji|ipsEmoticon/.test(el.getAttribute('class'))) return;
        addImage(images, el.getAttribute('data-full-image') || el.getAttribute('data-src') || el.getAttribute('src'));
      },
    });
  }
  await parse(page ? topic + 'page/' + page + '/' : topic, parser, 5000);
  const data = page ? [...images.entries()].reverse() : last;
  if (!data) throw new Error('Missing pagination');
  if (cache.size >= 20) cache.delete(cache.keys().next().value);
  cache.set(page, { data, expires: Date.now() + 120000 });
  return data;
}

// Only download from known image hosts. Never follow a forum link to another origin.
export async function preparePhoto(url) {
  const src = new URL(url);
  if (src.protocol !== 'https:' || src.port || src.username || src.password ||
      !/^(?:r\d+\.yaplakal\.ru|cs\d+\.pikabu\.ru|i\.imgur\.com|prodota\.ru)$/.test(src.hostname)) return url;
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(2800) });
  const type = response.headers.get('content-type')?.split(';')[0];
  const limit = 8 * 1024 * 1024;
  if (!response.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(type) ||
      Number(response.headers.get('content-length')) > limit || !response.body) {
    await response.body?.cancel();
    throw new Error('Invalid image response');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) throw new Error('Image too large');
    chunks.push(chunk);
  }
  if (!size) throw new Error('Empty image');
  return new Blob(chunks, { type });
}

const cooldown = new Map();

export async function prodota(ctx, db, get = forum, random = Math.random) {
  const start = Date.now();
  const failedHosts = new Set();
  const chat = ctx.chat.id;
  const query = (sql, ...args) => db.prepare(sql).bind(chat, ...args);
  const history = await query('SELECT image FROM pictures WHERE chat=? AND (reserved=0 OR reserved>?)',
    Date.now() - 60000).all();
  const seen = new Set(history.results.map(row => row.image));
  const last = await get();
  let attempts = 0;
  let failures = 0;
  for (const page of pageOrder(last, random)) {
    let entries;
    try {
      entries = await get(page);
    } catch (error) {
      if (++failures >= 2) throw error;
      continue;
    }
    const options = entries.filter(([key]) => !seen.has(key));
    while (options.length && Date.now() - start < 16000) {
      const [[key, url]] = options.splice(Math.floor(random() ** 2 * options.length), 1);
      const host = new URL(url).hostname;
      if (failedHosts.has(host) || cooldown.get(host) > Date.now()) continue;
      seen.add(key);
      const now = Date.now();
      // A unique row reserves the image across Worker instances until Telegram replies.
      const claim = await query('INSERT INTO pictures(chat,image,reserved) VALUES(?,?,?) ' +
        'ON CONFLICT(chat,image) DO UPDATE SET reserved=excluded.reserved WHERE reserved BETWEEN 1 AND ?',
        key, now, now - 60000).run();
      if (!claim.meta.changes) continue;
      let photo;
      try {
        photo = await preparePhoto(url);
        await ctx.replyWithPhoto(photo);
      } catch (error) {
        console.warn('pd', photo ? 'telegram' : 'download', host, error.name, error.code);
        if (!photo && error.name === 'TimeoutError') {
          if (cooldown.size >= 50) cooldown.delete(cooldown.keys().next().value);
          cooldown.set(host, Date.now() + 120000);
        }
        // A timed-out Telegram request may already have delivered the photo.
        if (photo && error.name === 'TimeoutError') throw error;
        await query('DELETE FROM pictures WHERE chat=? AND image=? AND reserved=?', key, now).run();
        if (photo && error.code !== 400) throw error;
        if (++attempts >= 6) throw error;
        failedHosts.add(host);
        continue;
      }
      await db.batch([
        query('UPDATE pictures SET reserved=0 WHERE chat=? AND image=?', key),
        query('DELETE FROM pictures WHERE chat=? AND id <= (SELECT id FROM pictures WHERE chat=? ' +
          'ORDER BY id DESC LIMIT 1 OFFSET 500)', chat),
      ]);
      console.log('pd sent', page, host, Date.now() - start, 'ms');
      return;
    }
    if (Date.now() - start >= 16000) break;
  }
  throw new Error('No unseen photos');
}
