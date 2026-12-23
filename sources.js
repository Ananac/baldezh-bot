const { quoteFrom } = require('./quotes');
const { parse } = require('node-html-parser');
const { request, sign, meme } = require('./common');

function parseRates(html) {
  const rates = {};
  for (const row of parse(html).querySelectorAll('tr')) {
    const cells = row.children.filter(cell => cell.tagName === 'TD');
    if (cells.length < 2) continue;
    const pair = cells[0].textContent.replace(/\s/g, '').toUpperCase();
    const price = cells[1].textContent.trim();
    if (/^(USD|EUR)\/RUB$/.test(pair) && /^\d+([.,]\d+)?$/.test(price)) {
      rates[pair] ??= price;
    }
  }
  if (!rates['USD/RUB'] || !rates['EUR/RUB']) throw new Error('Missing Forex rates');
  return 'Forex\nUSD ' + rates['USD/RUB'] + '\nEuro ' + rates['EUR/RUB'];
}

async function horoscope(slug) {
  const root = parse(await request('https://horo.mail.ru/prediction/' + slug + '/today/'));
  const text = root.querySelectorAll('[itemprop="articleBody"] p').map(el => el.textContent.trim()).join('\n\n');
  if (!text || text.length > 4096) throw new Error('Invalid horoscope');
  return text;
}

function quote() {
  return quoteFrom(async ({ url, text, author }) => {
    const root = parse(await request(url, 2500));
    return [root.querySelector(text)?.textContent, root.querySelector(author)?.textContent];
  });
}

module.exports = {
  request, parseRates, sign, horoscope, quote, meme,
  rates: async () => parseRates(await request('https://www.profinance.ru/')),
};
