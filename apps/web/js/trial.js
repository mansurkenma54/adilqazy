// One visitor plays every role in a private, simulated olympiad.

import { contestIdFor, createMemo, randomHex, seal, sha256, utf8 } from '/core/index.js';
import { api, useTrial } from './api.js';
import { h } from './dom.js';
import { lang, t } from './i18n.js';
import { ornament } from './ornament.js';
import { resultsView } from './results.js';
import { appealBox, scoreTable } from './scores.js';
import { action, field, keepDraft } from './ui.js';

const load = () => { try { return JSON.parse(sessionStorage.getItem('trial')); } catch { return null; } };
const save = (state) => { try { sessionStorage.setItem('trial', JSON.stringify(state)); } catch { /* kept in memory only */ } };
let state = load();
const keep = (change) => { state = { ...state, ...change }; save(state); };
const forget = () => { state = null; useTrial(null); try { sessionStorage.removeItem('trial'); } catch { /* nothing to remove */ } };

const STEP = { open: 0, closing: 1, judging: 1, appeals: 3, sealing: 4, finished: 4 };
const judgeName = (name) => t.judge(name.replace(/\D/g, ''));

function button(label, busy, run, kind = '') {
  const error = h('p.error', { role: 'alert' });
  const node = h(`button.button${kind}`, { type: 'button' }, label);
  node.addEventListener('click', action(node, busy, error, run));
  return h('div.act', node, error);
}

export async function trial({ refresh, onLeave }) {
  onLeave(() => useTrial(null));
  if (!state) return intro(refresh);
  useTrial(state.id);
  let contest;
  try {
    ({ contest } = await api.status());
  } catch (error) {
    if (error.message !== 'trial-over') throw error;
    forget();
    return intro(refresh);
  }
  const step = contest.stage === 'judging' && state.ballot ? 2 : STEP[contest.stage];
  const page = {
    open: state.token ? sealedPage : workPage, judging: state.ballot ? openPage : judgePage,
    appeals: appealPage, finished: resultPage,
  }[contest.stage];
  if (!page) { forget(); return intro(refresh); }
  return [
    h('div.trial-top', h('p.hint', t.simulated),
      h('button.link', { type: 'button', onclick: () => { forget(); refresh(true); } }, t.restart)),
    h('ol.steps', t.steps.map((name, i) => h(`li${i < step ? '.past' : ''}`, { 'aria-current': i === step ? 'step' : undefined }, name))),
    ...await page(contest, () => refresh(true)),
  ];
}

const intro = (refresh) => [h('section.narrow', h('h1', t.trialTitle), h('p.lead', t.trialIntro), h('p', t.simulated),
  button(t.start, t.starting, async () => {
    state = { id: (await api.startTrial(lang)).id };
    save(state);
    refresh(true);
  }))];

async function workPage(contest, next) {
  const solution = h('textarea.sheet', { id: 'solution', value: t.trialSample, rows: 6, required: true, maxLength: 4000, 'aria-describedby': 'solution-hint' });
  const name = h('input', { id: 'name', value: t.guestName, required: true, maxLength: 80, autocomplete: 'off', 'aria-describedby': 'name-hint' });
  const region = h('select', { id: 'region', 'aria-describedby': 'region-hint' },
    contest.regions.map((r) => h('option', { value: r }, t.regions[r])));
  const error = h('p.error', { role: 'alert' });
  const submit = h('button.button', { type: 'submit' }, t.send);
  const send = action(submit, t.sending, error, async () => {
    const bytes = utf8(solution.value);
    const token = randomHex(); const nonce = randomHex(); const authorNonce = randomHex();
    const id = await contestIdFor(contest.contestKey);
    const author = { name: name.value.trim(), region: region.value };
    const authorHash = await seal('author', id, author, authorNonce);
    const value = await seal('entry', id, { fileHash: await sha256(bytes), authorHash, version: 1 }, nonce);
    await api.submit(token, new File([bytes], 'solution.txt'), { ...author, nonce, authorNonce, seal: value });
    keep({ token });
    next();
  });
  return [h('section.two',
    h('div.sheet.task', h('h2', t.taskTitle), h('p', contest.task[lang]),
      h('h3', t.criteria), h('ul', contest.rules.criteria.map((c) => h('li', c.name[lang])))),
    keepDraft(h('form', { onsubmit: send }, h('h1', t.submitTitle),
      field('solution', t.trialWork, t.trialWorkHint, solution), field('name', t.name, t.guestNameHint, name),
      field('region', t.region, t.regionHint, region), error, submit), `work-${state.id}`))];
}

async function sealedPage(contest, next) {
  const { receipt } = await api.mine(state.token);
  return [h('section.receipt', h('div.receipt-ornament', ornament(receipt.fileHash)),
    h('div.receipt-words', h('h1', t.sealedTitle), h('p.lead', t.sealedText), h('p', t.noCode),
      button(t.close, t.closing, async () => { keep({ seat: (await api.closeTrial()).seat }); next(); })))];
}

