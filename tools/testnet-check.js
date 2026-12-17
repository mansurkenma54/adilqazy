// Proves the core claim on the real Zcash TESTNET:
//   1. seals a file and writes the record in a shielded memo,
//   2. reads it back with a wallet that only has a viewing key,
//   3. accepts the original file and rejects a changed one.
// Usage: npm run check:testnet

import { readFileSync } from 'node:fs';
import {
  contestIdFor, createMemo, createSigner, randomHex, seal, sha256, utf8, verifyReceipt,
} from '../packages/core/src/index.js';
import { Zecd } from '../packages/zecd/src/client.js';

const env = process.env;
const spend = new Zecd({ url: env.ZECD_SPEND_URL, password: env.ZECD_SPEND_PASSWORD });
// The last mailbox is kept for this check, so it never mixes with a contest.
const mailbox = JSON.parse(readFileSync(env.MAILBOXES_FILE, 'utf8')).at(-1);
const watch = new Zecd({ url: `${env.ZECD_WATCH_URL}/wallet/${mailbox.name}`, password: env.ZECD_WATCH_PASSWORD });
const zatoshis = Number(env.RECORD_ZATOSHIS ?? 1000);

const host = await createSigner();
const contest = await contestIdFor(host.publicKey);
const files = ['First test solution', 'Second test solution'].map(utf8);
const receipts = [];
const memos = [];
for (const file of files) {
  const receipt = { contestKey: host.publicKey, version: 1, authorHash: randomHex(), nonce: randomHex() };
  receipt.seal = await seal('entry', contest,
    { fileHash: await sha256(file), authorHash: receipt.authorHash, version: 1 }, receipt.nonce);
  receipts.push(receipt);
  memos.push(await createMemo('ENTRY', contest,
    { entry: randomHex(4), version: 1, seal: receipt.seal }, host.privateKey));
}

const started = Date.now();
const seconds = () => `${Math.round((Date.now() - started) / 1000)}s`;
const txid = await spend.finish(await spend.startRecords({
  from: env.SPEND_ADDRESS, to: mailbox.address, memos, zatoshis,
}));
console.log(`${seconds()}  sent ${memos.length} records in one transaction: ${txid}`);

let records;
for (;;) {
  records = (await watch.memos()).filter((r) => r.txid === txid && r.height !== null);
  if (records.length === memos.length) break;
  if (Date.now() - started > 15 * 60_000) throw new Error('not mined within 15 minutes');
  await new Promise((resolve) => setTimeout(resolve, 5000));
}
console.log(`${seconds()}  the viewing-key wallet read them in block ${records[0].height}`);

const good = await verifyReceipt({ receipt: receipts[0], file: files[0], records });
const second = await verifyReceipt({ receipt: receipts[1], file: files[1], records });
const bad = await verifyReceipt({ receipt: receipts[0], file: utf8('First test solution!'), records });
const refused = await watch.finish(await watch.startRecords({
  from: mailbox.address, to: mailbox.address, memos: ['ADIL1'], zatoshis,
})).then(() => false, (error) => error.code === -4);

const results = {
  'original file 1 accepted': good.ok,
  'original file 2 accepted': second.ok,
  'changed file rejected': !bad.ok && bad.reason === 'changed',
  'viewing-key wallet cannot spend': refused,
};
for (const [name, ok] of Object.entries(results)) console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`);
process.exitCode = Object.values(results).every(Boolean) ? 0 : 1;
