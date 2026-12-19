// Re-checks a whole contest from its on-chain records and the opened data.
// It never trusts the server: every claim is recomputed here.

import { canonical, contestIdFor, fingerprint, seal, sha256 } from './crypto.js';
import { drawAppealJudge, drawCodes, drawJury } from './draw.js';
import { isSignedBy, JUDGE_RECORDS, parseMemo } from './memo.js';
import { assertRules, assertScores, median, outliers, rank, total } from './score.js';

/** Order inside the hash is fixed, so the list cannot be silently rearranged. */
export const listHash = (entries) =>
  fingerprint('list', entries
    .map(({ id, version, seal: value }) => ({ id, version, seal: value }))
    .sort((a, b) => (a.id < b.id ? -1 : 1)));

export const rulesHash = (rules, judges, secretSeal) =>
  fingerprint('rules', { rules, judges, secretSeal });

/** The task exactly as published, in all its languages. */
export const taskHash = (text) => fingerprint('task', text);

export const openedBallotsHash = (ballots) => fingerprint('appeals', [...ballots]
  .sort((a, b) => a.judge.localeCompare(b.judge)));

/** The participant's request is committed separately from the judge's answer. */
export const appealData = ({ entrySeal, criterion, argument }) => ({ entrySeal, criterion, argument });

const same = (a, b) => canonical(a) === canonical(b);
const distinct = (list) => new Set(list).size === list.length;

/** Keeps authentic records only and sorts them by position in the chain. */
export async function readRecords(raw, contestKey, judges) {
  const contest = await contestIdFor(contestKey);
  const keys = new Map(judges.map((judge) => [judge.id, judge.publicKey]));
  const records = [];
  for (const item of raw) {
    const record = parseMemo(item.memo);
    if (!record || record.contest !== contest) continue;
    const key = JUDGE_RECORDS.has(record.type) ? keys.get(record.judge) : contestKey;
    if (!key || !(await isSignedBy(record, key))) continue;
    records.push({ ...record, height: item.height, txid: item.txid });
  }
  return records.sort((a, b) => a.height - b.height);
}

/** Medians, corrections, totals and places. Used by the server and the verifier. */
export function computeResult({ rules, entries, ballots, corrections, codes }) {
  if (!distinct(ballots.map((b) => b.judge))) throw new Error('a judge is counted twice');
  const scored = entries.map(({ id }) => {
    const given = ballots.flatMap((ballot) => {
      const row = ballot.scores.find((s) => s.code === codes[ballot.judge]?.[id]);
      return row ? [{ judge: ballot.judge, values: row.values }] : [];
    });
    if (given.length < rules.minBallots) throw new Error('not enough opened ballots for a work');
    const criteria = rules.criteria.map((_, i) => {
      const values = given.map((g) => g.values[i]);
      const before = median(values);
      const fix = corrections.find((c) => c.entry === id && c.criterion === i);
      return {
        before,
        final: fix ? fix.score : before,
        outliers: outliers(values).map((index) => given[index].judge),
      };
    });
    return { entry: id, criteria, total: total(criteria.map((c) => c.final), rules.criteria) };
  });
  return rank(scored);
}

/**
 * @param {object} input.bundle       opened data published after the contest
 * @param {{memo,height,txid}[]} input.records   read from Zcash
 * @param {(height:number)=>Promise<string>} input.blockHash
 * @returns {Promise<{ok:boolean, contest:string, checks:{id:string, ok:boolean, detail:string}[], unopened:string[]}>}
 *   `unopened` lists judges who sealed no scores or, as the organiser says, never opened them.
 *   Zcash cannot show who is to blame, so a reader has to see this even when every check passes.
 */
