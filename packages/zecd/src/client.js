// Minimal zecd JSON-RPC client: the only code here that talks to a Zcash wallet.

const MEMO_LIMIT = 512;

export class ZecdError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ZecdError';
    this.code = code;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Zatoshis to a decimal string. Never uses floating point. */
export function toZec(zatoshis) {
  if (!Number.isSafeInteger(zatoshis) || zatoshis < 0) throw new Error('invalid amount');
  return `${Math.floor(zatoshis / 1e8)}.${String(zatoshis % 1e8).padStart(8, '0')}`;
}

export class Zecd {
  #auth;
  constructor({ url, password, user = 'adilqazy', timeout = 180_000 }) {
    this.url = url;
    this.timeout = timeout;
    this.#auth = `Basic ${btoa(`${user}:${password}`)}`;
  }

  async call(method, ...params) {
    const response = await fetch(this.url, {
      method: 'POST',
      headers: { authorization: this.#auth, 'content-type': 'text/plain' },
      body: JSON.stringify({ jsonrpc: '1.0', id: 1, method, params }),
      signal: AbortSignal.timeout(this.timeout),
    });
    if (response.status === 401) throw new ZecdError(401, 'wrong zecd password');
    const text = await response.text();
    let body;
    try { body = JSON.parse(text); } catch { throw new ZecdError(response.status, 'zecd sent no JSON'); }
    if (body.error) throw new ZecdError(body.error.code, body.error.message);
    return body.result;
  }

  blockHash(height) { return this.call('getblockhash', height); }
  async blockTime(height) {
    const header = await this.call('getblockheader', await this.blockHash(height), true);
    if (!Number.isSafeInteger(header.time)) throw new Error('invalid block timestamp');
    return header.time * 1000;
  }
  tip() { return this.call('getblockcount'); }

  /** Every live memo this wallet received. Unmined records have height null. */
  memos() { return this.#history('receive'); }

  /** Every live memo this wallet sent. Expired transactions are left out. */
  sentMemos() { return this.#history('send'); }

  async #history(category) {
    const found = new Map(); // a new record may shift pages, so rows can repeat
    for (let skip = 0; ; skip += 200) {
      const page = await this.call('z_listtransactions', 200, skip);
      for (const row of page) {
        if (row.category !== category || row.status === 'expired') continue;
        if (typeof row.memoStr !== 'string') continue;
        found.set(`${row.txid}:${row.outindex}`,
          { memo: row.memoStr, txid: row.txid, height: row.blockheight ?? null });
      }
      if (page.length < 200) return [...found.values()];
    }
  }

  async isSending() {
    const operations = await this.call('z_getoperationstatus');
    return operations.some((o) => o.status === 'queued' || o.status === 'executing');
  }

  /** Writes several records in one transaction. Returns the operation id at once. */
  startRecords({ from, to, memos, zatoshis }) {
    const outputs = memos.map((memo) => {
      const bytes = Buffer.from(memo, 'utf8');
      if (bytes.length > MEMO_LIMIT) throw new Error('memo is longer than 512 bytes');
      return { address: to, amount: toZec(zatoshis), memo: bytes.toString('hex') };
    });
    return this.call('z_sendmany', from, outputs, 1, null, 'FullPrivacy');
  }

  /** Waits until the wallet has built and broadcast the transaction. */
  async finish(operation, { timeout = 180_000 } = {}) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const [status] = await this.call('z_getoperationstatus', [operation]);
      if (status?.status === 'success') return status.result.txid;
      if (status?.status === 'failed' || status?.status === 'cancelled') {
        throw new ZecdError(status.error?.code ?? -1, status.error?.message ?? status.status);
      }
      await sleep(1000);
    }
    throw new Error('zecd did not answer in time');
  }
}
