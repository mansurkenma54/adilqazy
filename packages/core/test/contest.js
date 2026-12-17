// Builds a complete SIMULATED contest. Every person here is invented.

import {
  computeResult, contestIdFor, correctionData, createMemo, createSigner, drawAppealJudge,
  drawCodes, drawJury, fingerprint, listHash, randomHex, rulesHash, seal, sha256, taskHash, utf8,
} from '../src/index.js';

const REGIONS = ['Almaty', 'Astana', 'Shymkent', 'Aktau'];

export async function buildContest({ works = 6, judgeCount = 12 } = {}) {
  const host = await createSigner();
  const contest = await contestIdFor(host.publicKey);
  const keys = new Map();
  const judges = [];
  for (let i = 0; i < judgeCount; i++) {
    const signer = await createSigner();
    const judge = { id: randomHex(4), org: `Org ${i % 6}`, region: REGIONS[i % 4], publicKey: signer.publicKey };
    keys.set(judge.id, signer.privateKey);
    judges.push(judge);
  }
  const rules = {
    title: 'Simulated olympiad', jurySize: 8, perEntry: 3, minBallots: 2, drawDelay: 2, judgingHours: 48,
    criteria: [{ name: 'Idea', weight: 2 }, { name: 'Proof', weight: 3 }],
  };
  const records = [];
  const put = async (height, type, values, key = host.privateKey) =>
    records.push({ height, txid: `sim-${records.length}`, memo: await createMemo(type, contest, values, key) });

  const secret = randomHex();
  const secretNonce = randomHex();
  await put(100, 'RULES', { hash: await rulesHash(rules, judges, await seal('secret', contest, secret, secretNonce)) });

  const taskNonce = randomHex();
  const task = { text: { en: 'Prove that 1 + 1 = 2' }, nonce: taskNonce };
  task.hash = await taskHash(task.text);
  await put(101, 'TASK', { seal: await seal('task', contest, task.hash, taskNonce) });

  const entries = [];
  const authors = [];
  const files = [];
  for (let i = 0; i < works; i++) {
    const id = randomHex(4);
    const author = { entry: id, name: `Team ${i + 1}`, region: REGIONS[i % 4], nonce: randomHex() };
    const file = utf8(`Solution number ${i + 1}`);
    const entry = {
      id, version: 1, fileHash: await sha256(file), nonce: randomHex(),
      authorHash: await seal('author', contest, { name: author.name, region: author.region }, author.nonce),
    };
    entry.seal = await seal('entry', contest,
      { fileHash: entry.fileHash, authorHash: entry.authorHash, version: 1 }, entry.nonce);
    entries.push(entry); authors.push(author); files.push(file);
    await put(110 + i, 'ENTRY', { entry: id, version: 1, seal: entry.seal });
  }
  await put(130, 'CLOSE', { count: works, hash: await listHash(entries) });

  const blockHash = async (height) => sha256(utf8(`simulated block ${height}`));
  const hash = await blockHash(132);
  const regions = authors.map((a) => ({ id: a.entry, region: a.region }));
  const draw = await drawJury({ secret, blockHash: hash, judges, entries: regions, jurySize: 8, perEntry: 3 });

  const codes = await drawCodes({ secret, judges: judges.map((j) => j.id), entryIds: entries.map((e) => e.id) });
  const ballots = [];
  for (const judge of [...new Set(Object.values(draw.assignments).flat())]) {
    const scores = Object.entries(draw.assignments).filter(([, ids]) => ids.includes(judge))
      .map(([entry], i) => ({
        code: codes[judge][entry], file: entries.find((e) => e.id === entry).fileHash, values: [2 + (i % 3), 3 + (i % 2)], reasons: ['Clear idea', 'One gap'],
      }));
    const ballot = { judge, scores, nonce: randomHex() };
    ballots.push(ballot);
    await put(135, 'BALLOT', { judge, seal: await seal('ballot', contest, { judge, scores }, ballot.nonce) }, keys.get(judge));
  }

  const plain = computeResult({ rules, entries, ballots, corrections: [], codes });
  const appealed = regions[0];
  const appealJudge = await drawAppealJudge({
    secret, blockHash: hash, judges, entry: appealed, assigned: draw.assignments[appealed.id],
  });
  const correction = {
    entry: appealed.id, criterion: 1, judge: appealJudge, score: 6, nonce: randomHex(),
    before: plain.find((r) => r.entry === appealed.id).criteria[1].before,
    argument: 'Please look at the second method', reason: 'A second valid method was not counted',
  };
  await put(140, 'FIX', {
    judge: appealJudge, seal: await seal('fix', contest, correctionData(correction, codes, entries[0].fileHash), correction.nonce),
  }, keys.get(appealJudge));

  const result = computeResult({ rules, entries, ballots, corrections: [correction], codes });
  await put(145, 'RESULT', { hash: await fingerprint('result', result) });

  const bundle = {
    contestKey: host.publicKey, rules, judges, secret, secretNonce,
    task, entries, authors, draw: { height: 132, blockHash: hash, ...draw }, ballots, unopened: [], corrections: [correction], result,
  };
  const receipt = {
    contestKey: host.publicKey, version: 1, authorHash: entries[0].authorHash,
    nonce: entries[0].nonce, seal: entries[0].seal, fileHash: entries[0].fileHash,
  };
  return { bundle, records, blockHash, receipt, files, codes, host, contest, keys, put };
}
