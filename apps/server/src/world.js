// A world is one database, one chain and the contests on them. The main world uses
// Zcash. Simulated ones are small and travel with the visitor, see carried.js.

import { Assistants } from './assistants.js';
import { Contests } from './contests.js';
import { Sealer } from './sealer.js';

export class World {
  #timer;
  #running = null;
  constructor({ store, chain, log = console, maxFile, now }) {
    Object.assign(this, { store, chain, log });
    this.contests = new Contests({ store, chain, maxFile, now });
    this.assistants = new Assistants({ contests: this.contests });
    this.sealer = new Sealer({ store, chain, log });
  }

  /** One pass over the queue, the stages and the assistants. A second caller waits for the running one. */
  step() {
    this.#running ??= this.#pass().finally(() => { this.#running = null; });
    return this.#running;
  }
  async #pass() {
    try {
      await this.sealer.step();
      if (this.sealer.problem) return;
      await this.contests.tick();
      await this.assistants.step();
    } catch (error) {
      if (error.message !== 'busy') this.log.error(error); // busy: the next step tries again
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
