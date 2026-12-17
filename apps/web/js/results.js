// Results of a finished contest: recomputed in the browser, with buttons to cheat.

import { computeTricks } from './tricks.js';
import { codesFor, verifyContest } from '/core/index.js';
import { api } from './api.js';
import { h } from './dom.js';
import { lang, t } from './i18n.js';

const judgeName = (judge) => t.judge(judge.name.replace(/\D/g, ''));
const table = (head, rows) => h('div.scroll', h('table',
  h('thead', h('tr', head.map((cell) => h('th', { scope: 'col' }, cell)))), h('tbody', rows)));

function places(bundle) {
  const names = new Map(bundle.authors.map((a) => [a.entry, a]));
  return table([t.place, t.who, ...bundle.rules.criteria.map((c) => c.name[lang]), t.total],
    bundle.result.map((row) => h('tr',
      h('td.place', String(row.place)),
      h('th', { scope: 'row' }, names.get(row.entry)?.name ?? '?'),
      row.criteria.map((c) => h('td', c.before === c.final ? String(c.final)
        : [h('s', String(c.before)), ' ', h('strong', String(c.final))])),
      h('td.total', String(row.total)))));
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

async function scoreSheet(bundle) {
  const rows = [];
  const codes = {};
  const entryIds = bundle.entries.map((e) => e.id);
  for (const { judge } of bundle.ballots) codes[judge] = await codesFor({ secret: bundle.secret, judge, entryIds });
  for (const row of bundle.result) {
    const name = bundle.authors.find((a) => a.entry === row.entry).name;
    for (const ballot of bundle.ballots) {
      const given = ballot.scores.find((s) => s.code === codes[ballot.judge][row.entry]);
      if (!given) continue;
      const judge = bundle.judges.find((j) => j.id === ballot.judge);
      const far = row.criteria.some((c) => c.outliers.includes(ballot.judge));
      rows.push(h('tr', h('th', { scope: 'row' }, name), h('td', judgeName(judge)),
        given.values.map((v, i) => h('td', { title: given.reasons[i] }, String(v))), h('td.far', far ? t.far : '')));
    }
  }
  return h('details', h('summary', t.scoresAll),
    table([t.who, '', ...bundle.rules.criteria.map((c) => c.name[lang]), ''], rows));
}

function report(checks) {
  const ok = checks.every((c) => c.ok);
  return h(`div.verdict.${ok ? 'good' : 'bad'}`, h('h2', ok ? t.verifiedTitle : t.brokenTitle),
    h('ul.checks', checks.map((c) => h(`li.${c.ok ? 'yes' : 'no'}`, t.checks[c.id][c.ok ? 0 : 1]))));
}

/** Runs the same verifier as the tests and the command line program. */
const verify = ({ bundle, records, blockHash }) =>
  verifyContest({ bundle, records, blockHash: async () => blockHash });

export async function resultsView(data, { trial }) {
  const status = h('div', { role: 'status' });
  const board = h('div');
  const undo = h('button.button', { type: 'button', hidden: true }, t.undo);
  const show = async (state) => {
    const { checks } = await verify(state);
    status.replaceChildren(report(checks));
    board.replaceChildren(places(state.bundle), corrections(state.bundle));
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
  await show(data);

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ network: data.network, viewing: data.viewing, blockHash: data.blockHash, bundle: data.bundle, records: data.records }, null, 2)], { type: 'application/json' }));
    h('a', { href: url, download: 'adilqazy-results.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return [
    h('section.results',
      h('div.results-main', h('h1', t.resultsTitle),
        h('p.lead', trial ? t.resultsTrial : t.resultsReal(data.records.length)),
        data.saved && h('p.hint', t.saved), board),
      h('div.results-side', status,
        h('div.cheat', h('h2', t.cheatTitle), h('p', t.cheatText), h('p.actions', buttons), undo))),
    jury(data.bundle), await scoreSheet(data.bundle),
    trial ? h('p.actions', h('a.button.quiet', { href: '#/results' }, t.tryReal))
      : h('section.limits', h('h2', t.ownTitle), h('p', t.ownText),
        data.viewing && [h('p', t.keyText), h('p.hint.long', data.viewing.key)],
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
