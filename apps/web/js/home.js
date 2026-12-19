import { api, getStatus } from './api.js';
import { h } from './dom.js';
import { pick, t, when } from './i18n.js';
import { linkTo, places } from './places.js';
import { action, errorBox, icon } from './ui.js';
import { inspectReceipt } from './check.js';
import { sha256 } from '/core/index.js';

const EXPLORER = 'https://testnet.zecblock.com/tx/';

/** The real olympiad on the testnet, as its records sit in the chain. */
function proof(example) {
  const counts = {};
  for (const { memo } of example.records) {
    const type = memo.split(' ')[1];
    counts[type] = (counts[type] ?? 0) + 1;
  }
  const rows = ['RULES', 'TASK', 'ENTRY', 'CLOSE', 'BALLOT', 'APPEALS', 'REQUEST', 'FIX', 'RESULT'].filter((type) => counts[type]).map((type) => {
    const first = example.records.find((r) => r.memo.split(' ')[1] === type);
    return h('li', h('span.record-type', t.recordTypes[type], counts[type] > 1 && h('span.times', ` ×${counts[type]}`)),
      h('span.record-block', icon('block'), t.inBlock(first.height)),
      h('a.record-tx.mono', { href: EXPLORER + first.txid, target: '_blank', rel: 'noopener noreferrer', title: t.openExplorer },
        first.txid.slice(0, 8) + '…', icon('external')));
  });
  return h('section.panel.stack.proof-ledger', h('div.row', h('div.stack.tight', h('h2', icon('shield'), t.proofTitle),
    h('p.hint', pick(example.bundle.rules.title))), h('a.button.small', { href: '#/example' }, t.proofOpen, icon('arrow'))),
    h('div.proof-metrics', [[example.records.length, t.proofRecords], [new Set(example.records.map((r) => r.txid)).size, t.proofTransactions],
      [example.bundle.entries.length, t.proofWorks], [example.bundle.judges.length, t.proofJudges]]
      .map(([number, label]) => h('div', h('strong', String(number)), h('span', label)))),
    h('details', h('summary', t.proofTimeline), h('ol.records', rows)));
}

/** The stages of the real olympiad, in the blocks that hold them. */
function chain(example) {
  const order = [['RULES', 'TASK'], ['ENTRY'], ['CLOSE'], ['BALLOT'], ['APPEALS'], ['REQUEST'], ['FIX'], ['RESULT']];
  const stages = order.map((types) => example.records.filter((r) => types.includes(r.memo.split(' ')[1])))
    .map((found, i) => found.length && { type: order[i][0], count: order[i].length > 1 ? 1 : found.length, ...found[0] }).filter(Boolean);
  const first = stages[0].height, last = stages.at(-1).height;
  return h('ol.chain', { style: `--n:${stages.length}`, 'aria-label': t.proofTimeline },
    h('p.chain-title', h('span', h('strong', t.chainTitle)), h('span', t.chainBlocks(first, last))),
    stages.map((s, i) => h('li', { style: `--i:${i}` }, h('a', { href: EXPLORER + s.txid, target: '_blank', rel: 'noopener noreferrer', title: t.openExplorer },
      h('span.stage-name', t.stageShort[s.type], s.count > 1 ? ` ×${s.count}` : ''), h('span.stage-block', t.inBlock(s.height))))));
}

function liveChallenge(sample) {
  const preview = h('p.proof-file', h('span.proof-filename', icon('file'), sample.name),
    h('span.mono', `SHA-256 ${sample.receipt.fileHash.slice(0, 12)}…`));
  const result = h('div.proof-outcome', { role: 'status', 'aria-live': 'polite' }, icon('shield'),
    h('div.stack.tight', h('strong', t.proofChallengeReady), h('p', t.proofChallengeHint)));
  const error = errorBox();
  const original = h('button.button.light', { type: 'button' }, icon('check'), t.sampleOriginal);
  const changed = h('button.button.proof-alter', { type: 'button' }, icon('file'), t.sampleEdited);
  const run = async (edit) => {
    const bytes = new TextEncoder().encode(sample.text + (edit ? '!' : ''));
    const { result: checked, network, source } = await inspectReceipt(sample.receipt, bytes);
    preview.replaceChildren(h('span.proof-filename', icon('file'), sample.name, edit && h('mark', ' + !')),
      h('span.mono', `SHA-256 ${(await sha256(bytes)).slice(0, 12)}…`));
    result.className = `proof-outcome ${checked.ok ? 'verified' : 'rejected'}`;
    const [title, detail] = checked.ok ? [t.sameTitle, t.sameText(checked.height)] : t.checkFail[checked.reason];
    result.replaceChildren(icon(checked.ok ? 'check' : 'alert'), h('div.stack.tight', h('strong', title), h('p', detail),
      h('p.proof-origin', t.receiptSource[source]), checked.txid && network === 'testnet' && h('a', { href: EXPLORER + checked.txid,
        target: '_blank', rel: 'noopener noreferrer' }, t.openExplorer, icon('external'))));
  };
  original.onclick = action(original, error, async () => { changed.disabled = true; try { await run(false); } finally { changed.disabled = false; } }, t.checking);
  changed.onclick = action(changed, error, async () => { original.disabled = true; try { await run(true); } finally { original.disabled = false; } }, t.checking);
  return h('aside.proof.proof-challenge.stack', h('p.proof-title', icon('shield'), t.proofTitle), h('h2', t.proofChallengeTitle),
    h('p', t.proofChallengeText), preview, h('div.actions', original, changed), result, error);
}

