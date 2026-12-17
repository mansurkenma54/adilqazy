// The life of a contest. Every stage waits for its records to be in a block, so
// the order on the chain always matches the order the rules promise:
//
//   preparing > open > closing > judging > appeals > sealing > finished

import { randomInt } from 'node:crypto';
import {
  assertScores, computeResult, contestIdFor, correctionData, createMemo, createSigner,
  drawAppealJudge, drawCodes, drawJury, fingerprint, isSignedBy, listHash, parseMemo, randomHex, rulesHash, seal,
  sha256, taskHash, utf8,
} from '../../../packages/core/src/index.js';
import { APPEAL, DISHONEST_REMARK, GUEST_QUALITY, REMARKS, TASK, WORKS } from './samples.js';
import { tokenHash } from './store.js';

export const REGIONS = ['Almaty', 'Astana', 'Shymkent', 'Aktau'];
export const MAX_FILE_BYTES = 4 * 1024 * 1024; // Vercel takes requests of up to 4.5 MB
const MAX_ENTRIES = 300;
const HEX32 = /^[0-9a-f]{64}$/;

export class UserError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.status = status;
  }
}
const need = (condition, code, status) => { if (!condition) throw new UserError(code, status); };
const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max + 1) : '');

export class Contests {
  constructor({ store, chain }) {
    Object.assign(this, { store, chain });
  }

  // --- Creating ---------------------------------------------------------------

