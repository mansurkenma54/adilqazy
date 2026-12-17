// One visitor plays every role in a private, simulated olympiad.

import { contestIdFor, createMemo, randomHex, seal, sha256, utf8 } from '/core/index.js';
import { api, dropTrial, useTrial } from './api.js';
import { h } from './dom.js';
import { lang, t } from './i18n.js';
import { ornament } from './ornament.js';
import { resultsView } from './results.js';
import { appealBox, scoreTable } from './scores.js';
import { action, field, icon, keepDraft, message } from './ui.js';

const load = () => { try { return JSON.parse(sessionStorage.getItem('trial')); } catch { return null; } };
const save = (state) => { try { sessionStorage.setItem('trial', JSON.stringify(state)); } catch { /* kept in memory only */ } };
let state = load();
const keep = (change) => { state = { ...state, ...change }; save(state); };
const forget = () => { state = null; dropTrial(); try { sessionStorage.removeItem('trial'); } catch { /* nothing to remove */ } };

const STEP = { open: 0, closing: 1, judging: 1, appeals: 3, sealing: 4, finished: 4 };
const judgeName = (name) => t.judge(name.replace(/\D/g, ''));

function button(label, busy, run, kind = '') {
  const error = h('p.error', { role: 'alert' });
  const node = h(`button.button${kind}`, { type: 'button' }, label);
  node.addEventListener('click', action(node, busy, error, run));
  return h('div.act', node, error);
}

export async function trial({ refresh, onLeave }) {
  onLeave(() => useTrial(false));
  if (!state) return intro(refresh);
  useTrial(true);
  let contest;
  try {
    ({ contest } = await api.status());
  } catch (error) {
    if (error.message !== 'trial-over') throw error;
    forget();
    return intro(refresh, true);
  }
  const step = contest.stage === 'judging' && state.ballot ? 2 : STEP[contest.stage];
  const page = {
    open: state.token ? sealedPage : workPage, judging: state.ballot ? openPage : judgePage,
    appeals: appealPage, finished: resultPage,
  }[contest.stage];
  if (!page) { forget(); return intro(refresh); }
  const role = t.roleNames[[0, 1, 1, 0, 2][step]];
  const next = step === 0 && state.token ? t.afterClose : t.steps[step + 1] ?? t.finalStep;
  return [
    h('div.trial-top', h('div', h('strong', t.roleStep(role, step + 1)),
      h('p.hint', t.next, ' → ', next)),
    h('ol.steps', { 'aria-hidden': 'true' }, t.steps.map((_, i) => h(i <= step ? 'li.current' : 'li'))),
    h('button.link', { type: 'button', onclick: () => { forget(); refresh(true); } }, t.restart)),
    ...await page(contest, () => refresh(true)),
  ];
}

const intro = (refresh, expired = false) => [h('section.intro.two',
  h('div.stack', expired && h('p.error', { role: 'alert' }, t.trialLost),
    h('h1', t.trialTitle), h('p.lead', t.trialIntro), h('p.hint', t.simulated),
    h('div.actions', button(t.start, t.starting, async () => {
      await api.startTrial(lang);
      state = { id: randomHex(8) };
      save(state);
      refresh(true);
    }), h('span.duration', icon('time'), t.duration))),
  h('div.paper.roles', icon('clip'), h('ol', t.roleNames.map((name, i) => h('li',
    h('span.role-number', i + 1), h('div', h('h2', name), h('p', t.roleTexts[i])))))))];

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
  return [h('h1', t.submitTitle), h('section.two',
    h('div.sheet.paper.stack.task', h('h2', t.taskTitle), h('p', contest.task[lang]),
      h('h3', t.criteria), h('ul', contest.rules.criteria.map((c) => h('li', c.name[lang])))),
    keepDraft(h('form.paper', { onsubmit: send },
      field('solution', t.trialWork, t.trialWorkHint, solution), field('name', t.name, t.guestNameHint, name),
      field('region', t.region, t.regionHint, region), error, submit), `work-${state.id}`))];
}

