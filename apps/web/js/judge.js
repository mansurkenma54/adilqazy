// A judge's pages. The signing key is made here, kept here, and only its public half is sent.

import { correctionData, createMemo, createSigner, randomHex, seal, sha256 } from '/core/index.js';
import { api, getStatus } from './api.js';
import { h } from './dom.js';
import { pick, t, when } from './i18n.js';
import { places } from './places.js';
import { action, errorBox, field, fileView, icon, now, page, taskAttachment } from './ui.js';

const MAX = 7;
const SCORES = 'sealscore-scores-';

export async function invite({ param: inviteToken, go }) {
  const known = places.all().find((p) => p.invite === inviteToken);
  if (known) {
    go(`#/judge/${known.token}`);
    return [];
  }
  const about = await api.invitation(inviteToken);
  const error = errorBox();
  const accept = h('button.button.sun', { type: 'button' }, icon('key'), t.acceptButton);
  accept.onclick = action(accept, error, async () => {
    const signer = await createSigner();
    const token = randomHex();
    // Saved before sending: if the answer is lost, the key is still here.
    places.save({ role: 'judge', token, invite: inviteToken, id: about.contest, title: pick(about.title), privateKey: signer.privateKey, publicKey: signer.publicKey });
    try {
      await api.accept(inviteToken, token, signer.publicKey);
    } catch (e) {
      places.forget(token);
      throw e;
    }
    go(`#/judge/${token}`);
  }, t.makingKey);
  return page(
    h('div.stack.tight', h('p.eyebrow-role', icon('people'), t.invitePage), h('h1', pick(about.title))),
    now(t.inviteTitle(about.name), t.inviteText(about.org)),
    h('section.panel.stack', h('h2', t.inviteHowTitle), h('ol.plain', t.inviteHow(about.judgingHours).map((line) => h('li', line))),
      h('div.actions', accept), error,
      h('p.hint', t.inviteDevice)),
  );
}

function scoreInput(criterion, value, onPick) {
  const group = h('div.scores', { role: 'radiogroup', 'aria-label': criterion });
  function choose(index, focus = false) {
    buttons.forEach((button, i) => {
      button.setAttribute('aria-checked', String(i === index));
      button.tabIndex = i === index ? 0 : -1;
    });
    onPick(index);
    if (focus) buttons[index].focus();
  }
  const buttons = Array.from({ length: MAX + 1 }, (_, n) => h('button.score', {
    type: 'button', role: 'radio', tabIndex: value === n || (value == null && n === 0) ? 0 : -1,
    'aria-checked': String(value === n), 'aria-label': `${criterion}: ${n}`, onclick: () => choose(n),
    onkeydown: (event) => {
      const next = { ArrowLeft: (n + MAX) % (MAX + 1), ArrowUp: (n + MAX) % (MAX + 1),
        ArrowRight: (n + 1) % (MAX + 1), ArrowDown: (n + 1) % (MAX + 1), Home: 0, End: MAX }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      choose(next, true);
    },
  }, String(n)));
  group.append(...buttons);
  return group;
}

/** Hash the exact response given to the judge. Never fetch another copy while signing. */
async function showWork(box, token, code, remember) {
  box.replaceChildren(t.loading);
  try {
    const file = await api.work(token, code);
    const hash = await sha256(Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0)));
    remember(hash);
    box.replaceChildren(fileView(file, code));
  } catch (error) {
    box.replaceChildren(h('p.error', t.errorTexts[error.message] ?? t.failed));
  }
}

/** One work: the file, a score and a reason for each criterion. Typed scores survive a reload. */
function workCard(token, desk, work, saved, onChange) {
  const row = saved[work.code] ??= { values: desk.criteria.map(() => null), reasons: desk.criteria.map(() => '') };
  const viewed = h('p.state.good', { hidden: !row.file }, icon('check'), t.fileHashRetained);
  const box = h('div.work-file', h('button.button.small.quiet', { type: 'button', onclick: () => showWork(box, token, work.code, (hash) => {
    if (row.file && row.file !== hash) throw new Error('work-changed');
    row.file = hash;
    onChange();
    viewed.hidden = false;
  }) }, icon('file'), t.openWork));
  return h('article.work.stack', h('div.row', h('h3', t.workCode(work.code)), h('span.hint', `.${work.extension}`)), box, viewed,
    desk.criteria.map((c, i) => h('div.criterion.stack.tight',
      h('p.criterion-name', h('strong', pick(c.name)), h('span.hint', ` ×${c.weight}`)),
      scoreInput(pick(c.name), row.values[i], (n) => { row.values[i] = n; onChange(); }),
      field(t.reasonLabel, h('textarea', { rows: 2, maxLength: 1000, value: row.reasons[i],
        oninput: (e) => { row.reasons[i] = e.target.value; onChange(); } })))));
}