  /**
   * kind: 'live' accepts works from visitors and stays open, 'recorded' plays itself
   * to the end, 'trial' is one visitor's private contest. All judges are invented.
   */
  async create({ kind, lang = 'en', judgeCount = 30 }) {
    const mailbox = this.chain.freeMailbox(this.store.all('SELECT mailbox FROM contests').map((c) => c.mailbox));
    need(mailbox, 'no-mailbox', 503);
    const host = await createSigner();
    const id = await contestIdFor(host.publicKey);
    const judges = [];
    const judgeKeys = {};
    for (let i = 0; i < judgeCount; i++) {
      const signer = await createSigner();
      const judge = {
        id: randomHex(4), name: `Judge ${i + 1}`, org: `Organisation ${(i % 10) + 1}`,
        region: REGIONS[i % REGIONS.length], publicKey: signer.publicKey,
      };
      judges.push(judge);
      judgeKeys[judge.id] = signer.privateKey;
    }
    const rules = {
      title: { en: 'SealScore demo olympiad', ru: 'Демонстрационная олимпиада SealScore' },
      jurySize: 8, perEntry: 3, minBallots: 2, drawDelay: 2, judgingHours: 48,
      criteria: [
        { name: { en: 'Idea', ru: 'Идея' }, weight: 2 },
        { name: { en: 'Proof', ru: 'Доказательство' }, weight: 3 },
      ],
    };
    const hidden = {
      hostKey: host.privateKey, judgeKeys, secret: randomHex(), secretNonce: randomHex(), taskNonce: randomHex(),
      lang, quality: {}, ballots: {}, corrections: [], seat: null,
    };
    const rulesValue = await rulesHash(rules, judges, await seal('secret', id, hidden.secret, hidden.secretNonce));
    const taskSeal = await seal('task', id, await taskHash(TASK), hidden.taskNonce);
    const rulesMemo = await createMemo('RULES', id, { hash: rulesValue }, host.privateKey);
    const taskMemo = await createMemo('TASK', id, { seal: taskSeal }, host.privateKey);
    this.store.transaction(() => {
      this.store.run('INSERT INTO contests VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        id, kind, 'preparing', host.publicKey, JSON.stringify({ rules, judges, task: TASK }),
        this.#lock(id, hidden), Date.now(), mailbox);
      this.store.addRecord(id, 'RULES', rulesValue, rulesMemo);
      this.store.addRecord(id, 'TASK', taskSeal, taskMemo);
    });
    return id;
  }

  /** Adds the invented works, through the same checks as a visitor's work. */
  async addSamples(contestId, count = WORKS.length) {
    const contest = this.#contest(contestId);
    for (const sample of WORKS.slice(0, count)) {
      const file = utf8(sample[contest.hidden.lang]);
      const claim = { name: sample.name, region: sample.region, nonce: randomHex(), authorNonce: randomHex() };
      const authorHash = await seal('author', contest.id, { name: claim.name, region: claim.region }, claim.authorNonce);
      claim.seal = await seal('entry', contest.id, { fileHash: await sha256(file), authorHash, version: 1 }, claim.nonce);
      await this.submit({ contestId, token: randomHex(), file, fileName: 'solution.txt', claim, quality: sample.quality });
    }
  }

  // --- Storage helpers --------------------------------------------------------

  #lock(id, hidden) {
    return this.store.encrypt(Buffer.from(JSON.stringify(hidden)), `contest|${id}`).toString('base64');
  }
  #contest(id) {
    const row = this.store.get('SELECT * FROM contests WHERE id = ?', id);
    need(row, 'not-found', 404);
    const hidden = JSON.parse(this.store.decrypt(Buffer.from(row.private_data, 'base64'), `contest|${id}`));
    return { id, kind: row.kind, mailbox: row.mailbox, stage: row.stage, contestKey: row.contest_key, ...JSON.parse(row.public_data), hidden, read: row.private_data };
  }
  /** Saves the new stage, the hidden state and new records together or not at all. */
  #save(contest, stage, records = []) {
    this.store.transaction(() => {
      // Someone else changed the contest since it was read: nothing is overwritten.
      const now = this.store.get('SELECT stage, private_data FROM contests WHERE id = ?', contest.id);
      need(now.stage === contest.stage && now.private_data === contest.read, 'busy', 409);
      this.store.run('UPDATE contests SET stage = ?, private_data = ? WHERE id = ?',
        stage, this.#lock(contest.id, contest.hidden), contest.id);
      for (const record of records) this.store.addRecord(contest.id, ...record);
    });
  }
  #entries(contestId) {
    return this.store.all('SELECT * FROM entries WHERE contest_id = ? ORDER BY id', contestId).map((row) => ({
      id: row.id, version: row.version, fileHash: row.file_hash, authorHash: row.author_hash, nonce: row.nonce, seal: row.seal,
    }));
  }
  #author(entryId) {
    const { author } = this.store.get('SELECT author FROM entries WHERE id = ?', entryId);
    return JSON.parse(this.store.decrypt(author, `author|${entryId}`));
  }
  #records(contestId, type) {
    return this.store.all('SELECT * FROM records WHERE contest_id = ? AND type = ?', contestId, type);
  }
  #allMined(contestId) {
    return !this.store.get("SELECT 1 FROM records WHERE contest_id = ? AND status <> 'mined' LIMIT 1", contestId);
  }
  /** The newest finished contest that the public may check. */
  lastFinished() {
    return this.store.get("SELECT id FROM contests WHERE stage = 'finished' ORDER BY created_at DESC, rowid DESC LIMIT 1");
  }
  /** Newest first. `stage` narrows the search, for example to finished contests. */
  latest(kind, stage) {
    return this.store.get(
      `SELECT id, stage FROM contests WHERE kind = ? ${stage ? 'AND stage = ?' : ''} ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      ...[kind, stage].filter(Boolean));
  }

  // --- Moving forward ---------------------------------------------------------

  /** Moves every unfinished contest one stage ahead if its records allow it. */
  async tick() {
    for (const { id } of this.store.all("SELECT id FROM contests WHERE stage <> 'finished'")) {
      const contest = this.#contest(id);
      if (!this.#allMined(id)) continue;
      const step = {
        preparing: () => this.#save(contest, 'open'),
        open: () => contest.kind === 'recorded'
          && (this.#entries(id).length ? this.close(id) : this.addSamples(id)),
        closing: () => this.#closeOrDraw(contest),
        judging: () => this.#openAppeals(contest),
        appeals: () => contest.kind === 'recorded' && this.#playAppeal(contest),
        sealing: () => this.#sealResult(contest),
      }[contest.stage];
      await step?.();
    }
  }

  close(id) {
    const contest = this.#contest(id);
    need(contest.stage === 'open', 'not-open', 409);
    need(this.#entries(id).length, 'no-works', 409);
    this.#save(contest, 'closing'); // from here on nothing new is accepted
  }

  /** First the list is sealed, then the block that comes after it makes the draw. */
  async #closeOrDraw(contest) {
    const { id, hidden, rules, judges } = contest;
    const entries = this.#entries(id);
    const [close] = this.#records(id, 'CLOSE');
    if (!close) {
      const hash = await listHash(entries);
      const memo = await createMemo('CLOSE', id, { count: entries.length, hash }, hidden.hostKey);
      this.#save(contest, 'closing', [['CLOSE', hash, memo]]);
      return;
    }
    const height = close.height + rules.drawDelay;
    if (await this.chain.tip() < height + this.chain.confirmations) return;

    const blockHash = await this.chain.blockHash(height);
    const draw = await drawJury({
      secret: hidden.secret, blockHash, judges, jurySize: rules.jurySize, perEntry: rules.perEntry,
      entries: entries.map((e) => ({ id: e.id, region: this.#author(e.id).region })),
    });
    const codes = await drawCodes({
      secret: hidden.secret, judges: judges.map((j) => j.id), entryIds: entries.map((e) => e.id),
    });
    Object.assign(hidden, { draw: { height, blockHash, ...draw }, codes, judgeBy: Date.now() + rules.judgingHours * 60 * 60_000 });

    const working = [...new Set(Object.values(draw.assignments).flat())];
    if (contest.kind === 'trial') hidden.seat = this.#pickSeat(contest, working, entries);
    const others = working.filter((judge) => judge !== hidden.seat?.judge);
    hidden.dishonest = others[randomInt(others.length)];
    const records = [];
    for (const judge of others) {
      const scores = this.#inventScores(contest, judge);
      const nonce = randomHex();
      const value = await seal('ballot', id, { judge, scores }, nonce);
      hidden.ballots[judge] = { scores, nonce };
      records.push(['BALLOT', value, await createMemo('BALLOT', id, { judge, seal: value }, hidden.judgeKeys[judge])]);
    }
    this.#save(contest, 'judging', records);
  }

  /** The visitor plays one drawn judge, but never the one who got the visitor's own work. */
  #pickSeat({ hidden }, working, entries) {
    const { assignments } = hidden.draw;
    const mine = entries.find((e) => !hidden.quality[e.id]);
    const free = working.filter((judge) => !mine || !assignments[mine.id].includes(judge));
    const load = (judge) => Object.values(assignments).filter((ids) => ids.includes(judge)).length;
    const most = Math.max(...free.map(load));
    const best = free.filter((judge) => load(judge) === most);
    return { judge: best[randomInt(best.length)], token: randomHex() };
  }

  #worksOf({ hidden }, judge) {
    return Object.entries(hidden.draw.assignments).filter(([, ids]) => ids.includes(judge)).map(([entry]) => entry)
      .sort((a, b) => (hidden.codes[judge][a] < hidden.codes[judge][b] ? -1 : 1)); // code order says nothing about time
  }

  #fileHash(entryId) { return this.store.get('SELECT file_hash FROM entries WHERE id = ?', entryId).file_hash; }

  #inventScores({ hidden, rules }, judge) {
    return this.#worksOf({ hidden }, judge).map((entry) => {
      const quality = hidden.quality[entry] ?? GUEST_QUALITY;
      const dishonest = judge === hidden.dishonest;
      const values = rules.criteria.map((_, i) =>
        (dishonest ? 7 : Math.min(7, Math.max(0, quality[i] + randomInt(-1, 2)))));
      const reasons = values.map((v, i) => (dishonest ? DISHONEST_REMARK[hidden.lang]
        : REMARKS[hidden.lang][i][v <= 2 ? 0 : v <= 4 ? 1 : 2]));
      return { code: hidden.codes[judge][entry], file: this.#fileHash(entry), values, reasons };
    });
  }

  /** Scores are shown only when every judge has sealed and opened, or time is up. */
  #openAppeals(contest) {
    const { hidden } = contest;
    const working = new Set(Object.values(hidden.draw.assignments).flat());
    const opened = Object.values(hidden.ballots).filter((b) => b.scores).length;
    if (opened < working.size && Date.now() < hidden.judgeBy) return;
    // Too few scores for some work: the contest waits for late judges, it never goes on without them.
    const enough = Object.values(hidden.draw.assignments)
      .every((ids) => ids.filter((judge) => hidden.ballots[judge]?.scores).length >= contest.rules.minBallots);
    if (!enough) return;
    this.#save(contest, 'appeals');
  }

  #compute({ id, hidden, rules }, corrections = hidden.corrections) {
    return computeResult({ rules, entries: this.#entries(id), ballots: this.#opened(hidden), corrections, codes: hidden.codes });
  }
  #opened(hidden) {
    return Object.entries(hidden.ballots).filter(([, b]) => b.scores)
      .map(([judge, { scores, nonce }]) => ({ judge, scores, nonce }));
  }

  async #playAppeal(contest) {
    const { id } = this.#entries(contest.id).find((e) => this.#author(e.id).name === 'Team Samruk');
    await this.#answerAppeal(contest, id, 1, APPEAL.text[contest.hidden.lang]);
    this.finish(contest.id);
  }

  /** The judge here is simulated and always adds one point. The argument is sealed with the answer. */
  async #answerAppeal(contest, entryId, criterion, argument) {
    const { hidden, judges } = contest;
    need(!hidden.corrections.some((c) => c.entry === entryId && c.criterion === criterion), 'already-appealed', 409);
    const { before } = this.#compute(contest, []).find((r) => r.entry === entryId).criteria[criterion];
    const judge = await drawAppealJudge({
      secret: hidden.secret, blockHash: hidden.draw.blockHash, judges,
      entry: { id: entryId, region: this.#author(entryId).region }, assigned: hidden.draw.assignments[entryId],
    });
    const score = Math.min(7, Math.floor(before) + 1);
    const correction = {
      entry: entryId, criterion, judge, before, score, argument,
      reason: APPEAL.reason[hidden.lang][score > before ? 0 : 1], nonce: randomHex(),
    };
    const value = await seal('fix', contest.id, correctionData(correction, hidden.codes, this.#fileHash(entryId)), correction.nonce);
    const memo = await createMemo('FIX', contest.id, { judge, seal: value }, hidden.judgeKeys[judge]);
    hidden.corrections.push(correction);
    this.#save(contest, 'appeals', [['FIX', value, memo]]);
  }

  finish(id) {
    const contest = this.#contest(id);
    need(contest.stage === 'appeals', 'not-now', 409);
    this.#save(contest, 'sealing');
  }

  async #sealResult(contest) {
    if (this.#records(contest.id, 'RESULT').length) {
      this.#save(contest, 'finished');
      return;
    }
    contest.hidden.result = this.#compute(contest);
    const hash = await fingerprint('result', contest.hidden.result);
    const memo = await createMemo('RESULT', contest.id, { hash }, contest.hidden.hostKey);
    this.#save(contest, 'sealing', [['RESULT', hash, memo]]);
  }

  // --- What each person may see and do ----------------------------------------

  /** Everyone's view. The number of works stays secret until the contest is finished. */
  publicView(id) {
    const { contestKey, stage, rules, judges, task, hidden } = this.#contest(id);
    return {
      id, contestKey, stage, rules, judgeCount: judges.length, regions: REGIONS,
      task: stage === 'preparing' ? null : task,
      draw: hidden.draw ? { height: hidden.draw.height, blockHash: hidden.draw.blockHash } : null,
    };
  }

  async submit({ contestId, token, file, fileName, claim, quality }) {
    const contest = this.#contest(contestId);
    need(HEX32.test(token ?? ''), 'bad-token', 401);
    need(file?.length, 'empty-file');
    need(file.length <= MAX_FILE_BYTES, 'file-too-big', 413);
    const name = text(claim?.name, 80);
    need(name && name.length <= 80, 'bad-name');
    need(REGIONS.includes(claim.region), 'bad-region');
    need(HEX32.test(claim.nonce ?? '') && HEX32.test(claim.authorNonce ?? ''), 'bad-seal');

    const fileHash = await sha256(file);
    const authorHash = await seal('author', contestId, { name, region: claim.region }, claim.authorNonce);
    const value = await seal('entry', contestId, { fileHash, authorHash, version: 1 }, claim.nonce);
    need(value === claim.seal, 'bad-seal');

    // The same request sent twice (a lost reply, a double click) is one work.
    const known = this.store.get('SELECT seal FROM entries WHERE token_hash = ?', tokenHash(token));
    if (known) {
      need(known.seal === value, 'already-submitted', 409);
      return;
    }
    const id = randomHex(4);
    const memo = await createMemo('ENTRY', contestId, { entry: id, version: 1, seal: value }, contest.hidden.hostKey);
    const author = JSON.stringify({ name, region: claim.region, nonce: claim.authorNonce });
    const extension = /\.([a-z0-9]{1,8})$/i.exec(fileName)?.[1].toLowerCase() ?? 'bin'; // a full file name may hold a person's name
    this.store.transaction(() => {
      const row = this.store.get('SELECT stage FROM contests WHERE id = ?', contestId);
      need(row.stage === 'open', 'not-open', 409);
      need(this.store.get('SELECT count(*) AS n FROM entries WHERE contest_id = ?', contestId).n < MAX_ENTRIES, 'full', 409);
      this.store.run('INSERT INTO entries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, contestId, tokenHash(token), 1, fileHash, authorHash, claim.nonce, value, extension,
        this.store.encrypt(Buffer.from(author), `author|${id}`), this.store.encrypt(file, `file|${id}`));
      this.store.addRecord(contestId, 'ENTRY', value, memo);
      if (quality) {
        contest.hidden.quality[id] = quality;
        this.store.run('UPDATE contests SET private_data = ? WHERE id = ?', this.#lock(contestId, contest.hidden), contestId);
      }
    });
  }

  #entryOf(token) {
    const entry = this.store.get('SELECT * FROM entries WHERE token_hash = ?', tokenHash(token ?? ''));
    need(entry, 'not-found', 404);
    return entry;
  }

  /** The participant's view. It never contains the internal id, a code or a judge. */
  mine(token) {
    const entry = this.#entryOf(token);
    const contest = this.#contest(entry.contest_id);
    const { hidden, stage } = contest;
    const { status, txid, height } = this.store.get('SELECT * FROM records WHERE subject = ?', entry.seal);
    const view = {
      receipt: {
        app: 'AdilQazy', format: 1, network: this.chain.network, contestKey: contest.contestKey,
        version: entry.version, fileHash: entry.file_hash, authorHash: entry.author_hash, nonce: entry.nonce, seal: entry.seal,
      },
      record: { status, txid, height }, stage, criteria: contest.rules.criteria, scores: null,
    };
    if (['appeals', 'sealing', 'finished'].includes(stage)) {
      const opened = this.#opened(hidden).flatMap((b) => b.scores.filter((s) => s.code === hidden.codes[b.judge][entry.id]));
      const { criteria, total } = this.#compute(contest).find((r) => r.entry === entry.id);
      view.scores = {
        total,
        criteria: criteria.map((c, i) => {
          const fix = hidden.corrections.find((x) => x.entry === entry.id && x.criterion === i);
          return {
            before: c.before, final: c.final, given: opened.map((s) => ({ value: s.values[i], reason: s.reasons[i] })),
            argument: fix?.argument ?? null, correction: fix?.reason ?? null,
          };
        }),
      };
    }
    return view;
  }

  async appeal(token, criterion, reason) {
    const entry = this.#entryOf(token);
    const contest = this.#contest(entry.contest_id);
    need(contest.stage === 'appeals', 'not-now', 409);
    need(Number.isInteger(criterion) && contest.rules.criteria[criterion], 'bad-request');
    const argument = text(reason, 300);
    need(argument && argument.length <= 300, 'no-reason');
    await this.#answerAppeal(contest, entry.id, criterion, argument);
  }

  #seat(token) {
    const row = this.latest('trial');
    const contest = row && this.#contest(row.id);
    need(contest?.hidden.seat && contest.hidden.seat.token === token, 'not-found', 404);
    return { contest, judge: contest.hidden.seat.judge };
  }
  seatToken(id) { return this.#contest(id).hidden.seat?.token ?? null; }

  /** The judge's view: codes only. No names, regions, times or file names. */
  desk(token) {
    const { contest, judge } = this.#seat(token);
    const { hidden } = contest;
    const { name, region } = contest.judges.find((j) => j.id === judge);
    return {
      contest: contest.id, jurySize: new Set(Object.values(hidden.draw.assignments).flat()).size, judge, name, region, stage: contest.stage, criteria: contest.rules.criteria, task: contest.task,
      // Only a simulated judge's key is ever on the server. A real judge keeps it at home.
      privateKey: hidden.judgeKeys[judge],
      sealed: Boolean(hidden.ballots[judge]),
      works: this.#worksOf(contest, judge).map((entry) => {
        const row = this.store.get('SELECT extension, file FROM entries WHERE id = ?', entry);
        const file = this.store.decrypt(row.file, `file|${entry}`);
        return { code: hidden.codes[judge][entry], extension: row.extension, text: row.extension === 'txt' ? file.toString('utf8') : null };
      }),
    };
  }

  /** Takes only the sealed envelope. The scores stay in the judge's browser. */
  async sealBallot(token, memo) {
    const { contest, judge } = this.#seat(token);
    need(contest.stage === 'judging', 'not-now', 409);
    need(!contest.hidden.ballots[judge], 'already-sealed', 409);
    const record = parseMemo(memo);
    const { publicKey } = contest.judges.find((j) => j.id === judge);
    need(record?.type === 'BALLOT' && record.contest === contest.id && record.judge === judge
      && await isSignedBy(record, publicKey), 'bad-seal');
    contest.hidden.ballots[judge] = { seal: record.seal };
    this.#save(contest, 'judging', [['BALLOT', record.seal, memo]]);
  }

  async openBallot(token, { scores, nonce } = {}) {
    const { contest, judge } = this.#seat(token);
    const { hidden } = contest;
    const ballot = hidden.ballots[judge];
    need(contest.stage === 'judging' && ballot, 'not-now', 409);
    need(this.store.get('SELECT status FROM records WHERE subject = ?', ballot.seal).status === 'mined', 'not-now', 409);
    need(Array.isArray(scores) && HEX32.test(nonce ?? ''), 'bad-request');
    need(await seal('ballot', contest.id, { judge, scores }, nonce).catch(() => null) === ballot.seal, 'bad-seal');
    const codes = this.#worksOf(contest, judge).map((entry) => hidden.codes[judge][entry]).sort();
    need(JSON.stringify(scores.map((s) => s.code).sort()) === JSON.stringify(codes), 'bad-request');
    try {
      for (const s of scores) assertScores(s.values, contest.rules.criteria);
    } catch {
      throw new UserError('bad-request');
    }
    const files = new Map(this.#worksOf(contest, judge).map((entry) => [hidden.codes[judge][entry], this.#fileHash(entry)]));
    need(scores.every((s) => s.file === files.get(s.code)), 'bad-request');
    need(scores.every((s) => s.reasons?.length === s.values.length && s.reasons.every((r) => text(r, 300))), 'no-reason');
    hidden.ballots[judge] = { scores, nonce };
    this.#save(contest, 'judging');
  }

  /** Everything needed to check a finished contest without trusting this server. */
  async published(id) {
    const { mailbox, stage, hidden, contestKey, rules, judges, task } = this.#contest(id);
    need(stage === 'finished', 'not-now', 409);
    const entries = this.#entries(id);
    const working = new Set(Object.values(hidden.draw.assignments).flat());
    const ballots = this.#opened(hidden);
    const bundle = {
      contestKey, rules, judges, secret: hidden.secret, secretNonce: hidden.secretNonce,
      task: { text: task, hash: await taskHash(task), nonce: hidden.taskNonce }, entries,
      authors: entries.map((e) => ({ entry: e.id, ...this.#author(e.id) })),
      draw: hidden.draw, ballots, unopened: [...working].filter((j) => !ballots.some((b) => b.judge === j)),
      corrections: hidden.corrections, result: hidden.result,
    };
    const records = (await this.chain.memos(mailbox)).filter((r) => parseMemo(r.memo)?.contest === id);
    // Asked from the chain again, so it does not depend on what the server stored.
    return {
      network: this.chain.network, bundle, records,
      viewing: this.chain.viewing(mailbox), // opens this contest's mailbox and no other
      blockHash: await this.chain.blockHash(hidden.draw.height),
    };
  }

  /** Finds one record by its 256-bit seal, so it cannot be used to list or count works. */
  async find(value) {
    need(HEX32.test(value ?? ''), 'bad-seal');
    const entries = (await this.chain.memos()).map((record) => ({ record, ...parseMemo(record.memo) }))
      .filter((r) => r.type === 'ENTRY');
    const mine = entries.find((r) => r.seal === value);
    if (!mine) return { records: [] };
    // Every seal of the same work, so the participant notices if theirs was replaced.
    return { records: entries.filter((r) => r.contest === mine.contest && r.entry === mine.entry).map((r) => r.record) };
  }
}
