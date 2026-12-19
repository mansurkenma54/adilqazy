// A participant's own page: the receipt, the state of the seal, scores and appeals.

import { api, getStatus } from './api.js';
import { h } from './dom.js';
import { pick, t, when } from './i18n.js';
import { fullLink, places } from './places.js';
import { action, copyButton, download, errorBox, field, icon, now, page, stages } from './ui.js';

function scores(view, token, refresh, sandbox) {
  const { criteria } = view.scores;
  return h('section.panel.stack', h('div.row', h('h2', t.yourScores), h('strong.total', t.totalOf(view.scores.total))),
    view.scores.place && h('p.place-line', t.yourPlace(view.scores.place)),
    criteria.map((c, i) => {
      const appealed = c.argument !== null;
      const text = h('textarea', { rows: 3, maxLength: 1000 });
      const send = h('button.button.small', { type: 'button' }, t.appealButton);
      const error = errorBox();
      send.onclick = action(send, error, async () => {
        if (!text.value.trim()) throw new Error('no-reason');
        await api.appeal(token, i, text.value.trim());
        refresh();
      });
      return h('article.criterion-result.stack.tight',
        h('div.row', h('h3', pick(view.criteria[i].name)),
          h('strong', c.before === c.final ? String(c.final) : [h('s', String(c.before)), ' → ', String(c.final)])),
        h('ul.given', c.given.map((g) => h('li', h('strong', String(g.value)), ' ', g.reason))),
        appealed && h('div.appeal', h('p', h('strong', t.yourAppeal), ' ', c.argument),
          h('p', h('strong', t.answerLabel), ' ', c.answer ?? t.waitingAnswer),
          c.request && h('div.stack.tight', h('p.state' + (c.requestRecord.status === 'mined' ? '.good' : ''),
            icon(c.requestRecord.status === 'mined' ? 'check' : 'time'), c.requestRecord.status === 'mined'
              ? (sandbox ? t.appealReceiptSimulated : t.appealReceiptConfirmed)(c.requestRecord.height) : t.appealReceiptPending),
            h('button.button.small.quiet', { type: 'button', onclick: () => download('sealscore-appeal-receipt.json', c.request) },
              icon('download'), t.saveAppealReceipt))),
        !appealed && view.stage === 'appeals' && (!view.appealUntil || Date.now() < view.appealUntil) && h('details', h('summary', t.appealOpen),
          h('div.stack.tight', field(t.appealLabel, text, t.appealHint), send, error)));
    }));
}

export async function work({ param: token, refresh, onLeave }) {
  const [view, status] = await Promise.all([api.mine(token), getStatus()]);
  places.save({ role: 'participant', token, id: view.contest, title: pick(view.title) });
  const sandbox = status.network === 'simulation';
  const { record } = view;
  if (record.status !== 'mined' || !['finished'].includes(view.stage)) {
    const timer = setInterval(() => refresh({ force: false }), sandbox ? 60_000 : 15_000);
    onLeave(() => clearInterval(timer));
  }
  const sealed = record.status === 'mined';
  const box = !sealed ? now(t.wSendingTitle, t.wSendingText)
    : {
      open: () => now(t.wSealedTitle, sandbox ? t.wSealedSimText(record.height) : t.wSealedText(record.height)),
      closing: () => now(t.wClosedTitle, t.wClosedText),
      judging: () => now(t.wJudgingTitle, t.wJudgingText(view.judgeBy ? when(view.judgeBy) : '')),
      appeals: () => (view.scores?.criteria.some((c) => c.argument !== null && c.answer == null) ? now(t.wAppealSentTitle, t.wAppealSentText)
        : now(t.wAppealsTitle, view.appealUntil && Date.now() >= view.appealUntil ? t.appealClosedText : t.wAppealsText)),
      sealing: () => now(t.wSealingTitle, t.wSealingText),
      finished: () => now(t.wFinishedTitle, t.wFinishedText, h('a.button', { href: `#/o/${view.contest}` }, t.openResult)),
    }[view.stage]();

  return page(
    h('div.page-head.stack.tight', h('p.eyebrow-role', icon('file'), t.workPage), h('h1', pick(view.title))),
    stages(view.stage), box,
    view.stage === 'appeals' && view.appealUntil && Date.now() < view.appealUntil && h('p.state', icon('time'), t.appealDeadline(when(view.appealUntil))),
    view.scores && scores(view, token, refresh, sandbox),
    h('section.receipt.stack', h('div.row', h('h2', icon('shield'), t.receiptTitle),
      h('span.state' + (sealed ? '.good' : ''), icon(sealed ? 'check' : 'time'), sealed
        ? (sandbox ? t.simulatedBlock(record.height) : t.inBlock(record.height)) : t.recordStatus[record.status])),
    h('p', t.receiptText),
    h('dl.facts', h('dt', t.sealLabel), h('dd.mono', view.receipt.seal), h('dt', t.fileHashLabel), h('dd.mono', view.receipt.fileHash),
      record.txid && h('dt', t.txLabel), record.txid && h('dd.mono', record.txid)),
    h('div.actions', h('button.button', { type: 'button', onclick: () => download('sealscore-receipt.json', view.receipt) }, icon('download'), t.saveReceipt),
      h('a.button.quiet', { href: '#/check' }, t.checkFile))),
    h('section.private.stack.tight', h('h2', icon('lock'), t.privateTitle), h('p', t.workPrivateText),
      h('div.actions', copyButton(fullLink(`#/work/${token}`), t.copyMyLink), h('a.button.small.quiet', { href: '#/me' }, t.backupLink))),
  );
}
