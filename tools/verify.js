// Checks a finished contest without the SealScore server. You need two things:
//   - the opened data downloaded from the site,
//   - your own zecd with the contest's viewing key. deploy/check.sh creates one for you.
// Usage: npm run verify -- sealscore-results.json [sealscore-receipt.json]
// With a receipt it also checks that this participant's work is in the result.

import { readFile } from 'node:fs/promises';
import { receiptInResult, verifyAppealReceipt, verifyContest } from '../packages/core/src/index.js';
import { Zecd } from '../packages/zecd/src/client.js';

const MEANING = {
  rules: 'rules, judges and draw secret are the sealed ones',
  task: 'the task is the sealed one',
  order: 'everything happened in the promised order',
  works: 'no work was added, removed or replaced',
  names: 'every name belongs to its own work',
  draw: 'the block really selects these judges',
  scores: 'scores are the ones the judges signed',
  corrections: 'every changed score has a signed reason',
  result: 'places follow from the scores',
  requests: 'all recorded appeal requests and their status are accounted for',
};

const wait = process.argv[2] === '--wait';
const [path, receiptPath] = process.argv.slice(wait ? 3 : 2);
const { ZECD_WATCH_URL: url, ZECD_WATCH_PASSWORD: password, ZECD_WATCH_USER: user } = process.env;
if (!path || !url || !password) {
  console.error('Usage: npm run verify -- <results.json>\nSet ZECD_WATCH_URL and ZECD_WATCH_PASSWORD in .env.');
  process.exit(2);
}
const zecd = new Zecd({ url, password, user });
const { bundle } = JSON.parse(await readFile(path, 'utf8'));

/** A new wallet first has to read the blocks since the contest began. */
async function ready() {
  const { scanning } = await zecd.call('getwalletinfo');
  if (scanning) throw new Error('the wallet is still reading blocks');
}
for (const deadline = Date.now() + (wait ? 10 * 60_000 : 0); ;) {
  try {
    await ready();
    break;
  } catch (error) {
    if (Date.now() >= deadline) {
      console.error(`Cannot read from zecd at ${url}: ${error.cause?.code ?? error.message}`);
      process.exit(2);
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}
const records = (await zecd.memos()).filter((r) => r.height !== null);
const { ok, contest, checks, unopened } = await verifyContest({ bundle, records,
  blockHash: (height) => zecd.blockHash(height), blockTime: (height) => zecd.blockTime(height) });

console.log(`Contest ${contest}. Read ${records.length} records from ${url}, block ${await zecd.tip()}\n`);
for (const check of checks) {
  console.log(`${check.ok ? 'OK  ' : 'FAIL'} ${MEANING[check.id]}${check.ok ? '' : `: ${check.detail}`}`);
}
if (unopened.length) console.log(`\nNOTE ${unopened.length} judge(s) have no opened scores: ${unopened.join(', ')}. Ask them why.`);
let mine = true;
if (receiptPath) {
  const receipt = JSON.parse(await readFile(receiptPath, 'utf8'));
  const appeal = Object.hasOwn(receipt, 'entrySeal');
  mine = appeal ? await verifyAppealReceipt({ receipt, bundle, records }) : receiptInResult({ receipt, bundle });
  console.log(`${mine ? 'OK  ' : 'FAIL'} the ${appeal ? 'appeal' : 'work'} from the receipt is in this result`);
}
console.log(ok && mine ? '\nEverything matches.' : '\nThe published results do not match Zcash.');
process.exitCode = ok && mine ? 0 : 1;
