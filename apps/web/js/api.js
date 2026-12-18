// Talks to the server. A copy of the site without Zcash keeps nothing: this browser
// carries its own sandbox and sends it with every request.

const SANDBOX = 'sealscore-sandbox';
const storage = {
  get() { try { return memoryOnly ? memory : localStorage.getItem(SANDBOX); } catch { return memory; } },
  set(state) {
    memory = state;
    try { localStorage.setItem(SANDBOX, state); memoryOnly = false; } catch { memoryOnly = true; }
  },
};
let memory = null;
let memoryOnly = false;
let pending = Promise.resolve();

async function send(path, options = {}) {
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

let status = null;
let statusUntil = 0;
export const getStatus = () => {
  if (!status || Date.now() >= statusUntil) {
    statusUntil = Date.now() + 20000;
    status = send('/api/status').catch((error) => { status = null; throw error; });
  }
  return status;
};
export const isSandbox = async () => (await getStatus()).network === 'simulation';

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = token ? { authorization: `Bearer ${token}` } : {};
  if (!await isSandbox()) return send(path, { method, body, headers });
  const run = () => carry(path, { method, body, token });
  if (navigator.locks) return navigator.locks.request(SANDBOX, run);
  const result = pending.then(run);
  pending = result.catch(() => {});
  return result;
}

async function carry(path, { method, body, token }) {
  const form = new FormData();
  const state = storage.get();
  if (state) form.set('state', state);
  form.set('route', `${method} ${path}`);
  if (token) form.set('token', token);
  if (body) {
    const content = new Response(body);
    form.set('type', content.headers.get('content-type')); // a Blob would lower-case the form boundary
    form.set('body', await content.blob());
  }
  const answer = await send('/api/carried', { method: 'POST', body: form });
  if (answer.state) storage.set(answer.state);
  return answer.result;
}

const post = (path, data = {}, token) => request(path, { method: 'POST', body: JSON.stringify(data), token });
const q = encodeURIComponent;

export const api = {
  list: () => request('/api/olympiads'),
  example: () => send('/api/example'),
  exampleReceipt: () => send('/api/example/receipt'),
  publicPractice: (token, lang) => post('/api/practice', { lang }, token),
  view: (id) => request(`/api/olympiad?id=${q(id)}`),
  task: (id) => request(`/api/olympiad/task?id=${q(id)}`),
  results: (id) => request(`/api/olympiad/results?id=${q(id)}`),
  find: (id, seal) => post('/api/olympiad/find', { id, seal }),
  create(token, data, file, code) {
    const form = new FormData();
    form.set('data', JSON.stringify(data));
    if (file) form.set('file', file);
    if (code) form.set('code', code);
    return request('/api/olympiads', { method: 'POST', body: form, token });
  },
  manage: (token, step, data) => (step ? post(`/api/manage/${step}`, data, token) : request('/api/manage', { token })),
  invitation: (token) => request('/api/invite', { token }),
  accept: (invite, token, publicKey) => post('/api/invite/accept', { token, publicKey }, invite),
  desk: (token) => request('/api/judge', { token }),
  work: (token, code) => request(`/api/judge/work?code=${q(code)}`, { token }),
  sealBallot: (token, memo) => post('/api/judge/seal', { memo }, token),
  openBallot: (token, ballot) => post('/api/judge/open', ballot, token),
  answer: (token, data) => post('/api/judge/answer', data, token),
  submit(token, id, file, claim) {
    const form = new FormData();
    form.set('id', id);
    form.set('file', file);
    form.set('claim', JSON.stringify(claim));
    return request('/api/entries', { method: 'POST', body: form, token });
  },
  mine: (token) => request('/api/entries/mine', { token }),
  appeal: (token, criterion, text) => post('/api/appeals', { criterion, text }, token),
};
