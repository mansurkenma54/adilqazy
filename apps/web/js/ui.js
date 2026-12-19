// Small parts every page uses: icons, fields, copy buttons, the "what now" box, stages, records.

import { h } from './dom.js';
import { errorText, t, when } from './i18n.js';
import { sha256 } from '/core/index.js';

const paths = {
  menu: 'M3 6h18M3 12h18M3 18h18', close: 'M6 6l12 12M6 18L18 6',
  check: 'M4 12l5 5L20 6', arrow: 'M4 12h16m-6-6 6 6-6 6', back: 'M20 12H4m6-6-6 6 6 6',
  alert: 'M12 3 2 21h20ZM12 10v5m0 3v.1', time: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  copy: 'M8 8h12v12H8zM4 16V4h12', download: 'M12 3v12m-5-5 5 5 5-5M4 21h16', upload: 'M12 21V9m-5 5 5-5 5 5M4 3h16',
  plus: 'M12 5v14M5 12h14', trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  key: 'M14 10a5 5 0 1 0-4 4l2 2h2v2h2v2h4v-4zM7.5 7.5h.1', lock: 'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  file: 'M6 2h8l5 5v15H6zM14 2v5h5', block: 'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10',
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21a7 7 0 0 1 14 0M16 3a4 4 0 0 1 0 8M18 14a7 7 0 0 1 4 7',
  shield: 'M12 2 4 5v6c0 5 3.5 9 8 11 4.5-2 8-6 8-11V5zM8 12l3 3 5-6', external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3q-7 9 0 18 7-9 0-18',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'icon');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}

let ids = 0;
/** A label, a control and a hint, linked for screen readers. */
export function field(label, control, hint) {
  control.id ||= `f${++ids}`;
  if (hint) control.setAttribute('aria-describedby', `${control.id}-hint`);
  return h('div.field', h('label', { htmlFor: control.id }, label), control,
    hint && h('p.hint', { id: `${control.id}-hint` }, hint));
}

/** Runs an action from a button: one at a time, with any error shown next to it. */
export function action(button, errorBox, run, busy = t.working) {
  return async (event) => {
    event?.preventDefault();
    if (button.disabled) return;
    const children = [...button.childNodes];
    button.disabled = true;
    button.replaceChildren(busy);
    errorBox.textContent = '';
    try {
      await run();
    } catch (error) {
      errorBox.textContent = errorText(error.message);
      errorBox.scrollIntoView?.({ block: 'nearest' });
    } finally {
      button.disabled = false;
      button.replaceChildren(...children);
    }
  };
}
export const errorBox = () => h('p.error', { role: 'alert' });

async function toClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A button that copies `text` and says so for two seconds. */
export function copyButton(text, label = t.copy, quiet = false) {
  const button = h(quiet ? 'button.button.small.quiet' : 'button.button.small', { type: 'button' }, icon('copy'), label);
  button.onclick = async () => {
    const done = await toClipboard(typeof text === 'function' ? text() : text);
    button.replaceChildren(icon(done ? 'check' : 'alert'), done ? t.copied : t.copyByHand);
    setTimeout(() => button.replaceChildren(icon('copy'), label), 2000);
  };
  return button;
}

/** A value to share: shown in full, selectable, with a copy button and an optional ready message. */
export function shareBox(label, value, message, hint) {
  const input = h('input.mono', { readOnly: true, value, onfocus: (e) => e.target.select() });
  return h('div.share', field(label, input, hint),
    h('div.actions', copyButton(value, t.copyLink), message && copyButton(message, t.copyMessage, true)));
}

/** The box that says what is happening and what to do next. */
export function now(title, text, ...actions) {
  return h('section.now', { 'aria-live': 'polite' }, h('div.now-mark', icon('arrow')),
    h('div.stack.tight', h('h2', title), text && h('p', text), actions.length > 0 && h('div.actions', actions)));
}

const STEPS = ['draft', 'open', 'judging', 'appeals', 'finished'];
const STEP_OF = { draft: 0, preparing: 0, open: 1, closing: 2, judging: 2, appeals: 3, sealing: 4, finished: 4 };
/** Where the olympiad is in its life, in five steps. */
export function stages(stage) {
  const at = STEP_OF[stage];
  return h('ol.stages', { 'aria-label': t.stagesLabel }, STEPS.map((step, i) => h(
    `li.${i < at || stage === 'finished' ? 'done' : i === at ? 'current' : 'later'}`,
    { 'aria-current': i === at ? 'step' : undefined },
    h('span.dot', i < at || stage === 'finished' ? icon('check') : String(i + 1)), h('span', t.steps[step]),
  )));
}

const EXPLORER = 'https://testnet.zecblock.com/tx/';
/** Records of an olympiad as they stand on the chain. */
export function records(list, network) {
  if (!list.length) return h('p.hint', network === 'simulation' ? t.simulationNoRecords : t.noRecords);
  return h('ol.records', list.map((r) => h('li',
    h('span.record-type', t.recordTypes[r.type] ?? r.type),
    r.status === 'mined'
      ? h('span.record-block', icon('block'), network === 'simulation' ? t.simulatedBlock(r.height) : t.inBlock(r.height))
      : h('span.record-wait', icon('time'), t.recordStatus[r.status]),
    r.txid && network === 'testnet'
      ? h('a.record-tx.mono', { href: EXPLORER + r.txid, target: '_blank', rel: 'noopener noreferrer', title: t.openExplorer },
        r.txid.slice(0, 10) + '…', icon('external'))
      : r.txid && h('span.record-tx.mono', r.txid.slice(0, 18)))));
}

export function download(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Shows file bytes: text inline, anything else as a download. */
export function fileView({ extension, data }, name) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: extension === 'pdf' ? 'application/pdf' : 'application/octet-stream' }));
  const link = h('a.button.small.quiet', { href: url, download: `${name}.${extension}` }, icon('download'), t.downloadFile(extension));
  if (extension !== 'txt' && extension !== 'md') return link;
  return h('div.stack.tight', h('pre.work-text', new TextDecoder().decode(bytes)), link);
}

/** Check the exact bytes of a task attachment before offering them to participants or judges. */
export function taskAttachment(task, fetchFile) {
  if (!task?.extension) return null;
  const button = h('button.button.small.quiet', { type: 'button' }, icon('download'), t.taskFileButton);
  const error = errorBox();
  const preview = h('div.stack.tight');
  button.onclick = action(button, error, async () => {
    preview.replaceChildren();
    const file = await fetchFile();
    const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
    if (task.fileHash && await sha256(bytes) !== task.fileHash) throw new Error('task-file-changed');
    preview.replaceChildren(h(`p.state${task.fileHash ? '.good' : '.warn'}`, icon(task.fileHash ? 'check' : 'alert'),
      task.fileHash ? t.taskFileVerified : t.taskFileLegacy), fileView(file, 'task'));
  });
  return h('div.stack.tight', button, error, preview);
}

export const loading = () => h('p.loading', { role: 'status' }, icon('time'), t.loading);
export const page = (...children) => [h('div.page.stack', children)];
export const deadline = (time) => (time ? when(time) : t.byHand);
