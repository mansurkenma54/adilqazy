// Checks a file against a receipt. The file never leaves the browser.

import { contestIdFor, verifyReceipt } from '/core/index.js';
import { api } from './api.js';
import { h } from './dom.js';
import { t } from './i18n.js';
import { action, download, errorBox, field, icon, page } from './ui.js';

export async function inspectReceipt(parsed, bytes) {
  const { records, network, source } = await api.find(await contestIdFor(parsed.contestKey), parsed.seal);
  if (parsed.network && parsed.network !== network) throw new Error('receipt-network');
  const result = await verifyReceipt({ receipt: parsed, file: bytes, records });
  return { result, network, source };
}

export async function check() {
  const receipt = h('input', { type: 'file', accept: '.json,application/json' });
  const file = h('input', { type: 'file' });
  const answer = h('div.check-answer', { role: 'status', tabindex: -1 },
    h('section.panel.stack.tight', h('div.check-symbol', icon('shield')), h('h2', t.checkWaitingTitle), h('p.hint', t.checkWaitingText)));
  const error = errorBox();
  const run = h('button.button.sun', { type: 'submit' }, icon('shield'), t.checkButton);
  const form = h('form.panel.stack.check-upload', { noValidate: true }, h('h2', t.checkOwnFiles),
    h('div.two', field(t.receiptFile, receipt, t.receiptFileHint), field(t.fileToCheck, file, t.fileToCheckHint)),
    h('div.actions', run), error);
  async function inspect(parsed, bytes) {
    answer.replaceChildren();
    const { result, network, source } = await inspectReceipt(parsed, bytes);
    const [title, message] = result.ok
      ? [t.sameTitle, network === 'testnet' ? t.sameText(result.height) : t.sameSimulation(result.height)]
      : t.checkFail[result.reason];
    answer.replaceChildren(h(`div.verdict.${result.ok ? 'good' : 'bad'}`, icon(result.ok ? 'check' : 'alert'),
      h('div.stack.tight', h('h2', title), h('p', message), h('p.hint', t.receiptSource[source]),
        result.txid && h('p.hint.mono', network === 'testnet'
          ? h('a', { href: `https://testnet.zecblock.com/tx/${result.txid}`, target: '_blank', rel: 'noopener noreferrer' }, result.txid)
          : result.txid))));
    answer.focus({ preventScroll: true });
    answer.scrollIntoView({ block: 'nearest' });
  }
  form.onsubmit = action(run, error, async () => {
    if (!receipt.files[0] || !file.files[0]) throw new Error('two-files');
    let parsed;
    try {
      parsed = JSON.parse(await receipt.files[0].text());
      if (!/^[0-9a-f]{64}$/.test(parsed.seal) || !/^[0-9a-f]{64}$/.test(parsed.nonce)
        || !/^[0-9a-f]{64}$/.test(parsed.authorHash) || parsed.version !== 1
        || !/^B[A-Za-z0-9_-]{86}$/.test(parsed.contestKey)) throw new Error();
    } catch {
      throw new Error('bad-receipt');
    }
    const bytes = new Uint8Array(await file.files[0].arrayBuffer());
    await inspect(parsed, bytes);
  }, t.checking);

  const example = await api.exampleReceipt().catch(() => null);
  const sampleError = errorBox();
  const sampleText = h('pre.work-text', example?.text ?? '');
  const trySample = (changed) => {
    const button = h(`button.button${changed ? '.quiet' : '.sun'}`, { type: 'button' },
      changed ? t.sampleEdited : t.sampleOriginal);
    button.onclick = action(button, sampleError, () => {
      sampleText.replaceChildren(example.text, changed ? h('mark.changed-character', '!') : '');
      return inspect(example.receipt, new TextEncoder().encode(example.text + (changed ? '!' : '')));
    }, t.checking);
    return button;
  };
  const saveText = () => {
    const url = URL.createObjectURL(new Blob([example.text], { type: 'text/plain' }));
    h('a', { href: url, download: example.name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const sample = example && h('section.panel.stack.sample-card', h('h2', t.sampleCheckTitle), h('p', t.sampleCheckText),
      sampleText, h('div.actions', trySample(false), trySample(true)),
      h('div.actions', h('button.button.small.quiet', { type: 'button', onclick: saveText }, t.sampleDownloadFile),
        h('button.button.small.quiet', { type: 'button', onclick: () => download('sample-receipt.json', example.receipt) }, t.saveReceipt)), sampleError);
  return page(h('div.page-head.stack.tight', h('h1', t.checkTitle), h('p.lead.dark', t.checkLead)),
    h(`div.check-layout${example ? '' : '.no-sample'}`, sample, answer, form),
    h('section.limits.stack.tight', h('h2', t.checkMeansTitle), h('p', t.checkMeans)));
}
