// A participant's scores and the appeal. Used by the trial and by the page of a real work.

import { api } from './api.js';
import { h } from './dom.js';
import { lang, t } from './i18n.js';
import { action, field, keepDraft } from './ui.js';

export function scoreTable({ criteria, scores }) {
  return [
    h('div.row', h('h2', t.total), h('strong.total', scores.total, ' ', t.of100)),
    ...scores.criteria.map((c, i) => h('div.marks',
      h('div.row', h('h3', criteria[i].name[lang]), h('strong.total', c.correction && [h('s', c.before), ' → '], c.final)),
      h('ul', c.given.map((g) => h('li', h('strong', g.value), g.reason))))),
  ];
}

/** The answer if there is one, otherwise the form while appeals are accepted. */
export function appealBox({ criteria, scores, stage }, token, done, sample = '') {
  const answered = scores.criteria.find((c) => c.correction);
  if (answered) {
    return h('div.stack.answer', { role: 'status' }, h('h2', t.appealDone),
      h('p', h('strong', `${t.changedFrom(answered.before, answered.final)}.`), ` ${answered.correction}`),
      h('p', `${t.yourArgument}: ${answered.argument}`), h('p.hint', t.appealScripted));
  }
  if (stage !== 'appeals') return null;
  const what = h('select', { id: 'what' }, criteria.map((c, i) => h('option', { value: i, selected: i === 1 }, c.name[lang])));
  const why = h('textarea', { id: 'why', value: sample, rows: 3, maxLength: 300, required: true });
  const error = h('p.error', { role: 'alert' });
  const button = h('button.button', { type: 'submit' }, t.appeal);
  const send = action(button, t.appealing, error, async () => { await api.appeal(token, Number(what.value), why.value); done(); });
  return keepDraft(h('form.stack', { onsubmit: send, noValidate: false }, h('h2', t.appealTitle), h('p', t.appealText), h('p.hint', t.appealScripted),
    field('what', t.appealWhat, '', what), field('why', t.appealWhy, '', why), error, button), `appeal-${token}`);
}
