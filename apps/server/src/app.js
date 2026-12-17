// HTTP layer: static files, the JSON API, limits and security headers.

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newSimulation, pack, unpack } from './carried.js';
import { MAX_FILE_BYTES, UserError } from './contests.js';

const MAX_STATE_BYTES = 1024 * 1024;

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

const TOKEN = /^(?:Bearer )?([0-9a-f]{64})$/;
const bearer = (request) => TOKEN.exec(request.headers.authorization ?? '')?.[1];

/**
 * `snapshot` is a saved finished contest. The simulation shows it on the results page,
 * because it has no Zcash connection to read a real one from.
 */
export function createHandler({ world: mainWorld, snapshot, trustProxy = false, submitLimit = 10, trialLimit = 20, log = console }) {
  const limitSubmit = limiter(submitLimit, 60 * 60_000);
  const limitTrial = limiter(trialLimit, 60 * 60_000);
  const limitApi = limiter(300, 60_000);

  const live = (world) => {
    const contest = world.contests.latest('trial') ?? world.contests.latest('live');
    if (!contest) throw new UserError('not-open', 409);
    return contest.id;
  };
  const trialOnly = (world) => {
    if (!world.contests.latest('trial')) throw new UserError('not-found', 404);
  };
  /** Simulated blocks come at once, so nobody has to wait. */
  const settle = (world) => (world === mainWorld && !snapshot ? void world.step() : world.settle());

  const routes = {
    'GET /api/status': async ({ world }) => ({
      network: world.chain.network,
      tip: await world.chain.tip().catch(() => null),
      problem: Boolean(world.sealer.problem),
      contest: world.contests.publicView(live(world)),
      ...(snapshot && world === mainWorld && { state: pack(world) }), // the browser carries it from here
    }),
    'POST /api/entries': async ({ world, request, address, token }) => {
      if (world === mainWorld) limitSubmit(address); // a carried contest takes no space here
      const body = await readBody(request, MAX_FILE_BYTES + 64 * 1024);
      let form; let claim;
      try {
        form = await new Response(body, { headers: { 'content-type': request.headers['content-type'] } }).formData();
        claim = JSON.parse(form.get('claim'));
      } catch {
        throw new UserError('bad-request');
      }
      const file = form.get('file');
      if (!(file instanceof Blob)) throw new UserError('empty-file');
      await world.contests.submit({
        contestId: live(world), token, claim, fileName: file.name, file: new Uint8Array(await file.arrayBuffer()),
      });
      await settle(world);
      return world.contests.mine(token);
    },
    'GET /api/entries/mine': async ({ world, token }) => world.contests.mine(token),
    'POST /api/appeals': async ({ world, request, token }) => {
      const { criterion, text } = await readJson(request);
      await world.contests.appeal(token, criterion, text);
      await settle(world);
      return world.contests.mine(token);
    },
    'POST /api/records/find': async ({ world, request }) => world.contests.find((await readJson(request)).seal),

    'GET /api/judge': async ({ world, token }) => world.contests.desk(token),
    'POST /api/judge/seal': async ({ world, request, token }) => {
      await world.contests.sealBallot(token, (await readJson(request)).memo);
      await settle(world);
      return {};
    },
    'POST /api/judge/open': async ({ world, request, token }) => {
      await world.contests.openBallot(token, await readJson(request));
      await settle(world);
      return {};
    },

    'GET /api/results': async ({ world }) => {
      if (world === mainWorld && snapshot) return { ...snapshot, saved: true };
      const finished = world.contests.lastFinished();
      if (!finished) throw new UserError('no-results', 404);
      return world.contests.published(finished.id);
    },

    'POST /api/trial': async ({ request, address }) => {
      limitTrial(address);
      const { lang } = await readJson(request);
      const world = await newSimulation({ kind: 'trial', lang: lang === 'ru' ? 'ru' : 'en', log });
      try { return { state: pack(world) }; } finally { world.stop(); }
    },
    'POST /api/trial/close': async ({ world }) => {
      trialOnly(world);
      world.contests.close(live(world));
      await world.settle();
      return { seat: world.contests.seatToken(live(world)) };
    },
    'POST /api/trial/finish': async ({ world }) => {
      trialOnly(world);
      world.contests.finish(live(world));
      await world.settle();
      return {};
    },
    'POST /api/carried': ({ request, address }) => carry(request, address),
  };
  const CARRIED_ROUTES = Object.keys(routes).filter((name) => !['POST /api/trial', 'POST /api/carried'].includes(name));

  /** Runs one request inside the simulated contest that came with it, and returns what changed. */
  async function carry(request, address) {
    const body = await readBody(request, MAX_FILE_BYTES + 128 * 1024 + MAX_STATE_BYTES);
    let form;
    try {
      form = await new Response(body, { headers: { 'content-type': request.headers['content-type'] } }).formData();
    } catch {
      throw new UserError('bad-request');
    }
    const state = form.get('state');
    const route = CARRIED_ROUTES.includes(form.get('route')) && routes[form.get('route')];
    if (typeof state !== 'string' || !route) throw new UserError('bad-request');
    if (state.length > MAX_STATE_BYTES) throw new UserError('full', 413);
    const world = unpack(state, log);
    try {
      // A server on Zcash has its own open contest, so it takes only trials.
      if (!snapshot && !world.contests.latest('trial')) throw new UserError('trial-over', 404);
      const content = form.get('body');
      const inner = {
        headers: { 'content-type': String(form.get('type')) },
        async* [Symbol.asyncIterator]() { if (content) yield Buffer.from(await content.arrayBuffer()); },
      };
      const result = await route({ world, request: inner, address, token: TOKEN.exec(form.get('token') ?? '')?.[1] });
      const changed = pack(world);
      return { result, ...(changed !== state && { state: changed }) };
    } finally {
      world.stop();
    }
  }

  async function serveFile(path, response) {
    const [prefix, folder] = STATIC.find(([start]) => path.startsWith(start));
    const target = normalize(join(folder, decodeURIComponent(path.slice(prefix.length)) || 'index.html'));
    if (!target.startsWith(folder + sep) || !TYPES[extname(target)]) throw new UserError('not-found', 404);
    const content = await readFile(target).catch(() => { throw new UserError('not-found', 404); });
    response.writeHead(200, { 'content-type': TYPES[extname(target)], 'cache-control': 'no-cache' }).end(content);
  }

  return async (request, response) => {
    for (const [name, value] of Object.entries(HEADERS)) response.setHeader(name, value);
    const address = (trustProxy && request.headers['x-forwarded-for']?.split(',').at(-1).trim())
      || request.socket.remoteAddress;
    try {
      const { pathname } = new URL(request.url, 'http://localhost');
      const route = routes[`${request.method} ${pathname}`];
      if (!route && request.method === 'GET' && !pathname.startsWith('/api/')) {
        await serveFile(pathname, response);
        return;
      }
      if (!route) throw new UserError('not-found', 404);
      limitApi(address);
      const result = await route({ world: mainWorld, request, address, token: bearer(request) });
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
