import { contestIdFor, randomHex, seal, sha256, utf8, verifyReceipt } from '/core/index.js';
import { api } from './api.js';
import { h } from './dom.js';
import { errorText, lang, t } from './i18n.js';
import { ornament } from './ornament.js';
import { appealBox, scoreTable } from './scores.js';
import { action, dropZone, field, icon, keepDraft, message } from './ui.js';

const EXPLORER = 'https://testnet.zecblock.com/tx/';
let carried = null; // a receipt handed from the receipt page to the check page

const bytesOf = async (file) => new Uint8Array(await file.arrayBuffer());
export { home } from './home.js';

// A token belongs in the existing bearer header, never in a new link.
let currentToken;
function remember(token) {
  currentToken = token;
  try { sessionStorage.setItem('work-access', token); } catch { /* tab memory only */ }
}

function access() {
  const code = h('input', { type: 'password', id: 'access', autocomplete: 'off', required: true, spellcheck: false });
  const error = h('p.error', { role: 'alert' });
  return h('details.access', h('summary', t.access), h('form', { onsubmit: (event) => {
    event.preventDefault();
    if (!/^[0-9a-f]{64}$/.test(code.value.trim())) { error.textContent = t.badCode; return; }
    remember(code.value.trim());
    location.hash = '#/work';
  } }, field('access', t.privateCode, '', code), error, h('button.button.quiet', { type: 'submit' }, t.access)));
}

export async function submit({ refresh, onLeave }) {
  const { contest, network, tip, problem } = await api.status();
  if (network !== 'simulation' && (!tip || problem)) {
    return [...message(t.submitTitle, t.errors['chain-offline'], h('button.button', { onclick: () => refresh(true) }, t.retry)), access()];
  }
  if (contest.stage === 'preparing') {
    const timer = setTimeout(refresh, 5000);
    onLeave(() => clearTimeout(timer));
    return [...message(t.submitTitle, t.preparing, h('a.button', { href: '#/try' }, t.startTry)), access()];
  }
  if (contest.stage !== 'open') return [...message(t.submitTitle, t.closed, h('a.button', { href: '#/results' }, t.seeResults)), access()];
  const upload = dropZone('file', t.file, t.fileHint);
  const name = h('input', { id: 'name', required: true, maxLength: 80, autocomplete: 'off', 'aria-describedby': 'name-hint' });
  const region = h('select', { id: 'region', required: true, 'aria-describedby': 'region-hint' },
    h('option', { value: '' }, t.choose), contest.regions.map((r) => h('option', { value: r }, t.regions[r] ?? r)));
  const error = h('p.error', { role: 'alert' });
  const button = h('button.button', { type: 'submit' }, t.send);
  const token = randomHex(); // kept for this page, so pressing twice cannot make two works
  const nonce = randomHex();
  const authorNonce = randomHex();

  const send = action(button, t.sending, error, async () => {
    const work = upload.file.files[0];
    if (!work?.size) throw new Error('empty-file');
    if (work.size > 4 * 1024 * 1024) throw new Error('file-too-big');
    const id = await contestIdFor(contest.contestKey);
    const author = { name: name.value.trim(), region: region.value };
    const authorHash = await seal('author', id, author, authorNonce);
    const value = await seal('entry', id,
      { fileHash: await sha256(await bytesOf(work)), authorHash, version: 1 }, nonce);
    await api.submit(token, work, { ...author, nonce, authorNonce, seal: value });
    remember(token);
    location.hash = '#/work';
  });

  return [h('div.row.page-head', h('h1', t.submitTitle), access()),
    h('section.two',
      h('div.stack', h('div.sheet.paper.stack.task', h('h2', t.taskTitle), h('p', contest.task[lang]),
        h('div', h('h3', t.criteria), h('ul', contest.rules.criteria.map((c) => h('li', c.name[lang]))))),
      h('p', network === 'simulation' ? t.simSubmit : t.submitText)),
      keepDraft(h('form.paper', { onsubmit: send }, upload.node,
        field('name', t.name, t.nameHint, name), field('region', t.region, t.regionHint, region), error, button), 'submit'))];
}

