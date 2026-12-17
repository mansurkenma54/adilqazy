import { drawCodes, sha256, utf8 } from '/core/index.js';
import { api } from './api.js';
import { h } from './dom.js';
import { t } from './i18n.js';
import { ornament } from './ornament.js';
import { verify } from './results.js';
import { computeTricks } from './tricks.js';
import { icon, loading } from './ui.js';

const resultsLink = () => h('a.link', { href: '#/results' }, t.seeResults);
const start = () => h('a.button', { href: '#/try' }, t.startTry, icon('arrow'));

function miniature(data, initial) {
  const before = new Map(data.bundle.result.map((r) => [r.entry, r.total]));
  const rows = h('tbody');
  const status = h('div', { role: 'status' });
  const button = h('button.button.quiet', { type: 'button' });
  const detail = h('span.hint', t.copyHint);
  let edited = false;
  function render({ ok, checks, unopened }, bundle) {
    rows.replaceChildren(...bundle.result.slice(0, 3).map((row) => {
      const entry = bundle.entries.find((e) => e.id === row.entry);
      const name = bundle.authors.find((a) => a.entry === row.entry)?.name;
      const old = before.get(row.entry);
      return h(old === row.total ? 'tr' : 'tr.changed', h('td', row.place), h('th', { scope: 'row' },
        h('span.contender', ornament(entry.fileHash), name)),
      h('td.total', old !== row.total && [h('s', old.toFixed(2)), ' '], row.total.toFixed(2)));
    }));
    const failed = checks.find((check) => !check.ok);
    status.replaceChildren(h('div.strip.' + (ok ? 'good' : 'bad'), icon(ok ? 'check' : 'alert'),
      h('strong', ok ? t.checksCount(checks.length, checks.length) : t.checks[failed.id][1])),
    unopened.length ? h('p.error', t.unopened(unopened.join(', '))) : '');
    button.replaceChildren(icon(edited ? 'undo' : 'raise'), edited ? t.reset : t.raise);
    detail.textContent = edited ? t.brokenTitle : t.copyHint;
  }
  render(initial, data.bundle);
  button.onclick = async () => {
    button.disabled = true;
    try {
      const copy = structuredClone(data);
      if (!edited) await computeTricks(data).score(copy);
      const answer = await verify(copy);
      edited = !edited;
      render(answer, copy.bundle);
    } catch { detail.textContent = t.errors.offline; }
    finally { button.disabled = false; }
  };
  return h('div.paper.sample', icon('clip'),
    h('div', h('h2', t.miniTitle), h('p.hint', t.miniSource)),
    h('table', h('thead', h('tr', [t.place, t.who, t.total].map((label) => h('th', { scope: 'col' }, label)))),
      rows),
    status, h('div.actions', button, detail));
}

function experiment() {
  const seal = h('div.example-seal');
  const sheet = h('textarea.sheet', { id: 'sheet', value: t.heroSample, rows: 3, maxLength: 2000 });
  let turn = 0;
  const update = async () => {
    const mine = ++turn;
    const hash = await sha256(utf8(sheet.value));
    if (mine === turn) seal.replaceChildren(ornament(hash));
  };
  sheet.oninput = update;
  update();
  return h('section.paper.experiment', h('div.stack', h('h2', t.experiment),
    h('label', { htmlFor: 'sheet' }, t.heroSheet), sheet, h('p.hint', t.heroNote)), seal);
}

async function illustrations({ bundle: b }, answer) {
  const row = b.result[0];
  const codes = await drawCodes({ secret: b.secret, judges: b.judges.map((j) => j.id), entryIds: b.entries.map((e) => e.id) });
  const votes = b.ballots.flatMap((ballot) => ballot.scores.filter((s) => s.code === codes[ballot.judge][row.entry]))
    .map((s) => s.values[0]).sort((a, z) => a - z);
  const fix = b.corrections[0];
  return [
    h('div.slip', h('i'), h('i'), h('i'), ornament(b.entries[0].fileHash)),
    h('div.tiny-seats', b.judges.map((j) => h(b.draw.jury.includes(j.id) ? 'b' : 'i'))),
    h('div.votes', votes.map((v, i) => h(i === 1 && votes.length === 3 ? 'b' : 'span', v))),
    fix && h('div.revised', h('s', fix.before), icon('arrow'), h('b', fix.score)),
    h('div.ticks', answer.checks.map((c) => icon(c.ok ? 'check' : 'close'))),
  ];
}

export function home() {
  const ending = t.heroTitle.lastIndexOf(' ') + 1;
  const preview = h('div.preview', { 'aria-busy': 'true' }, loading());
  const facts = h('section.paper.facts', { hidden: true });
  const pictures = t.how.map(() => h('div.picture', { 'aria-hidden': 'true' }));
  async function load() {
    preview.setAttribute('aria-busy', 'true');
    preview.replaceChildren(loading());
    try {
      const data = await api.results();
      if (!data.bundle.result.length) throw new Error('no-results');
      const answer = await verify(data);
      preview.replaceChildren(miniature(data, answer));
      const stats = [[t.recordCount, data.records.length], [t.teams, data.bundle.entries.length], [t.drawBlock, data.bundle.draw.height]];
      facts.replaceChildren(h('h2', t.facts), h('div.stats', stats.map(([label, value]) => h('div', h('strong', value), label))),
        h('p', t.source, data.saved && ' ' + t.saved), resultsLink());
      facts.hidden = false;
      const parts = await illustrations(data, answer);
      pictures.forEach((slot, i) => { slot.hidden = !parts[i]; if (parts[i]) slot.replaceChildren(parts[i]); });
    } catch (error) {
      pictures.forEach((slot) => { slot.hidden = true; });
      const empty = error.message === 'no-results';
      preview.replaceChildren(h('div.paper.stack', h('p', { role: 'status' }, empty ? t.noContest : t.errors.offline),
        empty ? start() : h('button.link', { onclick: load }, t.retry)));
    } finally {
      preview.removeAttribute('aria-busy');
    }
  }
  load();
  return [
    h('section.hero', h('div.hero-words', h('h1', t.heroTitle.slice(0, ending), h('span.emphasis', t.heroTitle.slice(ending))), h('p.lead', t.heroText),
      h('div.actions', start(), resultsLink())), preview),
    h('section.how', h('h2', t.howTitle),
      h('ol', t.how.map(([name, body], i) => h('li', pictures[i], h('h3', h('span', i + 1), name), h('p', body))))),
    h('section.why', h('h2', t.whyTitle), h('div', t.why.map(([name, body]) => h('div.stack', h('h3', name), h('p', body))))),
    h('section.two.trust', h('div.stack', h('h2', t.limitsTitle), h('p', t.limits), h('p', t.audit)),
      h('div.stack', h('h2', t.trustTitle), h('p', t.trustBody), h('p', t.source))),
    h('div.two.evidence', experiment(), facts),
  ];
}
