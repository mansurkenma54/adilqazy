// A participant's scores and the appeal. Used by the trial and by the page of a real work.

import { api } from './api.js';
import { h } from './dom.js';
import { lang, t } from './i18n.js';
import { action, field, keepDraft } from './ui.js';

export function scoreTable({ criteria, scores }) {
  const rows = scores.criteria.map((c, i) => h('tr', h('th', { scope: 'row' }, criteria[i].name[lang]),
    h('td', h('ul.plain', c.given.map((g) => h('li', h('strong', String(g.value)), ` ${g.reason}`)))),
    h('td.total', c.correction ? [h('s', String(c.before)), ' ', String(c.final)] : String(c.final))));
  return [h('div.scroll', h('table', h('thead', h('tr', [t.criterion, t.given, t.counts].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', rows))),
    h('p.lead', `${t.total}: `, h('strong', String(scores.total)), ` ${t.of100}`)];
}

/** The answer if there is one, otherwise the form while appeals are accepted. */
export function appealBox({ criteria, scores, stage }, token, done, sample = '') {
  const answered = scores.criteria.find((c) => c.correction);
  if (answered) {
    return h('div.verdict.good', { role: 'status' }, h('h2', t.appealDone),
      h('p', h('strong', `${t.changedFrom(answered.before, answered.final)}.`), ` ${answered.correction}`),
      h('p', `${t.yourArgument}: ${answered.argument}`), h('p.hint', t.appealScripted));
  }
  if (stage !== 'appeals') return null;
  const what = h('select', { id: 'what' }, criteria.map((c, i) => h('option', { value: i, selected: i === 1 }, c.name[lang])));
  const why = h('textarea', { id: 'why', value: sample, rows: 3, maxLength: 300, required: true });
  const error = h('p.error', { role: 'alert' });
  const button = h('button.button', { type: 'submit' }, t.appeal);
  const send = action(button, t.appealing, error, async () => { await api.appeal(token, Number(what.value), why.value); done(); });
  return keepDraft(h('form.stack', { onsubmit: send, noValidate: true }, h('h2', t.appealTitle), h('p', t.appealText), h('p.hint', t.appealScripted),
    field('what', t.appealWhat, '', what), field('why', t.appealWhy, '', why), error, button), `appeal-${token}`);
}
