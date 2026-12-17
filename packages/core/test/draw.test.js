import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createMemo, createSigner, drawAppealJudge, drawCodes, drawJury, median, outliers, parseMemo, randomHex,
  rank, sha256, total, utf8,
} from '../src/index.js';

const REGIONS = ['Almaty', 'Astana', 'Shymkent', 'Aktau'];
const judges = Array.from({ length: 12 }, (_, i) => ({
  id: i.toString(16).padStart(8, '0'), org: `Org ${i % 6}`, region: REGIONS[i % 4],
}));
const entries = Array.from({ length: 6 }, (_, i) => ({
  id: (100 + i).toString(16).padStart(8, '0'), region: REGIONS[i % 4],
}));
const options = { judges, entries, jurySize: 8, perEntry: 3 };
const block = (i) => sha256(utf8(`block ${i}`));

describe('draw', () => {
  it('keeps its promises over 1000 draws', async () => {
    const secret = randomHex();
    const times = new Map(judges.map((j) => [j.id, 0]));
    for (let i = 0; i < 1000; i++) {
      const draw = await drawJury({ ...options, secret, blockHash: await block(i) });
      for (const entry of entries) {
        const panel = draw.assignments[entry.id].map((id) => judges.find((j) => j.id === id));
        assert.equal(panel.length, 3);
        assert.ok(panel.every((j) => j.region !== entry.region), 'judge from the same region');
        assert.equal(new Set(panel.map((j) => j.org)).size, 3, 'two judges from one organisation');
      }
      draw.jury.slice(0, 8).forEach((id) => times.set(id, times.get(id) + 1));
    }
    // Each judge should be in the first 8 of 12 about 667 times (sd about 15).
    for (const count of times.values()) assert.ok(Math.abs(count - 667) < 75, `biased draw: ${count}`);
  });

  it('is repeatable and does not depend on the order of the lists', async () => {
    const secret = randomHex();
    const blockHash = await block(1);
    const a = await drawJury({ ...options, secret, blockHash });
    const b = await drawJury({
      ...options, judges: [...judges].reverse(), entries: [...entries].reverse(), secret, blockHash,
    });
    assert.deepEqual(a, b);
  });

  it('refuses when there are not enough independent judges', async () => {
    const oneRegion = judges.map((j) => ({ ...j, region: 'Almaty' }));
    await assert.rejects(drawJury({ ...options, judges: oneRegion, secret: randomHex(), blockHash: await block(1) }));
  });

  it('sends an appeal to a judge who has not seen the work', async () => {
    for (let i = 0; i < 200; i++) {
      const assigned = [judges[1].id, judges[2].id, judges[3].id];
      const id = await drawAppealJudge({ secret: randomHex(), blockHash: await block(i), judges, entry: entries[0], assigned });
      assert.ok(!assigned.includes(id));
      assert.notEqual(judges.find((j) => j.id === id).region, entries[0].region);
    }
  });
});

describe('codes', () => {
  it('differ between judges and never repeat for one judge', async () => {
    const secret = randomHex();
    const entryIds = Array.from({ length: 400 }, () => randomHex(4));
    const all = await drawCodes({ secret, judges: judges.map((j) => j.id), entryIds });
    const a = all[judges[0].id];
    const b = all[judges[1].id];
    assert.equal(new Set(Object.values(all).flatMap(Object.values)).size, judges.length * entryIds.length);
    assert.equal(new Set(Object.values(a)).size, 400);
    const same = entryIds.filter((id) => a[id] === b[id]).length;
    assert.ok(same <= 2, `${same} equal codes`);
  });
});

describe('scores', () => {
  it('one dishonest judge cannot beat both honest ones', () => {
    for (let a = 0; a <= 7; a++) for (let b = 0; b <= 7; b++) for (let c = 0; c <= 7; c++) {
      const value = median([a, b, c]);
      assert.ok(value <= Math.max(a, b) && value >= Math.min(a, b));
    }
  });
  it('marks a judge who is far from all the others', () => {
    assert.deepEqual(outliers([2, 3, 7]), [2]);
    assert.deepEqual(outliers([2, 3, 4]), []);
  });
  it('weights criteria and shares equal places', () => {
    assert.equal(total([7, 7], [{ weight: 2 }, { weight: 3 }]), 100);
    assert.equal(total([7, 0], [{ weight: 2 }, { weight: 3 }]), 40);
    assert.deepEqual(rank([{ entry: 'a', total: 5 }, { entry: 'b', total: 9 }, { entry: 'c', total: 5 }, { entry: 'd', total: 1 }])
      .map((r) => r.place), [1, 2, 2, 4]);
  });
});

describe('memo', () => {
  it('fits into 512 bytes, stays printable ASCII and survives Zcash zero padding', async () => {
    const { privateKey } = await createSigner();
    const hash = 'a'.repeat(64);
    const all = [
      ['RULES', { hash }], ['TASK', { seal: hash }], ['ENTRY', { entry: '00000001', version: 999999, seal: hash }],
      ['CLOSE', { count: 999999, hash }], ['BALLOT', { judge: '00000001', seal: hash }],
      ['FIX', { judge: '00000001', seal: hash }], ['RESULT', { hash }],
    ];
    for (const [type, values] of all) {
      const memo = await createMemo(type, '0123456789abcdef', values, privateKey);
      assert.match(memo, /^[\x20-\x7e]{1,512}$/);
      assert.equal(parseMemo(memo.padEnd(512, '\0')).type, type);
    }
  });
  it('rejects malformed records', () => {
    for (const memo of [null, '', 'ADIL1', 'ADIL1 RULES x y z', 'ADIL1 toString 0123456789abcdef a b']) {
      assert.equal(parseMemo(memo), null);
    }
  });
});
