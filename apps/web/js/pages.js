import { contestIdFor, randomHex, seal, sha256, utf8, verifyReceipt } from '/core/index.js';
import { api } from './api.js';
import { h } from './dom.js';
import { errorText, lang, t } from './i18n.js';
import { ornament } from './ornament.js';
import { appealBox, scoreTable } from './scores.js';
import { action, field, keepDraft } from './ui.js';

const EXPLORER = 'https://testnet.zecblock.com/tx/';
let carried = null; // a receipt handed from the receipt page to the check page

const bytesOf = async (file) => new Uint8Array(await file.arrayBuffer());
export async function home() {
  const frame = h('div.hero-ornament');
  const sheet = h('textarea.sheet', { id: 'sheet', value: t.heroSample, rows: 4, spellcheck: false, maxLength: 2000 });
  let turn = 0;
  const draw = async () => {
    const mine = ++turn;
    const hash = await sha256(utf8(sheet.value));
    if (mine === turn) frame.replaceChildren(ornament(hash));
  };
  sheet.addEventListener('input', draw);
  await draw();
  return [
    h('section.hero',
      h('div.hero-words', h('h1', t.heroTitle), h('p.lead', t.heroText),
        h('p.actions', h('a.button', { href: '#/try' }, t.startTry), h('a.button.quiet', { href: '#/results' }, t.seeResults))),
      frame,
      h('div.hero-sheet', h('label', { htmlFor: 'sheet' }, t.heroSheet), sheet, h('p.hint', t.heroNote))),
    h('section.how', h('h2', t.howTitle),
      h('ol', t.how.map(([title, text]) => h('li', h('h3', title), h('p', text))))),
    h('section.limits', h('h2', t.limitsTitle), h('p', t.limits)),
  ];
}

export async function submit({ refresh, onLeave }) {
  const { contest } = await api.status();
  if (contest.stage === 'preparing') {
    const timer = setTimeout(refresh, 5000);
    onLeave(() => clearTimeout(timer));
    return [h('section.narrow', h('h1', t.submitTitle), h('p.lead', { role: 'status' }, t.preparing))];
  }
  const file = h('input', { id: 'file', type: 'file', required: true, 'aria-describedby': 'file-hint' });
  const name = h('input', { id: 'name', required: true, maxLength: 80, autocomplete: 'off', 'aria-describedby': 'name-hint' });
  const region = h('select', { id: 'region', required: true, 'aria-describedby': 'region-hint' },
    h('option', { value: '' }, t.choose), contest.regions.map((r) => h('option', { value: r }, t.regions[r] ?? r)));
  const error = h('p.error', { role: 'alert' });
  const button = h('button.button', { type: 'submit' }, t.send);
  const token = randomHex(); // kept for this page, so pressing twice cannot make two works
  const nonce = randomHex();
  const authorNonce = randomHex();

  const send = action(button, t.sending, error, async () => {
    const work = file.files[0];
    const id = await contestIdFor(contest.contestKey);
    const author = { name: name.value.trim(), region: region.value };
    const authorHash = await seal('author', id, author, authorNonce);
    const value = await seal('entry', id,
      { fileHash: await sha256(await bytesOf(work)), authorHash, version: 1 }, nonce);
    await api.submit(token, work, { ...author, nonce, authorNonce, seal: value });
    location.hash = `#/work/${token}`;
  });

  return [h('section.two',
    h('div.sheet.task', h('h2', t.taskTitle), h('p', contest.task[lang]),
      h('h3', t.criteria), h('ul', contest.rules.criteria.map((c) => h('li', c.name[lang])))),
    keepDraft(h('form', { onsubmit: send }, h('h1', t.submitTitle), h('p', t.submitText),
      field('file', t.file, t.fileHint, file), field('name', t.name, t.nameHint, name),
      field('region', t.region, t.regionHint, region), error, button), 'submit'))];
}

