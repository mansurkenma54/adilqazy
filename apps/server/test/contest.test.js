import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  contestIdFor, createMemo, createSigner, randomHex, seal, sha256, utf8, verifyContest,
} from '../../../packages/core/src/index.js';
import { createApp } from '../src/app.js';
import { newSimulation, pack } from '../src/carried.js';
import { SimulatedChain } from '../src/chain.js';
import { Store } from '../src/store.js';
import { World } from '../src/world.js';

const quiet = { warn() {}, error(e) { throw e; }, log() {} };
const newWorld = () => new World({ store: new Store(':memory:', '22'.repeat(32)), chain: new SimulatedChain(), log: quiet });
const check = (world, { bundle, records }) =>
  verifyContest({ bundle, records, blockHash: (height) => world.chain.blockHash(height) });

describe('a contest that plays itself', () => {
  it('reaches the result and passes every check, 25 times in a row', async () => {
    for (let i = 0; i < 25; i++) {
      const world = newWorld();
      const id = await world.contests.create({ kind: 'recorded' });
      await world.settle();
      assert.equal(world.contests.publicView(id).stage, 'finished');
      const data = await world.contests.published(id);
      const report = await check(world, data);
      assert.deepEqual(report.checks.filter((c) => !c.ok), []);
      assert.equal(data.bundle.corrections.length, 1);
      assert.equal(data.bundle.result.length, 6);
    }
  });

  it('accepts the result when a judge sealed scores but never opened them in time', async () => {
    const world = newWorld();
    const id = await world.contests.create({ kind: 'trial' });
    await world.settle(); await world.contests.addSamples(id); await world.settle();
    world.contests.close(id); await world.settle();
    const token = world.contests.seatToken(id);
    const desk = world.contests.desk(token);
    const value = await seal('ballot', id, { judge: desk.judge, scores: [] }, randomHex());
    await world.contests.sealBallot(token, await createMemo('BALLOT', id, { judge: desk.judge, seal: value }, desk.privateKey));
    await world.settle();
    assert.equal(world.contests.publicView(id).stage, 'judging');
    const now = Date.now;
    Date.now = () => now() + 49 * 60 * 60_000;
    try { await world.settle(); } finally { Date.now = now; }
    world.contests.finish(id); await world.settle();
    const data = await world.contests.published(id);
    assert.deepEqual(data.bundle.unopened, [desk.judge]);
    assert.equal((await check(world, data)).ok, true);
  });
});

it('a contest for visitors goes from submission to a public result', async () => {
  const world = newWorld();
  const id = await world.contests.create({ kind: 'live' });
  await world.settle(); await world.contests.addSamples(id, 3); await world.settle();
  assert.throws(() => world.contests.finish(id), /not-now/);
  world.contests.close(id); await world.settle();
  assert.equal(world.contests.publicView(id).stage, 'appeals');
  world.contests.finish(id); await world.settle();
  assert.equal(world.contests.lastFinished().id, id);
  assert.equal((await check(world, await world.contests.published(id))).ok, true);
});

it('waits for late judges when a work has too few scores', async () => {
  const world = newWorld();
  const id = await world.contests.create({ kind: 'live' });
  await world.settle(); await world.contests.addSamples(id, 1); await world.settle();
  world.contests.close(id);
  while (world.contests.publicView(id).stage !== 'judging') { await world.step(); world.chain.mine(); }
  const { store } = world;
  const row = store.get('SELECT private_data FROM contests');
  const hidden = JSON.parse(store.decrypt(Buffer.from(row.private_data, 'base64'), `contest|${id}`));
  for (const ballot of Object.values(hidden.ballots).slice(0, 2)) delete ballot.scores;
  hidden.judgeBy = 0;
  store.run('UPDATE contests SET private_data = ?', store.encrypt(Buffer.from(JSON.stringify(hidden)), `contest|${id}`).toString('base64'));
  await world.settle();
  assert.equal(world.contests.publicView(id).stage, 'judging');
});

