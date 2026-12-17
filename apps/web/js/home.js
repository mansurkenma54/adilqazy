import { api } from './api.js';
import { h } from './dom.js';
import { pick, t, when } from './i18n.js';
import { linkTo, places } from './places.js';
import { icon } from './ui.js';

const EXPLORER = 'https://testnet.zecblock.com/tx/';

/** The real olympiad on the testnet, as its records sit in the chain. */
function proof(example) {
  const counts = {};
  for (const { memo } of example.records) {
    const type = memo.split(' ')[1];
    counts[type] = (counts[type] ?? 0) + 1;
  }
  const rows = ['RULES', 'TASK', 'ENTRY', 'CLOSE', 'BALLOT', 'FIX', 'RESULT'].filter((type) => counts[type]).map((type) => {
    const first = example.records.find((r) => r.memo.split(' ')[1] === type);
    return h('li', h('span.record-type', t.recordTypes[type], counts[type] > 1 && h('span.times', ` ×${counts[type]}`)),
      h('span.record-block', icon('block'), t.inBlock(first.height)),
      h('a.record-tx.mono', { href: EXPLORER + first.txid, target: '_blank', rel: 'noopener noreferrer', title: t.openExplorer },
        first.txid.slice(0, 8) + '…', icon('external')));
  });
  return h('aside.proof', h('p.proof-title', icon('shield'), t.proofTitle),
    h('p.proof-name', pick(example.bundle.rules.title)), h('ol.records', rows),
    h('a.button.small.light', { href: '#/example' }, t.proofOpen, icon('arrow')));
}

function list(olympiads) {
  if (!olympiads.length) {
    return h('div.empty', h('p', t.noOlympiads), h('a.button', { href: '#/new' }, icon('plus'), t.createFirst));
  }
  return h('ul.olympiads', olympiads.map((o) => h('li', h('a.olympiad-card', { href: `#/o/${o.id}` },
    h('span.olympiad-title', pick(o.title)),
    h('span.badges', h(`span.badge.${o.stage}`, t.stageNames[o.stage]), o.practice && h('span.badge.practice', t.practice)),
    h('span.hint', o.stage === 'open' && o.closesAt ? t.closesAt(when(o.closesAt)) : t.created(when(o.createdAt)))))));
}

export async function home() {
  const [example, olympiads] = await Promise.all([api.example().catch(() => null), api.list().catch(() => [])]);
  const mine = places.all();
  return [
    h('section.hero', h('div.wrap.hero-grid',
      h('div.hero-text.stack',
        h('h1', t.heroTitle),
        h('p.lead', t.heroLead),
        h('div.actions', h('a.button.sun', { href: '#/new' }, t.heroCreate),
          example && h('a.button.light', { href: '#/example' }, t.heroExample))),
      example && proof(example))),
    h('div.page.wide.stack',
      mine.length > 0 && h('section.stack', h('h2', t.continueTitle), h('ul.places', mine.slice(0, 3).map((p) => h('li',
        h('a.place', { href: linkTo(p) }, h('span.role', t.roles[p.role]), h('strong', p.title ?? '…'), icon('arrow'))))),
      mine.length > 3 && h('a', { href: '#/me' }, t.allPlaces(mine.length))),
      h('section.stack', h('h2', t.howTitle), h('ol.how', t.how.map(([title, text], i) => h('li',
        h('span.how-number', String(i + 1)), h('h3', title), h('p', text))))),
      h('section.stack', h('div.row', h('h2', t.listTitle), h('a.button.small.quiet', { href: '#/new' }, icon('plus'), t.navCreate)),
        list(olympiads)),
      h('section.limits.stack', h('h2', t.limitsTitle), h('ul', t.limits.map((line) => h('li', line))))),
  ];
}