export async function work({ param: token, refresh, onLeave }) {
  const view = await api.mine(token);
  const { receipt, record, scores } = view;
  const mined = record.status === 'mined';
  if (!mined) {
    const timer = setTimeout(refresh, 3000);
    onLeave(() => clearTimeout(timer));
  }
  const [title, text] = t.states[record.status];
  const judged = scores && h('section.two',
    h('div.stack', h('h2', t.scoresTitle), h('p', t.scoresText), scoreTable(view)),
    h('div.stack', appealBox(view, token, () => refresh(true))));
  const copied = h('span.hint', { role: 'status' });
  const save = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' }));
    h('a', { href: url, download: 'adilqazy-receipt.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const copy = async () => {
    await navigator.clipboard.writeText(location.href);
    copied.textContent = t.copied;
  };
  return [h('section.receipt',
    h('div.receipt-ornament', ornament(receipt.fileHash)),
    h('div.receipt-words', h('h1', t.receiptTitle),
      h(`div.state.${mined ? 'done' : 'waiting'}`, { role: 'status' },
        h('h2', title), h('p', mined ? t.minedText(record.height) : text)),
      h('p.actions', h('button.button', { onclick: save }, t.save),
        h('a.button.quiet', { href: '#/check', onclick: () => { carried = receipt; } }, t.checkMine)),
      h('p', t.noCode),
      h('div', h('p.actions', h('button.link', { onclick: copy }, t.copy), copied), h('p.hint', t.linkNote)),
      record.txid && receipt.network === 'testnet' && h('p.hint', `${t.transaction}: `,
        h('a.long', { href: EXPLORER + record.txid, target: '_blank', rel: 'noreferrer' }, record.txid), `. ${t.explorer}`))), judged].filter(Boolean);
}

export async function check() {
  const receiptReady = carried;
  const receiptFile = h('input', {
    id: 'receipt', type: 'file', accept: '.json,application/json', required: !receiptReady, 'aria-describedby': 'receipt-hint',
  });
  const workFile = h('input', { id: 'work', type: 'file', required: true });
  const error = h('p.error', { role: 'alert' });
  const button = h('button.button', { type: 'submit' }, t.check);
  const result = h('div.result', { role: 'status' });

  async function readReceipt() {
    if (!receiptFile.files[0]) return receiptReady;
    let receipt;
    try { receipt = JSON.parse(await receiptFile.files[0].text()); } catch { throw new Error('bad-receipt'); }
    const hex = ['authorHash', 'fileHash', 'nonce', 'seal'].every((k) => /^[0-9a-f]{64}$/.test(receipt?.[k] ?? ''));
    if (receipt?.app !== 'AdilQazy' || !hex || typeof receipt.contestKey !== 'string') throw new Error('bad-receipt');
    return receipt;
  }

  async function compare(receipt, file, note) {
    const { network } = await api.status();
    if (receipt.network !== network) throw new Error('wrong-network');
    const { record } = await api.find(receipt.seal);
    const mined = record && record.height !== null;
    const answer = await verifyReceipt({ receipt, file, records: mined ? [record] : [] });
    const [kind, title, text] = answer.ok ? ['good', t.okTitle, t.okText(answer.height)]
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
      h(`div.verdict.${kind}`, h('h2', title), h('p', text), note && h('p', note)),
      h('div.pair',
        h('figure', ornament(receipt.fileHash), h('figcaption', t.fromReceipt)),
        h('figure', ornament(await sha256(file)), h('figcaption', t.fromFile))),
      answer.ok && cheat].filter(Boolean));
  }

  const run = action(button, t.checking, error, async () => {
    result.replaceChildren();
    const file = await bytesOf(workFile.files[0]);
    if (!file.length) throw new Error('empty-file');
    await compare(await readReceipt(), file);
  });
  return [h('section.two.check',
    h('form', { onsubmit: run }, h('h1', t.checkTitle), h('p', t.checkText),
      field('receipt', t.receiptFile, receiptReady ? t.receiptReady : t.receiptHint, receiptFile),
      field('work', t.workFile, '', workFile), error, button, h('p.hint', t.trust)),
    result)];
}

export const missing = async () => [h('section.narrow', h('h1', t.notFoundTitle),
  h('p', h('a', { href: '#/' }, t.back)))];
export const failed = (error) => [h('section.narrow', h('p.error', { role: 'alert' }, errorText(error.message)),
  h('p', h('a', { href: '#/' }, t.back)))];
