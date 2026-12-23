const topic = 'https://prodota.ru/forum/topic/219717/';

function addImage(result, src) {
  if (!src || !URL.canParse(src, topic)) return;
  const url = new URL(src, topic);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return;
  if (!/\.(jpe?g|png|webp)$/i.test(url.pathname)) return;
  if (/\/(emoticons|emoji|avatars)\/|\/spacer\.png$/i.test(url.pathname)) return;
  if (url.hostname === 'prodota.ru' && !url.pathname.includes('/uploads/')) return;
  if (/(^|\.)radikal\.ru$/i.test(url.hostname)) return;
  result.set(url.host + url.pathname, url.href);
}

// Start near the end most of the time, then widen the search.
function pageOrder(last, random) {
  const recent = Math.min(last, 5);
  const pages = new Set();
  if (random() < 0.1) pages.add(1 + Math.floor(random() * last));
  pages.add(last - Math.floor(random() ** 3 * recent));
  for (let i = 0; i < recent; i++) pages.add(last - i);
  for (let i = 0; i < 3; i++) pages.add(1 + Math.floor(random() * last));
  return [...pages];
}

module.exports = { topic, addImage, pageOrder };
