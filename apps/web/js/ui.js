import { h } from './dom.js';
import { errorText, t } from './i18n.js';

export const field = (id, label, hint, control) => h('div.field',
  h('label', { htmlFor: id }, label), control, h('p.hint', { id: `${id}-hint` }, hint));

/** Runs an action from a button: one at a time, with any error shown next to it. */
export function action(button, busyText, errorBox, run) {
  return async (event) => {
    event?.preventDefault();
    if (button.disabled) return;
    const children = [...button.childNodes];
    button.disabled = true;
    button.textContent = busyText;
    errorBox.textContent = '';
    try {
      await run();
    } catch (error) {
      errorBox.textContent = errorText(error.message);
    } finally {
      button.disabled = false;
      button.replaceChildren(...children);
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

const paths = {
  menu: 'M3 5h18M3 12h18M3 19h18', close: 'M5 5l14 14M5 19L19 5',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-8 10 0 20 8-10 0-20',
  blocks: 'M12 2l10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5',
  alert: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 7v6m0 4v.1',
  check: 'M4 12l5 5L20 6', arrow: 'M4 12h16m-6-6 6 6-6 6',
  raise: 'M3 17l7-7 4 4 7-9m-7 0h7v7', undo: 'M4 10a9 9 0 1 1 1 7M4 4v6h6',
  upload: 'M12 16V3M6 9l6-6 6 6M3 15v6h18v-6',
  receipt: 'M4 2h16v20l-4-3-4 3-4-3-4 3ZM8 7h8m-8 4h5',
  file: 'M5 2h9l5 5v15H5zM14 2v6h5M9 12h6m-6 4h4',
  clip: 'M6 5v12a6 6 0 0 0 12 0V3a4 4 0 0 0-8 0v13a2 2 0 0 0 4 0V6',
  time: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icon ' + name);
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}

export const loading = () => h('p.loading', { role: 'status' }, icon('time'), t.loading);
export const message = (title, text, next) => [h('section.paper.stack.message',
  h('h1', title), h('p', { role: 'status' }, text), next)];

export function dropZone(id, label, hint, { receipt = false, ready = false } = {}) {
  const file = h('input', { id, type: 'file', required: !ready, accept: receipt ? '.json,application/json' : undefined,
    'aria-describedby': id + '-hint' });
  const chosen = h('span.filename', { role: 'status' }, ready ? t.receiptReady : t.drop);
  const zone = h('div.drop', file, icon(receipt ? 'file' : 'upload'), h('span.link', t.browse), chosen);
  file.onchange = () => {
    const item = file.files[0];
    zone.classList.toggle('chosen', !!item);
    chosen.replaceChildren(item ? h('span', item.name, ' · ', t.bytes(item.size)) : ready ? t.receiptReady : t.drop);
  };
  file.ondragenter = () => zone.classList.add('over');
  file.ondragleave = file.ondrop = () => zone.classList.remove('over');
  return { file, node: field(id, label, hint, zone) };
}
