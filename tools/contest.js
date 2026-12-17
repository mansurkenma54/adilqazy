// The organiser's commands for the contest that visitors submit works to.
// The running server notices the change and does the rest: closing, draw, scores, result.
// Usage: npm run contest -- status | close | finish | new

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ZcashChain } from '../apps/server/src/chain.js';
import { Contests } from '../apps/server/src/contests.js';
import { Store } from '../apps/server/src/store.js';

const env = process.env;
const store = new Store(env.DATABASE ?? fileURLToPath(new URL('../data/adilqazy.sqlite', import.meta.url)), env.DATA_KEY);
const chain = new ZcashChain({
  spendUrl: env.ZECD_SPEND_URL, spendPassword: env.ZECD_SPEND_PASSWORD, spendAddress: env.SPEND_ADDRESS,
  watchUrl: env.ZECD_WATCH_URL, watchPassword: env.ZECD_WATCH_PASSWORD,
  mailboxes: JSON.parse(readFileSync(env.MAILBOXES_FILE, 'utf8')),
});
const contests = new Contests({ store, chain });
const NEXT = {
  preparing: 'the rules are being sealed', open: 'works are accepted, "close" ends that',
  closing: 'waiting for the draw block', judging: 'judges are scoring',
  appeals: 'participants may appeal, "finish" ends that', sealing: 'the result is being sealed',
  finished: 'the results are public, "new" starts the next contest',
};
const REFUSED = {
  'not-open': 'This contest does not accept works now.', 'no-works': 'Nobody has submitted a work yet.',
  'not-now': 'Appeals have not started or are already over.', busy: 'The server changed the contest just now. Try again.',
  'no-mailbox': 'All mailboxes are used. Run deploy/testnet-init.sh with a larger MAILBOXES.',
};
const current = () => contests.latest('live');
const commands = {
  status() {},
  close: () => contests.close(current().id),
  finish: () => contests.finish(current().id),
  async new() {
    if (current() && current().stage !== 'finished') throw new Error('Finish the current contest first.');
    await contests.create({ kind: 'live' });
  },
};

const command = commands[process.argv[2] ?? 'status'];
if (!command) {
  console.error('Usage: npm run contest -- status | close | finish | new');
  process.exit(2);
}
try {
  await command();
  const contest = current();
  console.log(contest ? `Contest ${contest.id}: ${contest.stage}, ${NEXT[contest.stage]}` : 'There is no contest yet.');
} catch (error) {
  console.error(REFUSED[error.message] ?? error.message);
  process.exitCode = 1;
}
store.close();
