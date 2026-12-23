const { quotes } = require('./common');

const providers = [
  {
    name: 'Socratify', url: 'https://socratify.net/quotes/random',
    text: '.b-quote__text', author: '.b-quote__category a',
  },
  {
    name: 'RandStuff', url: 'https://randstuff.ru/saying/',
    text: '#saying td', author: '#saying .author', nested: true,
  },
];

function formatQuote({ nested }, [text, author]) {
  text = text?.trim();
  author = author?.trim();
  if (!text || !author) throw new Error('Missing quote or author');
  if (nested && text.endsWith(author)) text = text.slice(0, -author.length).trim();
  author = author.replace(/^[—–-]\s*/, '').replace(/,\s*[\d\s]+цитат[аы]?$/iu, '').trim();
  const result = text + '\n\n' + author;
  if (!author || !/[а-яё]/i.test(text) || result.length > 4096) throw new Error('Invalid quote');
  return result;
}

async function quoteFrom(read) {
  for (const provider of providers) {
    try {
      return formatQuote(provider, await read(provider));
    } catch {
      console.warn(provider.name + ' unavailable');
    }
  }
  return quotes[Math.floor(Math.random() * quotes.length)];
}

module.exports = { providers, formatQuote, quoteFrom };
