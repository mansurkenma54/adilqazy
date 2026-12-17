// Simulated contests are not kept on the server. The visitor's browser carries the whole
// state and sends it with each request, so any copy of the server can continue it and a
// restart loses nothing. The state opens only that visitor's own simulation: the judges,
// the keys and the blocks in it are invented. Contests on Zcash never work this way.

import { randomHex } from '../../../packages/core/src/index.js';
import { SimulatedChain } from './chain.js';
import { UserError } from './contests.js';
import { Store } from './store.js';
import { World } from './world.js';

/** One simulated contest, open for works. */
export async function newSimulation({ kind, lang = 'en', log = console }) {
  const world = new World({ store: new Store(':memory:', randomHex()), chain: new SimulatedChain(), log });
  const contest = await world.contests.create({ kind, lang });
  await world.settle();
  if (kind === 'trial') {
    await world.contests.addSamples(contest, 5);
    await world.settle();
  }
  return world;
}

export const pack = (world) => JSON.stringify({ ...world.store.dump(), chain: world.chain.dump() });

export function unpack(text, log = console) {
  let store;
  try {
    const { key, rows, chain } = JSON.parse(text);
    store = new Store(':memory:', key);
    store.load(rows);
    const world = new World({ store, chain: new SimulatedChain(chain), log });
    if (!world.contests.latest('trial') && !world.contests.latest('live')) throw new Error('empty');
    return world;
  } catch {
    store?.close();
    throw new UserError('trial-over', 404);
  }
}
