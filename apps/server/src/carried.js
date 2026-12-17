// Simulated olympiads are not kept on the server. The visitor's browser carries the whole
// state and sends it with each request, so any copy of the server can continue it and a
// restart loses nothing. The state opens only that visitor's own simulation: the judges,
// the keys and the blocks in it are invented. Olympiads on Zcash never work this way.

import { randomHex } from '../../../packages/core/src/index.js';
import { SimulatedChain } from './chain.js';
import { UserError } from './contests.js';
import { Store } from './store.js';
import { World } from './world.js';

const MAX_FILE = 300 * 1024; // the browser keeps the files too

export const newSimulation = (log = console) =>
  new World({ store: new Store(':memory:', randomHex()), chain: new SimulatedChain(), log, maxFile: MAX_FILE });

export const pack = (world) => JSON.stringify({ ...world.store.dump(), chain: world.chain.dump() });

export function unpack(text, log = console) {
  let store;
  try {
    const { key, rows, chain } = JSON.parse(text);
    store = new Store(':memory:', key);
    store.load(rows);
    return new World({ store, chain: new SimulatedChain(chain), log, maxFile: MAX_FILE });
  } catch {
    store?.close();
    throw new UserError('state-lost', 404);
  }
}
