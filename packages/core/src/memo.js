// The records written to Zcash: one printable ASCII line of at most 512 bytes.

import { sign, verifySignature } from './crypto.js';

const HASH = /^[0-9a-f]{64}$/;
const ID = /^[0-9a-f]{8}$/;
const COUNT = /^(0|[1-9][0-9]{0,5})$/;

/** Field patterns that follow "ADIL1 <TYPE> <contest>" for each record. */
const FIELDS = {
  RULES: { hash: HASH },
  TASK: { seal: HASH },
  ENTRY: { entry: ID, version: COUNT, seal: HASH },
  CLOSE: { count: COUNT, hash: HASH },
  BALLOT: { judge: ID, seal: HASH },
  APPEALS: { hash: HASH },
  REQUEST: { seal: HASH },
  FIX: { judge: ID, seal: HASH },
  RESULT: { hash: HASH },
};

/** Records signed by a judge. All others are signed with the contest key. */
export const JUDGE_RECORDS = new Set(['BALLOT', 'FIX']);

export const MAX_MEMO_BYTES = 512;

function body(type, contest, values) {
  const fields = FIELDS[type];
  if (!fields) throw new Error(`unknown record ${type}`);
  if (!/^[0-9a-f]{16}$/.test(contest)) throw new Error('invalid contest id');
  const parts = Object.entries(fields).map(([name, pattern]) => {
    const value = String(values[name]);
    if (!pattern.test(value)) throw new Error(`invalid ${name} in ${type}`);
    return value;
  });
  return ['ADIL1', type, contest, ...parts].join(' ');
}

export async function createMemo(type, contest, values, privateKey) {
  const text = body(type, contest, values);
  const memo = `${text} ${await sign(privateKey, text)}`;
  if (memo.length > MAX_MEMO_BYTES) throw new Error('memo is too long');
  return memo;
}

/** Returns null for anything that is not a well-formed record. */
export function parseMemo(memo) {
  if (typeof memo !== 'string' || memo.length > MAX_MEMO_BYTES) return null;
  const parts = memo.replace(/\0+$/, '').split(' ');
  const [magic, type, contest] = parts;
  if (magic !== 'ADIL1' || !Object.hasOwn(FIELDS, type)) return null;
  const names = Object.keys(FIELDS[type]);
  if (parts.length !== names.length + 4) return null;
  const values = Object.fromEntries(names.map((name, i) => [name, parts[i + 3]]));
  try {
    const signed = body(type, contest, values);
    return { type, contest, ...values, signed, signature: parts.at(-1) };
  } catch {
    return null;
  }
}

export const isSignedBy = (record, publicKey) =>
  verifySignature(publicKey, record.signed, record.signature);