describe('a visitor plays the whole trial over HTTP', () => {
  let server; let base; let trial; let token; let seat; let desk; let ballot;
  const call = async (path, { method = 'GET', body, key, plain } = {}) => {
    const content = plain ? body : body && JSON.stringify(body);
    if (!trial) {
      const response = await fetch(base + path, { method, body: content, headers: key && { authorization: `Bearer ${key}` } });
      return { code: response.status, body: await response.json() };
    }
    const form = new FormData();
    form.set('state', trial);
    form.set('route', `${method} ${path}`);
    if (key) form.set('token', key);
    if (content) {
      const sent = new Response(content);
      form.set('type', sent.headers.get('content-type'));
      form.set('body', await sent.blob());
    }
    const response = await fetch(`${base}/api/carried`, { method: 'POST', body: form });
    const answer = await response.json();
    if (method === 'GET') assert.equal(answer.state, undefined, 'reading must not change the state');
    trial = answer.state ?? trial;
    return { code: response.status, body: answer.result ?? answer };
  };
  const stage = async () => (await call('/api/status')).body.contest.stage;

  before(async () => {
    server = createApp({ world: newWorld(), submitLimit: 1000, trialLimit: 1000, log: quiet })
      .listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  it('starts open, labelled as a simulation', async () => {
    trial = (await call('/api/trial', { method: 'POST', body: { lang: 'ru' } })).body.state;
    assert.ok(trial.length < 200_000, `the browser carries ${trial.length} characters`);
    const { body } = await call('/api/status');
    assert.equal(body.network, 'simulation');
    assert.equal(body.contest.stage, 'open');
    assert.equal(body.contest.draw, null);
  });

  it('takes the visitor’s work and closes', async () => {
    const { contest } = (await call('/api/status')).body;
    const file = utf8('My own proof');
    token = randomHex();
    const id = await contestIdFor(contest.contestKey);
    const claim = { name: 'Guest', region: 'Astana', nonce: randomHex(), authorNonce: randomHex() };
    const authorHash = await seal('author', id, { name: 'Guest', region: 'Astana' }, claim.authorNonce);
    claim.seal = await seal('entry', id, { fileHash: await sha256(file), authorHash, version: 1 }, claim.nonce);
    const form = new FormData();
    form.set('file', new Blob([file]), 'Ivan Ivanov solution.txt');
    form.set('claim', JSON.stringify(claim));
    const sent = await call('/api/entries', { method: 'POST', body: form, key: token, plain: true });
    assert.equal(sent.body.record.status, 'mined');
    assert.equal(sent.body.scores, null);
    seat = (await call('/api/trial/close', { method: 'POST' })).body.seat;
    assert.equal(await stage(), 'judging');
    assert.equal((await call('/api/entries', { method: 'POST', body: form, key: randomHex(), plain: true })).code, 409);
  });

  it('shows the judge codes only', async () => {
    desk = (await call('/api/judge', { key: seat })).body;
    assert.ok(desk.works.length >= 2);
    const view = JSON.stringify({ ...desk, privateKey: null });
    for (const secret of ['Team', 'Guest', 'Ivan', 'solution.txt', 'My own proof']) assert.ok(!view.includes(secret), secret);
    assert.equal((await call('/api/judge', { key: randomHex() })).code, 404);
  });

  it('keeps every score closed until the last judge has sealed', async () => {
    assert.equal((await call('/api/entries/mine', { key: token })).body.scores, null);
    assert.equal((await call('/api/results')).code, 404);
    assert.equal((await call('/api/trial/finish', { method: 'POST' })).code, 409);
  });

  it('takes a ballot signed in the browser, once, and refuses a stranger’s', async () => {
    const scores = await Promise.all(desk.works.map(async ({ code, text }) =>
      ({ code, file: await sha256(utf8(text)), values: [4, 5], reasons: ['Clear', 'One gap'] })));
    ballot = { scores, nonce: randomHex() };
    const value = await seal('ballot', desk.contest, { judge: desk.judge, scores }, ballot.nonce);
    const send = (key) => createMemo('BALLOT', desk.contest, { judge: desk.judge, seal: value }, key)
      .then((memo) => call('/api/judge/seal', { method: 'POST', body: { memo }, key: seat }));
    assert.equal((await send((await createSigner()).privateKey)).body.error, 'bad-seal');
    assert.equal((await send(desk.privateKey)).code, 200);
    assert.equal((await send(desk.privateKey)).code, 409);
    assert.equal(await stage(), 'judging');
  });

  it('opens scores only if they are the sealed ones', async () => {
    const other = structuredClone(ballot);
    other.scores[0].values[0] = 7;
    assert.equal((await call('/api/judge/open', { method: 'POST', body: other, key: seat })).body.error, 'bad-seal');
    assert.equal((await call('/api/judge/open', { method: 'POST', body: ballot, key: seat })).code, 200);
    assert.equal(await stage(), 'appeals');
  });

  it('answers an appeal by another judge and keeps the old score', async () => {
    const { scores } = (await call('/api/entries/mine', { key: token })).body;
    assert.equal(scores.criteria[0].given.length, 3);
    assert.equal((await call('/api/appeals', { method: 'POST', key: token, body: { criterion: 1, text: ' ' } })).body.error, 'no-reason');
    const after1 = (await call('/api/appeals', { method: 'POST', key: token, body: { criterion: 1, text: 'Look again' } })).body;
    assert.equal(after1.scores.criteria[1].before, scores.criteria[1].before);
    assert.ok(after1.scores.criteria[1].correction);
    assert.equal(after1.scores.criteria[1].argument, 'Look again');
    assert.equal((await call('/api/appeals', { method: 'POST', key: token, body: { criterion: 1, text: 'Again' } })).body.error, 'already-appealed');
    const text = JSON.stringify(after1);
    for (const { code } of desk.works) assert.ok(!text.includes(code));
  });

  it('publishes a result that anyone can verify', async () => {
    assert.equal((await call('/api/trial/finish', { method: 'POST' })).code, 200);
    const { body } = await call('/api/results');
    const report = await verifyContest({
      bundle: body.bundle, records: body.records, blockHash: async () => body.bundle.draw.blockHash,
    });
    assert.deepEqual(report.checks.filter((c) => !c.ok), []);
    assert.ok(body.bundle.authors.some((a) => a.name === 'Guest'));
    const sealed = body.bundle.ballots.find((b) => b.judge === desk.judge);
    assert.deepEqual(sealed.scores, ballot.scores);
    assert.equal(body.bundle.corrections[0].argument, 'Look again');
  });

  it('keeps trials apart from each other and from Zcash', async () => {
    const mine = trial;
    trial = null;
    trial = (await call('/api/trial', { method: 'POST', body: {} })).body.state;
    assert.equal((await call('/api/judge', { key: seat })).code, 404);
    assert.equal((await call('/api/results')).code, 404);
    trial = null;
    assert.equal((await call('/api/trial/close', { method: 'POST' })).code, 404);
    const live = pack(await newSimulation({ kind: 'live', log: quiet })); // this server has its own
    const broken = JSON.stringify({ ...JSON.parse(mine), rows: {} });
    for (const bad of ['', 'junk', '{}', broken, live]) {
      trial = bad || 'x';
      assert.equal((await call('/api/status')).body.error, 'trial-over');
    }
    trial = mine;
    assert.equal((await call('/api/carried', { method: 'POST' })).body.error, 'bad-request');
  });

  it('continues on another copy of the server, as on Vercel', async () => {
    const other = createApp({ world: newWorld(), log: quiet }).listen(0, '127.0.0.1');
    await new Promise((resolve) => other.once('listening', resolve));
    const here = base;
    base = `http://127.0.0.1:${other.address().port}`;
    try {
      assert.equal(await stage(), 'finished');
      assert.equal((await call('/api/entries/mine', { key: token })).code, 200);
    } finally {
      base = here;
      other.close();
    }
  });
});

it('every contest has its own mailbox, and only a finished one shows its viewing key', async () => {
  const boxes = ['m1', 'm2'];
  const chain = new SimulatedChain();
  chain.freeMailbox = (used) => boxes.find((name) => !used.includes(name));
  chain.viewing = (name) => ({ key: `key-of-${name}`, birthday: 1 });
  const world = new World({ store: new Store(':memory:', '22'.repeat(32)), chain, log: quiet });
  const live = await world.contests.create({ kind: 'live' });
  const recorded = await world.contests.create({ kind: 'recorded' });
  await world.settle();

  const published = await world.contests.published(recorded);
  assert.equal(published.viewing.key, 'key-of-m2');
  assert.ok((await chain.memos('m1')).every((r) => r.memo.includes(live)));
  assert.ok((await chain.memos('m2')).every((r) => r.memo.includes(recorded)));
  assert.equal((await chain.memos('m2')).length, published.records.length);
  await assert.rejects(world.contests.published(live), /not-now/);
  assert.ok(!JSON.stringify(world.contests.publicView(live)).includes('key-of'));
  await assert.rejects(world.contests.create({ kind: 'live' }), /no-mailbox/);
  world.stop();
});
