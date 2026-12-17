import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { ZcashChain } from './chain.js';
import { simulation } from './simulation.js';
import { Store } from './store.js';
import { Trials, World } from './world.js';

const env = process.env;

async function onZcash() {
  const chain = new ZcashChain({
    spendUrl: env.ZECD_SPEND_URL, spendPassword: env.ZECD_SPEND_PASSWORD,
    watchUrl: env.ZECD_WATCH_URL, watchPassword: env.ZECD_WATCH_PASSWORD,
    spendAddress: env.SPEND_ADDRESS, mailboxes: JSON.parse(readFileSync(env.MAILBOXES_FILE, 'utf8')),
  });
  const file = env.DATABASE ?? fileURLToPath(new URL('../../../data/adilqazy.sqlite', import.meta.url));
  const world = new World({ store: new Store(file, env.DATA_KEY), chain });
  if (!world.contests.latest('live')) await world.contests.create({ kind: 'live' });
  if (!world.contests.latest('recorded')) {
    // Plays itself from the first record to the result, so visitors can check a finished contest.
    await world.contests.create({ kind: 'recorded' });
  }
  world.start(4000);
  return { world, trials: new Trials() };
}

const options = env.CHAIN === 'simulation' ? await simulation() : await onZcash();
const host = env.HOST ?? '127.0.0.1';
const app = createApp({ ...options, trustProxy: env.TRUST_PROXY === '1' });
let port = Number(env.PORT ?? 3000);
app.on('listening', () => console.log(`SealScore (${options.world.chain.network}) is ready. Open http://${host}:${port}`));
app.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  if (env.PORT || port >= 3020) {
    console.error(`Port ${port} is used by another program. Choose another one with the PORT variable.`);
    process.exit(1);
  }
  console.log(`Port ${port} is used by another program, trying ${port + 1}.`);
  app.listen(++port, host);
});
app.listen(port, host);
