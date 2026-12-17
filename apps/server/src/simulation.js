// The whole app without Zcash: everything lives in memory and blocks are simulated.
// The results page shows a saved copy of an olympiad that really ran on the testnet.

import { readFile } from 'node:fs/promises';
import { randomHex } from '../../../packages/core/src/index.js';
import { SimulatedChain } from './chain.js';
import { Store } from './store.js';
import { Trials, World } from './world.js';

export async function simulation() {
  const snapshot = JSON.parse(await readFile(new URL('../../../examples/testnet-olympiad.json', import.meta.url), 'utf8'));
  const world = new World({ store: new Store(':memory:', randomHex()), chain: new SimulatedChain() });
  await world.contests.create({ kind: 'live' });
  await world.settle();
  return { world, trials: new Trials(), snapshot };
}
