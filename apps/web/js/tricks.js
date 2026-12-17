// What a dishonest organiser might do to finished results. Each trick edits a copy.

export function computeTricks({ bundle }) {
  const tricks = {
    score({ bundle: b }) {
      const row = b.ballots.flatMap((x) => x.scores).find((s) => s.values.some((v) => v < 7));
      row.values[row.values.findIndex((v) => v < 7)] = 7;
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