export async function verifyContest({ bundle, records: raw, blockHash, blockTime }) {
  const checks = [];
  const check = async (id, run) => {
    try {
      const detail = await run();
      checks.push({ id, ok: true, detail: detail ?? '' });
    } catch (error) {
      checks.push({ id, ok: false, detail: error.message });
    }
  };
  const need = (condition, message) => { if (!condition) throw new Error(message); };

  const { rules, judges, entries, authors, ballots, corrections } = bundle;
  const contest = await contestIdFor(bundle.contestKey);
  const records = await readRecords(raw, bundle.contestKey, judges);
  const all = (type) => records.filter((r) => r.type === type);
  const one = (type) => {
    const found = all(type);
    need(found.length === 1, `expected one ${type} record, found ${found.length}`);
    return found[0];
  };
  const sealed = async (kind, data, nonce, expected, message) =>
    need((await seal(kind, contest, data, nonce)) === expected, message);

  await check('rules', async () => {
    assertRules(rules, judges);
    const secretSeal = await seal('secret', contest, bundle.secret, bundle.secretNonce);
    need((await rulesHash(rules, judges, secretSeal)) === one('RULES').hash,
      'rules, judges or the draw secret were changed');
  });

  await check('task', async () => {
    need(await taskHash(bundle.task.text) === bundle.task.hash, 'the text of the task was changed');
    await sealed('task', bundle.task.hash, bundle.task.nonce, one('TASK').seal, 'the task does not match its seal');
  });

  await check('order', async () => {
    const heights = (type) => all(type).map((r) => r.height);
    const close = one('CLOSE').height;
    need(one('RULES').height < Math.min(...heights('ENTRY')), 'rules were sealed after works');
    need(one('TASK').height < Math.min(...heights('ENTRY')), 'the task was sealed after works');
    need(Math.max(...heights('ENTRY')) <= close, 'a work was sealed after closing');
    need(Math.min(...heights('BALLOT')) > close + rules.drawDelay, 'scores were sealed before the draw');
    need(Math.min(Infinity, ...heights('FIX')) > Math.max(...heights('BALLOT')), 'a correction came before the scores');
    need(one('RESULT').height > Math.max(...heights('BALLOT'), ...heights('FIX')), 'the result was sealed too early');
    if ('appealSeconds' in rules) {
      const appeal = one('APPEALS');
      const result = one('RESULT');
      need(appeal.height > Math.max(...heights('BALLOT')), 'appeals opened before scores were sealed');
      need(Math.min(Infinity, ...heights('FIX')) > appeal.height, 'a correction came before appeals opened');
      need(heights('REQUEST').every((height) => height > appeal.height && height < result.height), 'an appeal request is outside the recorded appeal phase');
      need(result.height > appeal.height, 'the result came before appeals opened');
      const openedAt = await blockTime(appeal.height);
      const finishedAt = await blockTime(result.height);
      need(Number.isFinite(openedAt) && Number.isFinite(finishedAt)
        && finishedAt >= openedAt + rules.appealSeconds * 1000, 'the appeal window was cut short');
      if (rules.closesAt !== null) {
        const closedAt = await blockTime(close);
        need(Number.isFinite(closedAt) && closedAt >= rules.closesAt, 'submissions closed before their sealed deadline');
      }
    }
  });

  await check('works', async () => {
    const onChain = new Map();
    for (const r of all('ENTRY')) {
      // A second seal for the same work would let the organiser replace it.
      need((onChain.get(r.entry)?.seal ?? r.seal) === r.seal, 'a work was sealed twice with different content');
      onChain.set(r.entry, r);
    }
    need(distinct(entries.map((e) => e.id)), 'a work is listed twice');
    need(onChain.size === entries.length, 'a sealed work is missing from the list, or one was added');
    for (const entry of entries) {
      const record = onChain.get(entry.id);
      need(record && Number(record.version) === 1 && entry.version === 1 && record.seal === entry.seal,
        'the list differs from the sealed works');
      await sealed('entry', { fileHash: entry.fileHash, authorHash: entry.authorHash, version: entry.version },
        entry.nonce, entry.seal, 'a work does not match its seal');
    }
    const close = one('CLOSE');
    need(Number(close.count) === entries.length && close.hash === await listHash(entries),
      'the list was changed after closing');
    return `${entries.length}`;
  });

  await check('names', async () => {
    need(authors.length === entries.length, 'a name is missing');
    for (const entry of entries) {
      const author = authors.find((a) => a.entry === entry.id);
      need(author, 'a name is missing');
      await sealed('author', { name: author.name, region: author.region }, author.nonce,
        entry.authorHash, 'a name was moved to another work');
    }
  });

  let draw;
  let hash;
  let codes = {};
  const regions = entries.map(({ id }) => ({ id, region: authors.find((a) => a.entry === id)?.region }));
  await check('draw', async () => {
    const height = one('CLOSE').height + rules.drawDelay;
    hash = await blockHash(height);
    draw = await drawJury({
      secret: bundle.secret, blockHash: hash, judges, entries: regions,
      jurySize: rules.jurySize, perEntry: rules.perEntry,
    });
    need(same({ height, blockHash: hash, ...draw }, bundle.draw), 'the judges or the block are not the ones the draw gives');
    codes = await drawCodes({ secret: bundle.secret, judges: judges.map((j) => j.id), entryIds: entries.map((e) => e.id) });
    return `${height}`;
  });

  await check('scores', async () => {
    need(draw, 'the draw could not be repeated');
    const recorded = all('BALLOT');
    need(distinct(recorded.map((r) => r.judge)), 'a judge sealed scores twice');
    need(distinct(ballots.map((b) => b.judge)), 'scores of one judge are counted twice');
    for (const ballot of ballots) {
      const record = recorded.find((r) => r.judge === ballot.judge);
      need(record, 'scores have no seal');
      await sealed('ballot', { judge: ballot.judge, scores: ballot.scores }, ballot.nonce,
        record.seal, 'scores were changed after sealing');
      const expected = Object.entries(draw.assignments)
        .filter(([, ids]) => ids.includes(ballot.judge))
        .map(([entry]) => codes[ballot.judge][entry]).sort();
      need(same(ballot.scores.map((s) => s.code).sort(), expected),
        'a judge scored works that were not assigned');
      const files = new Map(entries.map((e) => [codes[ballot.judge][e.id], e.fileHash]));
      for (const s of ballot.scores) {
        assertScores(s.values, rules.criteria);
        need(s.reasons?.length === s.values.length && s.reasons.every((r) => r?.trim()), 'a score has no reason');
        need(s.file === files.get(s.code), 'a judge was shown another file');
      }
    }
    const silent = [...new Set(Object.values(draw.assignments).flat())]
      .filter((id) => !ballots.some((b) => b.judge === id));
    need(same(silent.sort(), [...bundle.unopened].sort()),
      'a judge did not open scores and this was not announced');
    if ('appealSeconds' in rules) {
      need(await openedBallotsHash(ballots) === one('APPEALS').hash, 'opened scores changed after appeals began');
    }
    return `${ballots.length}`;
  });

  await check('corrections', async () => {
    need(draw, 'the draw could not be repeated');
    const recorded = all('FIX');
    need(recorded.length === corrections.length, 'a correction has no record, or one was hidden');
    need(new Set(corrections.map((c) => `${c.entry}|${c.criterion}`)).size === corrections.length,
      'one criterion was corrected twice');
    const plain = computeResult({ rules, entries, ballots, corrections: [], codes });
    for (const c of corrections) {
      const entry = regions.find((r) => r.id === c.entry);
      const expected = await drawAppealJudge({
        secret: bundle.secret, blockHash: hash, judges, entry, assigned: draw.assignments[c.entry],
      });
      need(c.judge === expected, 'the appeal went to the wrong judge');
      need(c.reason?.trim(), 'a correction has no reason');
      assertScores([c.score], [0]);
      need(plain.find((r) => r.entry === c.entry).criteria[c.criterion].before === c.before,
        'the old score in a correction is wrong');
      const { fileHash } = entries.find((e) => e.id === c.entry);
      const value = await seal('fix', contest, correctionData(c, codes, fileHash), c.nonce);
      need(recorded.some((r) => r.judge === c.judge && r.seal === value), 'a correction was changed');
    }
    return `${corrections.length}`;
  });

  await check('result', async () => {
    const places = computeResult({ rules, entries, ballots, corrections, codes });
    need(same(places, bundle.result), 'the places are calculated wrongly');
    need((await fingerprint('result', places)) === one('RESULT').hash, 'the result was changed');
  });

  if (rules.appealRecords) await check('requests', async () => {
    const requests = bundle.requests;
    const recorded = all('REQUEST');
    need(Array.isArray(requests) && requests.length === recorded.length, 'a request is missing or was added');
    const key = (a) => `${a.entry}|${a.criterion}`;
    need(distinct(requests.map(key)) && distinct(recorded.map((r) => r.seal)), 'a request is repeated');
    const pending = [];
    for (const request of requests) {
      need(entries.some((e) => e.id === request.entry && e.seal === request.entrySeal) && Number.isInteger(request.criterion)
        && request.criterion >= 0 && request.criterion < rules.criteria.length
        && typeof request.argument === 'string' && request.argument.trim(), 'invalid appeal request');
      const value = await seal('appeal-request', contest, appealData(request), request.nonce);
      need(value === request.seal && recorded.some((r) => r.seal === value), 'an appeal request was changed');
      const correction = corrections.find((c) => key(c) === key(request));
      if (correction) {
        need(correction.argument === request.argument, 'the answer references another appeal');
        const value = await seal('fix', contest, correctionData(correction, codes, entries.find((e) => e.id === correction.entry).fileHash), correction.nonce);
        need(all('FIX').some((r) => r.seal === value && r.height >= recorded.find((r) => r.seal === request.seal).height), 'an answer preceded its request');
      } else pending.push({ entry: request.entry, criterion: request.criterion, argument: request.argument });
    }
    need(corrections.every((c) => requests.some((r) => key(r) === key(c))), 'a correction has no request');
    need(Array.isArray(bundle.unanswered) && same(pending.map(key).sort(), bundle.unanswered.map(key).sort())
      && pending.every((p) => bundle.unanswered.some((a) => same(a, p))), 'unanswered appeals were changed');
    return String(requests.length);
  });

  return { ok: checks.every((c) => c.ok), contest, checks, unopened: bundle.unopened ?? [] };
}

