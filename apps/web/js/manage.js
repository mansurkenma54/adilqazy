// The organiser's page. It always shows one next step and why the others wait.

import { api, getStatus } from './api.js';
import { h } from './dom.js';
import { pick, t, when } from './i18n.js';
import { fullLink, places } from './places.js';
import { action, copyButton, errorBox, field, icon, now, page, records, shareBox, stages } from './ui.js';

const WAITING = ['preparing', 'closing', 'sealing'];

function judgesForm(token, groups, done) {
  const name = h('input', { maxLength: 80, autocomplete: 'off' });
  const org = h('input', { maxLength: 120, autocomplete: 'off' });
  const group = h('select', h('option', { value: '' }, t.noGroup), groups.map((g) => h('option', { value: g }, g)));
  const many = h('textarea', { rows: 4, placeholder: t.manyExample });
  const error = errorBox();
  const add = h('button.button', { type: 'submit' }, icon('plus'), t.addJudge);
  const addMany = h('button.button.quiet', { type: 'button' }, t.addMany);
  const one = h('form.stack.tight', { noValidate: true },
    h('div.three', field(t.judgeName, name), field(t.judgeOrg, org, t.judgeOrgHint), field(t.judgeGroup, group, t.judgeGroupHint)),
    h('div.actions', add), error);
  one.onsubmit = action(add, error, async () => {
    await done(await api.manage(token, 'judges', { judges: [{ name: name.value, org: org.value, region: group.value }] }));
  });
  addMany.onclick = action(addMany, error, async () => {
    const list = many.value.split('\n').map((line) => line.split(/[;\t]/).map((x) => x.trim())).filter(([n]) => n)
      .map(([n, o = '', g = '']) => ({ name: n, org: o, region: groups.includes(g) ? g : '' }));
    if (!list.length) throw new Error('bad-name');
    await done(await api.manage(token, 'judges', { judges: list }));
  });
  return h('div.stack', one, h('details', h('summary', t.manyTitle), h('div.stack.tight', h('p.hint', t.manyHint), many, addMany)));
}

function judgeList(state, token, done, sandbox) {
  const error = errorBox();
  const items = state.judges.map((judge) => {
    const link = judge.invite && fullLink(`#/invite/${judge.invite}`);
    const remove = h('button.icon-button', { type: 'button', 'aria-label': t.removeJudge(judge.name) }, icon('trash'));
    remove.onclick = action(remove, error, async () => done(await api.manage(token, 'judges/remove', { judge: judge.id })), '…');
    return h(`li.judge.${judge.accepted ? 'accepted' : 'invited'}`,
      h('div.judge-who', h('strong', judge.name), h('span.hint', [judge.org, judge.region].filter(Boolean).join(', '))),
      judge.accepted
        ? h('span.state.good', icon('key'), judge.assistant ? t.assistant : t.accepted)
        : h('div.judge-invite', h('span.state', icon('time'), t.invited),
          sandbox ? h('a.button.small', { href: `#/invite/${judge.invite}` }, t.openInvitation)
            : [copyButton(link, t.copyLink), copyButton(t.inviteMessage(judge.name, state.title, link), t.copyMessage, true)]),
      state.stage === 'draft' && remove);
  });
  return h('div.stack.tight', h('ul.judges', items), error);
}

function coverage(state) {
  const accepted = state.judges.filter((j) => j.accepted).length;
  if (!state.short.length) return h('p.state.good', icon('check'), t.covered(accepted));
  return h('p.state.warn', icon('alert'), t.notCovered(accepted, state.perEntry, state.short.length > 4 ? t.groupsAndMore(state.short.slice(0, 3).join(', '), state.short.length - 3) : state.short.join(', ')));
}

