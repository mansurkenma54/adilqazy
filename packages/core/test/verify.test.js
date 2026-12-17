import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { fingerprint, randomHex, seal, sha256, utf8, verifyContest, verifyReceipt } from '../src/index.js';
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
    'task replaced': ['task', async (b) => { b.task.fileHash = await sha256(utf8('easier task')); }],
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

  it('does not claim success before the record is on chain', async () => {
    const answer = await verifyReceipt({ receipt: sim.receipt, file: sim.files[0], records: [] });
    assert.equal(answer.reason, 'not-on-chain');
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
