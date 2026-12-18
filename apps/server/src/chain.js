// Two interchangeable chains with the same methods: the real Zcash testnet through
// zecd, and an in-memory simulation for tests. The site always shows which one runs.

import { randomHex, sha256, utf8 } from '../../../packages/core/src/index.js';
import { Zecd } from '../../../packages/zecd/src/client.js';

const RECORD_ZATOSHIS = 1;

export class ZcashChain {
  network = 'testnet';
  confirmations = 2; // blocks on top of the draw block, in case the chain reorganises
  #mailboxes;
  /** mailboxes: [{ name, address, birthday, viewingKey }], one for each contest. */
  constructor({ spendUrl, spendPassword, watchUrl, watchPassword, spendAddress, mailboxes }) {
    this.spend = new Zecd({ url: spendUrl, password: spendPassword });
    this.watch = new Zecd({ url: watchUrl, password: watchPassword });
    this.from = spendAddress;
    this.#mailboxes = new Map(mailboxes.map((box) => [box.name, {
      ...box, wallet: new Zecd({ url: `${watchUrl}/wallet/${box.name}`, password: watchPassword }),
    }]));
  }
  #box(name) {
    const box = this.#mailboxes.get(name);
    if (!box) throw new Error(`unknown mailbox ${name}`);
    return box;
  }
  /** A mailbox no olympiad has used yet, or undefined. The last one stays for npm run check:testnet. */
  freeMailbox(used) { return [...this.#mailboxes.keys()].slice(0, -1).find((name) => !used.includes(name)); }
  /** Shows every record of one mailbox to whoever holds it. Publish only after the end. */
  viewing(name) {
    const { viewingKey, birthday } = this.#box(name);
    return { key: viewingKey, birthday };
  }
  tip() { return this.watch.tip(); }
  blockHash(height) { return this.watch.blockHash(height); }
  blockTime(height) { return this.watch.blockTime(height); }
  /** Records of one mailbox, or of all of them. */
  async memos(name) {
    const boxes = name ? [this.#box(name)] : [...this.#mailboxes.values()];
    return (await Promise.all(boxes.map((box) => box.wallet.memos()))).flat();
  }
  sentMemos() { return this.spend.sentMemos(); }
  isSending() { return this.spend.isSending(); }
  async send(memos, mailbox) {
    const operation = await this.spend.startRecords({
      from: this.from, to: this.#box(mailbox).address, memos, zatoshis: RECORD_ZATOSHIS,
    });
    return this.spend.finish(operation);
  }
}

export class SimulatedChain {
  network = 'simulation';
  confirmations = 0;
  #records;
  #tip;
  #times;
  constructor({ tip = 1000, records = [], times = {}, now = Date.now } = {}) {
    if (!Number.isSafeInteger(tip)) throw new Error('bad block height');
    this.#tip = tip;
    this.#records = records;
    this.now = now;
    this.#times = times;
    this.#times[tip] ??= now();
  }
  dump() { return { tip: this.#tip, records: this.#records, times: this.#times }; }
  mine() {
    this.#tip += 1;
    this.#times[this.#tip] = this.now();
    for (const record of this.#records) record.height ??= this.#tip;
  }
  async tip() { return this.#tip; }
  async blockTime(height) { return this.#times[height]; }
  async blockHash(height) {
    if (height > this.#tip) throw new Error('block is not mined yet');
    return sha256(utf8(`simulated block ${height}`));
  }
  freeMailbox() { return randomHex(4); }
  viewing() { return null; }
  async memos(mailbox) {
    return this.#records.filter((r) => !mailbox || r.mailbox === mailbox)
      .map(({ memo, txid, height }) => ({ memo, txid, height }));
  }
  async sentMemos() { return this.memos(); }
  async isSending() { return false; }
  async send(memos, mailbox) {
    const txid = `simulated-${randomHex(8)}`;
    this.#records.push(...memos.map((memo) => ({ memo, mailbox, txid, height: null })));
    return txid;
  }
}
