// Results of a finished contest: recomputed in the browser, with buttons to cheat.

import { computeTricks } from './tricks.js';
import { drawCodes, verifyContest } from '/core/index.js';
import { api } from './api.js';
import { h } from './dom.js';
import { icon, message } from './ui.js';
import { lang, t, errorText } from './i18n.js';

const judgeName = (judge) => t.judge(judge.name.replace(/\D/g, ''));
/** `original` marks the rows that a trick has changed. */
function places(bundle, original) {
  const before = new Map(original.result.map((r) => [r.entry, r.total]));
  const names = new Map(bundle.authors.map((a) => [a.entry, a.name]));
  const criteria = bundle.rules.criteria.map((c) => c.name[lang]);
  return h('table.standings',
    h('thead', h('tr', [t.place, t.who, ...criteria, t.total].map((label) => h('th', { scope: 'col' }, label)))),
    h('tbody', bundle.result.map((row) => {
      const value = (c) => c.before === c.final ? String(c.final)
        : [h('s', c.before), ' → ', h('strong', c.final)];
      return h(before.get(row.entry) === row.total ? 'tr' : 'tr.changed', h('td.place', row.place),
        h('th', { scope: 'row' }, names.get(row.entry) ?? '?',
          h('div.mobile-marks.hint', row.criteria.map((c, i) => h('div', criteria[i], ' ', value(c))))),
        row.criteria.map((c) => h('td', value(c))), h('td.total', row.total.toFixed(2)));
    })));
}

function corrections(bundle) {
  if (!bundle.corrections.length) return h('p', t.noCorrections);
  return h('ul.corrections', bundle.corrections.map((c) => h('li',
    h('strong', bundle.authors.find((a) => a.entry === c.entry)?.name ?? '?'), `, ${bundle.rules.criteria[c.criterion].name[lang]}: `,
    `${t.changedFrom(c.before, c.score)}. ${c.reason}`, h('p.hint', c.argument))));
}

function jury(bundle) {
  const working = new Set(bundle.draw.jury);
  return h('section.paper.stack.jury', h('h2', t.juryTitle),
    h('p', t.juryText(working.size, bundle.judges.length, bundle.draw.height)),
    h('ul.seats', bundle.judges.map((judge) => h(`li${working.has(judge.id) ? '.picked' : ''}`,
      { 'aria-label': `${judgeName(judge)}, ${t.regions[judge.region]}, ${working.has(judge.id) ? t.picked : t.notPicked}`, title: `${judgeName(judge)}, ${t.regions[judge.region]}, ${working.has(judge.id) ? t.picked : t.notPicked}` },
      judge.name.replace(/\D/g, '')))),
    h('p.hint.long', bundle.draw.blockHash));
}

/** Every score with its reason, one participant at a time. */
async function scoreSheet(bundle) {
  const codes = await drawCodes({
    secret: bundle.secret, judges: bundle.judges.map((j) => j.id), entryIds: bundle.entries.map((e) => e.id),
  });
  return h('section.paper.stack.sheets', h('h2', t.scoresAll), bundle.result.map((row) => {
    const given = bundle.ballots.flatMap((ballot) => {
      const score = ballot.scores.find((s) => s.code === codes[ballot.judge][row.entry]);
      return score ? [{ ...score, judge: ballot.judge }] : [];
    });
    const far = (judge) => row.criteria.some((c) => c.outliers.includes(judge));
    return h('details', h('summary', bundle.authors.find((a) => a.entry === row.entry).name,
      given.some((g) => far(g.judge)) && h('span.far', t.far)),
    h('ul.stack', given.map((g) => h('li', h('strong', judgeName(bundle.judges.find((j) => j.id === g.judge))),
      far(g.judge) && h('span.far', t.far),
      g.values.map((v, i) => h('p', `${bundle.rules.criteria[i].name[lang]}: `, h('strong', String(v)), `. ${g.reasons[i]}`))))));
  }));
}

