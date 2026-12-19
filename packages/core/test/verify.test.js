import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import {
  computeResult, drawCodes, fingerprint, listHash, randomHex, receiptInResult, seal, sha256, shuffle, utf8, verifyContest, verifyReceipt,
} from '../src/index.js';
import { buildContest } from './contest.js';

let sim;
before(async () => { sim = await buildContest(); });

/** Applies a trick to a copy and returns the ids of the failed checks. */
async function cheat(trick) {
  const bundle = structuredClone(sim.bundle);
  let records = structuredClone(sim.records);
  let { blockHash } = sim;
  const changed = await trick(bundle, records);
  if (changed?.records) records = changed.records;
  if (changed?.blockHash) blockHash = changed.blockHash;
  const report = await verifyContest({ bundle, records, blockHash });
  assert.equal(report.ok, false, 'the trick was not noticed');
  return report.checks.filter((c) => !c.ok).map((c) => c.id);
}
const includes = (list, id) => assert.ok(list.includes(id), `expected ${id} to fail, got ${list}`);

describe('honest contest', () => {
  it('passes every check', async () => {
    const report = await verifyContest(sim);
    assert.deepEqual(report.checks.filter((c) => !c.ok), []);
    assert.equal(report.checks.length, 9);
  });

  it('ignores records written by strangers', async () => {
    const stranger = await buildContest({ works: 4 });
    const records = [...sim.records, ...stranger.records, { height: 120, txid: 'x', memo: 'hello' }];
    assert.equal((await verifyContest({ ...sim, records })).ok, true);
  });

  it('ignores a record forged without the contest key', async () => {
    const forged = sim.records.find((r) => r.memo.includes(' ENTRY '));
    const memo = forged.memo.replace(/ENTRY (\S+) \S+/, 'ENTRY $1 deadbeef');
    assert.equal((await verifyContest({ ...sim, records: [...sim.records, { ...forged, memo }] })).ok, true);
  });
});

describe('cheating is noticed', () => {
  const tricks = {
    'rules changed later': ['rules', (b) => { b.rules.criteria[0].weight = 5; }],
    'a judge added to the registry': ['rules', (b) => { b.judges.push({ ...b.judges[0], id: 'ffffffff' }); }],
    'draw secret replaced': ['rules', (b) => { b.secret = randomHex(); }],
    'task replaced': ['task', async (b) => { b.task.hash = await sha256(utf8('easier task')); }],
    'only the text of the task changed': ['task', (b) => { b.task.text.en = 'Easier task'; }],
    'false list of the jury': ['draw', (b) => { b.draw.jury = []; }],
    'false block shown': ['draw', (b) => { b.draw.height = 123; }],
    'one ballot counted twice': ['scores', (b) => { b.ballots.push(b.ballots[0]); }],
    'a score without a reason': ['scores', (b) => { b.ballots[0].scores[0].reasons[0] = ' '; }],
    'argument of an appeal rewritten': ['corrections', (b) => { b.corrections[0].argument = 'Nothing'; }],
    'work file replaced': ['works', async (b) => { b.entries[0].fileHash = await sha256(utf8('better')); }],
    'work removed': ['works', (b) => { b.entries.pop(); }],
    'names swapped': ['names', (b) => { [b.authors[0].name, b.authors[1].name] = [b.authors[1].name, b.authors[0].name]; }],
    'region hidden to avoid a conflict': ['names', (b) => { b.authors[0].region = 'Elsewhere'; }],
    'judge replaced after the draw': ['draw', (b) => {
      const ids = Object.values(b.draw.assignments)[0];
      ids[0] = b.judges.find((j) => !ids.includes(j.id)).id;
    }],
    'one score raised': ['scores', (b) => { b.ballots[0].scores[0].values[0] = 7; }],
    'ballot hidden': ['scores', (b) => { b.ballots.pop(); }],
    'correction without a record': ['corrections', (b) => {
      b.corrections.push({ ...b.corrections[0], criterion: 0, score: 7 });
    }],
    'correction reason rewritten': ['corrections', (b) => { b.corrections[0].reason = 'Just because'; }],
    'correction hidden': ['corrections', (b) => { b.corrections = []; }],
    'winner changed': ['result', (b) => { b.result[0].total = 1; }],
  };
  for (const [name, [expected, trick]] of Object.entries(tricks)) {
    it(name, async () => includes(await cheat(trick), expected));
  }

  it('another block used for the draw', async () =>
    includes(await cheat(() => ({ blockHash: async () => sha256(utf8('other block')) })), 'draw'));

  it('a work quietly added after closing, even with the contest key', async () => {
    const extra = await buildContest({ works: 4 });
    includes(await cheat((b) => { b.entries.push(extra.bundle.entries[0]); b.authors.push(extra.bundle.authors[0]); }), 'works');
  });

  it('a correction or the result in the same block as what it follows', async () => {
    const move = (type, height) => cheat((b, r) => { r.find((x) => x.memo.includes(` ${type} `)).height = height; });
    includes(await move('FIX', 135), 'order');
    includes(await move('RESULT', 140), 'order');
  });

  it('a sealed work left out of the list', async () =>
    includes(await cheat(async (b) => {
      const gone = b.entries.pop();
      b.authors = b.authors.filter((a) => a.entry !== gone.id);
      b.result = b.result.filter((r) => r.entry !== gone.id);
    }), 'works'));

  it('the result record missing from the chain', async () =>
    includes(await cheat((b, r) => ({ records: r.filter((x) => !x.memo.includes(' RESULT ')) })), 'result'));

  it('scores sealed before the draw block', async () =>
    includes(await cheat((b, r) => {
      r.filter((x) => x.memo.includes(' BALLOT ')).forEach((x) => { x.height = 131; });
    }), 'order'));
});

