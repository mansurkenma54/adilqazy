// Results of a finished contest: recomputed in the browser, with buttons to cheat.

import { computeTricks } from './tricks.js';
import { drawCodes, verifyContest } from '/core/index.js';
import { api } from './api.js';
import { h } from './dom.js';
import { lang, t } from './i18n.js';

const judgeName = (judge) => t.judge(judge.name.replace(/\D/g, ''));
const table = (head, rows) => h('div.scroll', h('table',
  h('thead', h('tr', head.map((cell) => h('th', { scope: 'col' }, cell)))), h('tbody', rows)));

function places(bundle) {
  const names = new Map(bundle.authors.map((a) => [a.entry, a]));
  return table([t.place, t.who, t.total, ...bundle.rules.criteria.map((c) => c.name[lang])],
    bundle.result.map((row) => h('tr',
      h('td.place', String(row.place)),
      h('th', { scope: 'row' }, names.get(row.entry)?.name ?? '?'),
      h('td.total', String(row.total)),
      row.criteria.map((c) => h('td', c.before === c.final ? String(c.final)
        : [h('s', String(c.before)), ' ', h('strong', String(c.final))])))));
}

function corrections(bundle) {
  if (!bundle.corrections.length) return h('p', t.noCorrections);
  return h('ul.plain', bundle.corrections.map((c) => h('li',
    h('strong', bundle.authors.find((a) => a.entry === c.entry)?.name ?? '?'), `, ${bundle.rules.criteria[c.criterion].name[lang]}: `,
    `${t.changedFrom(c.before, c.score)}. ${c.reason}`)));
}

function jury(bundle) {
  const working = new Set(Object.values(bundle.draw.assignments).flat());
  return h('section.jury', h('h2', t.juryTitle),
    h('p', t.juryText(working.size, bundle.judges.length, bundle.draw.height)),
    h('ul.seats', bundle.judges.map((judge) => h(`li${working.has(judge.id) ? '.picked' : ''}`,
      { title: `${judgeName(judge)}, ${t.regions[judge.region]}, ${working.has(judge.id) ? t.picked : t.notPicked}` },
      judge.name.replace(/\D/g, '')))),
    h('p.hint.long', bundle.draw.blockHash));
}

/** Every score with its reason, one participant at a time. */
async function scoreSheet(bundle) {
  const codes = await drawCodes({
    secret: bundle.secret, judges: bundle.judges.map((j) => j.id), entryIds: bundle.entries.map((e) => e.id),
  });
  return h('section.sheets', h('h2', t.scoresAll), bundle.result.map((row) => {
    const given = bundle.ballots.flatMap((ballot) => {
      const score = ballot.scores.find((s) => s.code === codes[ballot.judge][row.entry]);
      return score ? [{ ...score, judge: ballot.judge }] : [];
    });
    const far = (judge) => row.criteria.some((c) => c.outliers.includes(judge));
    return h('details', h('summary', bundle.authors.find((a) => a.entry === row.entry).name,
      given.some((g) => far(g.judge)) && h('span.far', t.far)),
    h('ul.plain', given.map((g) => h('li', h('strong', judgeName(bundle.judges.find((j) => j.id === g.judge))),
      far(g.judge) && h('span.far', t.far),
      g.values.map((v, i) => h('p', `${bundle.rules.criteria[i].name[lang]}: `, h('strong', String(v)), `. ${g.reasons[i]}`))))));
  }));
}

const narrow = window.matchMedia('(max-width: 52rem)');
function report({ ok, checks, unopened }, judges) {
  const name = (id) => judgeName(judges.find((j) => j.id === id) ?? { name: id });
  return h(`div.verdict.${ok ? 'good' : 'bad'}`, h('h2', ok ? t.verifiedTitle : t.brokenTitle),
    unopened.length > 0 && h('p.error', t.unopened(unopened.map(name).join(', '))),
    h('details', { open: !ok || !narrow.matches }, h('summary', t.checksCount(checks.filter((c) => c.ok).length, checks.length)),
      h('ul.checks', checks.map((c) => h(`li.${c.ok ? 'yes' : 'no'}`, t.checks[c.id][c.ok ? 0 : 1])))));
}

/** The same verifier as in the tests and the command line. Here the records and the block come from our server. */
const verify = ({ bundle, records, blockHash }) => verifyContest({
  bundle, records,
  blockHash: async (height) => {
    if (height !== bundle.draw.height) throw new Error('the draw used another block');
    return blockHash;
  },
});

export async function resultsView(data, { trial }) {
  const status = h('div.status', { role: 'status' });
  const board = h('div.board');
  const undo = h('button.button', { type: 'button', hidden: true }, t.undo);
  const show = async (state) => {
    const answer = await verify(state);
    status.replaceChildren(report(answer, state.bundle.judges));
    board.replaceChildren(places(state.bundle), corrections(state.bundle));
    return answer;
  };
  const tricks = computeTricks(data);
  const buttons = Object.keys(tricks).map((name) => h('button.button.quiet', {
    type: 'button', 'aria-pressed': 'false',
    onclick: async (event) => {
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === event.currentTarget)));
      const copy = structuredClone(data);
      tricks[name](copy);
      await show(copy);
      undo.hidden = false;
      status.scrollIntoView({ block: 'nearest' });
    },
  }, t.tricks[name]));
  undo.addEventListener('click', async () => {
    buttons.forEach((b) => b.setAttribute('aria-pressed', 'false'));
    undo.hidden = true;
    await show(data);
  });
  const { contest } = await show(data);

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ network: data.network, viewing: data.viewing, blockHash: data.blockHash, bundle: data.bundle, records: data.records }, null, 2)], { type: 'application/json' }));
    h('a', { href: url, download: 'adilqazy-results.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return [
    h('section.results',
      h('div.results-main', h('h1', t.resultsTitle),
        h('p.lead', trial ? t.resultsTrial : t.resultsReal(data.records.length)),
        h('p.hint', trial ? '' : t.source, data.saved && ` ${t.saved}`), board),
      h('div.results-side', status,
        h('div.cheat', h('h2', t.cheatTitle), h('p', t.cheatText), h('p.actions', buttons), undo))),
    jury(data.bundle), await scoreSheet(data.bundle),
    trial ? h('p.actions', h('a.button.quiet', { href: '#/results' }, t.tryReal))
      : h('section.limits', h('h2', t.ownTitle), h('p', t.ownText),
        data.viewing && [h('p', t.keyText), h('p.hint.long', data.viewing.key)],
        h('p.hint', `${t.contestId}: ${contest}`),
        h('pre', 'bash deploy/check.sh adilqazy-results.json'),
        h('p.actions', h('button.button.quiet', { type: 'button', onclick: download }, t.download))),
  ];
}

export async function results({ refresh, onLeave }) {
  try {
    return await resultsView(await api.results(), { trial: false });
  } catch (error) {
    if (error.message !== 'no-results') throw error;
    const timer = setTimeout(refresh, 10_000);
    onLeave(() => clearTimeout(timer));
    return [h('section.narrow', h('h1', t.resultsTitle), h('p.lead', { role: 'status' }, t.resultsWaiting),
      h('p', h('a.button', { href: '#/try' }, t.startTry)))];
  }
}
