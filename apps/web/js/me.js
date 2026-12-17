// Everything this browser remembers, and a way to carry it to another device.

import { h } from './dom.js';
import { t, when } from './i18n.js';
import { linkTo, places } from './places.js';
import { action, download, errorBox, icon, now, page } from './ui.js';

export async function me({ refresh }) {
  const all = places.all();
  const restore = h('input', { type: 'file', accept: '.json,application/json' });
  const error = errorBox();
  const done = h('p.state.good', { role: 'status', hidden: true });
  const load = h('button.button.quiet', { type: 'button' }, icon('upload'), t.restoreButton);
  load.onclick = action(load, error, async () => {
    if (!restore.files[0]) throw new Error('empty-file');
    let list;
    try { list = JSON.parse(await restore.files[0].text()).places; } catch { throw new Error('bad-backup'); }
    const count = places.restore(list);
    done.hidden = false;
    done.textContent = t.restored(count);
    setTimeout(refresh, 1200);
  });
  const groups = ['organiser', 'judge', 'participant'].map((role) => [role, all.filter((p) => p.role === role)]).filter(([, list]) => list.length);
  return page(
    h('div.stack.tight', h('h1', t.meTitle), h('p.lead.dark', t.meLead)),
    !all.length && now(t.meEmptyTitle, t.meEmptyText, h('a.button', { href: '#/' }, t.toStart)),
    groups.map(([role, list]) => h('section.stack.tight', h('h2', t.rolesMany[role]), h('ul.places', list.map((p) => h('li.place-row',
      h('a.place', { href: linkTo(p) }, h('span.role', t.roles[p.role]), h('strong', p.title ?? '…'), h('span.hint', when(p.at)), icon('arrow')),
      h('button.icon-button', { type: 'button', 'aria-label': t.forget(p.title ?? ''), onclick: () => {
        if (window.confirm(t.forgetConfirm)) { places.forget(p.token); refresh(); }
      } }, icon('trash'))))))),
    h('section.private.stack', h('h2', icon('key'), t.backupTitle), h('p', t.backupText),
      all.length > 0 && h('button.button', { type: 'button', onclick: () => download('sealscore-access.json', { app: 'SealScore', places: all }) },
        icon('download'), t.backupButton),
      h('div.stack.tight', h('label', { htmlFor: 'restore' }, t.restoreLabel), Object.assign(restore, { id: 'restore' }), h('div.actions', load), done, error)),
  );
}
