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

export async function prodota(ctx, db, get = forum, random = Math.random) {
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
    while (options.length) {
      const [[key, url]] = options.splice(Math.floor(random() ** 2 * options.length), 1);
      seen.add(key);
      const now = Date.now();
      // A unique row reserves the image across Worker instances until Telegram replies.
      const claim = await query('INSERT INTO pictures(chat,image,reserved) VALUES(?,?,?) ' +
        'ON CONFLICT(chat,image) DO UPDATE SET reserved=excluded.reserved WHERE reserved BETWEEN 1 AND ?',
        key, now, now - 60000).run();
      if (!claim.meta.changes) continue;
      try {
        await ctx.replyWithPhoto(url);
      } catch (error) {
        await query('DELETE FROM pictures WHERE chat=? AND image=? AND reserved=?', key, now).run();
        if (error.code !== 400 || ++attempts >= 6) throw error;
        continue;
      }
      await db.batch([
        query('UPDATE pictures SET reserved=0 WHERE chat=? AND image=?', key),
        query('DELETE FROM pictures WHERE chat=? AND id <= (SELECT id FROM pictures WHERE chat=? ' +
          'ORDER BY id DESC LIMIT 1 OFFSET 500)', chat),
      ]);
      return;
    }
  }
  throw new Error('No unseen photos');
}
