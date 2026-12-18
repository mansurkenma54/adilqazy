// A new olympiad. It starts as a draft: nothing goes to Zcash until the organiser starts it.

import { randomHex } from '/core/index.js';
import { api, getStatus } from './api.js';
import { h } from './dom.js';
import { lang, t } from './i18n.js';
import { places } from './places.js';
import { action, errorBox, field, icon, now, page } from './ui.js';

const DRAFT = 'sealscore-new';
const MAX_FILE = 4 * 1024 * 1024;
const saved = () => { try { return JSON.parse(localStorage.getItem(DRAFT)) ?? {}; } catch { return {}; } };

export async function create({ go }) {
  const { needsCode, network, practiceEnabled, practiceAvailable } = await getStatus();
  const draft = { perEntry: 3, judgingHours: 48, groupsKind: 'regions', criteria: t.defaultCriteria, listed: true, ...saved() };
  const keep = () => { try { localStorage.setItem(DRAFT, JSON.stringify(draft)); } catch { /* fine */ } };

  const title = h('input', { value: draft.title ?? '', maxLength: 120, required: true, oninput: (e) => { draft.title = e.target.value; keep(); } });
  const task = h('textarea', { rows: 5, value: draft.task ?? '', maxLength: 6000, required: true, oninput: (e) => { draft.task = e.target.value; keep(); } });
  const taskFile = h('input', { type: 'file' });

  const criteriaList = h('ol.criteria');
  const addCriterion = h('button.button.small.quiet', { type: 'button' }, icon('plus'), t.addCriterion);
  function drawCriteria() {
    criteriaList.replaceChildren(...draft.criteria.map((c, i) => h('li',
      h('input', { value: c.name, maxLength: 80, 'aria-label': t.criterionName(i + 1), required: true,
        oninput: (e) => { c.name = e.target.value; keep(); } }),
      h('select', { 'aria-label': t.criterionWeight(i + 1), onchange: (e) => { c.weight = Number(e.target.value); keep(); } },
        [1, 2, 3, 4, 5].map((w) => h('option', { value: w, selected: w === c.weight }, t.weight(w)))),
      draft.criteria.length > 1 && h('button.icon-button', { type: 'button', 'aria-label': t.removeCriterion(i + 1),
        onclick: () => { draft.criteria.splice(i, 1); keep(); drawCriteria(); } }, icon('trash')))));
    addCriterion.hidden = draft.criteria.length >= 10;
  }
  addCriterion.onclick = () => { draft.criteria.push({ name: '', weight: 1 }); keep(); drawCriteria(); criteriaList.lastChild.querySelector('input').focus(); };
  drawCriteria();

  const choice = (name, value, label, text) => h('label.choice',
    h('input', { type: 'radio', name, value, checked: String(draft[name]) === String(value),
      onchange: () => { draft[name] = typeof draft[name] === 'number' ? Number(value) : value; keep(); groupsBox.hidden = draft.groupsKind !== 'own'; } }),
    h('span', h('strong', label), text && h('span.hint', text)));

  const groupsBox = h('textarea', { rows: 4, value: draft.groups ?? '', placeholder: t.ownGroupsExample, hidden: draft.groupsKind !== 'own',
    'aria-label': t.ownGroups, oninput: (e) => { draft.groups = e.target.value; keep(); } });
  const closesAt = h('input', { type: 'datetime-local', value: draft.closesAt ?? '', oninput: (e) => { draft.closesAt = e.target.value; keep(); } });
  const hours = h('select', { onchange: (e) => { draft.judgingHours = Number(e.target.value); keep(); } },
    [24, 48, 72, 168].map((n) => h('option', { value: n, selected: n === draft.judgingHours }, t.hours(n))));
  const listed = h('input', { type: 'checkbox', checked: draft.listed, onchange: (e) => { draft.listed = e.target.checked; keep(); } });
  const code = h('input', { autocomplete: 'off' });
  const error = errorBox();
  const submit = h('button.button.sun', { type: 'submit' }, t.createDraft);
  const practiceError = errorBox();
  const practice = h('button.button.sun', { type: 'button' }, t.startLivePractice);
  let practiceToken = null;
  practice.onclick = action(practice, practiceError, async () => {
    if (!window.confirm(t.livePracticeConfirm)) return;
    practiceToken ??= randomHex();
    const { id } = await api.publicPractice(practiceToken, lang);
    places.save({ role: 'organiser', token: practiceToken, id, title: t.livePracticeTitle });
    go(`#/manage/${practiceToken}`);
  });

  function fillExample() {
    Object.assign(draft, { title: t.exampleTitle, task: t.exampleTask, criteria: t.defaultCriteria.map((c) => ({ ...c })) });
    keep();
    title.value = draft.title;
    task.value = draft.task;
    drawCriteria();
    title.focus();
  }

  const form = h('form.stack.form', { noValidate: true },
    h('fieldset.stack', h('legend', t.aboutTitle),
      field(t.titleLabel, title, t.titleHint),
      field(t.taskLabel, task, t.taskHint),
      field(t.taskFileLabel, taskFile, network === 'simulation' ? t.taskFileSandboxHint : t.taskFileHint)),
    h('fieldset.stack', h('legend', t.criteriaTitle), h('p.hint', t.criteriaHint), criteriaList, addCriterion),
    h('fieldset.stack', h('legend', t.perEntryTitle),
      h('div.choices', choice('perEntry', 3, t.perEntry3, t.perEntry3Hint), choice('perEntry', 5, t.perEntry5, t.perEntry5Hint),
        choice('perEntry', 1, t.perEntry1, t.perEntry1Hint))),
    h('fieldset.stack', h('legend', t.groupsTitle), h('p.hint', t.groupsHint),
      h('div.choices', choice('groupsKind', 'regions', t.groupsRegions, t.groupsRegionsHint), choice('groupsKind', 'own', t.groupsOwn, t.groupsOwnHint)),
      groupsBox),
    h('fieldset.stack', h('legend', t.timeTitle),
      h('div.two', field(t.closesLabel, closesAt, t.closesHint), field(t.hoursLabel, hours, t.hoursHint)),
      h('label.check', listed, h('span', t.listedLabel))),
    needsCode && field(t.codeLabel, code, t.codeHint),
    h('div.actions', submit, h('p.hint', network === 'simulation' ? t.draftSandbox : t.draftFree)),
    error);
  form.onsubmit = action(submit, error, async () => {
    const groups = draft.groupsKind === 'own'
      ? [...new Set((draft.groups ?? '').split('\n').map((g) => g.trim()).filter(Boolean))] : t.regionList;
    const file = taskFile.files[0];
    if (file && file.size > (network === 'simulation' ? 300 * 1024 : MAX_FILE)) throw new Error('file-too-big');
    const deadline = draft.closesAt ? new Date(draft.closesAt).getTime() : null;
    if (deadline !== null && !(deadline > Date.now())) throw new Error('bad-deadline');
    const data = {
      title: draft.title, task: draft.task, criteria: draft.criteria.map((c) => ({ name: c.name.trim(), weight: c.weight })),
      perEntry: draft.perEntry, judgingHours: draft.judgingHours, groups, closesAt: deadline, listed: draft.listed, lang,
    };
    const token = randomHex();
    const { id } = await api.create(token, data, file, code.value.trim());
    places.save({ role: 'organiser', token, id, title: draft.title.trim() });
    localStorage.removeItem(DRAFT);
    go(`#/manage/${token}`);
  });

  return page(
    h('div.page-head.stack.tight', h('h1', t.createTitle), h('p.lead.dark', network === 'simulation' ? t.createSandboxLead : t.createLead)),
    practiceAvailable && h('section.panel.stack', h('div.row', h('h2', icon('shield'), t.livePracticeTitle), practice),
      h('p.hint', t.livePracticeHint), practiceError),
    practiceEnabled && !practiceAvailable && h('section.panel.stack.tight', h('h2', t.livePracticeTitle),
      h('p.hint', t.livePracticeUnavailable), h('a.button.small', { href: 'https://sealscore.vercel.app/' }, t.openSandbox)),
    now(t.createNowTitle, t.createNowText, h('button.button.small.quiet', { type: 'button', onclick: fillExample }, t.fillExample)),
    form,
  );
}
