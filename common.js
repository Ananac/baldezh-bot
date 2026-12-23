async function request(url, timeout = 8000) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.text();
}

const signs = new Map();
for (const [slug, names] of Object.entries({
  aries: 'овен', taurus: 'телець телец', gemini: 'близнюки близнята близнецы',
  cancer: 'рак', leo: 'лев', virgo: 'діва дева', libra: 'терези весы',
  scorpio: 'скорпіон скорпион', sagittarius: 'стрілець стрелец',
  capricorn: 'козоріг козерог', aquarius: 'водолій водолей', pisces: 'риби рыбы',
})) {
  for (const name of names.split(' ')) signs.set(name, slug);
}

function sign(word = '') {
  return signs.get(word.toLowerCase().replaceAll('i', 'і'));
}

const quotes = [
  'Краткость — сестра таланта.\n\nАнтон Чехов',
  'Мы все учились понемногу чему-нибудь и как-нибудь.\n\nАлександр Пушкин',
  'Счастливые часов не наблюдают.\n\nАлександр Грибоедов',
  'А ларчик просто открывался.\n\nИван Крылов',
  'Привычка свыше нам дана: замена счастию она.\n\nАлександр Пушкин',
  'Человек — это звучит гордо!\n\nМаксим Горький',
];
async function meme(ctx) {
  const { url, title } = JSON.parse(await request('https://meme-api.com/gimme/dankmemes'));
  if (!/^https:\/\//i.test(url) || !title) throw new Error('Invalid meme');
  if (/\.gif($|\?)/i.test(url)) return ctx.replyWithAnimation(url, { caption: title });
  return ctx.replyWithPhoto(url, { caption: title });
}

module.exports = { request, sign, quotes, meme };
