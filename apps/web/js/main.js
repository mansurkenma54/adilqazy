import { getStatus } from './api.js';
import { h } from './dom.js';
import { LANGUAGES, lang, setLanguage, t } from './i18n.js';
import { places } from './places.js';
import { icon, loading, now, page } from './ui.js';

const main = document.getElementById('main');
const load = {
  '': () => import('./home.js').then((m) => m.home),
  new: () => import('./create.js').then((m) => m.create),
  manage: () => import('./manage.js').then((m) => m.manage),
  o: () => import('./olympiad.js').then((m) => m.olympiad),
  work: () => import('./work.js').then((m) => m.work),
  invite: () => import('./judge.js').then((m) => m.invite),
  judge: () => import('./judge.js').then((m) => m.desk),
  check: () => import('./check.js').then((m) => m.check),
  me: () => import('./me.js').then((m) => m.me),
  example: () => import('./results.js').then((m) => m.example),
};
let visit = 0;
let requestId = 0;
let leave = () => {};

function header(name) {
  const current = (to) => name === to || (to === '' && ['o', 'example'].includes(name))
    || (to === 'me' && ['manage', 'work', 'judge', 'invite'].includes(name));
  const link = (to, text, symbol) => h('a', { href: `#/${to}`, 'aria-current': current(to) ? 'page' : undefined }, icon(symbol), text);
  const count = places.all().length;
  const network = h('span.network', { role: 'status' }, t.connecting);
  const nav = h('nav', { id: 'navigation', 'aria-label': t.menu },
    link('', t.navOlympiads, 'globe'), link('check', t.navCheck, 'shield'),
    h('a', { href: '#/me', 'aria-current': current('me') ? 'page' : undefined }, icon('people'), t.navMine,
      count > 0 && h('span.count', String(count))),
    h('a.mobile-create', { href: '#/new', 'aria-current': current('new') ? 'page' : undefined }, icon('plus'), t.navCreate));
  const menu = h('button.menu', { type: 'button', 'aria-label': t.menu, 'aria-controls': nav.id, 'aria-expanded': 'false' }, icon('menu'));
  const toggle = (open) => {
    menu.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('open', open);
    menu.replaceChildren(icon(open ? 'close' : 'menu'));
  };
  menu.onclick = () => toggle(!nav.classList.contains('open'));
  nav.onclick = () => toggle(false);
  const language = h('select.language', { 'aria-label': t.language, onchange: async (e) => { await setLanguage(e.target.value); show(); } },
    LANGUAGES.map(([code, label]) => h('option', { value: code, selected: code === lang }, label)));
  document.getElementById('top').replaceChildren(h('div.wrap.bar',
    h('a.brand', { href: '#/' }, h('img', { src: '/icon.svg', width: 32, height: 32, alt: '' }), 'SealScore'),
    nav, network, language, menu,
    h('a.button.sun.create', { href: '#/new' }, icon('plus'), t.navCreate)));
  getStatus().then((s) => {
    if (!network.isConnected) return;
    network.classList.toggle('sandbox', s.network === 'simulation');
    network.classList.toggle('down', s.network !== 'simulation' && (!s.tip || s.problem));
    const label = s.network === 'simulation' ? t.sandbox : s.tip && !s.problem ? t.testnet(s.tip) : t.zcashDown;
    network.replaceChildren(h('span.pulse'), h('span.network-label', label),
      ...(s.network === 'testnet' ? [h('span.network-short', 'Testnet')] : []));
    network.title = s.network === 'simulation' ? t.sandboxHint : label;
    // Without Zcash every page says so once, under the header, instead of in every sentence.
    if (s.network === 'simulation') document.getElementById('top').append(h('p.sandbox-strip', h('span.wrap', icon('alert'), t.sandboxStrip,
      s.liveUrl && h('a', { href: s.liveUrl, target: '_blank', rel: 'noopener noreferrer' }, t.openLiveTestnet))));
  }, () => { if (network.isConnected) network.replaceChildren(t.serverDown); });
  document.getElementById('foot').replaceChildren(h('div.wrap.foot-row',
    h('p', h('strong', 'SealScore'), ' ', t.foot),
    h('p', h('a', { href: 'https://github.com/mansurkenma54/sealscore', rel: 'noopener' }, t.source))));
}

const editing = () => (main.contains(document.activeElement) && document.activeElement.matches('input, textarea, select'))
  || [...main.querySelectorAll('input:not([readonly]), textarea:not([readonly])')].some((field) => field.value !== field.defaultValue);

export async function show({ quiet = false, force = false } = {}) {
  // Automatic polling may wait while someone is editing. Explicit successful actions
  // must show the new server state. Check before changing the render generation.
  if (quiet && !force && editing()) return;
  const mine = ++requestId;
  const disposers = [];
  const [name = '', param = ''] = location.hash.replace(/^#\/?/, '').split('/');
  document.documentElement.lang = lang === 'kk' ? 'kk' : lang;
  if (!quiet) {
    leave();
    leave = () => {};
    visit = mine;
    header(name);
    main.replaceChildren(loading());
  }
  let content;
  try {
    if (!Object.hasOwn(load, name)) throw new Error('no-page');
    const render = await load[name]();
    content = await render({
      param,
      refresh: ({ force = true } = {}) => mine === visit && show({ quiet: true, force }),
      go: (hash) => { location.hash = hash; },
      onLeave: (run) => { if (mine === requestId) disposers.push(run); else run(); },
    });
  } catch (error) {
    content = page(now(error.message === 'no-page' ? t.noPage : t.failed, t.errorTexts[error.message] ?? t.failedText,
      h('a.button', { href: '#/' }, t.toStart), h('button.button.quiet', { type: 'button', onclick: () => show() }, t.retry)));
  }
  if (mine !== requestId || (quiet && !force && editing())) {
    disposers.forEach((dispose) => dispose());
    return;
  }
  leave();
  leave = () => disposers.forEach((dispose) => dispose());
  visit = mine;
  // Preserve expanded sections during background or explicit in-place updates.
  const opened = new Set([...main.querySelectorAll('details[open] > summary')].map((s) => s.textContent));
  main.replaceChildren(...content);
  if (quiet) for (const s of main.querySelectorAll('details > summary')) if (opened.has(s.textContent)) s.parentElement.open = true;
  document.title = `${main.querySelector('h1')?.textContent || 'SealScore'} | SealScore`;
  if (!quiet) {
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
}

window.addEventListener('hashchange', () => show());
show();
