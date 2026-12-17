let trial = null;
/** Sends the next requests to one visitor's private trial instead of Zcash. */
export const useTrial = (id) => { trial = id; };

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(path, { ...options, headers: { ...options.headers, ...(trial && { 'x-trial': trial }) } });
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
  status: () => request('/api/status'),
  mine: (token) => request('/api/entries/mine', { headers: bearer(token) }),
  find: (seal) => post('/api/records/find', { seal }),
  results: () => request('/api/results'),
  appeal: (token, criterion, text) => post('/api/appeals', { criterion, text }, bearer(token)),
  desk: (seat) => request('/api/judge', { headers: bearer(seat) }),
  sealBallot: (seat, memo) => post('/api/judge/seal', { memo }, bearer(seat)),
  openBallot: (seat, ballot) => post('/api/judge/open', ballot, bearer(seat)),
  startTrial: (lang) => post('/api/trial', { lang }),
  closeTrial: () => post('/api/trial/close'),
  finishTrial: () => post('/api/trial/finish'),
  submit(token, file, claim) {
    const form = new FormData();
    form.set('file', file);
    form.set('claim', JSON.stringify(claim));
    return request('/api/entries', { method: 'POST', body: form, headers: bearer(token) });
  },
};