export async function manage({ param: token, refresh, onLeave }) {
  const [state, status] = await Promise.all([api.manage(token), getStatus()]);
  places.save({ role: 'organiser', token, id: state.id, title: pick(state.title) });
  const sandbox = status.network === 'simulation';
  const publicLink = fullLink(`#/o/${state.id}`);
  const error = errorBox();
  const redraw = () => refresh();
  const step = (name, label, kind = 'button', ask, disabled = false) => {
    const button = h(`button.${kind.split(' ').join('.')}`, { type: 'button', disabled }, label);
    button.onclick = action(button, error, async () => {
      if (ask && !window.confirm(ask)) return;
      await api.manage(token, name);
      redraw();
    });
    return button;
  };

  const box = {
    draft: () => now(t.mDraftTitle, state.short.length ? t.mDraftText : t.mReadyText,
      step('start', t.startButton, 'button sun', t.startConfirm(state.judges.filter((j) => j.accepted).length), state.short.length > 0),
      state.short.length > 0 && !state.practice && step('practice-judges', t.practiceButton, 'button quiet', t.practiceConfirm)),
    preparing: () => now(t.mPreparingTitle, t.mPreparingText),
    open: () => now(t.mOpenTitle, state.closesAt ? t.mTimedOpen(state.entries, when(state.closesAt)) : t.mOpenText(state.entries),
      state.example && state.entries === 0 && step('practice-works', t.practiceWorks, 'button sun'),
      step('close', t.closeButton, 'button', t.closeConfirm, !state.entries || Boolean(state.closesAt && Date.now() < state.closesAt))),
    closing: () => now(t.mClosingTitle, t.mClosingText),
    judging: () => now(t.mJudgingTitle, t.mJudgingText(state.opened, state.working, when(state.judgeBy))),
    appeals: () => now(t.mAppealsTitle, state.appealUntil && Date.now() < state.appealUntil
      ? t.mAppealWindow(when(state.appealUntil)) : t.mAppealsText(state.appeals, state.appealsWaiting),
      step('finish', t.finishButton, 'button sun', t.finishConfirm, !state.canFinish)),
    sealing: () => now(t.mSealingTitle, t.mSealingText),
    finished: () => now(t.mFinishedTitle, t.mFinishedText, h('a.button.sun', { href: `#/o/${state.id}` }, t.openResult)),
  }[state.stage]();

  const late = state.judges.filter((j) => j.late);
  if (WAITING.includes(state.stage) || ['judging', 'draft', 'open', 'appeals'].includes(state.stage)) {
    const timer = setInterval(() => refresh({ force: false }), sandbox ? 5000 : 10_000);
    onLeave(() => clearInterval(timer));
  }
  const draftCanDelete = state.stage === 'draft' && step('delete', t.deleteDraft, 'link danger', t.deleteConfirm);

  return page(
    h('div.page-head.stack.tight', h('p.eyebrow-role', icon('key'), t.organiserPage), h('h1', pick(state.title)),
      h('div.badges', state.practice && h('span.badge.practice', t.practice))),
    stages(state.stage),
    h('div.workspace-grid', h('div.stack', box, error,
    late.length > 0 && h('p.state.warn', icon('alert'), t.lateJudges(late.map((j) => j.name).join(', '))),
    state.stage !== 'draft' && (sandbox
      ? h('section.panel.stack.tight', h('p.hint', t.sandboxLinks), h('a.button.small', { href: `#/o/${state.id}` }, t.openOlympiad))
      : shareBox(t.publicLinkLabel, publicLink, t.publicMessage(pick(state.title), publicLink), t.publicLinkHint)),
    h('section.panel.stack', h('div.row', h('h2', t.judgesTitle), h('span.hint', t.judgesCount(state.judges.length))),
      state.stage === 'draft' && h('p.hint', t.judgesExplain(state.perEntry)),
      state.stage === 'draft' && coverage(state),
      state.judges.length > 0 && judgeList(state, token, redraw, sandbox),
      state.stage === 'draft' && judgesForm(token, state.groups, redraw),
      state.stage === 'draft' && !state.practice && h('details.practice-box', h('summary', t.practiceTitle), h('p.hint', t.practiceText)))),
    h('aside.stack',
    h('section.panel.stack', h('h2', sandbox ? t.simulatedRecordsTitle : t.recordsTitle),
      h('p.hint', sandbox ? t.simulationRecordsHint : t.recordsHint), records(state.records, status.network)),
    h('section.panel.stack', h('h2', t.rulesTitle), h('dl.facts',
      h('dt', t.criteriaTitle), h('dd', state.criteria.map((c) => `${pick(c.name)} ×${c.weight}`).join(', ')),
      h('dt', t.perEntryTitle), h('dd', String(state.perEntry)),
      h('dt', t.closesLabel), h('dd', state.closesAt ? when(state.closesAt) : t.byHand),
      h('dt', t.hoursLabel), h('dd', t.hours(state.judgingHours)),
      h('dt', t.groupsTitle), h('dd', t.groupsCount(state.groups.length))),
    h('details', h('summary', t.taskLabel), h('p.pre', pick(state.task?.text ?? '')))),
    h('section.private.stack.tight', h('h2', icon('lock'), t.privateTitle), h('p', t.privateText),
      h('div.actions', copyButton(fullLink(`#/manage/${token}`), t.copyMyLink), h('a.button.small.quiet', { href: '#/me' }, t.backupLink))),
    draftCanDelete)),
  );
}
