// Assistants fill the empty seats of a practice olympiad. They have no short cuts: they
// accept an invitation, sign with their own key and pass the same checks as people do.
// The mark "practice" is in the sealed rules, so such an olympiad cannot pass for a real one.

import { randomInt } from 'node:crypto';
import { correctionData, createMemo, createSigner, randomHex, seal, sha256, utf8 } from '../../../packages/core/src/index.js';
import { UserError } from './contests.js';
import { EXAMPLE, WORDS, WORKS } from './samples.js';

const ENOUGH = 8;
const clamp = (value) => Math.min(7, Math.max(0, value));

export class Assistants {
  constructor({ contests, log = console }) { Object.assign(this, { contests, log }); }

  /** Adds judges until the draw has enough independent ones. */
  async addJudges(token) {
    const { open } = this.contests.practiceOf(token);
    const words = WORDS[open.lang];
    const before = open.judges.length;
    await this.contests.addJudges(token, Array.from({ length: Math.max(1, ENOUGH - before) }, (_, i) => ({
      name: `${words.judge} ${before + i + 1}`, org: `${words.org} ${before + i + 1}`, region: '',
    })));
    const { open: now, invites } = this.contests.practiceOf(token);
    const assistants = {};
    for (const judge of now.judges.slice(before)) {
      const signer = await createSigner();
      const own = randomHex();
      await this.contests.accept(invites[judge.id], { token: own, publicKey: signer.publicKey });
      assistants[judge.id] = { token: own, privateKey: signer.privateKey };
    }
    await this.contests.practise(token, assistants);
  }

  /** Works of invented teams. They answer the example task, so they fit only an olympiad made from it. */
  async addWorks(token) {
    const { id, open, stage } = this.contests.practiceOf(token);
    if (!open.practice || open.task.text !== EXAMPLE[open.lang]) throw new UserError('not-now', 409);
    if (stage !== 'open') throw new UserError('not-open', 409);
    for (const [i, sample] of WORKS.entries()) {
      const file = utf8(sample[open.lang] ?? sample.en);
      const claim = {
        name: sample.name, region: open.groups[i % open.groups.length],
        // Derived from the organiser's token, so pressing the button twice adds nothing twice.
        nonce: await sha256(utf8(`${token}|work|${i}`)), authorNonce: await sha256(utf8(`${token}|author|${i}`)),
      };
      const authorHash = await seal('author', id, { name: claim.name, region: claim.region }, claim.authorNonce);
      claim.seal = await seal('entry', id, { fileHash: await sha256(file), authorHash, version: 1 }, claim.nonce);
      await this.contests.submit({
        contestId: id, token: await sha256(utf8(`${token}|access|${i}`)), file, fileName: 'work.txt', claim, quality: sample.quality,
      });
    }
  }

  /** Does whatever an assistant judge can do now. */
  async step() {
    for (const { id, lang, assistants, quality } of this.contests.withAssistants()) {
      for (const [judge, own] of Object.entries(assistants)) {
        try {
          await this.#act(id, WORDS[lang], judge, own, quality);
        } catch (error) {
          if (!(error instanceof UserError)) throw error; // otherwise it was too early, the next step tries again
        }
      }
    }
  }

  async #act(id, words, judge, own, quality) {
    const { contests } = this;
    const desk = contests.desk(own.token);
    const fileOf = (code) => sha256(Buffer.from(contests.work(own.token, code).data, 'base64'));
    if (desk.stage === 'judging' && desk.works.length && !desk.ballot) {
      const scores = await Promise.all(desk.works.map(async ({ code }) => {
        const values = desk.criteria.map((_, i) => clamp((quality[code]?.[i % 2] ?? 4) + randomInt(-1, 2)));
        return { code, file: await fileOf(code), values, reasons: values.map(() => words.reason) };
      }));
      const nonce = randomHex();
      const value = await seal('ballot', id, { judge, scores }, nonce);
      await contests.remember(id, judge, { scores, nonce }); // a person's browser keeps this
      await contests.sealBallot(own.token, await createMemo('BALLOT', id, { judge, seal: value }, own.privateKey));
    } else if (desk.stage === 'judging' && desk.ballot?.canOpen && !desk.ballot.opened) {
      await contests.openBallot(own.token, own.ballot);
    }
    for (const { code, criterion, argument, before } of desk.appeals) {
      const answer = { code, criterion, score: clamp(Math.floor(before) + 1), reason: words.answer, nonce: randomHex() };
      const data = correctionData({ ...answer, entry: 'x', judge, argument, before }, { [judge]: { x: code } }, await fileOf(code));
      const value = await seal('fix', id, data, answer.nonce);
      await contests.answer(own.token, { ...answer, memo: await createMemo('FIX', id, { judge, seal: value }, own.privateKey) });
    }
  }
}
