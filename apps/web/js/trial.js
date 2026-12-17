// One visitor plays every role in a private, simulated olympiad.

import { contestIdFor, createMemo, randomHex, seal, sha256, utf8 } from '/core/index.js';
import { api, useTrial } from './api.js';
import { h } from './dom.js';
import { lang, t } from './i18n.js';
import { ornament } from './ornament.js';
import { resultsView } from './results.js';
import { action, field } from './ui.js';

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
    h('form', { onsubmit: send }, h('h1', t.submitTitle),
      field('solution', t.trialWork, t.trialWorkHint, solution), field('name', t.name, t.guestNameHint, name),
      field('region', t.region, t.regionHint, region), error, submit))];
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
  const cards = desk.works.map((work) => {
    const rows = desk.criteria.map((c, i) => {
      const id = `${work.code}-${i}`;
      const score = h('select', { id: `${id}-score` }, [0, 1, 2, 3, 4, 5, 6, 7].map((n) => h('option', { value: n, selected: n === 4 }, String(n))));
      const reason = h('input', { id: `${id}-reason`, required: true, maxLength: 300, autocomplete: 'off' });
      return { score, reason, node: h('fieldset', h('legend', c.name[lang]),
        h('div', h('label', { htmlFor: score.id }, t.score), score),
        h('div', h('label', { htmlFor: reason.id }, t.reason), reason)) };
    });
    return { code: work.code, rows, node: h('article', h('h3', t.workCode(work.code)), h('p.sheet.solution', work.text), rows.map((r) => r.node)) };
  });
  const send = action(submit, t.sending, error, async () => {
    const scores = cards.map(({ code, rows }) => ({
      code, values: rows.map((r) => Number(r.score.value)), reasons: rows.map((r) => r.reason.value.trim()),
    }));
    if (scores.some((s) => s.reasons.some((r) => !r))) throw new Error('no-reason');
    const nonce = randomHex();
    const value = await seal('ballot', desk.contest, { judge: desk.judge, scores }, nonce);
    const memo = await createMemo('BALLOT', desk.contest, { judge: desk.judge, seal: value }, desk.privateKey);
    await api.sealBallot(state.seat, memo); // the scores themselves stay here
    keep({ ballot: { scores, nonce } });
    next();
  });
  return [h('section.draw', h('h1', t.drawTitle(desk.jurySize, contest.judgeCount)),
    h('p.lead', t.drawText(contest.draw.height)), h('p.hint.long', contest.draw.blockHash)),
  h('form.desk', { onsubmit: send, noValidate: true }, h('h2', t.seatTitle(judgeName(desk.name))), h('p', t.seatText), h('p.hint', t.reasonHint),
    cards.map((c) => c.node), error, submit)];
}

const openPage = async (contest, next) => [h('section.narrow', h('h1', t.ballotTitle), h('p.lead', t.ballotText),
  button(t.open, t.opening, async () => { await api.openBallot(state.seat, state.ballot); next(); }))];

async function appealPage(contest, next) {
  const { scores } = await api.mine(state.token);
  const done = scores.criteria.some((c) => c.correction);
  const rows = scores.criteria.map((c, i) => h('tr', h('th', { scope: 'row' }, contest.rules.criteria[i].name[lang]),
    h('td', h('ul.plain', c.given.map((g) => h('li', h('strong', String(g.value)), ` ${g.reason}`)))),
    h('td.total', c.correction ? [h('s', String(c.before)), ' ', String(c.final)] : String(c.final))));
  const what = h('select', { id: 'what' }, contest.rules.criteria.map((c, i) => h('option', { value: i, selected: i === 1 }, c.name[lang])));
  const why = h('input', { id: 'why', value: t.appealSample, maxLength: 300 });
  const answer = scores.criteria.find((c) => c.correction);
  return [h('section.two',
    h('div.stack', h('h1', t.scoresTitle), h('p', t.scoresText),
      h('div.scroll', h('table', h('thead', h('tr', [t.criterion, t.given, t.counts].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', rows))),
      h('p.lead', `${t.total}: `, h('strong', String(scores.total)), ` ${t.of100}`)),
    h('div.stack', done
      ? h('div.verdict.good', { role: 'status' }, h('h2', t.appealDone),
        h('p', `${t.changedFrom(answer.before, answer.final)}. ${answer.correction}`))
      : [h('h2', t.appealTitle), h('p', t.appealText), field('what', t.appealWhat, '', what), field('why', t.appealWhy, '', why),
        button(t.appeal, t.appealing, async () => { await api.appeal(state.token, Number(what.value), why.value); next(); })],
    button(t.finish, t.finishing, async () => { await api.finishTrial(); next(); }, done ? '' : '.quiet')))];
}

const resultPage = async () => resultsView(await api.results(), { trial: true });
