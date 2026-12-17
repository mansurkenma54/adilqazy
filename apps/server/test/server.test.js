import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { contestIdFor, randomHex, seal, sha256, utf8, verifyReceipt } from '../../../packages/core/src/index.js';
import { createApp } from '../src/app.js';
import { SimulatedChain } from '../src/chain.js';
import { Sealer } from '../src/sealer.js';
import { Store } from '../src/store.js';
import { Trials, World } from '../src/world.js';

const quiet = { warn() {}, error() {}, log() {} };
const setup = async () => {
  const world = new World({ store: new Store(':memory:', '11'.repeat(32)), chain: new SimulatedChain(), log: quiet });
  await world.contests.create({ kind: 'live' });
  return world;
};
const open = (world) => world.settle();

async function claimFor(contestKey, file, { name = 'Team Test', region = 'Astana' } = {}) {
  const contest = await contestIdFor(contestKey);
  const claim = { name, region, nonce: randomHex(), authorNonce: randomHex() };
  const authorHash = await seal('author', contest, { name, region }, claim.authorNonce);
  claim.seal = await seal('entry', contest, { fileHash: await sha256(file), authorHash, version: 1 }, claim.nonce);
  return claim;
}

describe('HTTP API', () => {
  let world; let server; let base;
  before(async () => {
    world = await setup();
    server = createApp({ world, trials: new Trials({ log: quiet }), submitLimit: 1000, trialLimit: 1000, log: quiet }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  const status = async () => (await fetch(`${base}/api/status`)).json();
  const submit = async (file, token = randomHex(), change = {}) => {
    const { contest } = await status();
    const form = new FormData();
    form.set('file', new Blob([file]), 'работа.txt');
    form.set('claim', JSON.stringify({ ...await claimFor(contest.contestKey, file), ...change }));
    const response = await fetch(`${base}/api/entries`, {
      method: 'POST', body: form, headers: { authorization: `Bearer ${token}` },
    });
    return { code: response.status, body: await response.json(), token };
  };
  const find = async (value) => (await fetch(`${base}/api/records/find`, {
    method: 'POST', body: JSON.stringify({ seal: value }),
  })).json();

  it('hides the task and refuses works until rules and task are in a block', async () => {
    const { contest } = await status();
    assert.equal(contest.stage, 'preparing');
    assert.equal(contest.task, null);
    assert.equal((await submit(utf8('early'))).body.error, 'not-open');
  });

  it('accepts a work, seals it and verifies the receipt', async () => {
    await open(world);
    assert.equal((await status()).contest.stage, 'open');
    const file = utf8('my solution');
    const { code, body, token } = await submit(file);
    assert.equal(code, 200);
    assert.notEqual(body.record.status, 'mined');

    await world.settle();
    const mine = await (await fetch(`${base}/api/entries/mine`, { headers: { authorization: `Bearer ${token}` } })).json();
    assert.equal(mine.record.status, 'mined');
    const { records: [record] } = await find(mine.receipt.seal);
    const good = await verifyReceipt({ receipt: mine.receipt, file, records: [record] });
    assert.deepEqual([good.ok, good.height], [true, mine.record.height]);
    const bad = await verifyReceipt({ receipt: mine.receipt, file: utf8('my solution.'), records: [record] });
    assert.equal(bad.reason, 'changed');

    // Another seal for the same work reaches the participant too. Without the contest key it changes nothing.
    const { mailbox } = world.store.get('SELECT mailbox FROM contests');
    await world.chain.send([record.memo.replace(mine.receipt.seal, 'f'.repeat(64))], mailbox);
    const { records } = await find(mine.receipt.seal);
    assert.equal(records.length, 2);
    assert.equal((await verifyReceipt({ receipt: mine.receipt, file, records })).ok, true);

    const entry = world.store.get('SELECT id FROM entries WHERE seal = ?', mine.receipt.seal);
    assert.ok(!JSON.stringify(mine).includes(entry.id), 'internal id leaked to the participant');
  });

  it('counts a repeated request once and refuses a second work with the same link', async () => {
    const file = utf8('sent twice');
    const { contest } = await status();
    const claim = await claimFor(contest.contestKey, file);
    const token = randomHex();
    assert.equal((await submit(file, token, claim)).code, 200);
    assert.equal((await submit(file, token, claim)).code, 200);
    assert.equal(world.store.all('SELECT id FROM entries WHERE seal = ?', claim.seal).length, 1);
    assert.equal((await submit(utf8('other'), token)).body.error, 'already-submitted');
  });

  it('refuses bad input', async () => {
    assert.equal((await submit(utf8(''))).body.error, 'empty-file');
    assert.equal((await submit(utf8('x'), randomHex(), { seal: 'a'.repeat(64) })).body.error, 'bad-seal');
    assert.equal((await submit(utf8('x'), randomHex(), { region: 'Mars' })).body.error, 'bad-region');
    assert.equal((await submit(utf8('x'), randomHex(), { name: ' ' })).body.error, 'bad-name');
    assert.equal((await submit(utf8('x'), 'short')).code, 401);
    assert.equal((await submit(new Uint8Array(5 * 1024 * 1024 + 1))).code, 413);
    assert.equal((await fetch(`${base}/api/entries`, { method: 'POST', body: 'junk' })).status, 400);
    assert.equal((await fetch(`${base}/api/records/find`, { method: 'POST', body: '{' })).status, 400);
  });

  it('never tells the public how many works there are, or their names', async () => {
    const text = JSON.stringify(await status());
    assert.ok(!text.includes('ENTRY') && !text.includes('Team Test'));
    assert.deepEqual((await find('b'.repeat(64))).records, []);
    assert.equal((await fetch(`${base}/api/entries/mine`)).status, 404);
  });

  it('keeps works and names encrypted in the database', () => {
    const row = world.store.get('SELECT * FROM entries LIMIT 1');
    assert.ok(!Buffer.from(row.author).toString('latin1').includes('Team Test'));
    assert.ok(!Buffer.from(row.file).toString('latin1').includes('solution'));
    assert.equal(JSON.parse(world.store.decrypt(row.author, `author|${row.id}`)).name, 'Team Test');
    assert.throws(() => world.store.decrypt(row.author, 'author|another'));
  });

  it('serves only public files', async () => {
    for (const path of ['/../../.env', '/%2e%2e/%2e%2e/.env', '/core/..%2f..%2f..%2fpackage.json', '/.env']) {
      const response = await fetch(base + path);
      assert.equal(response.status, 404, path);
    }
    const script = await fetch(`${base}/core/index.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-security-policy'), /default-src 'self'/);
  });
});

describe('record queue', () => {
  let world;
  const rows = () => world.store.all('SELECT * FROM records ORDER BY id');
  beforeEach(async () => { world = await setup(); });

  it('retries after a failure without losing or repeating a record', async () => {
    const send = world.chain.send.bind(world.chain);
    world.chain.send = async () => { throw new Error('network is down'); };
    await world.sealer.step();
    assert.equal(world.sealer.problem, 'network is down');
    world.chain.send = send;
    await world.sealer.step(); await world.sealer.step();
    assert.equal(world.sealer.problem, null);
    assert.equal((await world.chain.memos()).length, 2);
    assert.ok(rows().every((r) => r.status === 'sent'));
  });

  it('does not send twice when it crashed after the wallet had sent', async () => {
    const send = world.chain.send.bind(world.chain);
    world.chain.send = async (memos) => { await send(memos); throw new Error('reply was lost'); };
    await world.sealer.step();
    world.chain.send = send;
    const restarted = new Sealer({ store: world.store, chain: world.chain, log: quiet });
    await restarted.step(); await restarted.step();
    assert.equal((await world.chain.memos()).length, 2);
  });

  it('waits while the wallet is still working on an interrupted send', async () => {
    world.store.run("UPDATE records SET status = 'sending'");
    world.chain.isSending = async () => true;
    await world.sealer.step();
    assert.equal((await world.chain.memos()).length, 0);
    assert.ok(rows().every((r) => r.status === 'sending'));
  });

  it('follows a reorganisation and sends an expired record again', async () => {
    await open(world);
    assert.ok(rows().every((r) => r.status === 'mined'));
    const memos = world.chain.memos.bind(world.chain);
    world.chain.memos = async () => (await memos()).map((r) => ({ ...r, height: null }));
    await world.sealer.step();
    assert.ok(rows().every((r) => r.status === 'sent' && r.height === null));
    world.chain.memos = async () => [];
    world.chain.sentMemos = async () => [];
    let again = 0;
    world.chain.send = async (list) => { again += list.length; return 'new'; };
    await world.sealer.step();
    assert.equal(again, 2);
  });
});
