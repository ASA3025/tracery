/**
 * SQLite via Node's built-in node:sqlite. One file, no extra service.
 * Fine for launch on a single small server with a persistent volume;
 * swap for Postgres when there are several server instances.
 */
import { createHmac } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { config } from './config.js';
import type { PlanId } from './plans.js';

export type User = {
  id: string;
  install_id: string | null;
  apple_sub: string | null;
  google_sub: string | null;
  email: string | null;
  /** Verified email from the last Apple/Google sign-in (not unique; used to recognise testers). */
  identity_email: string | null;
  password_hash: string | null;
  reset_code_hash: string | null;
  reset_expires: string | null;
  artist_name: string | null;
  studio: string | null;
  plan: PlanId | null;
  credits_left: number;
  credits_total: number;
  /** Bought top-ups still unused. Kept apart from the monthly allowance because paid credits never expire. */
  topup_left: number;
  free_left: number;
  /**
   * 1 on a guest whose free count says nothing about the next person to sign up here: it started with none
   * because this phone had its trial, or its stencils went to another account. They get their own trial.
   */
  trial_withheld: number;
  period_end: string | null;
  /** When the store billed the paid month last handled (ms). Each paid month refills the allowance once. Kept after a plan ends. */
  period_start: number | null;
  /** The store's transaction for that month, when known. See `paidMonths`. */
  period_tx: string | null;
  created_at: string;
};

export type StencilRow = {
  id: string;
  user_id: string;
  engine: 'ai' | 'tracer';
  style: string;
  weight: string;
  portrait: number;
  width: number;
  height: number;
  created_at: string;
};

