// HTTP layer: static files, the JSON API, limits and security headers.

import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newSimulation, pack, unpack } from './carried.js';
import { MAX_FILE_BYTES, UserError } from './contests.js';
import { contestIdFor, parseMemo, sha256, utf8 } from '../../../packages/core/src/index.js';
import { EXAMPLE, WORKS } from './samples.js';

const PRACTICE = {
  en: { title: 'Live testnet practice', criteria: [{ name: 'Solution idea', weight: 2 }, { name: 'Proof', weight: 3 }], groups: ['Astana', 'Almaty', 'Shymkent', 'Other'] },
  ru: { title: 'Учебная олимпиада в testnet', criteria: [{ name: 'Идея решения', weight: 2 }, { name: 'Доказательство', weight: 3 }], groups: ['Астана', 'Алматы', 'Шымкент', 'Другой'] },
  kk: { title: 'Testnet оқу олимпиадасы', criteria: [{ name: 'Шешу идеясы', weight: 2 }, { name: 'Дәлелдеу', weight: 3 }], groups: ['Астана', 'Алматы', 'Шымкент', 'Басқа'] },
};

const MAX_STATE_BYTES = 3 * 1024 * 1024;

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const STATIC = [
  ['/core/', join(ROOT, 'packages/core/src')],
  ['/', join(ROOT, 'apps/web')],
];
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2',
};
const HEADERS = {
  'content-security-policy':
    "default-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

/** Allows `limit` calls per address in each window. */
function limiter(limit, windowMs) {
  let calls = new Map();
  setInterval(() => { calls = new Map(); }, windowMs).unref();
  return (address) => {
    const used = (calls.get(address) ?? 0) + 1;
    calls.set(address, used);
    if (used > limit) throw new UserError('too-many-requests', 429);
  };
}

async function readBody(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new UserError('file-too-big', 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const readJson = async (request) => {
  try {
    return JSON.parse(await readBody(request, 64 * 1024));
  } catch (error) {
    throw error instanceof UserError ? error : new UserError('bad-request');
  }
};

async function readForm(request, limit) {
  const body = await readBody(request, limit);
  try {
    return await new Response(body, { headers: { 'content-type': request.headers['content-type'] } }).formData();
  } catch {
    throw new UserError('bad-request');
  }
}
const fileOf = async (form) => {
  const file = form.get('file');
  return file instanceof Blob && file.size ? { file: new Uint8Array(await file.arrayBuffer()), fileName: file.name } : {};
};
function jsonField(form, name) {
  try {
    return JSON.parse(form.get(name));
  } catch {
    throw new UserError('bad-request');
  }
}

const TOKEN = /^(?:Bearer )?([0-9a-f]{64})$/;
const bearer = (request) => TOKEN.exec(request.headers.authorization ?? '')?.[1];

/**
 * `world` holds olympiads on Zcash. Without Zcash (`simulation`), each visitor's browser
 * carries a world of its own, and `example` is a saved olympiad that really ran on the testnet.
 */
export function createHandler({
  world: mainWorld, example = null, simulation = false, trustProxy = false, createCode = '', submitLimit = 10,
  createLimit = 20, liveUrl = '', publicPracticeLimit = 0, unlisted = [], log = console,
}) {
  const limitSubmit = limiter(submitLimit, 60 * 60_000);
  const limitCreate = limiter(createLimit, 60 * 60_000);
  const limitApi = limiter(600, 60_000);
  const limitPractice = limiter(2, 60 * 60_000);
  /** Simulated blocks come at once, so nobody has to wait. */
  const settle = (world) => (simulation ? world.settle() : void world.step());

  async function sampleProof() {
    const bundle = example?.bundle;
    if (!bundle) throw new UserError('not-found', 404);
    for (const work of WORKS) {
      const author = bundle.authors.find((a) => a.name === work.name);
      const entry = bundle.entries.find((e) => e.id === author?.entry);
      if (!entry) continue;
      for (const text of [work.en, work.ru]) {
        if (await sha256(utf8(text)) !== entry.fileHash) continue;
        const { version, fileHash, authorHash, nonce, seal } = entry;
        return { name: 'sample-solution.txt', text, receipt: { app: 'SealScore', format: 1,
          network: 'testnet', contestKey: bundle.contestKey, version, fileHash, authorHash, nonce, seal } };
      }
    }
    throw new UserError('not-found', 404);
  }

  const routes = {
    'GET /api/status': async ({ world }) => ({
      network: world.chain.network, tip: await world.chain.tip().catch(() => null), problem: Boolean(world.sealer.problem),
      needsCode: Boolean(createCode), example: Boolean(example), liveUrl: simulation ? liveUrl : '',
      practiceEnabled: !simulation && publicPracticeLimit > 0,
      practiceAvailable: !simulation && world.contests.publicPracticeAvailable(publicPracticeLimit),
    }),
    'GET /api/olympiads': ({ world }) => world.contests.list().filter(({ id }) => !unlisted.includes(id)),
    'GET /api/example': () => {
      if (!example) throw new UserError('not-found', 404);
      return example;
    },
    'GET /api/example/receipt': () => sampleProof(),
    'POST /api/olympiads': async ({ world, request, address, token }) => {
      if (!simulation) limitCreate(address);
      const form = await readForm(request, MAX_FILE_BYTES + 128 * 1024);
      if (createCode && form.get('code') !== createCode) throw new UserError('bad-code', 403);
      return { id: await world.contests.create({ token, data: jsonField(form, 'data'), ...await fileOf(form) }) };
    },
    'POST /api/practice': async ({ world, request, address, token }) => {
      if (simulation || publicPracticeLimit <= 0) throw new UserError('not-found', 404);
      limitPractice(address);
      const { lang: requested } = await readJson(request);
      const lang = Object.hasOwn(PRACTICE, requested) ? requested : 'en';
      const id = await world.contests.create({ token, publicPracticeLimit, data: { ...PRACTICE[lang],
        task: EXAMPLE[lang], lang, perEntry: 3, judgingHours: 48, closesAt: null, listed: true } });
      const state = world.contests.practiceOf(token);
      if (!state.open.publicPractice) throw new UserError('not-now', 409);
      if (state.stage === 'draft') {
        if (!state.open.practice) await world.assistants.addJudges(token);
        await world.contests.start(token);
      }
      await settle(world);
      return { id };
    },
    'GET /api/olympiad': ({ world, query }) => world.contests.view(query.get('id'), { publicOnly: true }),
    'GET /api/olympiad/task': ({ world, query }) => world.contests.taskFile(query.get('id')),
    'GET /api/olympiad/results': ({ world, query }) => world.contests.published(query.get('id')),
    'POST /api/olympiad/find': async ({ world, request }) => {
      const { id, seal } = await readJson(request);
      const found = await world.contests.find(id, seal);
      if (found.records.length) return { ...found, network: world.chain.network, source: simulation ? 'simulation' : 'chain' };
      if (example?.bundle && id === await contestIdFor(example.bundle.contestKey)) {
        const entries = example.records.map((record) => ({ record, ...parseMemo(record.memo) }))
          .filter((r) => r.type === 'ENTRY' && r.contest === id);
        const mine = entries.find((r) => r.seal === seal);
        return { records: mine ? entries.filter((r) => r.entry === mine.entry).map((r) => r.record) : [],
          network: 'testnet', source: 'published-testnet' };
      }
      return { records: [], network: world.chain.network, source: simulation ? 'simulation' : 'chain' };
    },

    // The organiser. Their token never leaves their browser except in this header.
    'GET /api/manage': ({ world, token }) => world.contests.manage(token),
    'POST /api/manage/judges': async ({ world, request, token }) => {
      await world.contests.addJudges(token, (await readJson(request)).judges);
      return world.contests.manage(token);
    },
    'POST /api/manage/judges/remove': async ({ world, request, token }) => {
      await world.contests.removeJudge(token, (await readJson(request)).judge);
      return world.contests.manage(token);
    },
    'POST /api/manage/practice-judges': async ({ world, token }) => {
      await world.assistants.addJudges(token);
      return world.contests.manage(token);
    },
    'POST /api/manage/start': async ({ world, token }) => {
      await world.contests.start(token);
      await settle(world);
      return world.contests.manage(token);
    },
    'POST /api/manage/practice-works': async ({ world, token }) => {
      await world.assistants.addWorks(token);
      await settle(world);
      return world.contests.manage(token);
    },
    'POST /api/manage/close': async ({ world, token }) => {
      await world.contests.close(token);
      await settle(world);
      return world.contests.manage(token);
    },
    'POST /api/manage/finish': async ({ world, token }) => {
      await world.contests.finish(token);
      await settle(world);
      return world.contests.manage(token);
    },
    'POST /api/manage/delete': async ({ world, token }) => {
      world.contests.remove(token);
      return {};
    },

    // A judge before and after accepting.
    'GET /api/invite': ({ world, token }) => world.contests.invitation(token),
    'POST /api/invite/accept': async ({ world, request, token }) => world.contests.accept(token, await readJson(request)),
    'GET /api/judge': ({ world, token }) => world.contests.desk(token),
    'GET /api/judge/work': ({ world, token, query }) => world.contests.work(token, query.get('code')),
    'POST /api/judge/seal': async ({ world, request, token }) => {
      await world.contests.sealBallot(token, (await readJson(request)).memo);
      await settle(world);
      return world.contests.desk(token);
    },
    'POST /api/judge/open': async ({ world, request, token }) => {
      await world.contests.openBallot(token, await readJson(request));
      await settle(world);
      return world.contests.desk(token);
    },
    'POST /api/judge/answer': async ({ world, request, token }) => {
      await world.contests.answer(token, await readJson(request));
      await settle(world);
      return world.contests.desk(token);
    },

    // A participant.
    'POST /api/entries': async ({ world, request, address, token }) => {
      if (!simulation) limitSubmit(address);
      const form = await readForm(request, MAX_FILE_BYTES + 64 * 1024);
      const { file, fileName } = await fileOf(form);
      if (!file) throw new UserError('empty-file');
      await world.contests.submit({ contestId: form.get('id'), token, claim: jsonField(form, 'claim'), file, fileName });
      await settle(world);
      return world.contests.mine(token);
    },
    'GET /api/entries/mine': ({ world, token }) => world.contests.mine(token),
    'POST /api/appeals': async ({ world, request, token }) => {
      const { criterion, text } = await readJson(request);
      await world.contests.appeal(token, criterion, text);
      await settle(world);
      return world.contests.mine(token);
    },
  };

  /**
   * Without Zcash every call brings the visitor's own world and takes back what changed.
   * Any copy of the server can answer it, and nothing is kept here.
   */
  async function carry(request, address) {
    const form = await readForm(request, MAX_FILE_BYTES + 128 * 1024 + MAX_STATE_BYTES);
    const state = form.get('state');
    const [method, path] = String(form.get('route')).split(' ');
    const { pathname, searchParams } = new URL(path ?? '/', 'http://localhost');
    const route = routes[`${method} ${pathname}`];
    if (!route || pathname === '/api/example') throw new UserError('bad-request');
    if (typeof state === 'string' && state.length > MAX_STATE_BYTES) throw new UserError('full', 413);
    const world = state ? unpack(state, log) : newSimulation(log);
    try {
      if (state && method === 'GET') {
        await world.step();
        if (pack(world) !== state) await world.settle();
      }
      const content = form.get('body');
      const inner = {
        headers: { 'content-type': String(form.get('type')) },
        async* [Symbol.asyncIterator]() { if (content instanceof Blob) yield Buffer.from(await content.arrayBuffer()); },
      };
      const token = TOKEN.exec(form.get('token') ?? '')?.[1];
      const result = await route({ world, request: inner, address, token, query: searchParams });
      const changed = pack(world);
      return { result, ...(changed !== state && { state: changed }) };
    } finally {
      world.stop();
    }
  }

  // A repeat visit asks "has it changed?" and gets an empty answer instead of the whole file.
  async function serveFile(path, request, response) {
    const [prefix, folder] = STATIC.find(([start]) => path.startsWith(start));
    const target = normalize(join(folder, decodeURIComponent(path.slice(prefix.length)) || 'index.html'));
    if (!target.startsWith(folder + sep) || !TYPES[extname(target)]) throw new UserError('not-found', 404);
    const content = await readFile(target).catch(() => { throw new UserError('not-found', 404); });
    const tag = `"${createHash('sha256').update(content).digest('base64url').slice(0, 22)}"`;
    const headers = { 'content-type': TYPES[extname(target)], 'cache-control': 'no-cache', etag: tag };
    if (request.headers['if-none-match'] === tag) response.writeHead(304, headers).end();
    else response.writeHead(200, headers).end(content);
  }

  return async (request, response) => {
    for (const [name, value] of Object.entries(HEADERS)) response.setHeader(name, value);
    const address = (trustProxy && request.headers['x-forwarded-for']?.split(',').at(-1).trim())
      || request.socket.remoteAddress;
    try {
      const { pathname, searchParams } = new URL(request.url, 'http://localhost');
      const name = `${request.method} ${pathname}`;
      if (request.method === 'GET' && !pathname.startsWith('/api/')) {
        await serveFile(pathname, request, response);
        return;
      }
      limitApi(address);
      let result;
      if (simulation && name === 'POST /api/carried') result = await carry(request, address);
      else if (simulation && !['GET /api/status', 'GET /api/example', 'GET /api/example/receipt'].includes(name)) throw new UserError('not-found', 404);
      else if (!routes[name]) throw new UserError('not-found', 404);
      else result = await routes[name]({ world: mainWorld, request, address, token: bearer(request), query: searchParams });
      response.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        .end(JSON.stringify(result));
    } catch (error) {
      const known = error instanceof UserError;
      if (!known) log.error(error); // details stay in the log, never in the reply
      response.writeHead(known ? error.status : 500, { 'content-type': 'application/json', connection: 'close' })
        .end(JSON.stringify({ error: known ? error.message : 'server-error' }));
    }
  };
}

export const createApp = (options) => createServer(createHandler(options));