async function judgePage(contest, next) {
  const desk = await api.desk(state.seat);
  const error = h('p.error', { role: 'alert' });
  const submit = h('button.button', { type: 'submit' }, t.sealScores);
  const forward = h('button.button', { type: 'button', onclick: () => { open(current + 1); tabList.scrollIntoView(); } }, t.nextWork);
  let current = 0;

  const cards = desk.works.map((work) => {
    const rows = desk.criteria.map((c, i) => {
      const id = `${work.code}-${i}`;
      const score = h('select', { id: `${id}-score` }, [0, 1, 2, 3, 4, 5, 6, 7].map((n) => h('option', { value: n, selected: n === 4 }, String(n))));
      const reason = h('input', { id: `${id}-reason`, required: true, maxLength: 300, autocomplete: 'off', 'aria-describedby': `${id}-missing` });
      const missing = h('p.error', { id: `${id}-missing` });
      reason.addEventListener('input', () => { missing.textContent = ''; reason.removeAttribute('aria-invalid'); mark(); });
      return { score, reason, missing, node: h('fieldset', h('legend', c.name[lang]),
        h('div', h('label', { htmlFor: score.id }, t.score), score),
        h('div', h('label', { htmlFor: reason.id }, t.reason), reason, missing)) };
    });
    return { ...work, rows, node: h('article', h('h3', t.workCode(work.code)), h('p.sheet.solution', work.text), rows.map((r) => r.node)) };
  });
  const tabs = cards.map((card, i) => h('button.link', { type: 'button', onclick: () => open(i) }, t.workCode(card.code)));
  const tabList = h('p.tabs', tabs);
  const ready = (card) => card.rows.every((r) => r.reason.value.trim());

  function mark() {
    tabs.forEach((tab, i) => {
      tab.className = `link${ready(cards[i]) ? ' ready' : ''}`;
      if (i === current) tab.setAttribute('aria-current', 'step'); else tab.removeAttribute('aria-current');
    });
  }
  function open(index) {
    current = index;
    cards.forEach((card, i) => { card.node.hidden = i !== index; });
    forward.hidden = index === cards.length - 1;
    submit.hidden = !forward.hidden;
    mark();
  }

  const send = action(submit, t.sending, error, async () => {
    const gaps = cards.flatMap((card, i) => card.rows.filter((r) => !r.reason.value.trim()).map((r) => ({ i, ...r })));
    if (gaps.length) {
      for (const gap of gaps) { gap.missing.textContent = t.missingReason; gap.reason.setAttribute('aria-invalid', 'true'); }
      open(gaps[0].i);
      gaps[0].reason.focus();
      return;
    }
    // The judge signs the hash of the very file on the screen, so nobody can swap it later.
    const scores = await Promise.all(cards.map(async ({ code, text, rows }) => ({
      code, file: await sha256(utf8(text)), values: rows.map((r) => Number(r.score.value)), reasons: rows.map((r) => r.reason.value.trim()),
    })));
    const nonce = randomHex();
    const value = await seal('ballot', desk.contest, { judge: desk.judge, scores }, nonce);
    const memo = await createMemo('BALLOT', desk.contest, { judge: desk.judge, seal: value }, desk.privateKey);
    await api.sealBallot(state.seat, memo); // the scores themselves stay here
    keep({ ballot: { scores, nonce } });
    next();
  });
  const form = keepDraft(h('form.desk', { onsubmit: send, noValidate: true }, h('h2', t.seatTitle(judgeName(desk.name))),
    h('p', t.seatText), h('p.hint', t.reasonHint), tabList, cards.map((c) => c.node), error,
    h('p.actions', forward, submit)), `desk-${state.id}`);
  open(0);
  return [h('section.draw', h('h1', t.drawTitle(desk.jurySize, contest.judgeCount)),
    h('p.lead', t.drawText(contest.draw.height)), h('p.hint.long', contest.draw.blockHash)), form];
}

const openPage = async (contest, next) => [h('section.narrow', h('h1', t.ballotTitle), h('p.lead', t.ballotText),
  button(t.open, t.opening, async () => { await api.openBallot(state.seat, state.ballot); next(); }))];

async function appealPage(contest, next) {
  const view = await api.mine(state.token);
  const done = view.scores.criteria.some((c) => c.correction);
  return [h('section.two',
    h('div.stack', h('h1', t.scoresTitle), h('p', t.scoresText), scoreTable(view)),
    h('div.stack', appealBox(view, state.token, next, t.appealSample),
      button(t.finish, t.finishing, async () => { await api.finishTrial(); next(); }, done ? '' : '.quiet')))];
}

const resultPage = async () => resultsView(await api.results(), { trial: true });
