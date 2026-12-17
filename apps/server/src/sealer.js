// The only part that writes to Zcash. Records wait in the database, so a crash,
// a restart or a network failure can delay a record but not lose or repeat it.

const BATCH = 10;

export class Sealer {
  #busy = false;
  #timer;
  constructor({ store, chain, log = console }) {
    Object.assign(this, { store, chain, log });
    this.problem = null;
  }

  start(everyMs = 4000) {
    this.#timer = setInterval(() => this.step(), everyMs);
    this.step();
  }
  stop() { clearInterval(this.#timer); }

  async step() {
    if (this.#busy) return;
    this.#busy = true;
    try {
      await this.#follow();
      await this.#recover();
      await this.#sendNext();
      this.problem = null;
    } catch (error) {
      if (this.problem !== error.message) this.log.warn(`sealer: ${error.message}`);
      this.problem = error.message; // the next step tries again
    } finally {
      this.#busy = false;
    }
  }

  /** Follows every record into a block, and back out if the chain reorganises. */
  async #follow() {
    const boxes = this.store.all(`SELECT DISTINCT mailbox FROM contests JOIN records ON contest_id = contests.id
      WHERE stage <> 'finished' OR status <> 'mined'`);
    const seen = new Map((await Promise.all(boxes.map((box) => this.chain.memos(box.mailbox)))).flat().map((r) => [r.memo, r]));
    for (const row of this.store.all(`SELECT records.* FROM records JOIN contests ON contests.id = contest_id
      WHERE stage <> 'finished' OR status <> 'mined'`)) {
      const found = seen.get(row.memo);
      if (found) {
        this.#update(row, found.height === null ? 'sent' : 'mined', found.txid, found.height);
      } else if (row.status === 'mined') {
        this.#update(row, 'sent', row.txid, null);
      }
    }
  }

  /** Decides what really happened to records whose sending was interrupted or expired. */
  async #recover() {
    const open = this.store.all("SELECT * FROM records WHERE status IN ('sending', 'sent')");
    if (!open.length || await this.chain.isSending()) return;
    const sent = new Map((await this.chain.sentMemos()).map((r) => [r.memo, r]));
    for (const row of open) {
      const found = sent.get(row.memo);
      if (!found) this.#update(row, 'queued', null, null);
      else if (row.status === 'sending') this.#update(row, 'sent', found.txid, null);
    }
  }

  async #sendNext() {
    const rows = this.store.all(
      `SELECT * FROM records WHERE status = 'queued' AND contest_id =
         (SELECT contest_id FROM records WHERE status = 'queued' ORDER BY id LIMIT 1)
       ORDER BY id LIMIT ?`, BATCH);
    if (!rows.length) return;
    for (const row of rows) this.#update(row, 'sending', null, null);
    // If this throws, #recover asks the wallet itself before anything is sent again.
    const { mailbox } = this.store.get('SELECT mailbox FROM contests WHERE id = ?', rows[0].contest_id);
    const txid = await this.chain.send(rows.map((row) => row.memo), mailbox);
    for (const row of rows) this.#update(row, 'sent', txid, null);
  }

  #update(row, status, txid, height) {
    if (row.status === status && row.txid === txid && row.height === height) return;
    this.store.run('UPDATE records SET status = ?, txid = ?, height = ? WHERE id = ?',
      status, txid, height, row.id);
  }
}
