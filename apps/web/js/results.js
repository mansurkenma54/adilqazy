// A finished olympiad, rechecked in this browser from its Zcash records.

import { drawCodes, receiptInResult, verifyContest } from '/core/index.js';
import { api } from './api.js';
import { h } from './dom.js';
import { pick, points, t } from './i18n.js';
import { places } from './places.js';
import { computeTricks } from './tricks.js';
import { download, icon, now, page } from './ui.js';
import { en } from './words-en.js';

/** The same verifier as the command line. The block hash comes with the data, and the verifier compares it. */
export const verify = ({ bundle, records, blockHash, blockTimes }) => verifyContest({
  bundle, records,
  blockHash: async (height) => {
    if (height !== bundle.draw.height) throw new Error('the draw used another block');
    return blockHash;
  },
  blockTime: async (height) => {
    const time = blockTimes?.[height];
    if (!Number.isFinite(time)) throw new Error('the block timestamp is missing');
    return time;
  },
});

const judgeName = (bundle, id) => bundle.judges.find((j) => j.id === id)?.name ?? id;

function report({ ok, checks, unopened }, bundle) {
  const label = (id, index) => (t.checks[id] ?? en.checks[id] ?? [id, id])[index];
  return h(`div.verdict.${ok ? 'good' : 'bad'}`, icon(ok ? 'check' : 'alert'), h('div.stack.tight',
    h('h2', ok ? t.verifiedTitle : t.brokenTitle), h('p', t.checksCount(checks.filter((c) => c.ok).length, checks.length)),
    unopened.length > 0 && h('p.error', t.unopened(unopened.map((id) => judgeName(bundle, id)).join(', '))),
    checks.filter((c) => !c.ok).map((c) => h('p', h('strong', label(c.id, 1)), ' — ', c.detail)),
    h('details', h('summary', t.whatChecked), h('ul.checks', checks.map((c) => h(`li.${c.ok ? 'yes' : 'no'}`,
      icon(c.ok ? 'check' : 'close'), label(c.id, c.ok ? 0 : 1)))))));
}

function standings(bundle, original, mineSeal) {
  const before = new Map(original.result.map((r) => [r.entry, r.total]));
  const names = new Map(bundle.authors.map((a) => [a.entry, a.name]));
  const own = bundle.entries.find((e) => e.seal === mineSeal)?.id;
  const criteria = bundle.rules.criteria.map((c) => pick(c.name));
  const value = (c) => (c.before === c.final ? String(c.final) : [h('s', String(c.before)), ' → ', h('strong', String(c.final))]);
  return h('div.table-wrap', h('table.standings',
    h('thead', h('tr', [t.place, t.who, ...criteria, t.total].map((label) => h('th', { scope: 'col' }, label)))),
    h('tbody', bundle.result.map((row) => h(`tr${before.get(row.entry) !== row.total ? '.changed' : ''}${row.entry === own ? '.own' : ''}`,
      h('td.place', String(row.place)), h('th', { scope: 'row' }, names.get(row.entry) ?? '?', row.entry === own && h('span.badge', t.you)),
      row.criteria.map((c) => h('td', value(c))), h('td.total', points(row.total)))))));
}

async function sheets(bundle) {
  const codes = await drawCodes({ secret: bundle.secret, judges: bundle.judges.map((j) => j.id), entryIds: bundle.entries.map((e) => e.id) });
  return h('details.panel', h('summary', t.allScores), h('div.stack', bundle.result.map((row) => {
    const given = bundle.ballots.flatMap((b) => {
      const s = b.scores.find((x) => x.code === codes[b.judge][row.entry]);
      return s ? [{ ...s, judge: b.judge }] : [];
    });
    return h('article.stack.tight', h('h3', bundle.authors.find((a) => a.entry === row.entry)?.name),
      h('ul.given', given.map((g) => h('li', h('strong', judgeName(bundle, g.judge)),
        row.criteria.some((c) => c.outliers.includes(g.judge)) && h('span.badge.warn', t.far),
        g.values.map((v, i) => h('p', `${pick(bundle.rules.criteria[i].name)}: `, h('strong', String(v)), `. ${g.reasons[i]}`))))));
  })));
}

