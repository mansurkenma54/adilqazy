import { h } from './dom.js';
import { errorText } from './i18n.js';

export const field = (id, label, hint, control) => h('div.field',
  h('label', { htmlFor: id }, label), control, h('p.hint', { id: `${id}-hint` }, hint));

/** Runs an action from a button: one at a time, with any error shown next to it. */
export function action(button, busyText, errorBox, run) {
  return async (event) => {
    event?.preventDefault();
    if (button.disabled) return;
    const text = button.textContent;
    button.disabled = true;
    button.textContent = busyText;
    errorBox.textContent = '';
    try {
      await run();
    } catch (error) {
      errorBox.textContent = errorText(error.message);
    } finally {
      button.disabled = false;
      button.textContent = text;
    }
  };
}

const drafts = new Map();
/** Remembers what was typed, so switching the language or redrawing the page loses nothing. */
export function keepDraft(root, key) {
  const draft = drafts.get(key) ?? {};
  drafts.set(key, draft);
  for (const control of root.querySelectorAll('input:not([type=file]), select, textarea')) {
    if (control.id in draft) control.value = draft[control.id];
  }
  root.addEventListener('input', ({ target }) => {
    if (target.id && target.type !== 'file') draft[target.id] = target.value;
  });
  return root;
}
