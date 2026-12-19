// The life of an olympiad. Every stage waits for its records to be in a block, so
// the order on the chain always matches the order the rules promise:
//
//   draft > preparing > open > closing > judging > appeals > sealing > finished
//
// People reach it with private links. The database keeps only hashes of their tokens.

import {
  appealData, assertRules, assertScores, computeResult, contestIdFor, correctionData, createMemo, createSigner,
  drawAppealJudge, drawCodes, drawJury, fingerprint, isSignedBy, listHash, MAX_SCORE, openedBallotsHash, parseMemo, randomHex, rulesHash,
  seal, sha256, shortGroups, taskHash,
} from '../../../packages/core/src/index.js';
import { tokenHash } from './store.js';

export const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_ENTRIES = 300;
const MAX_JUDGES = 60;
const DRAW_DELAY = 2;
const APPEAL_HOURS = 48;
const HOUR = 60 * 60_000;
const HEX32 = /^[0-9a-f]{64}$/;
const SCORED = ['appeals', 'sealing', 'finished'];
const PUBLIC_RECORDS = ['RULES', 'TASK', 'CLOSE', 'APPEALS', 'RESULT']; // the others would show how many works there are

export class UserError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.status = status;
  }
}
const need = (condition, code, status) => { if (!condition) throw new UserError(code, status); };
/** Trimmed text of an allowed length, otherwise the given error. */
function line(value, max, code) {
  const text = typeof value === 'string' ? value.trim() : '';
  need(text && text.length <= max, code);
  return text;
}
const whole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const extensionOf = (name) => /\.([a-z0-9]{1,8})$/i.exec(name ?? '')?.[1].toLowerCase() ?? 'bin';
const submissionDeadline = (open) => open.rules && Object.hasOwn(open.rules, 'closesAt') ? open.rules.closesAt : open.closesAt;

export class Contests {
  constructor({ store, chain, maxFile = MAX_FILE_BYTES, now = Date.now }) {
    Object.assign(this, { store, chain, maxFile, now });
  }

  // --- Storage helpers --------------------------------------------------------