/** What an appeal judge seals. It contains the code, never the work's real id. */
export const correctionData = (c, codes, file) => ({
  code: codes[c.judge][c.entry],
  file,
  argument: c.argument,
  criterion: c.criterion,
  before: c.before,
  score: c.score,
  reason: c.reason,
});

/** Participant's check: is this exactly the file that was sealed, and when? */
export async function verifyReceipt({ receipt, file, records: raw }) {
  const contest = await contestIdFor(receipt.contestKey);
  const fileHash = await sha256(file);
  if (receipt.fileHash !== undefined && receipt.fileHash !== fileHash) return { ok: false, reason: 'changed' };
  const value = await seal('entry', contest, {
    fileHash, authorHash: receipt.authorHash, version: receipt.version,
  }, receipt.nonce);
  if (value !== receipt.seal) return { ok: false, reason: 'changed' };
  const records = await readRecords(raw, receipt.contestKey, []);
  const record = records.find((r) => r.type === 'ENTRY' && r.seal === value && Number.isInteger(r.height));
  if (record && records.some((r) => r.type === 'ENTRY' && r.entry === record.entry && r.seal !== value)) {
    return { ok: false, reason: 'replaced' };
  }
  return record
    ? { ok: true, height: record.height, txid: record.txid }
    : { ok: false, reason: 'not-on-chain' };
}

/** After the contest: is this very work, under this very name, in the published list? */
export const receiptInResult = ({ receipt, bundle }) =>
  receipt.contestKey === bundle.contestKey && bundle.entries.some((e) =>
    e.seal === receipt.seal && e.fileHash === receipt.fileHash && e.authorHash === receipt.authorHash);

/** A saved appeal receipt can be checked against the opened data and authentic records. */
export async function verifyAppealReceipt({ receipt, bundle, records: raw }) {
  if (receipt.contestKey !== bundle.contestKey || !bundle.rules.appealRecords || !Array.isArray(bundle.requests)
    || !/^[0-9a-f]{64}$/.test(receipt.nonce ?? '')) return false;
  const contest = await contestIdFor(receipt.contestKey);
  const value = await seal('appeal-request', contest, appealData(receipt), receipt.nonce);
  const records = await readRecords(raw, receipt.contestKey, []);
  return value === receipt.seal && bundle.requests.some((request) => request.seal === value)
    && records.some((record) => record.type === 'REQUEST' && Number.isInteger(record.height) && record.seal === value);
}
