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
