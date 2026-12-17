import { api } from './api.js';
import { h } from './dom.js';
import { lang, switchLanguage, t } from './i18n.js';
import * as pages from './pages.js';
import { results } from './results.js';
import { trial } from './trial.js';
import { icon, loading } from './ui.js';

const main = document.getElementById('main');
const routes = { '': pages.home, try: trial, results, submit: pages.submit, work: pages.work, check: pages.check };
let visit = 0;
let leave = () => {};

function frame(name) {
  const link = (page, text, kind = '') => h('a' + kind, {
    href: '#/' + page, 'aria-current': name === page ? 'page' : undefined,
  }, text);
  const network = h('span.network', { role: 'status' }, t.connecting);
  const nav = h('nav', { id: 'navigation', 'aria-label': t.menu },
    link('results', t.navResults), link('submit', t.navSubmit), link('check', t.navCheck));
  const menu = h('button.menu', { 'aria-label': t.menu, 'aria-controls': nav.id, 'aria-expanded': 'false' }, icon('menu'));
  function toggle(open) {
    menu.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('expanded', open);
    menu.replaceChildren(icon(open ? 'close' : 'menu'));
  }
  menu.onclick = () => toggle(!nav.classList.contains('expanded'));
  nav.onclick = () => toggle(false);
  const header = document.getElementById('top');
  header.onkeydown = (event) => {
    if (event.key === 'Escape' && nav.classList.contains('expanded')) { toggle(false); menu.focus(); }
  };
  document.documentElement.lang = lang;
  header.replaceChildren(h('div.wrap.bar',
    h('a.brand', { href: '#/' }, h('img', { src: '/icon.svg', width: 42, height: 42, alt: '' }), 'SealScore'),
    menu, nav, network, h('button.language', {
      'aria-label': t.language, lang: lang === 'ru' ? 'en' : 'ru',
      onclick: () => { switchLanguage(); show(); },
    }, icon('globe'), lang === 'ru' ? 'EN' : 'RU'), link('try', t.navTry, '.button')));
  document.getElementById('foot').replaceChildren(h('div.wrap', h('strong', 'SealScore'), h('p', t.foot)));
  const status = (label, down = false) => {
    network.classList.toggle('error', down);
    network.replaceChildren(icon(down ? 'alert' : 'blocks'), label);
    if (down) network.append(h('button.link', { onclick: () => show() }, t.retry));
  };
  if (name === 'try') return status(t.simulation);
  api.status().then((s) => {
    if (s.network === 'simulation') status(t.simulation);
    else if (s.tip && !s.problem) status(t.testnet(s.tip));
    else status(t.offline, true);
  }, () => status(t.unavailable, true));
}

async function show({ quiet = false } = {}) {
  const mine = ++visit;
  leave();
  leave = () => {};
  const [name = '', param] = location.hash.replace(/^#\//, '').split('/');
  if (!quiet) { frame(name); main.replaceChildren(loading()); }
  let content;
  try {
    const page = Object.hasOwn(routes, name) ? routes[name] : pages.missing;
    content = await page({
      param, refresh: (moved) => mine === visit && show({ quiet: !moved }),
      onLeave: (run) => {
        if (mine === visit) leave = run;
        else run();
      },
    });
  } catch (error) {
    content = pages.failed(error, () => show());
  }
  if (mine !== visit) return;
  main.replaceChildren(...content);
  document.title = (main.querySelector('h1')?.textContent || t.navResults) + ' — SealScore';
  if (!quiet) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
}

window.addEventListener('hashchange', () => show());
show();
