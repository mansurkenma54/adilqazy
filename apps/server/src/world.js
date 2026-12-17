// A world is one database, one chain and the contests on them. The main world uses
// Zcash. Each trial is its own small world with simulated blocks, kept in memory.

import { randomHex } from '../../../packages/core/src/index.js';
import { SimulatedChain } from './chain.js';
import { Contests, UserError } from './contests.js';
import { Sealer } from './sealer.js';
import { Store } from './store.js';

export class World {
  #timer;
  #running = false;
  constructor({ store, chain, log = console }) {
    Object.assign(this, { store, chain, log });
    this.contests = new Contests({ store, chain });
    this.sealer = new Sealer({ store, chain, log });
  }

  async step() {
    if (this.#running) return;
    this.#running = true;
    try {
      await this.sealer.step();
      if (!this.sealer.problem) await this.contests.tick();
    } catch (error) {
      if (error.message !== 'busy') this.log.error(error); // busy: the next step tries again
    } finally {
      this.#running = false;
    }
  }
  start(everyMs) {
    this.#timer = setInterval(() => this.step(), everyMs);
    this.step();
  }
  stop() {
    clearInterval(this.#timer);
    this.store.close();
  }

  /** Simulated worlds only: mines blocks until nothing more can happen by itself. */
  async settle() {
    const state = () => JSON.stringify([
      this.store.all('SELECT stage, private_data FROM contests'), this.store.all('SELECT status, height FROM records'),
    ]);
    // A quiet block is not the end: the draw waits for two blocks in which nothing happens.
    for (let quiet = 0, i = 0; quiet < 4 && i < 60; i++) {
      const before = state();
      await this.step();
      this.chain.mine();
      quiet = state() === before ? quiet + 1 : 0;
    }
  }
}

export class Trials {
  #worlds = new Map();
  constructor({ log = console, max = 200, lifeMs = 60 * 60_000 } = {}) {
    Object.assign(this, { log, max, lifeMs });
  }

  async start(lang) {
    this.#clean();
    if (this.#worlds.size >= this.max) throw new UserError('full', 503);
    const world = new World({ store: new Store(':memory:', randomHex()), chain: new SimulatedChain(), log: this.log });
    const id = randomHex();
    this.#worlds.set(id, { world, until: Date.now() + this.lifeMs });
    const contest = await world.contests.create({ kind: 'trial', lang: lang === 'ru' ? 'ru' : 'en' });
    await world.settle();
    await world.contests.addSamples(contest, 5);
    await world.settle();
    return id;
  }

  get(id) {
    this.#clean();
    const found = this.#worlds.get(id);
    if (!found) throw new UserError('trial-over', 404);
    return found.world;
  }
  #clean() {
    for (const [id, { world, until }] of this.#worlds) {
      if (until < Date.now()) { world.stop(); this.#worlds.delete(id); }
    }
  }
}
