const { quoteFrom } = require('./quotes');
const { load } = require('cheerio');
const { request, sign, meme } = require('./common');

function parseRates(html) {
  const $ = load(html);
  const rates = {};
  $('tr').each((_, row) => {
    const cells = $(row).children('td');
    const pair = cells.first().text().replace(/\s/g, '').toUpperCase();
    const price = cells.eq(1).text().trim();
    if (/^(USD|EUR)\/RUB$/.test(pair) && /^\d+([.,]\d+)?$/.test(price)) {
      rates[pair] ??= price;
    }
  });
  if (!rates['USD/RUB'] || !rates['EUR/RUB']) throw new Error('Missing Forex rates');
  return 'Forex\nUSD ' + rates['USD/RUB'] + '\nEuro ' + rates['EUR/RUB'];
}

async function horoscope(slug) {
  const $ = load(await request('https://horo.mail.ru/prediction/' + slug + '/today/'));
  const text = $('[itemprop="articleBody"] p').map((_, el) => $(el).text().trim()).get().join('\n\n');
  if (!text || text.length > 4096) throw new Error('Invalid horoscope');
  return text;
}

function quote() {
  return quoteFrom(async ({ url, text, author }) => {
    const $ = load(await request(url, 2500));
    return [$(text).first().text(), $(author).first().text()];
  });
}

module.exports = {
  request, parseRates, sign, horoscope, quote, meme,
  rates: async () => parseRates(await request('https://www.profinance.ru/')),
};
