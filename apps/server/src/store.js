import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS contests (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('live','recorded','trial')),
  stage TEXT NOT NULL,
  contest_key TEXT NOT NULL,
  public_data TEXT NOT NULL,   -- rules, judges, task
  private_data TEXT NOT NULL,  -- encrypted: keys, draw secret, codes, scores before the end
  created_at INTEGER NOT NULL,
  mailbox TEXT NOT NULL UNIQUE -- the only Zcash address this contest writes to
) STRICT;
CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  contest_id TEXT NOT NULL REFERENCES contests(id),
  token_hash TEXT NOT NULL UNIQUE,
  version INTEGER NOT NULL,
  file_hash TEXT NOT NULL,
  author_hash TEXT NOT NULL,
  nonce TEXT NOT NULL,
  seal TEXT NOT NULL UNIQUE,
  extension TEXT NOT NULL,
  author BLOB NOT NULL,        -- encrypted: name, region, nonce
  file BLOB NOT NULL           -- encrypted
) STRICT;
CREATE TABLE IF NOT EXISTS records (
  id INTEGER PRIMARY KEY,
  contest_id TEXT NOT NULL REFERENCES contests(id),
  type TEXT NOT NULL,
  subject TEXT NOT NULL,       -- the seal or hash inside the memo
  memo TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','mined')),
  txid TEXT,
  height INTEGER
) STRICT;
CREATE TABLE IF NOT EXISTS access (
  token_hash TEXT PRIMARY KEY, -- of the secret in a private link
  contest_id TEXT NOT NULL REFERENCES contests(id),
  role TEXT NOT NULL CHECK (role IN ('organiser','invite','judge')),
  subject TEXT NOT NULL        -- the judge, for an invitation or a judge's place
) STRICT;
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  contest_id TEXT NOT NULL REFERENCES contests(id),
  data BLOB NOT NULL           -- encrypted: the task, if it came as a file
) STRICT;
CREATE INDEX IF NOT EXISTS records_subject ON records(subject);
`;

/** Everything a simulated contest consists of. Only these columns are ever read from a visitor. */
const CARRIED = {
  contests: ['id', 'kind', 'stage', 'contest_key', 'public_data', 'private_data', 'created_at', 'mailbox'],
  entries: ['id', 'contest_id', 'token_hash', 'version', 'file_hash', 'author_hash', 'nonce', 'seal', 'extension', 'author', 'file'],
  records: ['id', 'contest_id', 'type', 'subject', 'memo', 'status', 'txid', 'height'],
  access: ['token_hash', 'contest_id', 'role', 'subject'],
  files: ['id', 'contest_id', 'data'],
};
const BLOBS = ['author', 'file', 'data'];

export const tokenHash = (token) => createHash('sha256').update(token).digest('hex');

export class Store {
  #key;
  constructor(path, keyHex) {
    if (!/^[0-9a-f]{64}$/.test(keyHex ?? '')) throw new Error('DATA_KEY must be 32 bytes of hex');
    this.#key = Buffer.from(keyHex, 'hex');
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA busy_timeout = 5000'); // tools/contest.js may write at the same time
    this.db.exec(SCHEMA);
  }

  /** AES-256-GCM, bound to its place in the database so rows cannot be swapped. */
  encrypt(data, place) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.#key, iv).setAAD(Buffer.from(place));
    const body = Buffer.concat([cipher.update(data), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]);
  }
  decrypt(blob, place) {
    const bytes = Buffer.from(blob);
    const cipher = createDecipheriv('aes-256-gcm', this.#key, bytes.subarray(0, 12))
      .setAAD(Buffer.from(place)).setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]);
  }

  transaction(run) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = run();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  get(sql, ...values) { return this.db.prepare(sql).get(...values); }
  all(sql, ...values) { return this.db.prepare(sql).all(...values); }
  run(sql, ...values) { return this.db.prepare(sql).run(...values); }

  /** The content as plain JSON, for a contest that the visitor's browser carries. */
  dump() {
    const rows = Object.fromEntries(Object.keys(CARRIED).map((table) => [table,
      this.all(`SELECT * FROM ${table} ORDER BY rowid`).map((row) => Object.fromEntries(Object.entries(row).map(
        ([name, value]) => [name, BLOBS.includes(name) ? Buffer.from(value).toString('base64') : value])))]));
    return { key: this.#key.toString('hex'), rows };
  }
  load(rows) {
    this.transaction(() => {
      for (const [table, columns] of Object.entries(CARRIED)) {
        const insert = this.db.prepare(`INSERT INTO ${table} (${columns}) VALUES (${columns.map(() => '?')})`);
        for (const row of rows[table]) {
          insert.run(...columns.map((name) => (BLOBS.includes(name) ? Buffer.from(row[name], 'base64') : row[name])));
        }
      }
    });
  }

  addRecord(contestId, type, subject, memo) {
    this.run('INSERT INTO records (contest_id, type, subject, memo) VALUES (?, ?, ?, ?)',
      contestId, type, subject, memo);
  }
  close() { this.db.close(); }
}