let db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (db) return db;
  if (config.dbPath !== ':memory:') mkdirSync(dirname(config.dbPath), { recursive: true });
  db = new DatabaseSync(config.dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      install_id TEXT UNIQUE,
      apple_sub TEXT UNIQUE,
      google_sub TEXT UNIQUE,
      artist_name TEXT,
      studio TEXT,
      plan TEXT,
      credits_left INTEGER NOT NULL DEFAULT 0,
      credits_total INTEGER NOT NULL DEFAULT 0,
      free_left INTEGER NOT NULL,
      period_end TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS stencils (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      engine TEXT NOT NULL,
      style TEXT NOT NULL,
      weight TEXT NOT NULL,
      portrait INTEGER NOT NULL,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS stencils_user ON stencils(user_id);
    CREATE TABLE IF NOT EXISTS topups (
      transaction_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      received_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS waitlist_claims (
      email TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      claimed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS signup_codes (
      email TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS library (
      user_id TEXT NOT NULL,
      id TEXT NOT NULL,
      meta TEXT NOT NULL,
      files TEXT NOT NULL DEFAULT '[]',
      deleted INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, id)
    );
    CREATE TABLE IF NOT EXISTS library_collections (
      user_id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      received_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS paid_months (
      transaction_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      credits_left INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS trial_phones (
      install_id TEXT PRIMARY KEY
    );
    CREATE TABLE IF NOT EXISTS trial_people (
      key TEXT PRIMARY KEY,
      free_left INTEGER NOT NULL
    );
  `);
  migrate(db);
  return db;
}

/** Columns added after launch: add them to databases created before they existed. */
export function migrate(db: DatabaseSync) {
  const cols = new Set((db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name));
  for (const name of ['email', 'password_hash', 'reset_code_hash', 'reset_expires', 'identity_email']) {
    if (!cols.has(name)) db.exec(`ALTER TABLE users ADD COLUMN ${name} TEXT`);
  }
  if (!cols.has('topup_left')) db.exec('ALTER TABLE users ADD COLUMN topup_left INTEGER NOT NULL DEFAULT 0');
  if (!cols.has('period_start')) db.exec('ALTER TABLE users ADD COLUMN period_start INTEGER');
  if (!cols.has('period_tx')) db.exec('ALTER TABLE users ADD COLUMN period_tx TEXT');
  const months = new Set((db.prepare('PRAGMA table_info(paid_months)').all() as { name: string }[]).map((c) => c.name));
  if (months.size && !months.has('subscription_id')) db.exec('ALTER TABLE paid_months ADD COLUMN subscription_id TEXT');
  if (!cols.has('trial_withheld')) {
    db.exec('ALTER TABLE users ADD COLUMN trial_withheld INTEGER NOT NULL DEFAULT 0');
    // None left but never made a stencil: started with none. Accounts should have had their own trial;
    // guests stay without one until they sign up.
    const neverHadTrial = 'free_left = 0 AND id NOT IN (SELECT user_id FROM stencils)';
    const signedUp = '(apple_sub IS NOT NULL OR google_sub IS NOT NULL OR email IS NOT NULL)';
    db.prepare(`UPDATE users SET free_left = ? WHERE ${neverHadTrial} AND ${signedUp}`).run(config.freeAiStencils);
    db.exec(`UPDATE users SET trial_withheld = 1 WHERE ${neverHadTrial} AND NOT ${signedUp}`);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(email)');
  // Phones from before they were remembered.
  db.exec('INSERT OR IGNORE INTO trial_phones (install_id) SELECT install_id FROM users WHERE install_id IS NOT NULL');
}

/** For tests: start from an empty database. */
export function resetDb() {
  db?.close();
  db = null;
}

export const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

export const users = {
  get: (id: string) => getDb().prepare('SELECT * FROM users WHERE id = ?').get(id) as User | undefined,
  byInstall: (installId: string) => getDb().prepare('SELECT * FROM users WHERE install_id = ?').get(installId) as User | undefined,
  byApple: (sub: string) => getDb().prepare('SELECT * FROM users WHERE apple_sub = ?').get(sub) as User | undefined,
  byGoogle: (sub: string) => getDb().prepare('SELECT * FROM users WHERE google_sub = ?').get(sub) as User | undefined,
  byEmail: (email: string) => getDb().prepare('SELECT * FROM users WHERE email = ?').get(email) as User | undefined,
  /**
   * The Apple/Google account whose verified address this is, if it has no email sign-in of its own. Someone
   * with both an Apple and a Google account gets the paid one, then the newest.
   */
  byIdentityEmail: (email: string) =>
    getDb()
      .prepare("SELECT * FROM users WHERE identity_email = ? AND email IS NULL ORDER BY plan IS NULL, created_at DESC, id DESC LIMIT 1")
      .get(email) as User | undefined,
  create(fields: Partial<User>): User {
    const id = newId('usr');
    getDb()
      .prepare('INSERT INTO users (id, install_id, apple_sub, google_sub, artist_name, free_left) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, fields.install_id ?? null, fields.apple_sub ?? null, fields.google_sub ?? null, fields.artist_name ?? null, config.freeAiStencils);
    if (fields.install_id) trials.rememberPhone(fields.install_id);
    return users.get(id)!;
  },
  update(id: string, fields: Partial<Omit<User, 'id' | 'created_at'>>): User {
    const keys = Object.keys(fields) as (keyof typeof fields)[];
    if (keys.length) {
      const sql = `UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`;
      getDb().prepare(sql).run(...keys.map((k) => fields[k] ?? null), id);
    }
    return users.get(id)!;
  },
  delete: (id: string) => {
    const d = getDb();
    const user = users.get(id);
    if (user) trials.rememberPerson(user);
    if (user?.plan && user.period_tx) paidMonths.save(user.period_tx, user.id, user.credits_left);
    d.prepare('DELETE FROM library WHERE user_id = ?').run(id);
    d.prepare('DELETE FROM library_collections WHERE user_id = ?').run(id);
    d.prepare('DELETE FROM users WHERE id = ?').run(id);
  },
  /** Gives this phone back to a plain guest account (after the artist signed out of their real one). */
  detachInstall: (id: string) => getDb().prepare('UPDATE users SET install_id = NULL WHERE id = ?').run(id),
};

/** Has the artist signed in with Apple, Google or email (not just a guest on one phone)? */
export const hasIdentity = (u: User) => Boolean(u.apple_sub || u.google_sub || u.email);

/** The ways one person can be recognised if they sign up again. */
export type Identities = Partial<Pick<User, 'email' | 'identity_email' | 'apple_sub' | 'google_sub'>>;

/** Scrambled with our secret, so a deleted account leaves no readable email or id behind. */
const personKeys = (who: Identities) =>
  [
    ...new Set([who.email, who.identity_email].filter(Boolean).map((email) => `email:${email}`)),
    who.apple_sub && `apple:${who.apple_sub}`,
    who.google_sub && `google:${who.google_sub}`,
  ]
    .filter((v): v is string => Boolean(v))
    .map((v) => createHmac('sha256', config.sessionSecret).update(`trial:${v}`).digest('hex'));

/**
 * Who already had the free stencils. Outlives accounts, so deleting one and starting again on the
 * same phone, or with the same email, Apple or Google account, doesn't refill them.
 */
export const trials = {
  phoneHadOne: (installId: string) => getDb().prepare('SELECT 1 FROM trial_phones WHERE install_id = ?').get(installId) !== undefined,
  rememberPhone: (installId: string) => {
    getDb().prepare('INSERT OR IGNORE INTO trial_phones (install_id) VALUES (?)').run(installId);
  },
  /** On deleting an account: keeps what was left of its trial (a waitlist bonus isn't part of it). */
  rememberPerson(user: User) {
    const left = Math.min(user.free_left, config.freeAiStencils);
    const save = getDb().prepare(
      'INSERT INTO trial_people (key, free_left) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET free_left = MIN(free_left, excluded.free_left)',
    );
    for (const key of personKeys(user)) save.run(key, left);
  },
  /** Free stencils a new account starts with: the full trial, or what was left when they deleted their last one. */
  forNewAccount(who: Identities): number {
    const find = getDb().prepare('SELECT free_left FROM trial_people WHERE key = ?');
    const left = personKeys(who).map((key) => (find.get(key) as { free_left: number } | undefined)?.free_left ?? config.freeAiStencils);
    return Math.min(config.freeAiStencils, ...left);
  },
};

export type LibraryRow = { id: string; meta: string; files: string; deleted: number; updated_at: number };

/**
 * The artist's library backup: one row per stencil (the app's own JSON, minus local file paths)
 * plus the names of the files stored for it. Deleted stencils stay as tombstones so other
 * phones learn about the delete.
 */
export const library = {
  list: (userId: string) =>
    getDb().prepare('SELECT id, meta, files, deleted, updated_at FROM library WHERE user_id = ? ORDER BY updated_at').all(userId) as LibraryRow[],
  get: (userId: string, id: string) =>
    getDb().prepare('SELECT id, meta, files, deleted, updated_at FROM library WHERE user_id = ? AND id = ?').get(userId, id) as LibraryRow | undefined,
  count: (userId: string) =>
    Number((getDb().prepare('SELECT COUNT(*) AS n FROM library WHERE user_id = ? AND deleted = 0').get(userId) as { n: number }).n),
  /** Saves the stencil's details; returns the new updated time. */
  put(userId: string, id: string, meta: string): number {
    const now = Date.now();
    getDb()
      .prepare(
        `INSERT INTO library (user_id, id, meta, files, deleted, updated_at) VALUES (?, ?, ?, '[]', 0, ?)
         ON CONFLICT (user_id, id) DO UPDATE SET meta = excluded.meta, deleted = 0, updated_at = excluded.updated_at`,
      )
      .run(userId, id, meta, now);
    return now;
  },
  setFiles(userId: string, id: string, files: string[]): number {
    const now = Date.now();
    getDb().prepare('UPDATE library SET files = ?, updated_at = ? WHERE user_id = ? AND id = ?').run(JSON.stringify(files), now, userId, id);
    return now;
  },
  remove(userId: string, id: string): number {
    const now = Date.now();
    getDb()
      .prepare(
        `INSERT INTO library (user_id, id, meta, files, deleted, updated_at) VALUES (?, ?, '{}', '[]', 1, ?)
         ON CONFLICT (user_id, id) DO UPDATE SET meta = '{}', files = '[]', deleted = 1, updated_at = excluded.updated_at`,
      )
      .run(userId, id, now);
    return now;
  },
  collections: (userId: string) =>
    getDb().prepare('SELECT data, updated_at FROM library_collections WHERE user_id = ?').get(userId) as { data: string; updated_at: number } | undefined,
  putCollections(userId: string, data: string): number {
    const now = Date.now();
    getDb()
      .prepare('INSERT INTO library_collections (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at')
      .run(userId, data, now);
    return now;
  },
};

/**
 * Gives a waitlist email its one-off bonus of free AI stencils. Each email is claimed once, ever:
 * the claim outlives the account, so deleting and re-creating an account doesn't refill it.
 */
export function claimWaitlist(user: User, email: string | null | undefined): User {
  if (!email || !config.waitlistEmails.has(email) || config.waitlistBonus <= 0) return user;
  const done = getDb().prepare('INSERT OR IGNORE INTO waitlist_claims (email, user_id) VALUES (?, ?)').run(email, user.id);
  if (!done.changes) return user;
  return users.update(user.id, { free_left: user.free_left + config.waitlistBonus });
}

/** Codes emailed to people signing up, before they have an account. A new code replaces the last one. */
export const signupCodes = {
  save(email: string, codeHash: string, expiresAt: number) {
    getDb().prepare('DELETE FROM signup_codes WHERE expires_at <= ?').run(Date.now());
    getDb().prepare('INSERT OR REPLACE INTO signup_codes (email, code_hash, expires_at) VALUES (?, ?, ?)').run(email, codeHash, expiresAt);
  },
  /** The live code's hash, or null if there is none or it has expired. */
  hash: (email: string) =>
    (getDb().prepare('SELECT code_hash FROM signup_codes WHERE email = ? AND expires_at > ?').get(email, Date.now()) as { code_hash: string } | undefined)?.code_hash ?? null,
  /** Uses a code up. False if another request got there first. */
  take: (email: string, codeHash: string) => getDb().prepare('DELETE FROM signup_codes WHERE email = ? AND code_hash = ?').run(email, codeHash).changes > 0,
};

export const stencils = {
  get: (id: string) => getDb().prepare('SELECT * FROM stencils WHERE id = ?').get(id) as StencilRow | undefined,
  insert(row: Omit<StencilRow, 'created_at'>) {
    getDb()
      .prepare('INSERT INTO stencils (id, user_id, engine, style, weight, portrait, width, height) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(row.id, row.user_id, row.engine, row.style, row.weight, row.portrait, row.width, row.height);
  },
  /** Hands a stencil to another account (a guest signing in to an account they already have). */
  setUser: (id: string, userId: string) => getDb().prepare('UPDATE stencils SET user_id = ? WHERE id = ?').run(userId, id),
  remove: (id: string) => getDb().prepare('DELETE FROM stencils WHERE id = ?').run(id),
  forUser: (userId: string) => getDb().prepare('SELECT id FROM stencils WHERE user_id = ?').all(userId) as { id: string }[],
};

/**
 * Which account has each paid month's allowance. A subscription belongs to the Apple or Google account, so it can
 * move between Tracery accounts; its stencils then move with it, instead of every account getting a full set.
 * `credits_left` is what remained when the last account let go of it (it is only current then).
 */
export const paidMonths = {
  get: (tx: string) =>
    getDb().prepare('SELECT user_id, credits_left FROM paid_months WHERE transaction_id = ?').get(tx) as { user_id: string; credits_left: number } | undefined,
  save(tx: string, userId: string, creditsLeft: number) {
    getDb()
      .prepare(
        `INSERT INTO paid_months (transaction_id, user_id, credits_left) VALUES (?, ?, ?)
         ON CONFLICT (transaction_id) DO UPDATE SET user_id = excluded.user_id, credits_left = excluded.credits_left`,
      )
      .run(tx, userId, creditsLeft);
  },
  /** Notes which subscription a month belongs to: the store's first transaction, the same for every renewal and upgrade. */
  setSubscription: (tx: string, subscriptionId: string) =>
    void getDb().prepare('UPDATE paid_months SET subscription_id = ? WHERE transaction_id = ?').run(subscriptionId, tx),
  /** Other accounts still on a month of this subscription. */
  othersOn: (subscriptionId: string, userId: string) =>
    getDb()
      .prepare('SELECT u.* FROM users u JOIN paid_months m ON m.transaction_id = u.period_tx AND m.user_id = u.id WHERE m.subscription_id = ? AND u.id <> ? AND u.plan IS NOT NULL')
      .all(subscriptionId, userId) as User[],
};

/** Returns false if this webhook event was already processed. */
export function markEventOnce(id: string): boolean {
  const res = getDb().prepare('INSERT OR IGNORE INTO webhook_events (id) VALUES (?)').run(id);
  return Number(res.changes) > 0;
}

/** Lets RevenueCat send an event again after we failed to handle it. */
export const forgetEvent = (id: string) => void getDb().prepare('DELETE FROM webhook_events WHERE id = ?').run(id);

/** Records a top-up store transaction; false if it was already credited (webhook and sync both see it). */
export function markTopUpOnce(transactionId: string, userId: string): boolean {
  const res = getDb().prepare('INSERT OR IGNORE INTO topups (transaction_id, user_id) VALUES (?, ?)').run(transactionId, userId);
  return Number(res.changes) > 0;
}