export async function desk({ param: token, refresh, onLeave }) {
  const [state, status] = await Promise.all([api.desk(token), getStatus()]);
  const place = places.get(token) ?? { role: 'judge', token };
  places.save({ ...place, id: state.contest, title: pick(state.title) });
  const error = errorBox();
  const hasKey = Boolean(place.privateKey);
  const sandbox = status.network === 'simulation';
  const later = (ms) => {
    const timer = setInterval(() => refresh({ force: false }), sandbox ? 60_000 : ms);
    onLeave(() => clearInterval(timer));
  };

  // Scores sealed earlier are opened as soon as their record is in a block.
  if (state.ballot && state.ballot.canOpen && !state.ballot.opened && place.ballot) {
    try {
      await api.openBallot(token, place.ballot);
      return desk({ param: token, refresh, onLeave });
    } catch (e) {
      error.textContent = t.errorTexts[e.message] ?? t.failed;
    }
  }

  const head = h('div.stack.tight', h('p.eyebrow-role', icon('people'), t.judgePage(state.name)), h('h1', pick(state.title)));
  const noKey = !hasKey && now(t.noKeyTitle, t.noKeyText, h('a.button', { href: '#/me' }, t.restoreButton));
  let box;
  let body = null;

  if (state.stage === 'draft' || state.stage === 'preparing' || state.stage === 'open' || state.stage === 'closing') {
    box = now(t.jWaitTitle, t.jWaitText(state.closesAt ? when(state.closesAt) : null));
    later(30_000);
  } else if (state.stage !== 'finished' && !state.works.length && !state.appeals.length) {
    box = now(t.jReserveTitle, t.jReserveText);
    later(30_000);
  } else if (state.stage === 'judging' && !state.ballot) {
    const key = `${SCORES}${token}`;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(key)) ?? {}; } catch { /* empty */ }
    const store = () => { try { localStorage.setItem(key, JSON.stringify(saved)); } catch { /* this page only */ } };
    const sealButton = h('button.button.sun', { type: 'button' }, icon('lock'), t.sealButton);
    sealButton.onclick = action(sealButton, error, async () => {
      const scores = [];
      for (const work of state.works) {
        const row = saved[work.code];
        if (!row || row.values.some((v) => v === null)) throw new Error('missing-score');
        if (row.reasons.some((r) => !r.trim())) throw new Error('no-reason');
        if (!row.file) throw new Error('work-unseen');
        scores.push({ code: work.code, file: row.file, values: row.values, reasons: row.reasons.map((r) => r.trim()) });
      }
      if (!window.confirm(t.sealConfirm)) return;
      const ballot = { scores, nonce: randomHex() };
      const value = await seal('ballot', state.contest, { judge: state.judge, scores }, ballot.nonce);
      places.save({ ...places.get(token), ballot }); // kept here before anything is sent
      await api.sealBallot(token, await createMemo('BALLOT', state.contest, { judge: state.judge, seal: value }, place.privateKey));
      localStorage.removeItem(key);
      refresh();
    }, t.sealing);
    box = now(t.jScoreTitle(state.works.length), t.jScoreText(when(state.judgeBy)));
    body = h('section.stack', h('h2', t.taskLabel), state.task && h('p.pre', pick(state.task.text)),
      taskAttachment(state.task, () => api.task(state.contest)),
      h('h2', t.worksTitle), state.works.map((w) => workCard(token, state, w, saved, store)),
      hasKey && h('div.actions.sticky', sealButton, h('span.hint', t.sealHint)), error);
  } else if (state.stage === 'judging' && !state.ballot.opened) {
    box = now(t.jSealedTitle, place.ballot ? t.jSealedText : t.jLostText);
    later(10_000);
  } else if (state.appeals.length) {
    body = h('section.stack', h('h2', t.appealsTitle), state.appeals.map((a) => {
      let score = null;
      let file = null;
      const reason = h('textarea', { rows: 3, maxLength: 1000 });
      const send = h('button.button.sun', { type: 'button' }, t.answerButton);
      const own = errorBox();
      send.onclick = action(send, own, async () => {
        if (score === null) throw new Error('missing-score');
        if (!reason.value.trim()) throw new Error('no-reason');
        if (!file) throw new Error('work-unseen');
        const answer = { code: a.code, criterion: a.criterion, score, reason: reason.value.trim(), nonce: randomHex() };
        const data = correctionData({ ...answer, entry: 'x', judge: state.judge, argument: a.argument, before: a.before },
          { [state.judge]: { x: a.code } }, file);
        const value = await seal('fix', state.contest, data, answer.nonce);
        answer.memo = await createMemo('FIX', state.contest, { judge: state.judge, seal: value }, place.privateKey);
        await api.answer(token, answer);
        refresh();
      });
      const view = h('div.work-file', h('button.button.small.quiet', { type: 'button', onclick: () => showWork(view, token, a.code, (hash) => {
        if (file && file !== hash) throw new Error('work-changed');
        file = hash;
      }) }, icon('file'), t.openWork));
      return h('article.work.stack', h('h3', t.workCode(a.code)),
        h('p', t.appealAbout(pick(state.criteria[a.criterion].name), a.before)), h('blockquote', a.argument), view,
        scoreInput(pick(state.criteria[a.criterion].name), null, (n) => { score = n; }),
        field(t.answerReason, reason), hasKey && h('div.actions', send), own);
    }));
    box = now(t.jAppealTitle(state.appeals.length), t.jAppealText);
  } else if (state.stage === 'finished') {
    box = now(t.jDoneTitle, t.jFinishedText, h('a.button', { href: `#/o/${state.contest}` }, t.openResult));
  } else {
    box = now(t.jDoneTitle, state.answered ? t.jAnsweredText(state.answered) : t.jDoneText);
    later(30_000);
  }
  return page(head, noKey, box, error, body,
    h('section.private.stack.tight', h('h2', icon('lock'), t.keyTitle), h('p', t.keyText),
      h('a.button.small.quiet', { href: '#/me' }, t.backupLink)));
}
