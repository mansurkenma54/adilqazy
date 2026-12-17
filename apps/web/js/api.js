/** A simulated contest that this browser carries. The server keeps none of it. */
function carrier(name, storage) {
  let memory = null;
  return {
    get() { try { return storage().getItem(name) ?? memory; } catch { return memory; } },
    set(state) {
      memory = state;
      try { if (state) storage().setItem(name, state); else storage().removeItem(name); } catch { /* this page only */ }
    },
  };
}
const trial = carrier('trial-state', () => sessionStorage);
const simulated = carrier('simulation-state', () => localStorage);
let inTrial = false;
/** Sends the next requests to the visitor's private trial. */
export const useTrial = (on) => { inTrial = on; };
export const dropTrial = () => { inTrial = false; trial.set(null); };

async function request(path, options = {}) {
  const box = inTrial ? trial : simulated;
  const state = box.get();
  if (!state) {
    if (inTrial) throw new Error('trial-over');
    return send(path, options);
  }
  const form = new FormData();
  form.set('state', state);
  form.set('route', `${options.method ?? 'GET'} ${path}`);
  const token = options.headers?.authorization?.slice('Bearer '.length);
  if (token) form.set('token', token);
  if (options.body) {
    const content = new Response(options.body);
    form.set('type', content.headers.get('content-type')); // a Blob would lower-case the form boundary
    form.set('body', await content.blob());
  }
  try {
    const answer = await send('/api/carried', { method: 'POST', body: form });
    if (answer.state) box.set(answer.state);
    return answer.result;
  } catch (error) {
    if (box === trial || error.message !== 'trial-over') throw error;
    box.set(null); // an old simulation, or this address now serves Zcash
    return send(path, options);
  }
}

let first = null;
/** On a simulated site the first answer brings a contest for this browser to carry. */
async function status() {
  if (inTrial || simulated.get()) return request('/api/status');
  first ??= send('/api/status').then((answer) => {
    if (answer.state) simulated.set(answer.state);
    return answer;
  }).finally(() => { first = null; });
  return first;
}

async function send(path, options) {
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error('offline');
  }
  const body = await response.json().catch(() => ({ error: 'other' }));
  if (!response.ok) throw new Error(body.error);
  return body;
}

const post = (path, body = {}, headers) => request(path, { method: 'POST', body: JSON.stringify(body), headers });
const bearer = (token) => ({ authorization: `Bearer ${token}` });

export const api = {
  status,
  mine: (token) => request('/api/entries/mine', { headers: bearer(token) }),
  find: (seal) => post('/api/records/find', { seal }),
  results: () => (inTrial ? request : send)('/api/results'),
  appeal: (token, criterion, text) => post('/api/appeals', { criterion, text }, bearer(token)),
  desk: (seat) => request('/api/judge', { headers: bearer(seat) }),
  sealBallot: (seat, memo) => post('/api/judge/seal', { memo }, bearer(seat)),
  openBallot: (seat, ballot) => post('/api/judge/open', ballot, bearer(seat)),
  async startTrial(lang) {
    const { state } = await send('/api/trial', { method: 'POST', body: JSON.stringify({ lang }) });
    trial.set(state);
  },
  closeTrial: () => post('/api/trial/close'),
  finishTrial: () => post('/api/trial/finish'),
  submit(token, file, claim) {
    const form = new FormData();
    form.set('file', file);
    form.set('claim', JSON.stringify(claim));
    return request('/api/entries', { method: 'POST', body: form, headers: bearer(token) });
  },
};
