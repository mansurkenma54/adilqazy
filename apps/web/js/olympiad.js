// The public page of one olympiad: what it is, where it stands, the form for works, the result.

import { contestIdFor, randomHex, seal, sha256 } from '/core/index.js';
import { api, getStatus } from './api.js';
import { h } from './dom.js';
import { pick, t, when } from './i18n.js';
import { fullLink, places } from './places.js';
import { action, errorBox, field, fileView, icon, now, page, records, shareBox, stages } from './ui.js';

const MAX_FILE = 4 * 1024 * 1024;

function submitForm(view, go, sandbox) {
  const file = h('input', { type: 'file', required: true });
  const name = h('input', { maxLength: 80, autocomplete: 'name', required: true });
  const group = h('select', { required: true }, h('option', { value: '' }, t.chooseGroup), view.groups.map((g) => h('option', { value: g }, g)));
  const agree = h('input', { type: 'checkbox', required: true });
  const error = errorBox();
  const send = h('button.button.sun', { type: 'submit' }, icon('lock'), t.sendWork);
  const form = h('form.panel.stack', { noValidate: true }, h('h2', t.submitTitle),
    field(t.workFile, file, sandbox ? t.workFileSandbox : t.workFileHint),
    h('div.two', field(t.yourName, name, t.yourNameHint), field(t.yourGroup, group, t.yourGroupHint)),
    h('label.check', agree, h('span', t.agreeName)),
    h('div.actions', send), error);
  form.onsubmit = action(send, error, async () => {
    const chosen = file.files[0];
    if (!chosen) throw new Error('empty-file');
    if (chosen.size > (sandbox ? 300 * 1024 : MAX_FILE)) throw new Error('file-too-big');
    if (!name.value.trim()) throw new Error('bad-name');
    if (!group.value) throw new Error('bad-region');
    if (!agree.checked) throw new Error('agree');
    // The seal is made here, so the server could not change the file without the receipt showing it.
    const contest = await contestIdFor(view.contestKey);
    const claim = { name: name.value.trim(), region: group.value, nonce: randomHex(), authorNonce: randomHex() };
    const authorHash = await seal('author', contest, { name: claim.name, region: claim.region }, claim.authorNonce);
    const fileHash = await sha256(new Uint8Array(await chosen.arrayBuffer()));
    claim.seal = await seal('entry', contest, { fileHash, authorHash, version: 1 }, claim.nonce);
    const token = randomHex();
    places.save({ role: 'participant', token, id: view.id, title: pick(view.title), seal: claim.seal });
    try {
      await api.submit(token, view.id, chosen, claim);
    } catch (e) {
      if (e.message !== 'offline') places.forget(token);
      throw e;
    }
    go(`#/work/${token}`);
  }, t.sealing);
  return form;
}

export async function olympiad({ param: id, go, refresh, onLeave }) {
  const [view, status] = await Promise.all([api.view(id), getStatus()]);
  const sandbox = status.network === 'simulation';
  const mine = places.all().filter((p) => p.id === id);
  const title = pick(view.title);
  const myWork = mine.find((p) => p.role === 'participant');
  if (['preparing', 'closing', 'sealing', 'judging', 'appeals'].includes(view.stage)) {
    const timer = setInterval(refresh, sandbox ? 60_000 : 15_000);
    onLeave(() => clearInterval(timer));
  }

  const box = {
    draft: () => now(t.oDraftTitle, t.oDraftText),
    preparing: () => now(t.oPreparingTitle, t.oPreparingText),
    open: () => now(t.oOpenTitle, view.closesAt ? t.oOpenUntil(when(view.closesAt)) : t.oOpenText,
      myWork && h('a.button.quiet', { href: `#/work/${myWork.token}` }, t.openMyWork)),
    closing: () => now(t.oClosingTitle, t.oClosingText),
    judging: () => now(t.oJudgingTitle, t.oJudgingText(view.judgeBy ? when(view.judgeBy) : '')),
    appeals: () => now(t.oAppealsTitle, view.appealUntil && Date.now() >= view.appealUntil ? t.appealClosedText : t.oAppealsText),
    sealing: () => now(t.oSealingTitle, t.oSealingText),
    finished: () => now(t.oFinishedTitle, t.oFinishedText),
  }[view.stage]();

  let result = null;
  if (view.stage === 'finished') {
    const { resultsView } = await import('./results.js');
    result = await resultsView(await api.results(id), { mine: myWork });
  }
  let taskFile = null;
  if (view.task?.extension) {
    taskFile = h('div', h('button.button.small.quiet', { type: 'button', onclick: async () => {
      taskFile.replaceChildren(fileView(await api.task(id), 'task'));
    } }, icon('download'), t.taskFileButton));
  }

  return page(
    h('div.page-head.stack.tight', h('p.eyebrow-role', icon('globe'), t.olympiadPage), h('h1', title),
      h('div.badges', view.practice && h('span.badge.practice', t.practice), sandbox && h('span.badge.sandbox', t.sandbox))),
    stages(view.stage), box,
    view.stage === 'appeals' && view.appealUntil && Date.now() < view.appealUntil && h('p.state', icon('time'), t.appealDeadline(when(view.appealUntil))),
    mine.length > 0 && h('ul.places', mine.map((p) => h('li', h('a.place', { href: `#/${{ organiser: 'manage', judge: 'judge', participant: 'work' }[p.role]}/${p.token}` },
      h('span.role', t.roles[p.role]), h('strong', t.openMine[p.role]), icon('arrow'))))),
    view.stage === 'open' && !myWork && submitForm(view, go, sandbox),
    result,
    view.task && h('section.panel.stack', h('h2', t.taskLabel), h('p.pre', pick(view.task.text)), taskFile),
    h('section.panel.stack', h('h2', t.rulesTitle), h('dl.facts',
      h('dt', t.criteriaTitle), h('dd', view.criteria.map((c) => `${pick(c.name)} ×${c.weight}`).join(', ')),
      h('dt', t.perEntryTitle), h('dd', String(view.perEntry)),
      h('dt', t.judgesInRegistry), h('dd', String(view.judgeCount)),
      view.closesAt && h('dt', t.closesLabel), view.closesAt && h('dd', when(view.closesAt)),
      h('dt', t.hoursLabel), h('dd', t.hours(view.judgingHours))),
    h('p.hint', sandbox ? t.simulatedRulesSealed : t.rulesSealed)),
    h('section.panel.stack', h('h2', sandbox ? t.simulatedRecordsTitle : t.recordsTitle), h('p.hint', t.recordsPublicHint), records(view.records, status.network),
      view.draw && h('p.hint', t.drawBlock(view.draw.height))),
    view.stage !== 'finished' && (sandbox ? h('p.hint', t.sandboxLinks)
      : shareBox(t.publicLinkLabel, fullLink(`#/o/${id}`), t.publicMessage(title, fullLink(`#/o/${id}`)))),
  );
}