async function sealedPage(contest, next) {
  const { receipt } = await api.mine(state.token);
  return [h('section.receipt.paper.sealed', h('div.receipt-ornament', ornament(receipt.fileHash)),
    h('div.stack', h('h1', t.sealedTitle), h('p.lead', t.sealedText), h('p.hint', t.noCode),
      button(t.close, t.closing, async () => { keep({ seat: (await api.closeTrial()).seat }); next(); })))];
}

async function judgePage(contest, next) {
  const desk = await api.desk(state.seat);
  if (!desk.works.length) return message(t.judgeDesk, t.noContest, h('a.link', { href: '#/' }, t.back));
  const error = h('p.error', { role: 'alert' });
  const submit = h('button.button', { type: 'submit' }, t.sealScores);
  const forward = h('button.button', { type: 'button', onclick: () => {
    open(current + 1);
    tabs[current].focus();
    tabList.scrollIntoView();
  } }, t.nextWork);
  let current = state.current ?? 0;
  const count = h('p.hint', { role: 'status' });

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
    return { ...work, rows, node: h('article.two', h('div.sheet.paper.stack', h('h3', t.workCode(work.code)), h('p.solution', work.text)), h('div.stack', rows.map((r) => r.node))) };
  });
  const tabs = cards.map((card, i) => h('button.tab', { type: 'button', onclick: () => open(i) }, card.code));
  const tabList = h('p.tabs', tabs);
  const ready = (card) => card.rows.every((r) => r.reason.value.trim());

  function mark() {
    count.textContent = t.progress(cards.filter(ready).length, cards.length);
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-label', t.workCode(cards[i].code) + (ready(cards[i]) ? ' — ' + t.ready : ''));
      tab.replaceChildren(cards[i].code);
      if (ready(cards[i])) tab.append(icon('check'), h('span.sr', t.ready));
      if (i === current) tab.setAttribute('aria-current', 'step'); else tab.removeAttribute('aria-current');
    });
  }
  function open(index) {
    current = index;
    state.current = index;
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
  const form = keepDraft(h('form.desk.paper', { onsubmit: send, noValidate: true }, h('h2', t.seatTitle(judgeName(desk.name))),
    h('p.hint', t.seatText, ' ', t.reasonHint), h('div.row', tabList, count), cards.map((c) => c.node), error,
    h('p.actions', forward, submit)), `desk-${state.id}`);
  open(0);
  // Seat identities are private until results. Only the selected count is public here.
  const seats = Array.from({ length: contest.judgeCount }, (_, i) => h(i < desk.jurySize ? 'li.picked' : 'li'));
  return [h('section.draw', h('div.stack', h('h1', t.drawTitle(desk.jurySize, contest.judgeCount)),
    h('p', t.drawText(contest.draw.height)), h('p.hint', contest.draw.blockHash)),
  h('ol.seats', { 'aria-hidden': 'true' }, seats)), form];
}

const openPage = async (contest, next) => [h('section.paper.stack.message', h('div.ballot', icon('file'), t.sealedBallot), h('h1', t.ballotTitle), h('p.lead', t.ballotText),
  button(t.open, t.opening, async () => { await api.openBallot(state.seat, state.ballot); next(); }))];

async function appealPage(contest, next) {
  const view = await api.mine(state.token);
  const done = view.scores.criteria.some((c) => c.correction);
  return [h('h1', t.scoresTitle), h('section.two',
    h('div.paper.stack', h('p', t.scoresText), scoreTable(view)),
    h('div.paper.stack', appealBox(view, state.token, next, t.appealSample),
      button(t.finish, t.finishing, async () => { await api.finishTrial(); next(); }, done ? '' : '.quiet')))];
}

const resultPage = async () => resultsView(await api.results(), { trial: true });
