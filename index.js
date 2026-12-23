const { Telegraf } = require('telegraf');
const { setTimeout: delay } = require('node:timers/promises');
const { join } = require('node:path');
const { commands, countdown } = require('./commands');
const sources = require('./sources');
const { createProdota } = require('./prodota');

function register(bot, { random = Math.random, wait = delay, prodota = createProdota() } = {}) {
  const photo = (file) => ({ source: join(__dirname, 'img', file + '.jpg') });
  commands(bot, { random, wait, prodota, sources, photo, env: process.env });
  bot.catch(async (error, ctx) => {
    console.error('Update failed', ctx.update.update_id, error.code || error.name);
    if (error.code !== 403 && error.code !== 429) {
      await ctx.reply('Что-то сломалось').catch(() => console.error('Reply failed'));
    }
  });
  return bot;
}

if (require.main === module) {
  if (!process.env.TOKEN) throw new Error('TOKEN is required');
  const bot = register(new Telegraf(process.env.TOKEN));
  bot.launch().catch(error => {
    console.error('Bot stopped', error.code || error.name);
    process.exitCode = 1;
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => bot.stop(signal));
}

module.exports = { register, countdown };
