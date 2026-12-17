// The whole app without Zcash. Every visitor gets a simulated contest of their own.
// The results page shows a saved copy of an olympiad that really ran on the testnet.

import { readFile } from 'node:fs/promises';
import { newSimulation } from './carried.js';

export async function simulation() {
  const snapshot = JSON.parse(await readFile(new URL('../../../examples/testnet-olympiad.json', import.meta.url), 'utf8'));
  return { world: await newSimulation({ kind: 'live' }), snapshot };
}
