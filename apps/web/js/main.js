import { api } from './api.js';
import { h } from './dom.js';
import { lang, switchLanguage, t } from './i18n.js';
import * as pages from './pages.js';
import { results } from './results.js';
import { trial } from './trial.js';

const main = document.getElementById('main');
const routes = { '': pages.home, try: trial, results, submit: pages.submit, work: pages.work, check: pages.check };
let visit = 0;
let leave = () => {};

function frame(name) {
  const link = (page, text) => h('a', { href: `#/${page}`, 'aria-current': name === page ? 'page' : undefined }, text);
  const network = h('span.network');
  document.documentElement.lang = lang;
  document.getElementById('top').replaceChildren(
    h('a.brand', { href: '#/' }, 'AdilQazy'),
    h('nav', link('try', t.navTry), link('results', t.navResults), link('submit', t.navSubmit), link('check', t.navCheck)),
    network,
    h('button.link', { onclick: () => { switchLanguage(); show(); } }, t.language));
  document.getElementById('foot').replaceChildren(h('p', t.foot));
  if (name === 'try') { network.textContent = t.simulation; return; }
  api.status().then(
    (s) => { network.textContent = s.network === 'simulation' ? t.simulation : s.tip ? t.testnet(s.tip) : t.offline; },
    () => { network.textContent = t.offline; });
}

async function show({ quiet = false } = {}) {
  const mine = ++visit;
  leave();
  leave = () => {};
  const [name = '', param] = location.hash.replace(/^#\//, '').split('/');
  if (!quiet) frame(name);
  let cleanup = () => {};
  let content;
  try {
    content = await (routes[name] ?? pages.missing)({
      param, refresh: (moved) => show({ quiet: !moved }), onLeave: (run) => { cleanup = run; },
    });
  } catch (error) {
    content = pages.failed(error);
  }
  if (mine !== visit) { cleanup(); return; } // the person has already moved on
  leave = cleanup;
  main.replaceChildren(...content);
  if (!quiet) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
}

window.addEventListener('hashchange', () => show());
show();
