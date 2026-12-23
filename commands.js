const { characters, flex, help } = require('./texts');

function countdown(name, date, now = new Date()) {
  const target = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(target) || new Date(target).toISOString().slice(0, 10) !== date) {
    throw new Error('Expected YYYY-MM-DD');
  }
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = (target - today) / 86400000;
  const unit = { one: 'день', few: 'дня', many: 'дней' }[new Intl.PluralRules('ru').select(days)];
  return name + ' вернется в Коноху через ' + days + ' ' + unit;
}

function phrase(text) {
  return new RegExp('(?<![\\p{L}\\p{N}_])' + text + '(?![\\p{L}\\p{N}_])', 'iu');
}

function commands(bot, { random, wait, prodota, sources, photo, env }) {
  bot.start(ctx => ctx.reply('Дарова!'));
  bot.help(ctx => ctx.reply(help));
  bot.hears(phrase('кто я из наруто'), ctx => {
    const index = Math.floor(random() * characters.length);
    return ctx.replyWithPhoto(photo(index + 1), { caption: characters[index] });
  });
  bot.hears(phrase('какой я гендер'), ctx =>
    ctx.replyWithPhoto(photo('g/' + (1 + Math.floor(random() * 64)))));
  bot.hears(phrase('артом'), ctx =>
    ctx.reply(countdown('Артем', env.ARTEM_RETURN || '2021-11-10')));
  bot.hears(phrase('донис'), ctx =>
    ctx.reply(countdown('Денис', env.DENIS_RETURN || '2019-09-03')));
  bot.hears(phrase('дайте мем'), sources.meme);
  bot.hears(phrase('пд'), prodota);
  bot.hears(phrase('стетхем'), async ctx => ctx.reply(await sources.quote()));
  bot.hears(phrase('stonks'), async ctx => ctx.reply(await sources.rates()));
  bot.hears(/(?<![\p{L}\p{N}_])гироскоп(?![\p{L}\p{N}_])(?:\s+(\p{L}+))?/iu, async ctx => {
    const slug = sources.sign(ctx.match[1]);
    if (!slug) return ctx.replyWithSticker('CAADAgADUgADq1fEC5C5TuFnWpzfFgQ');
    return ctx.reply(await sources.horoscope(slug));
  });
  bot.hears(phrase('покеда'), ctx => ctx.reply('До свидания'));
  bot.hears(phrase('до свидания'), ctx => ctx.reply('Покеда'));
  bot.hears(phrase('Quakoosha'), ctx => ctx.replyWithSticker('CAADBAADQAADL9_4CQr9fwscIkInFgQ'));
  bot.hears(phrase('маргинал'), ctx => ctx.replyWithPhoto(photo('marginal')));
  bot.hears(/да\?/i, async ctx => {
    await wait(3000);
    return ctx.reply('да');
  });
  bot.hears('да', ctx => {
    if (random() > 0.7) {
      return ctx.replyWithSticker('CAACAgIAAxkBAAEBotVfxMZywJ3eK2LUME0ulQuURzQcfwACCAAE1TcUHo8qx9sRMfUeBA');
    }
  });
  bot.hears('Извините', ctx => ctx.reply('Извинил'));
  bot.hears('каво', ctx => ctx.replyWithPhoto(photo('kavo')));
  bot.hears(phrase('флекс'), ctx => ctx.reply(flex));
}

module.exports = { commands, countdown };
