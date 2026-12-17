// The draw: who judges, who judges what, and under which code.
// Inputs are a secret sealed before the contest and the hash of a Zcash block
// mined after submissions close. Anyone can repeat it once the secret is open.

import { hmac } from './crypto.js';

/** Deterministic, unbiased random integers derived from a seed. */
function randomSource(seed) {
  let counter = 0;
  let pool = [];
  return async function below(limit) {
    const ceiling = Math.floor(2 ** 32 / limit) * limit;
    for (;;) {
      if (!pool.length) pool = (await hmac(seed, `stream|${counter++}`)).match(/.{8}/g);
      const value = parseInt(pool.shift(), 16);
      if (value < ceiling) return value % limit;
    }
  };
}

export async function shuffle(items, seed) {
  const below = randomSource(seed);
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = await below(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * @param {object} input
 * @param {string} input.secret      32 bytes of hex, sealed in the rules
 * @param {string} input.blockHash   block mined after the CLOSE record
 * @param {{id,org,region}[]} input.judges   the sealed registry
 * @param {{id,region}[]} input.entries      the sealed list of works
 * @returns {{jury: string[], reserves: string[], assignments: Record<string, string[]>}}
 */
export async function drawJury({ secret, blockHash, judges, entries, jurySize, perEntry }) {
  const seed = await hmac(secret, `draw|${blockHash}`);
  const order = await shuffle([...judges].sort(byId), await hmac(seed, 'jury'));
  const jury = order.slice(0, jurySize);
  const reserves = order.slice(jurySize);
  const load = new Map(order.map((judge) => [judge.id, 0]));
  const assignments = {};

  for (const entry of await shuffle([...entries].sort(byId), await hmac(seed, 'entries'))) {
    const rankSeed = await hmac(seed, `entry|${entry.id}`);
    let chosen = await pick(entry, jury, load, rankSeed, perEntry);
    while (chosen.length < perEntry && reserves.length) {
      jury.push(reserves.shift()); // not enough judges without a conflict
      chosen = await pick(entry, jury, load, rankSeed, perEntry);
    }
    if (chosen.length < perEntry) {
      throw new Error('not enough independent judges in the registry');
    }
    for (const judge of chosen) load.set(judge.id, load.get(judge.id) + 1);
    assignments[entry.id] = chosen.map((judge) => judge.id).sort();
  }
  return {
    jury: jury.map((judge) => judge.id),
    reserves: reserves.map((judge) => judge.id),
    assignments,
  };
}

/** Least busy first, never from the entrant's region, never two from one organisation. */
async function pick(entry, jury, load, seed, count) {
  const free = (await shuffle(jury, seed)).filter((judge) => judge.region !== entry.region);
  free.sort((a, b) => load.get(a.id) - load.get(b.id));
  const chosen = [];
  for (const judge of free) {
    if (chosen.length === count) break;
    if (!chosen.some((other) => other.org === judge.org)) chosen.push(judge);
  }
  return chosen;
}

/** An appeal goes to a judge who has not seen the work and has no conflict. */
export async function drawAppealJudge({ secret, blockHash, judges, entry, assigned }) {
  const seed = await hmac(secret, `appeal|${blockHash}|${entry.id}`);
  const free = [...judges].sort(byId)
    .filter((judge) => judge.region !== entry.region && !assigned.includes(judge.id));
  if (!free.length) throw new Error('no independent judge left for the appeal');
  return (await shuffle(free, seed))[0].id;
}

// No 0/O, 1/I/L: codes may be read aloud in the jury room.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/**
 * Codes for every judge and work. No code is used twice in a contest, so two judges
 * who compare their lists cannot find the work they share.
 * @returns {Promise<Record<string, Record<string, string>>>} codes[judge][entry]
 */
export async function drawCodes({ secret, judges, entryIds }) {
  const codes = {};
  const used = new Set();
  for (const judge of [...judges].sort()) {
    codes[judge] = {};
    for (const entry of [...entryIds].sort()) {
      let code;
      for (let attempt = 0; !code || used.has(code); attempt++) {
        const below = randomSource(await hmac(secret, `code|${judge}|${entry}|${attempt}`));
        code = '';
        for (let i = 0; i < 4; i++) code += ALPHABET[await below(ALPHABET.length)];
      }
      used.add(code);
      codes[judge][entry] = code;
    }
  }
  return codes;
}

/**
 * Groups whose participants could not get enough independent judges, plus one spare
 * for appeals. An empty list means that every possible draw will succeed.
 */
export const shortGroups = ({ judges, groups, perEntry }) => groups.filter((group) => {
  const free = judges.filter((judge) => judge.region !== group);
  return free.length <= perEntry || new Set(free.map((judge) => judge.org)).size < perEntry;
});