export async function work({ param, refresh, onLeave }) {
  if (param) {
    // Accept existing private links once, then clear the fragment containing the token.
    remember(param);
    history.replaceState(null, '', '#/work');
  }
  let token = currentToken;
  try { token ??= sessionStorage.getItem('work-access'); } catch { /* storage unavailable */ }
  if (!token) return message(t.receiptTitle, t.errors['not-found'], h('a.button', { href: '#/submit' }, t.access));
  const view = await api.mine(token);
  const { receipt, record, scores } = view;
  const mined = record.status === 'mined';
  if (!mined) {
    const timer = setTimeout(refresh, 3000);
    onLeave(() => clearTimeout(timer));
  }
  const [title, text] = t.states[record.status];
  const appeal = scores && appealBox(view, token, () => refresh(true));
  const judged = scores && h('section.two',
    h('div.stack.paper', h('h2', t.scoresTitle), h('p', t.scoresText), scoreTable(view)),
    appeal && h('div.stack.paper', appeal));
  const copied = h('span.hint', { role: 'status' });
  const save = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' }));
    h('a', { href: url, download: 'sealscore-receipt.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const fallback = h('input', { hidden: true, readOnly: true, 'aria-label': t.privateCode });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(token);
      copied.textContent = t.copied;
    } catch {
      fallback.value = token;
      fallback.hidden = false;
      fallback.select();
      copied.textContent = t.clipboardError;
    }
  };
  const simulated = receipt.network === 'simulation';
  const tx = record.txid && h('div', h('strong', t.transaction),
    simulated ? h('p.hint', record.txid) : [h('a.tx', { href: EXPLORER + record.txid, target: '_blank', rel: 'noreferrer' }, record.txid), h('p.hint', t.explorer)]);
  return [h('section.receipt.paper', h('div.receipt-ornament', ornament(receipt.fileHash)),
    h('div.stack', h('h1', t.receiptTitle),
      h('div.state', { role: 'status' }, icon(mined ? 'check' : 'time'),
        h('div', h('strong', simulated ? t.simSeal : title),
          h('p', simulated ? t.block + ' ' + record.height : mined ? t.minedText(record.height) : text))),
      h('div.actions', h('button.button', { onclick: save }, t.save),
        h('a.link', { href: '#/check', onclick: () => { carried = receipt; } }, t.checkMine, icon('arrow'))),
      h('p.hint', simulated ? t.simReceipt : scores ? t.noCode : t.waiting),
      h('div', h('strong', t.seal), h('p.hint', receipt.fileHash)), tx,
      h('div', h('button.link', { onclick: copy }, t.copy), copied, fallback, h('p.hint', t.linkNote)))),
  judged].filter(Boolean);
}

export async function check() {
  const receiptReady = carried;
  const receiptInput = dropZone('receipt', t.receiptFile, receiptReady ? '' : t.receiptHint, { receipt: true, ready: !!receiptReady });
  const workInput = dropZone('work', t.workFile, '');
  const receiptFile = receiptInput.file;
  const workFile = workInput.file;
  const error = h('p.error', { role: 'alert' });
  const button = h('button.button', { type: 'submit' }, t.check);
  const diagram = () => h('div.stack', h('h2', t.compare),
    h('div.pair.diagram', [t.receiptFile, t.fileHere].map((caption, i) => h('figure', icon(i ? 'file' : 'receipt'), h('figcaption', caption)))),
    h('p', t.comparison), h('p.hint', t.trust));
  const result = h('div.result.paper.stack', { role: 'status', tabindex: -1 }, diagram());
  receiptFile.addEventListener('change', () => result.replaceChildren(diagram()));
  workFile.addEventListener('change', () => result.replaceChildren(diagram()));

  async function readReceipt() {
    if (!receiptFile.files[0]) return receiptReady;
    let receipt;
    try { receipt = JSON.parse(await receiptFile.files[0].text()); } catch { throw new Error('bad-receipt'); }
    const hex = ['authorHash', 'fileHash', 'nonce', 'seal'].every((k) => /^[0-9a-f]{64}$/.test(receipt?.[k] ?? ''));
    if (receipt?.app !== 'AdilQazy' || !hex || typeof receipt.contestKey !== 'string') throw new Error('bad-receipt');
    return receipt;
  }

  async function compare(receipt, file, note) {
    const { network, tip, problem } = await api.status();
    if (network !== 'simulation' && (!tip || problem)) throw new Error('chain-offline');
    if (receipt.network !== network) throw new Error('wrong-network');
    const { records } = await api.find(receipt.seal);
    const answer = await verifyReceipt({ receipt, file, records });
    const [kind, title, text] = answer.ok ? ['good', t.okTitle, network === 'simulation' ? t.simulatedBlock(answer.height) : t.okText(answer.height)]
      : answer.reason === 'changed' ? ['bad', t.changedTitle, t.changedText]
        : answer.reason === 'replaced' ? ['bad', t.replacedTitle, t.replacedText]
          : ['wait', t.absentTitle, t.absentText];
    const cheat = h('button.button.quiet', { type: 'button' }, t.cheat);
    cheat.addEventListener('click', action(cheat, t.checking, error, () => {
      const copy = file.slice();
      copy[Math.floor(copy.length / 2)] ^= 1;
      return compare(receipt, copy, t.cheated);
    }));
    result.replaceChildren(...[
      h(`div.verdict.${kind}`, icon(kind === 'good' ? 'check' : kind === 'bad' ? 'alert' : 'time'),
        h('div', h('h2', title), h('p', text), note && h('p', note))),
      h('div.pair',
        h('figure', ornament(receipt.fileHash), h('figcaption', t.fromReceipt)),
        h('figure', ornament(await sha256(file)), h('figcaption', t.fromFile))),
      answer.ok && cheat, h('p.hint', t.trust)].filter(Boolean));
    result.focus({ preventScroll: true });
    result.scrollIntoView({ block: 'nearest' });
  }

  const run = action(button, t.checking, error, async () => {
    result.replaceChildren(diagram());
    const file = await bytesOf(workFile.files[0]);
    if (!file.length) throw new Error('empty-file');
    await compare(await readReceipt(), file);
  });
  return [h('h1', t.checkTitle), h('section.two.check',
    h('form.paper', { onsubmit: run }, h('p', t.checkText), receiptInput.node, workInput.node, error, button),
    result)];
}

export const missing = () => message(t.notFoundTitle, t.missingText, h('a.button', { href: '#/' }, t.back));
export const failed = (error, retry) => message(t.problem, errorText(error.message),
  h('div.actions', h('button.button', { onclick: retry }, t.retry),
    h('a.link', { href: error.message === 'not-found' ? '#/submit' : '#/' }, error.message === 'not-found' ? t.access : t.back)));
