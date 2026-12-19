import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import { randomHex, sha256, utf8, verifyAppealReceipt, verifyContest, verifyReceipt } from '../../../packages/core/src/index.js';
import { createApp } from '../src/app.js';
import { pack } from '../src/carried.js';
import { SimulatedChain } from '../src/chain.js';
import { EXAMPLE } from '../src/samples.js';
import { Store } from '../src/store.js';
import { World } from '../src/world.js';
import { DRAFT, EIGHT, People } from './people.js';

const quiet = { warn() {}, error(e) { throw e; }, log() {} };
const newWorld = () => {
  let time = Date.now();
  const now = () => time;
  const world = new World({ store: new Store(':memory:', '22'.repeat(32)), chain: new SimulatedChain({ now }), log: quiet, now });
  world.advanceTo = (next) => { time = next; };
  world.now = now;
  return world;
};

async function serve(world, options = {}) {
  const server = createApp({ world, log: quiet, submitLimit: 1000, createLimit: 1000, ...options }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

describe('an olympiad run by people', () => {
  let world; let server; let people; const works = [];
  before(async () => {
    world = newWorld();
    ({ server, base: people } = await serve(world));
    people = new People(people);
  });
  after(() => server.close());
  const view = () => people.call(`/api/olympiad?id=${people.id}`);
  const manage = () => people.manage();

  it('starts as a free draft that nobody else can see', async () => {
    await people.create();
    assert.equal((await manage()).stage, 'draft');
    assert.deepEqual(await people.call('/api/olympiads'), []);
    assert.equal((await view()).status, 404);
    assert.equal((await people.call('/api/manage', { token: randomHex() })).status, 404);
    assert.equal(world.store.get('SELECT count(*) AS n FROM records').n, 0);
  });

  it('refuses to start until the judges can cover every group', async () => {
    await people.invite(EIGHT.slice(0, 3));
    const state = await manage();
    assert.deepEqual(state.short.sort(), ['Almaty', 'Astana', 'Shymkent']);
    assert.equal((await people.manage('start')).error, 'few-judges');
  });

  it('lets a judge in once, with a key the server never sees', async () => {
    const [judge] = await people.invite([{ name: 'Late judge', org: 'School 99', region: '' }]);
    const { judges } = await manage();
    const invite = judges.find((j) => j.name === 'Late judge');
    assert.equal(invite.invite, null);
    assert.equal(invite.accepted, true);
    assert.ok(judge);
    // The used invitation does nothing now.
    const all = await people.manage('judges', { judges: [{ name: 'Another', org: 'School 100', region: '' }] });
    const link = all.judges.find((j) => j.name === 'Another').invite;
    assert.equal((await people.call('/api/invite', { token: link })).name, 'Another');
    await people.manage('judges/remove', { judge: all.judges.find((j) => j.name === 'Another').id });
    assert.equal((await people.call('/api/invite', { token: link })).status, 404);
    const text = JSON.stringify(world.store.all('SELECT * FROM contests'));
    for (const one of people.judges) assert.ok(!text.includes(one.privateKey.d));
  });

  it('seals the rules and the judges on the chain when it starts', async () => {
    await people.invite(EIGHT.slice(3));
    assert.deepEqual((await manage()).short, []);
    const started = await people.manage('start');
    assert.equal(started.stage, 'preparing');
    assert.equal((await people.call('/api/manage/judges', { token: people.organiser, body: { judges: EIGHT } })).error, 'already-started');
    await world.settle();
    const open = await view();
    assert.equal(open.stage, 'open');
    assert.equal(open.task.text, DRAFT.task);
    assert.deepEqual(open.records.map((r) => r.type), ['RULES', 'TASK']);
    assert.deepEqual((await people.call('/api/olympiads')).map((o) => o.id), [people.id]);
  });

  it('takes works, gives receipts and keeps the number of works secret', async () => {
    for (const [i, region] of ['Almaty', 'Astana', 'Shymkent', 'Astana', 'Almaty'].entries()) {
      const work = await people.submit(`Solution ${i}`, { region });
      assert.equal(work.receipt.seal.length, 64, work.error);
      works.push(work);
    }
    await world.settle();
    const first = await people.call('/api/entries/mine', { token: works[0].token });
    assert.equal(first.record.status, 'mined');
    const { records } = await people.call('/api/olympiad/find', { body: { id: people.id, seal: first.receipt.seal } });
    assert.deepEqual(await verifyReceipt({ receipt: first.receipt, file: works[0].file, records }),
      { ok: true, height: first.record.height, txid: first.record.txid });
    assert.ok(!JSON.stringify(await view()).includes('ENTRY'));
    assert.equal((await manage()).entries, 5);
  });

  it('closes, then the next blocks draw the judges', async () => {
    await people.manage('close');
    assert.equal((await people.submit('Too late')).error, 'not-open');
    await world.settle();
    const state = await manage();
    assert.equal(state.stage, 'judging');
    assert.ok(state.draw.blockHash);
    assert.ok(state.working >= 3);
  });

  it('shows each judge only codes and keeps scores closed until all are sealed', async () => {
    const desks = await Promise.all(people.judges.map((j) => people.call('/api/judge', { token: j.token })));
    const text = JSON.stringify(desks);
    for (const name of ['Solution', 'Team', 'Almaty"']) assert.ok(!text.includes(name), name);
    assert.ok(desks.some((d) => d.works.length));
    const stranger = desks.find((d) => !d.works.length) ?? desks[0];
    const someone = people.judges.find((j) => j.id === stranger.judge);
    const other = desks.find((d) => d.judge !== stranger.judge && d.works.length);
    assert.equal((await people.call(`/api/judge/work?code=${other.works[0].code}`, { token: someone.token })).status, 404);

    await people.seal();
    assert.equal((await people.call('/api/entries/mine', { token: works[0].token })).scores, null);
    await world.settle();
    await people.open();
    await world.settle();
    assert.equal((await manage()).stage, 'appeals');
  });

  it('refuses a ballot signed by someone else, and a second one', async () => {
    const [judge] = people.judges.filter((j) => j.ballot);
    const reply = await people.call('/api/judge/seal', { token: judge.token, body: { memo: 'ADIL1|x' } });
    assert.ok(['already-sealed', 'bad-seal', 'not-now'].includes(reply.error));
  });

  it('sends an appeal to a drawn judge who signs the answer', async () => {
    const mine = await people.call('/api/entries/mine', { token: works[1].token });
    assert.equal(mine.scores.criteria[1].given.length, 3);
    await people.call('/api/appeals', { token: works[1].token, body: { criterion: 1, text: 'The proof covers every case.' } });
    assert.equal((await people.call('/api/appeals', { token: works[1].token, body: { criterion: 1, text: 'Again' } })).error, 'already-appealed');
    assert.equal((await people.manage('finish')).error, 'appeals-open');
    world.advanceTo((await manage()).appealUntil);
    assert.equal((await people.manage('finish')).error, 'appeals-waiting');
    assert.equal((await people.call('/api/appeals', { token: works[1].token, body: { criterion: 0, text: 'Late' } })).error, 'appeals-closed');
    await people.answer(7);
    await world.settle();
    const after = await people.call('/api/entries/mine', { token: works[1].token });
    assert.equal(after.scores.criteria[1].final, 7);
    assert.equal(after.scores.criteria[1].before, 5);
    assert.equal(after.scores.criteria[1].answer, 'The proof is complete.');
  });

  it('publishes a result that passes every check', async () => {
    await people.manage('finish');
    await world.settle();
    assert.equal((await view()).stage, 'finished');
    const published = await people.call(`/api/olympiad/results?id=${people.id}`);
    const report = await verifyContest({ ...published, blockHash: (h) => world.chain.blockHash(h), blockTime: (h) => world.chain.blockTime(h) });
    assert.ok(report.ok, JSON.stringify(report.checks.filter((c) => !c.ok)));
    assert.equal(report.checks.length, 10);
    assert.equal(published.bundle.judges.length, 9);
    assert.equal(published.bundle.corrections.length, 1);
    assert.equal(published.bundle.requests.length, 1);
    const mine = await people.call('/api/entries/mine', { token: works[1].token });
    assert.equal(mine.scores.criteria[1].requestRecord.status, 'mined');
    assert.ok(await verifyAppealReceipt({ receipt: mine.scores.criteria[1].request, ...published }));
    const missing = structuredClone(published);
    missing.bundle.requests = [];
    const changed = await verifyContest({ ...missing, blockHash: (h) => world.chain.blockHash(h), blockTime: (h) => world.chain.blockTime(h) });
    assert.equal(changed.checks.find((c) => c.id === 'requests').ok, false);
    const tooEarly = await verifyContest({ ...published, blockHash: (h) => world.chain.blockHash(h),
      blockTime: async (h) => published.blockTimes[h] - (h === Math.max(...published.records.map((r) => r.height)) ? 86400 * 1000 : 0) });
    assert.equal(tooEarly.checks.find((c) => c.id === 'order').ok, false);
  });
});

it('detects omission of an unanswered appeal and exposes the committed attachment hash', async () => {
  const world = newWorld();
  const { server, base } = await serve(world);
  try {
    const people = new People(base);
    const attachment = utf8('Official task attachment');
    await people.create(DRAFT, attachment);
    await people.invite(EIGHT);
    await people.manage('start');
    await world.settle();
    const view = await people.call(`/api/olympiad?id=${people.id}`);
    const task = await people.call(`/api/olympiad/task?id=${people.id}`);
    assert.equal(view.task.fileHash, await sha256(attachment));
    assert.equal(await sha256(Buffer.from(task.data, 'base64')), view.task.fileHash);
    const mine = await people.submit('My answer');
    await people.manage('close');
    await world.settle();
    await people.seal();
    await world.settle();
    await people.open();
    await world.settle();
    assert.equal((await people.manage()).stage, 'appeals');
    await people.call('/api/appeals', { token: mine.token, body: { criterion: 0, text: 'Review my argument.' } });
    await world.settle();
    world.advanceTo(world.now() + 49 * 60 * 60 * 1000);
    await people.manage('finish');
    await world.settle();
    const published = await people.call(`/api/olympiad/results?id=${people.id}`);
    const verify = (data) => verifyContest({ ...data, blockHash: (h) => world.chain.blockHash(h), blockTime: (h) => world.chain.blockTime(h) });
    assert.ok((await verify(published)).ok);
    assert.equal(published.bundle.unanswered.length, 1);
    const omitted = structuredClone(published);
    omitted.bundle.unanswered = [];
    assert.equal((await verify(omitted)).checks.find((c) => c.id === 'requests').ok, false);
    const forged = structuredClone(published);
    forged.bundle.requests[0].argument = 'A different argument';
    assert.equal((await verify(forged)).checks.find((c) => c.id === 'requests').ok, false);
  } finally {
    server.close();
  }
});

it('runs a practice olympiad with assistants, marked as practice in the sealed rules', async () => {
  const world = newWorld();
  const { server, base } = await serve(world);
  try {
    const people = new People(base);
    await people.create({ ...DRAFT, task: EXAMPLE.en });
    await people.manage('practice-judges');
    assert.deepEqual((await people.manage()).short, []);
    await people.manage('start');
    await world.settle();
    await people.manage('practice-works');
    const mine = await people.submit('My own solution', { region: 'Almaty' });
    await people.manage('close');
    await world.settle();
    await people.call('/api/appeals', { token: mine.token, body: { criterion: 0, text: 'Please look again.' } });
    await world.settle();
    assert.equal((await people.manage('finish')).error, 'appeals-open');
    world.advanceTo((await people.manage()).appealUntil);
    await people.manage('finish');
    await world.settle();
    const published = await people.call(`/api/olympiad/results?id=${people.id}`);
    assert.equal(published.bundle.rules.practice, true);
    const report = await verifyContest({ ...published, blockHash: (h) => world.chain.blockHash(h), blockTime: (h) => world.chain.blockTime(h) });
    assert.ok(report.ok, JSON.stringify(report.checks.filter((c) => !c.ok)));
    assert.equal(published.bundle.corrections.length, 1);
    assert.equal((await people.call('/api/olympiads'))[0].practice, true);
  } finally {
    server.close();
  }
});

it('seals a fixed submission deadline and refuses early closing or late entries', async () => {
  const world = newWorld();
  const { server, base } = await serve(world);
  try {
    const people = new People(base);
    const closesAt = world.now() + 60000;
    await people.create({ ...DRAFT, closesAt });
    await people.invite(EIGHT);
    await people.manage('start');
    await world.settle();
    await people.submit('On time');
    assert.equal((await people.manage('close')).error, 'submission-deadline');
    world.advanceTo(closesAt);
    assert.equal((await people.submit('Too late')).error, 'not-open');
    await world.settle();
    assert.equal((await people.manage()).stage, 'judging');
    const row = world.store.get('SELECT public_data FROM contests WHERE id = ?', people.id);
    assert.equal(JSON.parse(row.public_data).rules.closesAt, closesAt);
  } finally { server.close(); }
});

it('waits for late judges when a work has too few scores', async () => {
  const world = newWorld();
  const { server, base } = await serve(world);
  try {
    const people = new People(base);
    await people.create();
    await people.invite(EIGHT);
    await people.manage('start');
    await world.settle();
    await people.submit('Only work', { region: 'Astana' });
    await people.manage('close');
    await world.settle();
    const contest = world.store.get('SELECT * FROM contests');
    const hidden = JSON.parse(world.store.decrypt(Buffer.from(contest.private_data, 'base64'), `contest|${contest.id}`));
    hidden.judgeBy = world.now() - 1;
    world.store.run('UPDATE contests SET private_data = ? WHERE id = ?',
      world.store.encrypt(Buffer.from(JSON.stringify(hidden)), `contest|${contest.id}`).toString('base64'), contest.id);
    await world.settle();
    assert.equal((await people.manage()).stage, 'judging');
    assert.equal((await people.manage()).judges.filter((j) => j.late).length, 3);
  } finally {
    server.close();
  }
});

describe('without Zcash, the browser carries the olympiad', () => {
  let server; let base;
  before(async () => {
    ({ server, base } = await serve(newWorld(), { simulation: true, example: { saved: true } }));
  });
  after(() => server.close());

  async function carried(state, route, { token, body } = {}) {
    const form = new FormData();
    if (state) form.set('state', state);
    form.set('route', route);
    if (token) form.set('token', token);
    if (body) {
      form.set('body', new Blob([JSON.stringify(body)]));
      form.set('type', 'application/json');
    }
    return (await fetch(`${base}/api/carried`, { method: 'POST', body: form })).json();
  }

  it('says it is a simulation and serves no olympiad of its own', async () => {
    assert.equal((await (await fetch(`${base}/api/status`)).json()).network, 'simulation');
    assert.equal((await fetch(`${base}/api/olympiads`)).status, 404);
    assert.deepEqual(await (await fetch(`${base}/api/example`)).json(), { saved: true });
  });

  it('continues on any copy of the server and keeps two visitors apart', async () => {
    const organiser = randomHex();
    const form = new FormData();
    form.set('route', 'POST /api/olympiads');
    form.set('token', organiser);
    const inner = new FormData();
    inner.set('data', JSON.stringify(DRAFT));
    const request = new Request('http://x', { method: 'POST', body: inner });
    form.set('body', new Blob([await request.arrayBuffer()]));
    form.set('type', request.headers.get('content-type'));
    const created = await (await fetch(`${base}/api/carried`, { method: 'POST', body: form })).json();
    assert.ok(created.result.id);
    const seen = await carried(created.state, 'GET /api/manage', { token: organiser });
    assert.equal(seen.result.stage, 'draft');
    assert.equal(seen.state, undefined);
    assert.equal((await carried(null, 'GET /api/manage', { token: organiser })).error, 'not-found');
    assert.equal((await carried('{"broken"', 'GET /api/manage', { token: organiser })).error, 'state-lost');
  });
});

it('serves a real testnet receipt independently of a fresh sandbox', async () => {
  const example = JSON.parse(await readFile(new URL('../../../examples/testnet-olympiad.json', import.meta.url), 'utf8'));
  const world = newWorld();
  const { server, base } = await serve(world, { simulation: true, example });
  try {
    const sample = await (await fetch(`${base}/api/example/receipt`)).json();
    const form = new FormData();
    const { contestIdFor } = await import('../../../packages/core/src/index.js');
    form.set('route', 'POST /api/olympiad/find');
    form.set('type', 'application/json');
    form.set('body', new Blob([JSON.stringify({ id: await contestIdFor(sample.receipt.contestKey), seal: sample.receipt.seal })]));
    const { result } = await (await fetch(`${base}/api/carried`, { method: 'POST', body: form })).json();
    assert.equal(result.source, 'published-testnet');
    assert.equal((await verifyReceipt({ receipt: sample.receipt, file: utf8(sample.text), records: result.records })).ok, true);
    assert.equal((await verifyReceipt({ receipt: sample.receipt, file: utf8(sample.text + '!'), records: result.records })).reason, 'changed');
  } finally { server.close(); }
});

it('lets a reviewer start one bounded public practice without the operator code', async () => {
  const world = newWorld();
  const { server, base } = await serve(world, { createCode: 'operator-only', publicPracticeLimit: 1 });
  try {
    const person = new People(base);
    const start = await person.call('/api/practice', { token: person.organiser, body: { lang: 'en' } });
    assert.ok(start.id, start.error);
    person.id = start.id;
    await world.settle();
    const state = await person.manage();
    assert.equal(state.practice, true);
    assert.equal(state.stage, 'open');
    assert.equal(state.judges.length, 8);
    assert.equal((await person.call('/api/status')).practiceAvailable, false);
    const stranger = new People(base);
    assert.equal((await stranger.call('/api/practice', { token: stranger.organiser, body: { lang: 'en' } })).error, 'public-practice-full');
    const form = new FormData();
    form.set('data', JSON.stringify(DRAFT));
    assert.equal((await stranger.call('/api/olympiads', { token: stranger.organiser, form })).error, 'bad-code');
  } finally { server.close(); }
});

it('gives every olympiad its own mailbox, and shows the viewing key only after the end', async () => {
  const chain = new SimulatedChain();
  const used = [];
  chain.freeMailbox = (taken) => ['m1', 'm2'].find((m) => !taken.includes(m));
  chain.viewing = (m) => ({ key: `view-${m}` });
  const world = new World({ store: new Store(':memory:', '33'.repeat(32)), chain, log: quiet });
  const { server, base } = await serve(world);
  try {
    for (let i = 0; i < 3; i++) {
      const people = new People(base);
      await people.create();
      await people.invite(EIGHT);
      const reply = await people.manage('start');
      used.push(reply.error ?? reply.stage);
    }
    assert.deepEqual(used, ['preparing', 'preparing', 'no-mailbox']);
    assert.ok(!JSON.stringify(world.contests.list()).includes('view-'));
    assert.equal(pack(world).includes('view-m'), false);
  } finally {
    server.close();
  }
});