// The organiser holds the contest key and cheats before the record is written,
// so every signature and seal here is real.
describe('an organiser who cheats with the real key is noticed', () => {
  const failed = async (contest) => (await verifyContest(contest)).checks.filter((c) => !c.ok).map((c) => c.id);

  it('replaces a work and its name before closing', async () => {
    const t = await buildContest({ works: 1 });
    const [entry] = t.bundle.entries;
    const [author] = t.bundle.authors;
    author.name = 'Replacement';
    entry.authorHash = await seal('author', t.contest, { name: author.name, region: author.region }, author.nonce);
    entry.fileHash = await sha256(utf8('Different work'));
    for (const version of [1, 2]) {
      const copy = { ...t, records: t.records.filter((r) => !r.memo.includes(' CLOSE ')) };
      entry.version = version;
      entry.seal = await seal('entry', t.contest, { fileHash: entry.fileHash, authorHash: entry.authorHash, version }, entry.nonce);
      t.records.length = 0;
      t.records.push(...copy.records);
      await t.put(129, 'ENTRY', { entry: entry.id, version, seal: entry.seal });
      await t.put(130, 'CLOSE', { count: 1, hash: await listHash(t.bundle.entries) });
      includes(await failed(t), 'works');
      assert.equal((await verifyReceipt({ ...t, file: t.files[0] })).reason, 'replaced');
      t.records.splice(-2);
    }
    assert.equal(receiptInResult(t), false);
  });

  it('adds a work of their own without listing it', async () => {
    const t = await buildContest();
    await t.put(120, 'ENTRY', { entry: randomHex(4), version: 1, seal: randomHex() });
    includes(await failed(t), 'works');
  });

  it('counts one judge several times and seals that result', async () => {
    const t = await buildContest({ works: 1 });
    const [a, b, c] = t.bundle.ballots;
    t.bundle.ballots = [a, a];
    t.bundle.unopened = [b.judge, c.judge];
    includes(await failed(t), 'scores');
    assert.throws(() => computeResult({ ...t.bundle, codes: t.codes }), /twice/);
  });

  it('shows a judge another file than the one sealed', async () => {
    const t = await buildContest({ works: 1 });
    const [ballot] = t.bundle.ballots;
    ballot.scores[0].file = await sha256(utf8('Different content'));
    t.records = t.records.filter((r) => !r.memo.includes(`BALLOT ${t.contest} ${ballot.judge}`));
    const { createMemo } = await import('../src/index.js');
    const value = await seal('ballot', t.contest, { judge: ballot.judge, scores: ballot.scores }, ballot.nonce);
    t.records.push({ height: 135, txid: 'x', memo: await createMemo('BALLOT', t.contest, { judge: ballot.judge, seal: value }, t.keys.get(ballot.judge)) });
    const report = await verifyContest(t);
    assert.match(report.checks.find((x) => x.id === 'scores').detail, /another file/);
  });

  it('writes rules that cannot be fair', async () => {
    for (const change of [{ drawDelay: 0 }, { minBallots: 1 }, { perEntry: 0 }, { jurySize: 99 }]) {
      const t = structuredClone(sim.bundle);
      Object.assign(t.rules, change);
      const report = await verifyContest({ ...sim, bundle: t });
      assert.match(report.checks[0].detail, /not valid/);
    }
  });

  it('names judges whose scores were not opened, even when all checks pass', async () => {
    const t = await buildContest({ works: 1 });
    const gone = t.bundle.ballots.pop();
    t.bundle.unopened = [gone.judge];
    assert.deepEqual((await verifyContest(t)).unopened, [gone.judge]);
  });
});

