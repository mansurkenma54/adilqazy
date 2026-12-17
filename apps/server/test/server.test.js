import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { SimulatedChain } from '../src/chain.js';
import { Sealer } from '../src/sealer.js';
import { Store } from '../src/store.js';
import { World } from '../src/world.js';
import { EIGHT, People } from './people.js';

const quiet = { warn() {}, error() {}, log() {} };
/** A world with one olympiad whose rules and task wait in the queue. */
const setup = async () => {
  const world = new World({ store: new Store(':memory:', '11'.repeat(32)), chain: new SimulatedChain(), log: quiet });
  const server = createApp({ world, log: quiet }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const people = new People(`http://127.0.0.1:${server.address().port}`);
  await people.create();
  await people.invite(EIGHT);
  await world.contests.start(people.organiser);
  server.close();
  return world;
};
const open = (world) => world.settle();

describe('privacy and files', () => {
  it('keeps works, names and task files encrypted, and serves only public files', async () => {
    const world = new World({ store: new Store(':memory:', '11'.repeat(32)), chain: new SimulatedChain(), log: quiet });
    const server = createApp({ world, log: quiet }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const people = new People(base);
      await people.create(undefined, new TextEncoder().encode('secret task text'));
      await people.invite(EIGHT);
      await world.contests.start(people.organiser);
      await world.settle();
      await people.submit('my solution', { name: 'Team Secret' });
      const row = world.store.get('SELECT * FROM entries LIMIT 1');
      assert.ok(!Buffer.from(row.author).toString('latin1').includes('Team Secret'));
      assert.ok(!Buffer.from(row.file).toString('latin1').includes('solution'));
      assert.ok(!Buffer.from(world.store.get('SELECT data FROM files').data).toString('latin1').includes('secret task'));
      const task = await people.call(`/api/olympiad/task?id=${people.id}`);
      assert.equal(Buffer.from(task.data, 'base64').toString(), 'secret task text');
      assert.equal(task.extension, 'pdf');
      assert.ok(!world.store.get('SELECT * FROM access LIMIT 1').token_hash.includes(people.organiser));
      for (const path of ['/../../.env', '/%2e%2e/%2e%2e/.env', '/core/..%2f..%2f..%2fpackage.json', '/.env']) {
        assert.equal((await fetch(base + path)).status, 404, path);
      }
      const script = await fetch(`${base}/core/index.js`);
      assert.equal(script.status, 200);
      assert.match(script.headers.get('content-security-policy'), /default-src 'self'/);
      assert.equal((await people.call('/api/entries/mine')).status, 404);
    } finally {
      server.close();
    }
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