  #lock(id, hidden) {
    return this.store.encrypt(Buffer.from(JSON.stringify(hidden)), `contest|${id}`).toString('base64');
  }
  #contest(id) {
    const row = this.store.get('SELECT * FROM contests WHERE id = ?', id ?? '');
    need(row, 'not-found', 404);
    const hidden = JSON.parse(this.store.decrypt(Buffer.from(row.private_data, 'base64'), `contest|${id}`));
    return {
      id, kind: row.kind, mailbox: row.mailbox, stage: row.stage, createdAt: row.created_at, contestKey: row.contest_key,
      open: JSON.parse(row.public_data), hidden, read: row.private_data,
    };
  }
  /** Saves the stage, the data and new records together or not at all. */
  #save(contest, stage, records = [], also = () => {}) {
    this.store.transaction(() => {
      // Someone else changed the contest since it was read: nothing is overwritten.
      const now = this.store.get('SELECT stage, private_data FROM contests WHERE id = ?', contest.id);
      need(now?.stage === contest.stage && now.private_data === contest.read, 'busy', 409);
      this.store.run('UPDATE contests SET stage = ?, mailbox = ?, public_data = ?, private_data = ? WHERE id = ?',
        stage, contest.mailbox, JSON.stringify(contest.open), this.#lock(contest.id, contest.hidden), contest.id);
      for (const record of records) this.store.addRecord(contest.id, ...record);
      also();
    });
  }
  /** Repeats a change if another person saved theirs in between. */
  async #retry(run) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await run();
      } catch (error) {
        if (error.message !== 'busy' || attempt === 8) throw error;
      }
    }
  }
  #access(token, role) {
    const row = HEX32.test(token ?? '') && this.store.get('SELECT * FROM access WHERE token_hash = ?', tokenHash(token));
    need(row && row.role === role, 'not-found', 404);
    return row;
  }
  #grant(token, contestId, role, subject = '') {
    this.store.run('INSERT INTO access VALUES (?, ?, ?, ?)', tokenHash(token), contestId, role, subject);
  }
  #owned(token) { return this.#contest(this.#access(token, 'organiser').contest_id); }

  #entries(contestId) {
    return this.store.all('SELECT * FROM entries WHERE contest_id = ? ORDER BY id', contestId).map((row) => ({
      id: row.id, version: row.version, fileHash: row.file_hash, authorHash: row.author_hash, nonce: row.nonce, seal: row.seal,
    }));
  }
  #countEntries(id) { return this.store.get('SELECT count(*) AS n FROM entries WHERE contest_id = ?', id).n; }
  #author(entryId) {
    const { author } = this.store.get('SELECT author FROM entries WHERE id = ?', entryId);
    return JSON.parse(this.store.decrypt(author, `author|${entryId}`));
  }
  #fileHash(entryId) { return this.store.get('SELECT file_hash FROM entries WHERE id = ?', entryId).file_hash; }
  #records(contestId, type) {
    return this.store.all('SELECT * FROM records WHERE contest_id = ? AND type = ?', contestId, type);
  }
  #allMined(contestId) {
    return !this.store.get("SELECT 1 FROM records WHERE contest_id = ? AND status <> 'mined' LIMIT 1", contestId);
  }

  publicPracticeAvailable(limit) {
    return limit > this.store.get("SELECT count(*) AS n FROM contests WHERE json_extract(public_data, '$.publicPractice') = 1").n
      && Boolean(this.chain.freeMailbox(this.store.all('SELECT mailbox FROM contests').map((row) => row.mailbox)));
  }

  // --- The organiser ----------------------------------------------------------

  /** Starts a draft. It costs nothing and is not on Zcash yet. */
  async create({ token, data, file, fileName, publicPracticeLimit = 0 }) {
    need(HEX32.test(token ?? ''), 'bad-token', 401);
    need(data && typeof data === 'object', 'bad-request');
    const title = line(data.title, 120, 'no-title');
    const text = line(data.task, 6000, 'no-task');
    need(Array.isArray(data.criteria) && whole(data.criteria.length, 1, 10), 'no-criteria');
    const criteria = data.criteria.map((item) => {
      need(whole(item?.weight, 1, 100), 'no-criteria');
      return { name: line(item.name, 80, 'no-criteria'), weight: item.weight };
    });
    need([1, 3, 5].includes(data.perEntry), 'bad-request');
    need(whole(data.judgingHours, 1, 24 * 60), 'bad-request');
    need(Array.isArray(data.groups) && whole(data.groups.length, 1, 100), 'no-groups');
    const groups = data.groups.map((group) => line(group, 80, 'no-groups'));
    need(new Set(groups).size === groups.length, 'no-groups');
    need(data.closesAt === null || (Number.isSafeInteger(data.closesAt) && data.closesAt > this.now()), 'bad-deadline');
    need(!file || file.length <= this.maxFile, 'file-too-big', 413);

    const known = this.store.get("SELECT contest_id FROM access WHERE token_hash = ? AND role = 'organiser'", tokenHash(token));
    if (known) return known.contest_id; // the same request sent twice
    const host = await createSigner();
    const id = await contestIdFor(host.publicKey);
    const hasFile = Boolean(file?.length);
    const open = {
      v: 2, title, criteria, perEntry: data.perEntry, judgingHours: data.judgingHours, groups, closesAt: data.closesAt,
      listed: data.listed !== false, lang: ['en', 'ru', 'kk'].includes(data.lang) ? data.lang : 'en', practice: false,
      ...(publicPracticeLimit > 0 && { publicPractice: true }),
      task: { text, file: hasFile ? await sha256(file) : null }, taskExtension: hasFile ? extensionOf(fileName) : null,
      judges: [], rules: null,
    };
    const hidden = {
      hostKey: host.privateKey, secret: randomHex(), secretNonce: randomHex(), taskNonce: randomHex(),
      invites: {}, assistants: {}, quality: {}, ballots: {}, appeals: [], corrections: [],
    };
    this.store.transaction(() => {
      if (publicPracticeLimit > 0) need(this.publicPracticeAvailable(publicPracticeLimit), 'public-practice-full', 409);
      this.store.run('INSERT INTO contests VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        id, 'live', 'draft', host.publicKey, JSON.stringify(open), this.#lock(id, hidden), Date.now(), `draft-${id}`);
      this.#grant(token, id, 'organiser');
      if (hasFile) this.store.run('INSERT INTO files VALUES (?, ?, ?)', `task-${id}`, id, this.store.encrypt(file, `file|task-${id}`));
    });
    return id;
  }

  #draft(token) {
    const contest = this.#owned(token);
    need(contest.stage === 'draft', 'already-started', 409);
    return contest;
  }

  addJudges(token, list) {
    return this.#retry(() => {
      const contest = this.#draft(token);
      need(Array.isArray(list) && list.length, 'bad-request');
      need(contest.open.judges.length + list.length <= MAX_JUDGES, 'too-many-judges');
      const invites = [];
      for (const item of list) {
        const judge = {
          id: randomHex(4), name: line(item?.name, 80, 'bad-name'), org: line(item.org, 120, 'no-org'),
          region: item.region || '', publicKey: null,
        };
        need(!judge.region || contest.open.groups.includes(judge.region), 'bad-region');
        contest.open.judges.push(judge);
        contest.hidden.invites[judge.id] = randomHex();
        invites.push([contest.hidden.invites[judge.id], judge.id]);
      }
      this.#save(contest, 'draft', [], () => {
        for (const [invite, judge] of invites) this.#grant(invite, contest.id, 'invite', judge);
      });
    });
  }

  removeJudge(token, judge) {
    return this.#retry(() => {
      const contest = this.#draft(token);
      need(contest.open.judges.some((j) => j.id === judge), 'not-found', 404);
      contest.open.judges = contest.open.judges.filter((j) => j.id !== judge);
      delete contest.hidden.invites[judge];
      delete contest.hidden.assistants[judge];
      this.#save(contest, 'draft', [], () =>
        this.store.run('DELETE FROM access WHERE contest_id = ? AND subject = ?', contest.id, judge));
    });
  }

  remove(token) {
    const { id } = this.#draft(token);
    this.store.transaction(() => {
      this.store.run('DELETE FROM access WHERE contest_id = ?', id);
      this.store.run('DELETE FROM files WHERE contest_id = ?', id);
      this.store.run("DELETE FROM contests WHERE id = ? AND stage = 'draft'", id);
    });
  }

  /** Seals the rules, the judges with their keys, and the task. Nothing in them can change after that. */
  start(token) {
    return this.#retry(async () => {
      const contest = this.#draft(token);
      const { id, open, hidden } = contest;
      const judges = open.judges.filter((j) => j.publicKey);
      need(judges.length && !shortGroups({ judges, groups: open.groups, perEntry: open.perEntry }).length, 'few-judges', 409);
      need(!open.closesAt || open.closesAt > this.now(), 'bad-deadline', 409);
      const mailbox = this.chain.freeMailbox(this.store.all('SELECT mailbox FROM contests').map((c) => c.mailbox));
      need(mailbox, 'no-mailbox', 503);
      contest.mailbox = mailbox;
      open.judges = judges; // those who never answered are not in the registry
      open.rules = {
        title: open.title, criteria: open.criteria, groups: open.groups, practice: open.practice,
        perEntry: open.perEntry, minBallots: Math.floor(open.perEntry / 2) + 1, drawDelay: DRAW_DELAY,
        // A small registry works whole. In a large one a third stays in reserve, so nobody knows the jury in advance.
        jurySize: judges.length <= 12 ? judges.length : Math.max(open.perEntry, Math.ceil(judges.length * 2 / 3)),
        judgingHours: open.judgingHours, closesAt: open.closesAt ?? null,
        appealSeconds: open.practice ? 60 : 86400, appealRecords: true,
      };
      assertRules(open.rules, judges);
      const rulesValue = await rulesHash(open.rules, judges, await seal('secret', id, hidden.secret, hidden.secretNonce));
      const taskSeal = await seal('task', id, await taskHash(open.task), hidden.taskNonce);
      const records = [
        ['RULES', rulesValue, await createMemo('RULES', id, { hash: rulesValue }, hidden.hostKey)],
        ['TASK', taskSeal, await createMemo('TASK', id, { seal: taskSeal }, hidden.hostKey)],
      ];
      hidden.invites = {};
      this.#save(contest, 'preparing', records, () =>
        this.store.run("DELETE FROM access WHERE contest_id = ? AND role = 'invite'", id));
    });
  }

  close(token) {
    return this.#retry(() => {
      const contest = this.#owned(token);
      need(contest.stage === 'open', 'not-open', 409);
      const deadline = submissionDeadline(contest.open);
      need(!deadline || this.now() >= deadline, 'submission-deadline', 409);
      need(this.#countEntries(contest.id), 'no-works', 409);
      this.#save(contest, 'closing'); // from here on nothing new is accepted
    });
  }

  finish(token) {
    return this.#retry(() => {
      const contest = this.#owned(token);
      need(contest.stage === 'appeals', 'not-now', 409);
      need(!contest.hidden.appealUntil || this.now() >= contest.hidden.appealUntil, 'appeals-open', 409);
      need(this.#waitingAppeals(contest.hidden).every((a) => this.now() > a.at + APPEAL_HOURS * HOUR), 'appeals-waiting', 409);
      this.#save(contest, 'sealing');
    });
  }

  /** The organiser sees progress in numbers. Who judges which work stays hidden from them too. */
  manage(token) {
    const { id, open, hidden, stage } = this.#owned(token);
    const working = hidden.draw ? this.#working(hidden) : [];
    const late = stage === 'judging' && this.now() > hidden.judgeBy;
    return {
      ...this.view(id), task: { text: open.task.text, extension: open.taskExtension }, entries: this.#countEntries(id),
      example: open.practice && open.task.text, judges: open.judges.map(({ id: judge, name, org, region, publicKey }) => ({
        id: judge, name, org, region, accepted: Boolean(publicKey), invite: hidden.invites[judge] ?? null,
        assistant: Boolean(hidden.assistants[judge]),
        late: late && working.includes(judge) && !hidden.ballots[judge]?.scores,
      })),
      short: shortGroups({ judges: open.judges.filter((j) => j.publicKey), groups: open.groups, perEntry: open.perEntry }),
      working: working.length, opened: working.filter((j) => hidden.ballots[j]?.scores).length,
      appeals: hidden.appeals.length, appealsWaiting: this.#waitingAppeals(hidden).length,
      canFinish: stage === 'appeals' && (!hidden.appealUntil || this.now() >= hidden.appealUntil)
        && this.#waitingAppeals(hidden).every((a) => this.now() > a.at + APPEAL_HOURS * HOUR),
      records: this.store.all('SELECT type, status, txid, height FROM records WHERE contest_id = ? ORDER BY id', id),
    };
  }

  // --- Moving forward ---------------------------------------------------------

  /** Moves every running olympiad one stage ahead if its records allow it. */
  async tick() {
    for (const { id } of this.store.all("SELECT id FROM contests WHERE stage NOT IN ('draft', 'finished')")) {
      const contest = this.#contest(id);
      if (contest.open.v !== 2 || !this.#allMined(id)) continue;
      const step = {
        preparing: () => this.#save(contest, 'open'),
        open: () => submissionDeadline(contest.open) && this.now() >= submissionDeadline(contest.open) && this.#countEntries(id)
          && this.#save(contest, 'closing'),
        closing: () => this.#closeOrDraw(contest),
        judging: () => this.#openAppeals(contest),
        sealing: () => this.#sealResult(contest),
      }[contest.stage];
      await step?.();
    }
  }

  /** First the list is sealed, then the block that comes after it makes the draw. */
  async #closeOrDraw(contest) {
    const { id, hidden, open: { rules, judges } } = contest;
    const entries = this.#entries(id);
    const [close] = this.#records(id, 'CLOSE');
    if (!close) {
      if (rules.closesAt && !(await this.chain.blockTime(await this.chain.tip()) >= rules.closesAt)) return;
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
    Object.assign(hidden, { draw: { height, blockHash, ...draw }, codes, judgeBy: this.now() + rules.judgingHours * HOUR });
    this.#save(contest, 'judging');
  }

  #working(hidden) { return [...new Set(Object.values(hidden.draw.assignments).flat())]; }
  #canOpenBallots(hidden) {
    return !hidden.appealAnchor && (this.#working(hidden).every((judge) => {
      const ballot = hidden.ballots[judge];
      return ballot && this.store.get('SELECT status FROM records WHERE subject = ?', ballot.seal)?.status === 'mined';
    })
      || this.now() >= hidden.judgeBy);
  }
  #worksOf(hidden, judge) {
    return Object.entries(hidden.draw.assignments).filter(([, ids]) => ids.includes(judge)).map(([entry]) => entry)
      .sort((a, b) => (hidden.codes[judge][a] < hidden.codes[judge][b] ? -1 : 1)); // code order says nothing about time
  }
  #waitingAppeals({ appeals = [], corrections }) {
    return appeals.filter((a) => !corrections.some((c) => c.entry === a.entry && c.criterion === a.criterion));
  }

  /** Scores are shown only when every judge has sealed and opened, or time is up. */
  async #openAppeals(contest) {
    const { hidden, open } = contest;
    const waiting = this.#working(hidden).some((judge) => !hidden.ballots[judge]?.scores);
    if (waiting && this.now() < hidden.judgeBy) return;
    // Too few scores for some work: the olympiad waits for late judges, it never goes on without them.
    const enough = Object.values(hidden.draw.assignments)
      .every((ids) => ids.filter((judge) => hidden.ballots[judge]?.scores).length >= open.rules.minBallots);
    if (!enough) return;
    if (open.rules.appealSeconds) {
      const [anchor] = this.#records(contest.id, 'APPEALS');
      if (!anchor) {
        const hash = await openedBallotsHash(this.#opened(hidden));
        const memo = await createMemo('APPEALS', contest.id, { hash }, hidden.hostKey);
        hidden.appealAnchor = true;
        this.#save(contest, 'judging', [['APPEALS', hash, memo]]);
        return;
      }
      if (await this.chain.tip() < anchor.height + this.chain.confirmations) return;
      const openedAt = await this.chain.blockTime(anchor.height);
      if (!Number.isFinite(openedAt)) return;
      hidden.appealUntil = Math.max(this.now(), openedAt) + open.rules.appealSeconds * 1000;
    }
    this.#save(contest, 'appeals');
  }

  #compute({ id, hidden, open }, corrections = hidden.corrections) {
    return computeResult({ rules: open.rules, entries: this.#entries(id), ballots: this.#opened(hidden), corrections, codes: hidden.codes });
  }
  #opened(hidden) {
    return Object.entries(hidden.ballots).filter(([, b]) => b.scores)
      .map(([judge, { scores, nonce }]) => ({ judge, scores, nonce }));
  }

  async #sealResult(contest) {
    if (this.#records(contest.id, 'RESULT').length) {
      this.#save(contest, 'finished');
      return;
    }
    if (contest.hidden.appealUntil && !(await this.chain.blockTime(await this.chain.tip()) >= contest.hidden.appealUntil)) return;
    contest.hidden.result = this.#compute(contest);
    const hash = await fingerprint('result', contest.hidden.result);
    const memo = await createMemo('RESULT', contest.id, { hash }, contest.hidden.hostKey);
    this.#save(contest, 'sealing', [['RESULT', hash, memo]]);
  }

  // --- Everyone ---------------------------------------------------------------

  list() {
    return this.store.all("SELECT * FROM contests WHERE stage <> 'draft' ORDER BY created_at DESC, rowid DESC")
      .map((row) => ({ id: row.id, stage: row.stage, createdAt: row.created_at, open: JSON.parse(row.public_data) }))
      .filter(({ stage, open }) => (open.v === 2 ? open.listed : stage === 'finished')) // older ones played themselves
      .map(({ id, stage, createdAt, open }) => ({
        id, stage, createdAt, title: open.title ?? open.rules.title, practice: open.practice ?? true, closesAt: open.closesAt ?? null,
      }));
  }

  /** Everyone's view. The number of works stays secret until the olympiad is finished. */
  view(id, { publicOnly = false } = {}) {
    const { stage, contestKey, createdAt, open, hidden } = this.#contest(id);
    need(!publicOnly || stage !== 'draft', 'not-found', 404);
    const rules = open.rules ?? open;
    const started = !['draft', 'preparing'].includes(stage);
    return {
      id, contestKey, stage, createdAt, title: rules.title, criteria: rules.criteria, perEntry: rules.perEntry,
      judgingHours: rules.judgingHours, jurySize: rules.jurySize ?? null, practice: open.practice ?? true,
      closesAt: submissionDeadline(open) ?? null, judgeCount: open.judges.length, groups: open.groups ?? [],
      appealUntil: hidden.appealUntil ?? null, appealSeconds: rules.appealSeconds ?? null,
      task: started ? { text: open.v === 2 ? open.task.text : open.task, extension: open.taskExtension ?? null,
        fileHash: open.v === 2 ? open.task.file : null } : null,
      draw: hidden.draw ? { height: hidden.draw.height, blockHash: hidden.draw.blockHash } : null,
      judgeBy: hidden.judgeBy ?? null,
      records: this.store.all('SELECT type, status, txid, height FROM records WHERE contest_id = ? ORDER BY id', id)
        .filter((r) => stage === 'finished' || PUBLIC_RECORDS.includes(r.type)),
    };
  }

  taskFile(id) {
    const { stage, open } = this.#contest(id);
    need(!['draft', 'preparing'].includes(stage) && open.taskExtension, 'not-found', 404);
    const { data } = this.store.get('SELECT data FROM files WHERE id = ?', `task-${id}`);
    return { extension: open.taskExtension, data: this.store.decrypt(data, `file|task-${id}`).toString('base64') };
  }

  // --- The participant --------------------------------------------------------

  async submit({ contestId, token, file, fileName, claim, quality }) {
    const contest = this.#contest(contestId);
    const { open, hidden } = contest;
    need(HEX32.test(token ?? ''), 'bad-token', 401);
    const deadline = submissionDeadline(open);
    need(contest.stage === 'open' && !(deadline && this.now() >= deadline), 'not-open', 409);
    need(file?.length, 'empty-file');
    need(file.length <= this.maxFile, 'file-too-big', 413);
    const name = line(claim?.name, 80, 'bad-name');
    need(open.groups.includes(claim.region), 'bad-region');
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
    const memo = await createMemo('ENTRY', contestId, { entry: id, version: 1, seal: value }, hidden.hostKey);
    const author = JSON.stringify({ name, region: claim.region, nonce: claim.authorNonce });
    this.store.transaction(() => {
      need(this.store.get('SELECT stage FROM contests WHERE id = ?', contestId).stage === 'open'
        && !(deadline && this.now() >= deadline), 'not-open', 409);
      need(this.#countEntries(contestId) < MAX_ENTRIES, 'full', 409);
      this.store.run('INSERT INTO entries VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, contestId, tokenHash(token), 1, fileHash, authorHash, claim.nonce, value,
        extensionOf(fileName), // a full file name may hold a person's name
        this.store.encrypt(Buffer.from(author), `author|${id}`), this.store.encrypt(file, `file|${id}`));
      this.store.addRecord(contestId, 'ENTRY', value, memo);
    });
    if (quality) {
      await this.#retry(() => {
        const now = this.#contest(contestId);
        now.hidden.quality[id] = quality;
        this.#save(now, now.stage);
      });
    }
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
    const { hidden, stage, open } = contest;
    const { title, criteria } = open.rules;
    const { status, txid, height } = this.store.get('SELECT * FROM records WHERE subject = ?', entry.seal);
    const view = {
      contest: contest.id, title, criteria, stage,
      receipt: {
        app: 'AdilQazy', format: 1, network: this.chain.network, contestKey: contest.contestKey,
        version: entry.version, fileHash: entry.file_hash, authorHash: entry.author_hash, nonce: entry.nonce, seal: entry.seal,
      },
      record: { status, txid, height }, closesAt: open.closesAt ?? null, judgeBy: hidden.judgeBy ?? null, scores: null,
      appealUntil: hidden.appealUntil ?? null,
    };
    if (SCORED.includes(stage)) {
      const given = this.#opened(hidden).flatMap((b) => b.scores.filter((s) => s.code === hidden.codes[b.judge][entry.id]));
      const row = this.#compute(contest).find((r) => r.entry === entry.id);
      view.scores = {
        total: row.total, place: stage === 'finished' ? row.place : null, // places may still move while others appeal
        criteria: row.criteria.map((c, i) => {
          const same = (x) => x.entry === entry.id && x.criterion === i;
          const fix = hidden.corrections.find(same);
          const asked = hidden.appeals?.find(same);
          const requestRecord = asked?.seal && this.store.get('SELECT status, txid, height FROM records WHERE subject = ?', asked.seal);
          return {
            before: c.before, final: c.final, given: given.map((s) => ({ value: s.values[i], reason: s.reasons[i] })),
            argument: fix?.argument ?? asked?.argument ?? null, answer: fix?.reason ?? null,
            ...(requestRecord && { request: { ...appealData(asked), nonce: asked.nonce, seal: asked.seal, contestKey: contest.contestKey }, requestRecord }),
          };
        }),
      };
    }
    return view;
  }

  /** The appeal goes to a drawn judge who has not seen the work. */
  appeal(token, criterion, reason) {
    return this.#retry(async () => {
      const entry = this.#entryOf(token);
      const contest = this.#contest(entry.contest_id);
      const { hidden, open } = contest;
      need(contest.stage === 'appeals', 'not-now', 409);
      need(!hidden.appealUntil || this.now() < hidden.appealUntil, 'appeals-closed', 409);
      need(whole(criterion, 0, open.criteria.length - 1), 'bad-request');
      const argument = line(reason, 1000, 'no-reason');
      need(!hidden.appeals.some((a) => a.entry === entry.id && a.criterion === criterion), 'already-appealed', 409);
      const judge = await drawAppealJudge({
        secret: hidden.secret, blockHash: hidden.draw.blockHash, judges: open.judges,
        entry: { id: entry.id, region: this.#author(entry.id).region }, assigned: hidden.draw.assignments[entry.id],
      });
      const request = { entry: entry.id, criterion, argument, judge, at: this.now() };
      const records = [];
      if (open.rules.appealRecords) {
        request.entrySeal = entry.seal;
        request.nonce = randomHex();
        request.seal = await seal('appeal-request', contest.id, appealData(request), request.nonce);
        records.push(['REQUEST', request.seal, await createMemo('REQUEST', contest.id, { seal: request.seal }, hidden.hostKey)]);
      }
      hidden.appeals.push(request);
      this.#save(contest, 'appeals', records);
    });
  }

  // --- The judge --------------------------------------------------------------

  invitation(token) {
    const { contest_id: id, subject } = this.#access(token, 'invite');
    const { open } = this.#contest(id);
    const { name, org, region } = open.judges.find((j) => j.id === subject);
    return { contest: id, title: open.title, name, org, region, judgingHours: open.judgingHours, closesAt: open.closesAt };
  }

  /**
   * The judge's browser made the signing key and the new token, and sends only the public
   * half. The invitation stops working, so whoever sent it cannot enter instead of the judge.
   */
  accept(invite, { token, publicKey } = {}) {
    return this.#retry(async () => {
      const { contest_id: id, subject } = this.#access(invite, 'invite');
      const contest = this.#contest(id);
      need(contest.stage === 'draft', 'already-started', 409);
      need(HEX32.test(token ?? '') && /^B[A-Za-z0-9_-]{86}$/.test(publicKey ?? ''), 'bad-request');
      need(!contest.open.judges.some((j) => j.publicKey === publicKey), 'bad-request');
      contest.open.judges.find((j) => j.id === subject).publicKey = publicKey;
      delete contest.hidden.invites[subject];
      this.#save(contest, 'draft', [], () => {
        this.store.run('DELETE FROM access WHERE token_hash = ?', tokenHash(invite));
        this.#grant(token, id, 'judge', subject);
      });
      return { contest: id };
    });
  }

  #seat(token) {
    const { contest_id: id, subject } = this.#access(token, 'judge');
    const contest = this.#contest(id);
    const person = contest.open.judges.find((j) => j.id === subject);
    return { contest, judge: subject, person };
  }

  /** The judge's view: codes only. No names, groups, times or file names. */
  desk(token) {
    const { contest, judge, person } = this.#seat(token);
    const { id, stage, hidden, open } = contest;
    const about = (entry) => ({
      code: hidden.codes[judge][entry],
      extension: this.store.get('SELECT extension FROM entries WHERE id = ?', entry).extension,
    });
    const ballot = hidden.ballots[judge];
    const appeals = stage === 'appeals' ? this.#waitingAppeals(hidden).filter((a) => a.judge === judge) : [];
    const plain = appeals.length ? this.#compute(contest, []) : [];
    return {
      contest: id, title: open.title, stage, judge, name: person.name, criteria: open.criteria,
      task: ['draft', 'preparing'].includes(stage) ? null : { text: open.task.text, extension: open.taskExtension, fileHash: open.task.file },
      closesAt: open.closesAt, judgeBy: hidden.judgeBy ?? null,
      works: hidden.draw ? this.#worksOf(hidden, judge).map(about) : [],
      ballot: ballot ? {
        seal: ballot.seal, opened: Boolean(ballot.scores),
        mined: this.store.get('SELECT status FROM records WHERE subject = ?', ballot.seal).status === 'mined',
        canOpen: stage === 'judging' && this.#canOpenBallots(hidden)
          && this.store.get('SELECT status FROM records WHERE subject = ?', ballot.seal).status === 'mined',
      } : null,
      appeals: appeals.map((a) => ({
        ...about(a.entry), criterion: a.criterion, argument: a.argument,
        before: plain.find((r) => r.entry === a.entry).criteria[a.criterion].before,
      })),
      answered: hidden.corrections.filter((c) => c.judge === judge).length,
    };
  }

  /** One work, for a judge who has to score it or to answer an appeal about it. */
  work(token, code) {
    const { contest: { hidden }, judge } = this.#seat(token);
    need(hidden.draw, 'not-found', 404);
    const entry = Object.keys(hidden.codes[judge]).find((id) => hidden.codes[judge][id] === code);
    need(entry && (hidden.draw.assignments[entry].includes(judge)
      || hidden.appeals.some((a) => a.entry === entry && a.judge === judge)), 'not-found', 404);
    const row = this.store.get('SELECT extension, file FROM entries WHERE id = ?', entry);
    return { extension: row.extension, data: this.store.decrypt(row.file, `file|${entry}`).toString('base64') };
  }

  /** Checks that the memo is this judge's signed record. The server could not have made it. */
  async #signed(memo, type, contest, person) {
    const record = parseMemo(memo);
    need(record?.type === type && record.contest === contest.id && record.judge === person.id
      && await isSignedBy(record, person.publicKey), 'bad-seal');
    return record;
  }

  /** Takes only the sealed envelope. The scores stay in the judge's browser. */
  sealBallot(token, memo) {
    return this.#retry(async () => {
      const { contest, judge, person } = this.#seat(token);
      const { hidden } = contest;
      need(contest.stage === 'judging' && !hidden.appealAnchor && this.#worksOf(hidden, judge).length, 'not-now', 409);
      const record = await this.#signed(memo, 'BALLOT', contest, person);
      need(!hidden.ballots[judge], 'already-sealed', 409);
      hidden.ballots[judge] = { seal: record.seal };
      this.#save(contest, 'judging', [['BALLOT', record.seal, memo]]);
    });
  }

  openBallot(token, { scores, nonce } = {}) {
    return this.#retry(async () => {
      const { contest, judge } = this.#seat(token);
      const { hidden, open } = contest;
      const ballot = hidden.ballots[judge];
      if (ballot?.scores) return; // the same request sent twice
      need(contest.stage === 'judging' && !hidden.appealAnchor && ballot, 'not-now', 409);
      need(this.#canOpenBallots(hidden), 'not-now', 409);
      need(this.store.get('SELECT status FROM records WHERE subject = ?', ballot.seal).status === 'mined', 'not-now', 409);
      need(Array.isArray(scores) && HEX32.test(nonce ?? ''), 'bad-request');
      let value;
      try { value = await seal('ballot', contest.id, { judge, scores }, nonce); } catch { throw new UserError('bad-request'); }
      need(value === ballot.seal, 'bad-seal');
      const files = new Map(this.#worksOf(hidden, judge).map((entry) => [hidden.codes[judge][entry], this.#fileHash(entry)]));
      need(scores.length === files.size && new Set(scores.map((s) => s?.code)).size === files.size, 'bad-request');
      for (const s of scores) {
        need(files.has(s.code) && s.file === files.get(s.code), 'bad-request');
        try { assertScores(s.values, open.criteria); } catch { throw new UserError('bad-request'); }
        need(Array.isArray(s.reasons) && s.reasons.length === s.values.length, 'no-reason');
        for (const reason of s.reasons) line(reason, 1000, 'no-reason');
      }
      Object.assign(ballot, { scores, nonce });
      this.#save(contest, 'judging');
    });
  }

  /** The answer to an appeal, signed by the drawn judge. The old score stays in the record. */
  answer(token, { code, criterion, score, reason, nonce, memo } = {}) {
    return this.#retry(async () => {
      const { contest, judge, person } = this.#seat(token);
      const { hidden } = contest;
      need(contest.stage === 'appeals', 'not-now', 409);
      const asked = this.#waitingAppeals(hidden)
        .find((a) => a.judge === judge && hidden.codes[judge][a.entry] === code && a.criterion === criterion);
      need(asked, 'not-found', 404);
      need(whole(score, 0, MAX_SCORE) && HEX32.test(nonce ?? ''), 'bad-request');
      line(reason, 1000, 'no-reason');
      const { before } = this.#compute(contest, []).find((r) => r.entry === asked.entry).criteria[criterion];
      const correction = { entry: asked.entry, criterion, judge, before, score, argument: asked.argument, reason, nonce };
      const record = await this.#signed(memo, 'FIX', contest, person);
      const data = correctionData(correction, hidden.codes, this.#fileHash(asked.entry));
      need(record.seal === await seal('fix', contest.id, data, nonce), 'bad-seal');
      hidden.corrections.push(correction);
      this.#save(contest, 'appeals', [['FIX', record.seal, memo]]);
    });
  }

  // --- Publishing -------------------------------------------------------------

  /** Everything needed to check a finished olympiad without trusting this server. */
  async published(id) {
    const { mailbox, stage, hidden, contestKey, open } = this.#contest(id);
    need(stage === 'finished', 'not-now', 409);
    const entries = this.#entries(id);
    const ballots = this.#opened(hidden);
    const bundle = {
      contestKey, rules: open.rules, judges: open.judges, secret: hidden.secret, secretNonce: hidden.secretNonce,
      task: { text: open.task, hash: await taskHash(open.task), nonce: hidden.taskNonce }, entries,
      authors: entries.map((e) => ({ entry: e.id, ...this.#author(e.id) })),
      draw: hidden.draw, ballots, unopened: this.#working(hidden).filter((j) => !ballots.some((b) => b.judge === j)),
      unanswered: this.#waitingAppeals(hidden).map(({ entry, criterion, argument }) => ({ entry, criterion, argument })),
      ...(open.rules.appealRecords && { requests: hidden.appeals.map((request) => ({ entry: request.entry, ...appealData(request), nonce: request.nonce, seal: request.seal })) }),
      corrections: hidden.corrections, result: hidden.result,
    };
    // Asked from the chain again, so it does not depend on what the server stored.
    const records = (await this.chain.memos(mailbox)).filter((r) => parseMemo(r.memo)?.contest === id);
    const timed = new Set(['CLOSE', 'APPEALS', 'RESULT']);
    const blockTimes = open.rules.appealSeconds ? Object.fromEntries(await Promise.all(records
      .filter((r) => timed.has(parseMemo(r.memo)?.type))
      .map(async (r) => [r.height, await this.chain.blockTime(r.height)]))) : undefined;
    return {
      network: this.chain.network, bundle, records,
      viewing: this.chain.viewing(mailbox), // opens this olympiad's mailbox and no other
      blockHash: await this.chain.blockHash(hidden.draw.height),
      blockTimes,
    };
  }

  /** Finds a work by its 256-bit seal, so it cannot be used to list or count works. */
  async find(contestId, value) {
    need(HEX32.test(value ?? ''), 'bad-seal');
    const row = this.store.get('SELECT mailbox, stage FROM contests WHERE id = ?', String(contestId ?? ''));
    if (!row || row.stage === 'draft') return { records: [] };
    const entries = (await this.chain.memos(row.mailbox)).map((record) => ({ record, ...parseMemo(record.memo) }))
      .filter((r) => r.type === 'ENTRY' && r.contest === contestId);
    const mine = entries.find((r) => r.seal === value);
    // Every seal of the same work, so the participant notices if theirs was replaced.
    return { records: mine ? entries.filter((r) => r.entry === mine.entry).map((r) => r.record) : [] };
  }

  // --- For assistants.js ------------------------------------------------------

  /** Marks a draft as practice for good: the mark goes into the sealed rules. */
  practise(token, assistants) {
    return this.#retry(() => {
      const contest = this.#draft(token);
      contest.open.practice = true;
      Object.assign(contest.hidden.assistants, assistants);
      this.#save(contest, 'draft');
    });
  }
  practiceOf(token) {
    const { id, open, stage, hidden } = this.#owned(token);
    return { id, open, stage, invites: hidden.invites };
  }
  /** Running olympiads with assistants, and what each assistant keeps at home. */
  withAssistants() {
    return this.store.all("SELECT id FROM contests WHERE stage IN ('judging', 'appeals')").map(({ id }) => this.#contest(id))
      .filter(({ hidden }) => Object.keys(hidden.assistants ?? {}).length)
      .map(({ id, open, hidden: { assistants, quality, codes } }) => ({
        id, lang: open.lang, assistants, quality: Object.fromEntries(Object.values(codes).flatMap((row) =>
          Object.entries(row).map(([entry, code]) => [code, quality[entry] ?? null]))),
      }));
  }
  remember(id, judge, ballot) {
    return this.#retry(() => {
      const contest = this.#contest(id);
      contest.hidden.assistants[judge].ballot = ballot;
      this.#save(contest, contest.stage);
    });
  }
}
