// The whole app without Zcash. Every visitor's browser carries a simulated network of
// its own. Next to it the site shows a saved olympiad that really ran on the testnet.

import { readFile } from 'node:fs/promises';
import { newSimulation } from './carried.js';

export async function simulation() {
  const example = JSON.parse(await readFile(new URL('../../../examples/testnet-olympiad.json', import.meta.url), 'utf8'));
  return { world: newSimulation(), example, simulation: true };
}