function report({ ok, checks, unopened }, judges) {
  const name = (id) => judgeName(judges.find((j) => j.id === id) ?? { name: id });
  const count = t.checksCount(checks.filter((c) => c.ok).length, checks.length);
  return h('div.verdict.' + (ok ? 'good' : 'bad'), icon(ok ? 'check' : 'alert'),
    h('div', h('h2', ok ? t.verifiedTitle : t.brokenTitle), h('strong', count),
      unopened.length > 0 && h('p.error', t.unopened(unopened.map(name).join(', '))),
      checks.filter((c) => !c.ok).map((c) => h('p', t.checks[c.id][1])),
      h('details', h('summary', t.details),
        h('ul.checks', checks.map((c) => h('li.' + (c.ok ? 'yes' : 'no'),
          icon(c.ok ? 'check' : 'close'), t.checks[c.id][c.ok ? 0 : 1]))))),
    h('div.audit-marks', { 'aria-hidden': 'true' }, checks.map((c) => icon(c.ok ? 'check' : 'close'))));
}

/** The same verifier as in the tests and the command line. Here the records and the block come from our server. */
export const verify = ({ bundle, records, blockHash }) => verifyContest({
  bundle, records,
  blockHash: async (height) => {
    if (height !== bundle.draw.height) throw new Error('the draw used another block');
    return blockHash;
  },
});

export async function resultsView(data, { trial }) {
  const status = h('div.status', { role: 'status', tabindex: -1 });
  const board = h('div.board.stack');
  const undo = h('button.button', { type: 'button', hidden: true }, icon('undo'), t.undo);
  const tricks = computeTricks(data);
  const buttons = Object.keys(tricks).map((name) => h('button.button.quiet', {
    type: 'button', 'aria-pressed': 'false', onclick: () => change(name),
  }, t.tricks[name]));
  const error = h('p.error', { role: 'alert' });
  async function show(state, edited) {
    const answer = await verify(state);
    status.replaceChildren(report(answer, state.bundle.judges));
    board.replaceChildren(h('div.row', h('h2', t.resultNames), h('span.hint', edited ? t.demoCopy : t.original)),
      places(state.bundle, data.bundle), corrections(state.bundle));
    return answer;
  }
  async function change(name) {
    const pending = [...buttons, undo];
    pending.forEach((b) => { b.disabled = true; });
    error.replaceChildren();
    try {
      const copy = structuredClone(data);
      if (name) await tricks[name](copy);
      await show(copy, !!name);
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(Object.keys(tricks)[i] === name)));
      undo.hidden = !name;
      status.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    } catch (e) { error.textContent = errorText(e.message); }
    finally { pending.forEach((b) => { b.disabled = false; }); }
  }
  undo.onclick = () => change();
  const { contest } = await show(data, false);

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ network: data.network, viewing: data.viewing, blockHash: data.blockHash, bundle: data.bundle, records: data.records }, null, 2)], { type: 'application/json' }));
    h('a', { href: url, download: 'sealscore-results.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return [
    h('section.results.stack', h('h1', t.resultsTitle), status,
      h('p', trial ? t.resultsTrial : t.resultsReal(data.records.length)),
      h('p.hint', t.source, data.saved && ' ' + t.saved),
      trial && h('button.link', { onclick: () => { buttons[0].focus(); document.getElementById('cheat').scrollIntoView(); } }, t.startCheat, icon('arrow')),
      h('section.paper', board),
      h('section.paper.stack.cheat', { id: 'cheat' }, h('div.row', h('h2', t.cheatTitle), undo), h('p', t.cheatText),
        h('div.actions', buttons), error),
      trial && h('a.button', { href: '#/results' }, t.tryReal, icon('arrow')),
      jury(data.bundle), await scoreSheet(data.bundle),
      !trial && h('section.paper.stack.independent', h('h2', t.ownTitle), h('p', t.ownText),
        data.viewing && h('details', h('summary', t.keyText), h('p.hint', data.viewing.key)),
        h('p.hint', t.contestId, ' ', contest),
        h('pre', 'bash deploy/check.sh sealscore-results.json'),
        h('button.button', { type: 'button', onclick: download }, t.download))),
  ];
}

export async function results({ refresh, onLeave }) {
  try {
    const data = await api.results();
    if (!data.bundle.result.length) throw new Error('no-results');
    return await resultsView(data, { trial: false });
  } catch (error) {
    if (error.message !== 'no-results') throw error;
    const timer = setTimeout(refresh, 10_000);
    onLeave(() => clearTimeout(timer));
    return message(t.resultsTitle, t.resultsWaiting, h('a.button', { href: '#/try' }, t.startTry));
  }
}
