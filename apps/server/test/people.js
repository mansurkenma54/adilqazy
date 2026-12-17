// The people of an olympiad, doing over HTTP what their browsers do. Everyone here is invented.

import {
  contestIdFor, correctionData, createMemo, createSigner, randomHex, seal, sha256, utf8,
} from '../../../packages/core/src/index.js';

export const DRAFT = {
  title: 'Test olympiad', task: 'Prove that 1 + 1 = 2.', perEntry: 3, judgingHours: 48, closesAt: null,
  criteria: [{ name: 'Idea', weight: 2 }, { name: 'Proof', weight: 3 }], groups: ['Almaty', 'Astana', 'Shymkent'], lang: 'en',
};

export class People {
  constructor(base) {
    this.base = base;
    this.organiser = randomHex();
    this.judges = []; // { id, token, privateKey, ballot }
  }

  async call(path, { token, body, form } = {}) {
    const response = await fetch(this.base + path, {
      method: body || form ? 'POST' : 'GET',
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: form ?? (body && JSON.stringify(body)),
    });
    const json = await response.json();
    return response.ok ? json : { status: response.status, ...json };
  }

  async create(data = DRAFT, file) {
    const form = new FormData();
    form.set('data', JSON.stringify(data));
    if (file) form.set('file', new Blob([file]), 'task.pdf');
    const { id, error } = await this.call('/api/olympiads', { token: this.organiser, form });
    if (error) throw new Error(error);
    this.id = id;
    return id;
  }
  manage(action, body = {}) {
    return this.call(`/api/manage${action ? `/${action}` : ''}`, { token: this.organiser, body: action ? body : undefined });
  }

  /** Invites judges and lets each accept in "their own browser". */
  async invite(list) {
    const { judges } = await this.manage('judges', { judges: list });
    for (const judge of judges.filter((j) => j.invite)) {
      const signer = await createSigner();
      const token = randomHex();
      const reply = await this.call('/api/invite/accept', { token: judge.invite, body: { token, publicKey: signer.publicKey } });
      if (reply.error) throw new Error(reply.error);
      this.judges.push({ id: judge.id, token, privateKey: signer.privateKey });
    }
    return judges;
  }

  async submit(text, { name = `Team ${randomHex(2)}`, region = 'Astana', token = randomHex() } = {}) {
    const { contestKey } = await this.call(`/api/olympiad?id=${this.id}`);
    const contest = await contestIdFor(contestKey);
    const file = utf8(text);
    const claim = { name, region, nonce: randomHex(), authorNonce: randomHex() };
    const authorHash = await seal('author', contest, { name, region }, claim.authorNonce);
    claim.seal = await seal('entry', contest, { fileHash: await sha256(file), authorHash, version: 1 }, claim.nonce);
    const form = new FormData();
    form.set('id', this.id);
    form.set('claim', JSON.stringify(claim));
    form.set('file', new Blob([file]), 'solution.txt');
    return { token, file, ...await this.call('/api/entries', { token, form }) };
  }

  /** Every judge with works scores them, signs the envelope and keeps the scores at home. */
  async seal(score = () => [4, 5]) {
    for (const judge of this.judges) {
      const desk = await this.call('/api/judge', { token: judge.token });
      if (!desk.works.length || desk.ballot) continue;
      const scores = await Promise.all(desk.works.map(async ({ code }) => {
        const { data } = await this.call(`/api/judge/work?code=${code}`, { token: judge.token });
        return { code, file: await sha256(Buffer.from(data, 'base64')), values: score(code), reasons: ['Clear', 'One gap'] };
      }));
      judge.ballot = { scores, nonce: randomHex() };
      const value = await seal('ballot', this.id, { judge: judge.id, scores }, judge.ballot.nonce);
      const memo = await createMemo('BALLOT', this.id, { judge: judge.id, seal: value }, judge.privateKey);
      const reply = await this.call('/api/judge/seal', { token: judge.token, body: { memo } });
      if (reply.error) throw new Error(reply.error);
    }
  }
  async open() {
    for (const judge of this.judges.filter((j) => j.ballot)) {
      const reply = await this.call('/api/judge/open', { token: judge.token, body: judge.ballot });
      if (reply.error) throw new Error(reply.error);
    }
  }

  /** The drawn appeal judge answers every appeal on their desk. */
  async answer(score = 7) {
    for (const judge of this.judges) {
      const desk = await this.call('/api/judge', { token: judge.token });
      for (const { code, criterion, argument, before } of desk.appeals) {
        const { data } = await this.call(`/api/judge/work?code=${code}`, { token: judge.token });
        const answer = { code, criterion, score, reason: 'The proof is complete.', nonce: randomHex() };
        const fix = correctionData({ ...answer, entry: 'x', judge: judge.id, argument, before }, { [judge.id]: { x: code } },
          await sha256(Buffer.from(data, 'base64')));
        const value = await seal('fix', this.id, fix, answer.nonce);
        answer.memo = await createMemo('FIX', this.id, { judge: judge.id, seal: value }, judge.privateKey);
        const reply = await this.call('/api/judge/answer', { token: judge.token, body: answer });
        if (reply.error) throw new Error(reply.error);
      }
    }
  }
}

/** Eight judges from different schools, two in each group and two with no group. */
export const EIGHT = ['Almaty', 'Almaty', 'Astana', 'Astana', 'Shymkent', 'Shymkent', '', ''].map((region, i) => ({
  name: `Judge ${i + 1}`, org: `School ${i + 1}`, region,
}));
