// What a dishonest organiser might do to finished results. Each trick edits a copy.

import { computeResult, drawCodes } from '/core/index.js';

export function computeTricks({ bundle }) {
  const tricks = {
    /** Raises a work near the top to 7 in every ballot and recounts the places, so the table looks consistent. */
    async score({ bundle: b }) {
      const order = [b.result[2], ...b.result.toReversed()].filter(Boolean);
      const open = (c) => c.before === c.final && c.final < 7;
      const row = order.find((r) => r.criteria.some(open));
      const criterion = row.criteria.findIndex(open);
      const codes = await drawCodes({
        secret: b.secret, judges: b.judges.map((j) => j.id), entryIds: b.entries.map((e) => e.id),
      });
      for (const ballot of b.ballots) {
        const score = ballot.scores.find((s) => s.code === codes[ballot.judge][row.entry]);
        if (score) score.values[criterion] = 7;
      }
      b.result = computeResult({ ...b, codes });
    },
    names({ bundle: b }) {
      const first = b.authors.find((a) => a.entry === b.result[0].entry);
      const last = b.authors.find((a) => a.entry === b.result.at(-1).entry);
      [first.name, last.name] = [last.name, first.name];
    },
    judge({ bundle: b }) {
      const panel = b.draw.assignments[b.result[0].entry];
      panel[0] = b.judges.find((j) => !panel.includes(j.id)).id;
    },
    work({ bundle: b }) {
      const { entry } = b.result.at(-1);
      for (const list of ['authors', 'result']) b[list] = b[list].filter((x) => x.entry !== entry);
      b.entries = b.entries.filter((x) => x.id !== entry);
    },
    fix({ bundle: b }) { b.corrections = []; },
    task({ bundle: b }) { for (const lang of Object.keys(b.task.text)) b.task.text[lang] += ' 4 + 4 = 8.'; },
    vote({ bundle: b }) { b.ballots.push(structuredClone(b.ballots[0])); },
    block(data) { data.blockHash = data.blockHash.replace(/.$/, (c) => (c === '0' ? '1' : '0')); },
  };
  if (!bundle.corrections.length) delete tricks.fix;
  return tricks;
}