function corrections(bundle) {
  if (!bundle.corrections.length) return null;
  return h('section.panel.stack', h('h2', t.correctionsTitle), h('ul.plain', bundle.corrections.map((c) => h('li',
    h('strong', bundle.authors.find((a) => a.entry === c.entry)?.name ?? '?'), `, ${pick(bundle.rules.criteria[c.criterion].name)}: `,
    t.changedFrom(c.before, c.score), `. ${t.judgeSaid(judgeName(bundle, c.judge))} ${c.reason}`, h('p.hint', `${t.argument} ${c.argument}`)))));
}

function unanswered(bundle) {
  if (!bundle.unanswered?.length) return null;
  return h('section.panel.stack', h('h2', t.unansweredAppeals), h('p.hint', bundle.rules.appealRecords ? t.unansweredVerified : t.unansweredLegacy),
    h('ul.plain', bundle.unanswered.map((a) => h('li', h('strong', bundle.authors.find((person) => person.entry === a.entry)?.name ?? '?'),
      ` · ${pick(bundle.rules.criteria[a.criterion]?.name)}`, h('p.hint', a.argument)))));
}

export async function resultsView(data, { mine, isExample = false } = {}) {
  const status = h('div', { tabindex: -1 });
  const board = h('div.stack');
  const answer = await verify(data);
  const own = mine && places.get(mine.token);
  const show = (state, result, edited) => {
    status.replaceChildren(report(result, state.bundle));
    board.replaceChildren(h('div.row', h('h2', t.standingsTitle), edited && h('span.badge.warn', t.editedCopy)),
      standings(state.bundle, data.bundle, own?.seal));
  };
  show(data, answer, false);

  const tricks = computeTricks(data);
  const tamper = h('details.panel', { open: isExample }, h('summary', t.tamperTitle), h('div.stack.tight', h('p', t.tamperText),
    h('div.actions', Object.keys(tricks).map((name) => h('button.button.small.quiet', { type: 'button', onclick: async () => {
      const copy = structuredClone(data);
      await tricks[name](copy);
      show(copy, await verify(copy), true);
      status.focus();
      status.scrollIntoView({ block: 'start' });
    } }, t.tricks[name])), h('button.button.small', { type: 'button', onclick: () => show(data, answer, false) }, icon('back'), t.undo))));
  const inResult = own?.seal && data.bundle.entries.some((e) => e.seal === own.seal);
  return h('div.stack',
    status, board,
    own && h('p.state' + (inResult ? '.good' : '.warn'), icon(inResult ? 'check' : 'alert'), inResult ? t.ownInResult : t.ownMissing),
    tamper, corrections(data.bundle), unanswered(data.bundle), await sheets(data.bundle),
    h('section.panel.stack', h('h2', data.viewing ? t.ownCheckTitle : t.sandboxExportTitle),
      h('p', data.viewing ? t.ownCheckText : t.sandboxExportText),
      data.viewing && h('pre', 'bash deploy/check.sh sealscore-results.json'),
      h('div.actions', h('button.button', { type: 'button', onclick: () => download('sealscore-results.json',
        { network: data.network, viewing: data.viewing, blockHash: data.blockHash, blockTimes: data.blockTimes, bundle: data.bundle, records: data.records }) },
      icon('download'), t.downloadResults)),
      data.viewing && h('details', h('summary', t.viewingKey), h('p.hint.mono', data.viewing.key)),
      h('p.hint', t.contestKey(answer.contest))),
  );
}

/** receiptInResult is used by the command line; the browser checks the same with the seal it kept. */
export { receiptInResult };

export async function example() {
  const data = await api.example();
  const { bundle } = data;
  return page(
    h('div.page-head.stack.tight', h('p.eyebrow-role', icon('shield'), t.examplePage), h('h1', pick(bundle.rules.title)),
      h('p.lead.dark', t.exampleLead(data.records.length, bundle.entries.length, bundle.judges.length))),
    now(t.exampleNowTitle, t.exampleNowText),
    h('div.actions', h('a.button', { href: '#/check' }, icon('file'), t.sampleCheckLink)),
    await resultsView(data, { isExample: true }),
    h('section.panel.stack', h('h2', t.taskLabel), h('p.pre', pick(bundle.task.text.text ?? bundle.task.text))),
  );
}
