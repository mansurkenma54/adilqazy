// Checks a file against a receipt. The file never leaves the browser.

import { contestIdFor, verifyReceipt } from '/core/index.js';
import { api } from './api.js';
import { h } from './dom.js';
import { t } from './i18n.js';
import { action, errorBox, field, icon, page } from './ui.js';

export async function check() {
  const receipt = h('input', { type: 'file', accept: '.json,application/json' });
  const file = h('input', { type: 'file' });
  const answer = h('div', { role: 'status', tabindex: -1 });
  const error = errorBox();
  const run = h('button.button.sun', { type: 'submit' }, icon('shield'), t.checkButton);
  const form = h('form.panel.stack', { noValidate: true },
    h('div.two', field(t.receiptFile, receipt, t.receiptFileHint), field(t.fileToCheck, file, t.fileToCheckHint)),
    h('div.actions', run), error, answer);
  form.onsubmit = action(run, error, async () => {
    answer.replaceChildren();
    if (!receipt.files[0] || !file.files[0]) throw new Error('two-files');
    let parsed;
    try {
      parsed = JSON.parse(await receipt.files[0].text());
      if (!/^[0-9a-f]{64}$/.test(parsed.seal)) throw new Error();
    } catch {
      throw new Error('bad-receipt');
    }
    const bytes = new Uint8Array(await file.files[0].arrayBuffer());
    const { records } = await api.find(await contestIdFor(parsed.contestKey), parsed.seal);
    const result = await verifyReceipt({ receipt: parsed, file: bytes, records });
    const [title, text] = result.ok ? [t.sameTitle, t.sameText(result.height)] : t.checkFail[result.reason];
    answer.replaceChildren(h(`div.verdict.${result.ok ? 'good' : 'bad'}`, icon(result.ok ? 'check' : 'alert'),
      h('div.stack.tight', h('h2', title), h('p', text), result.txid && h('p.hint.mono', result.txid))));
    answer.focus();
  }, t.checking);
  return page(h('div.stack.tight', h('h1', t.checkTitle), h('p.lead.dark', t.checkLead)), form,
    h('section.limits.stack.tight', h('h2', t.checkMeansTitle), h('p', t.checkMeans)));
}