it('codes of two judges never meet', async () => {
  const judges = ['00000261', '000003aa']; // independent codes would both be FPSV
  const codes = await drawCodes({ secret: '01'.repeat(32), judges, entryIds: ['00000001'] });
  assert.notEqual(codes[judges[0]]['00000001'], codes[judges[1]]['00000001']);
});

it('the order of fields in the published data does not matter', async () => {
  const bundle = structuredClone(sim.bundle);
  bundle.result = bundle.result.map((r) => Object.fromEntries(Object.entries(r).reverse()));
  assert.equal((await verifyContest({ ...sim, bundle })).ok, true);
});

describe('receipt', () => {
  it('accepts the original file and reports its block', async () => {
    const answer = await verifyReceipt({ receipt: sim.receipt, file: sim.files[0], records: sim.records });
    assert.deepEqual(answer, { ok: true, height: 110, txid: 'sim-2' });
  });

  it('rejects a file with one changed byte', async () => {
    const file = sim.files[0].slice();
    file[0] ^= 1;
    assert.equal((await verifyReceipt({ receipt: sim.receipt, file, records: sim.records })).reason, 'changed');
  });

  it('rejects an altered fingerprint in an otherwise valid receipt', async () => {
    const receipt = { ...sim.receipt, fileHash: '0'.repeat(64) };
    assert.equal((await verifyReceipt({ receipt, file: sim.files[0], records: sim.records })).reason, 'changed');
  });

  it('does not claim success before the record is on chain', async () => {
    const answer = await verifyReceipt({ receipt: sim.receipt, file: sim.files[0], records: [] });
    assert.equal(answer.reason, 'not-on-chain');
    const waiting = sim.records.map((r) => ({ ...r, height: null }));
    assert.equal((await verifyReceipt({ receipt: sim.receipt, file: sim.files[0], records: waiting })).reason, 'not-on-chain');
  });

  it('never reveals the internal id or any judge code', () => {
    const text = JSON.stringify(sim.receipt);
    const entry = sim.bundle.entries[0].id;
    assert.ok(!text.includes(entry));
    for (const codes of Object.values(sim.codes)) assert.ok(!text.includes(`"${codes[entry]}"`));
  });
});

describe('seals', () => {
  it('need a full random nonce', () =>
    assert.throws(() => seal('ballot', 'c', [1], '00')));
  it('separate kinds, so one seal cannot pass for another', async () => {
    const nonce = randomHex();
    assert.notEqual(await seal('task', 'c', 'x', nonce), await seal('entry', 'c', 'x', nonce));
    assert.notEqual(await fingerprint('a', 'x'), await fingerprint('b', 'x'));
  });
});

it('matches the test vectors in PROTOCOL.md', async () => {
  const n = `${'0'.repeat(63)}1`;
  assert.equal(await fingerprint('rules', { b: 1, a: ['é', 2.5] }), '880d86a80894aeaf8890b52298012354f523d10c70f45724581be3c3bee4a69d');
  assert.equal(await seal('ballot', 'c', { a: 1 }, n), '72d923f3eb1c3be20ca5c787c769e6022bdd88b06d58586841ce50535cdaa92f');
  const codes = await drawCodes({ secret: '01'.repeat(32), judges: ['00000261', '000003aa'], entryIds: ['00000001'] });
  assert.deepEqual(Object.values(codes).flatMap(Object.values), ['FPSV', 'SGVY']);
  assert.equal((await shuffle(['a', 'b', 'c', 'd', 'e'], n)).join(' '), 'a b e c d');
});
