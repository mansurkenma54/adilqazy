// Re-checks a whole contest from its on-chain records and the opened data.
// It never trusts the server: every claim is recomputed here.

import { contestIdFor, fingerprint, seal, sha256 } from './crypto.js';
import { codesFor, drawAppealJudge, drawJury } from './draw.js';
import { isSignedBy, JUDGE_RECORDS, parseMemo } from './memo.js';
import { assertScores, median, outliers, rank, total } from './score.js';

/** Order inside the hash is fixed, so the list cannot be silently rearranged. */
export const listHash = (entries) =>
  fingerprint('list', entries
    .map(({ id, version, seal: value }) => ({ id, version, seal: value }))
    .sort((a, b) => (a.id < b.id ? -1 : 1)));

export const rulesHash = (rules, judges, secretSeal) =>
  fingerprint('rules', { rules, judges, secretSeal });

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
 * @returns {Promise<{ok:boolean, checks:{id:string, ok:boolean, detail:string}[]}>}
 */
export async function verifyContest({ bundle, records: raw, blockHash }) {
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
    const secretSeal = await seal('secret', contest, bundle.secret, bundle.secretNonce);
    need((await rulesHash(rules, judges, secretSeal)) === one('RULES').hash,
      'rules, judges or the draw secret were changed');
  });

  await check('task', () => sealed('task', bundle.task.fileHash, bundle.task.nonce,
    one('TASK').seal, 'the task does not match its seal'));

  await check('order', async () => {
    const heights = (type) => all(type).map((r) => r.height);
    const close = one('CLOSE').height;
    need(one('RULES').height < Math.min(...heights('ENTRY')), 'rules were sealed after works');
    need(one('TASK').height < Math.min(...heights('ENTRY')), 'the task was sealed after works');
    need(Math.max(...heights('ENTRY')) <= close, 'a work was sealed after closing');
    need(Math.min(...heights('BALLOT')) > close + rules.drawDelay, 'scores were sealed before the draw');
    need(Math.min(Infinity, ...heights('FIX')) >= Math.max(...heights('BALLOT')), 'a correction came before the scores');
    need(one('RESULT').height >= Math.max(...heights('BALLOT'), ...heights('FIX')), 'the result was sealed too early');
  });

  await check('works', async () => {
    const onChain = new Map();
    for (const r of all('ENTRY')) {
      const known = onChain.get(r.entry);
      need(!known || known.version !== r.version || known.seal === r.seal, 'one version was sealed twice');
      if (!known || Number(r.version) > Number(known.version)) onChain.set(r.entry, r);
    }
    need(onChain.size === entries.length, 'a sealed work is missing from the list, or one was added');
    for (const entry of entries) {
      const record = onChain.get(entry.id);
      need(record && Number(record.version) === entry.version && record.seal === entry.seal,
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
  const codes = {};
  const regions = entries.map(({ id }) => ({ id, region: authors.find((a) => a.entry === id)?.region }));
  await check('draw', async () => {
    const height = one('CLOSE').height + rules.drawDelay;
    hash = await blockHash(height);
    draw = await drawJury({
      secret: bundle.secret, blockHash: hash, judges, entries: regions,
      jurySize: rules.jurySize, perEntry: rules.perEntry,
    });
    need(JSON.stringify(sortKeys(draw.assignments)) === JSON.stringify(sortKeys(bundle.draw.assignments)),
      'the judges are not the ones the block selected');
    for (const { id } of judges) {
      codes[id] = await codesFor({ secret: bundle.secret, judge: id, entryIds: entries.map((e) => e.id) });
    }
    return `${height}`;
  });

  await check('scores', async () => {
    need(draw, 'the draw could not be repeated');
    const recorded = all('BALLOT');
    need(new Set(recorded.map((r) => r.judge)).size === recorded.length, 'a judge sealed scores twice');
    for (const ballot of ballots) {
      const record = recorded.find((r) => r.judge === ballot.judge);
      need(record, 'scores have no seal');
      await sealed('ballot', { judge: ballot.judge, scores: ballot.scores }, ballot.nonce,
        record.seal, 'scores were changed after sealing');
      const expected = Object.entries(draw.assignments)
        .filter(([, ids]) => ids.includes(ballot.judge))
        .map(([entry]) => codes[ballot.judge][entry]).sort();
      need(JSON.stringify(ballot.scores.map((s) => s.code).sort()) === JSON.stringify(expected),
        'a judge scored works that were not assigned');
      ballot.scores.forEach((s) => assertScores(s.values, rules.criteria));
    }
    const silent = [...new Set(Object.values(draw.assignments).flat())]
      .filter((id) => !ballots.some((b) => b.judge === id));
    need(JSON.stringify(silent.sort()) === JSON.stringify([...bundle.unopened].sort()),
      'a judge did not open scores and this was not announced');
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
      const value = await seal('fix', contest, correctionData(c, codes), c.nonce);
      need(recorded.some((r) => r.judge === c.judge && r.seal === value), 'a correction was changed');
    }
    return `${corrections.length}`;
  });

  await check('result', async () => {
    const places = computeResult({ rules, entries, ballots, corrections, codes });
    need(JSON.stringify(places) === JSON.stringify(bundle.result), 'the places are calculated wrongly');
    need((await fingerprint('result', places)) === one('RESULT').hash, 'the result was changed');
  });

  return { ok: checks.every((c) => c.ok), checks };
}

const sortKeys = (object) =>
  Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : 1)));

/** What an appeal judge seals. It contains the code, never the work's real id. */
export const correctionData = (c, codes) => ({
  code: codes[c.judge][c.entry],
  criterion: c.criterion,
  before: c.before,
  score: c.score,
  reason: c.reason,
});

/** Participant's check: is this exactly the file that was sealed, and when? */
export async function verifyReceipt({ receipt, file, records: raw }) {
  const contest = await contestIdFor(receipt.contestKey);
  const value = await seal('entry', contest, {
    fileHash: await sha256(file), authorHash: receipt.authorHash, version: receipt.version,
  }, receipt.nonce);
  if (value !== receipt.seal) return { ok: false, reason: 'changed' };
  const records = await readRecords(raw, receipt.contestKey, []);
  const record = records.find((r) => r.type === 'ENTRY' && r.seal === value);
  return record
    ? { ok: true, height: record.height, txid: record.txid }
    : { ok: false, reason: 'not-on-chain' };
}
