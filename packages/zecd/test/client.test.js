import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { toZec, Zecd } from '../src/client.js';

describe('zecd client (against a fake server)', () => {
  let server; let client; let reply; let seen;
  before(async () => {
    server = createServer(async (request, response) => {
      let body = '';
      for await (const chunk of request) body += chunk;
      seen = JSON.parse(body);
      response.end(JSON.stringify(reply(seen)));
    }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    client = new Zecd({ url: `http://127.0.0.1:${server.address().port}`, password: 'test' });
  });
  after(() => server.close());

  it('formats amounts exactly', () => {
    assert.equal(toZec(1), '0.00000001');
    assert.equal(toZec(123456789), '1.23456789');
    assert.throws(() => toZec(0.5));
  });
  it('sends several memos in one transaction, as hex', async () => {
    reply = () => ({ result: 'opid-1', error: null });
    assert.equal(await client.startRecords({ from: 'utest1a', to: 'utest1x', memos: ['ADIL1 a', 'ADIL1 b'], zatoshis: 1000 }), 'opid-1');
    assert.equal(seen.method, 'z_sendmany');
    assert.equal(seen.params[0], 'utest1a');
    assert.deepEqual(seen.params[1].map((o) => Buffer.from(o.memo, 'hex').toString()), ['ADIL1 a', 'ADIL1 b']);
  });
  it('refuses a memo over 512 bytes', () =>
    assert.throws(() => client.startRecords({ from: 'utest1a', to: 'utest1x', memos: ['x'.repeat(513)], zatoshis: 1000 })));
  it('reads every page of memos once and marks unmined ones', async () => {
    const row = (i) => ({ category: 'receive', memoStr: `m${i}`, txid: 't', outindex: i, blockheight: i || undefined });
    const first = Array.from({ length: 200 }, (_, i) => row(i));
    reply = ({ params }) => ({ error: null, result: params[1] === 0 ? first : [row(199), row(200), { category: 'send' }] });
    const memos = await client.memos();
    assert.equal(memos.length, 201);
    assert.deepEqual(memos[0], { memo: 'm0', txid: 't', height: null });
  });
  it('turns wallet errors into exceptions', async () => {
    reply = () => ({ result: null, error: { code: -6, message: 'Insufficient funds' } });
    await assert.rejects(client.tip(), { code: -6 });
  });
  it('reports a failed send', async () => {
    reply = () => ({ result: [{ status: 'failed', error: { code: -4, message: 'no keys' } }], error: null });
    await assert.rejects(client.finish('opid-1'), { code: -4 });
  });
});