function list(olympiads, emptyText = t.noOlympiads, allowCreate = true) {
  if (!olympiads.length) {
    return h('div.empty', h('p', emptyText), allowCreate && h('a.button', { href: '#/new' }, icon('plus'), t.createFirst));
  }
  return h('ul.olympiads', olympiads.map((o) => h('li', h('a.olympiad-card', { href: `#/o/${o.id}` },
    h('span.olympiad-title', pick(o.title)),
    h('span.badges', h(`span.badge.${o.stage}`, t.stageNames[o.stage]), o.practice && h('span.badge.practice', t.practice)),
    h('span.hint', o.stage === 'open' && o.closesAt ? t.closesAt(when(o.closesAt)) : t.created(when(o.createdAt)))))));
}

function directory(olympiads) {
  const holder = h('div', list(olympiads));
  if (!olympiads.length) return holder;
  const search = h('input', { type: 'search', placeholder: t.searchOlympiads, 'aria-label': t.searchOlympiads });
  const filter = h('select', { 'aria-label': t.filterOlympiads },
    h('option', { value: 'all' }, t.filterAll), h('option', { value: 'active' }, t.filterActive),
    h('option', { value: 'finished' }, t.filterFinished));
  const update = () => {
    const query = search.value.trim().toLocaleLowerCase();
    const found = olympiads.filter((item) => pick(item.title).toLocaleLowerCase().includes(query)
      && (filter.value === 'all' || (filter.value === 'finished' ? item.stage === 'finished' : item.stage !== 'finished')));
    holder.replaceChildren(list(found, t.noMatches, false));
  };
  search.oninput = update;
  filter.onchange = update;
  return h('div.stack.tight', h('div.directory-filter', search, filter), holder);
}

export async function home() {
  const [example, olympiads, sample, status] = await Promise.all([api.example().catch(() => null), api.list().catch(() => []),
    api.exampleReceipt().catch(() => null), getStatus().catch(() => null)]);
  const mine = places.all();
  const how = h('ol.how', t.how.map(([title, text], i) => h('li',
    h('span.how-number', icon(['file', 'people', 'shield'][i])), h('h3', title), h('p', text))));
  return [
    h('section.hero', h('div.wrap.hero-grid',
      h('div.hero-text.stack',
        h('p.hero-kicker', icon('shield'), t.heroKicker), h('h1', t.heroTitle),
        h('p.lead', t.heroLead),
        h('div.actions', h('a.button.sun', { href: '#/example' }, icon('shield'), t.proofOpen),
          h('a.button', { href: '#/new' }, icon('plus'), t.heroCreate)),
        h('p.hint', t.heroEvidence)),
      sample ? liveChallenge(sample) : example && proof(example)), example && chain(example)),
    h('div.page.wide.stack',
      example && sample && proof(example),
      h('section.explore-grid',
        h('a.explore-card', { href: '#/check' }, icon('file'), h('h3', t.navCheck), h('p', t.homeCheckHint), icon('arrow')),
        h('a.explore-card', { href: '#/new' }, icon('people'), h('h3', status?.practiceAvailable ? t.startLivePractice : t.navCreate), h('p', status?.network === 'testnet' ? t.homeLiveHint : t.homeSandboxHint), icon('arrow')),
        h('a.explore-card', { href: '#/me' }, icon('lock'), h('h3', t.navMine), h('p', t.homeWorkspaceHint), icon('arrow'))),
      mine.length > 0 && h('section.stack', h('h2', t.continueTitle), h('ul.places', mine.slice(0, 3).map((p) => h('li',
        h('a.place', { href: linkTo(p) }, h('span.role', t.roles[p.role]), h('strong', p.title ?? '…'), icon('arrow'))))),
      mine.length > 3 && h('a', { href: '#/me' }, t.allPlaces(mine.length))),
      h('div.home-grid',
        h('section.panel.stack', h('div.row', h('h2', t.listTitle), h('a.button.small', { href: '#/new' }, icon('plus'), t.navCreate)),
          directory(olympiads)),
        h('section.panel.stack', h('h2', t.howTitle), how)),
      h('details.limits', h('summary', t.limitsTitle), h('ul', t.limits.map((line) => h('li', line))))),
  ];
}
