/** SQLite storage. One file, under apps/server/data unless DB_FILE names another; schema is created on first run. */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { dbFile } from './db-file.ts';

const file = dbFile();

function open(): DatabaseSync {
  try {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    return new DatabaseSync(file);
  } catch (e) {
    // SQLite's own words for this ("unable to open database file") name neither the file nor the usual cause.
    throw new Error(`Cannot open the database at ${file}. Its folder must be writable by the user the server runs as.`, { cause: e });
  }
}

export const db = open();
// secure_delete: what a player deletes is overwritten in the file, not just marked as free space.
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;');

/** A report is about one level or one player. It outlives the account of whoever sent it. */
const REPORTS = `(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  level_id INTEGER REFERENCES levels(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  seen_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  CHECK ((level_id IS NULL) != (user_id IS NULL))
)`;

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  avatar TEXT NOT NULL DEFAULT '',
  accent TEXT NOT NULL DEFAULT '#f2c14e',
  links TEXT NOT NULL DEFAULT '[]',
  is_guest INTEGER NOT NULL DEFAULT 0,
  is_creator INTEGER NOT NULL DEFAULT 0,
  is_admin INTEGER NOT NULL DEFAULT 0,
  banned INTEGER NOT NULL DEFAULT 0,
  last_seen INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  terms_at INTEGER NOT NULL DEFAULT 0,
  email TEXT NOT NULL DEFAULT '',
  email_confirmed_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mail_links (
  hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mail_links_user ON mail_links(user_id);
CREATE TABLE IF NOT EXISTS friends (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend_id)
);
CREATE TABLE IF NOT EXISTS invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  game TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS approved_creators (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  approved_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS levels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game TEXT NOT NULL,
  creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  featured INTEGER NOT NULL DEFAULT 0,
  plays INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  asked_at INTEGER NOT NULL DEFAULT 0,
  review_note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS levels_game ON levels(game, status);
CREATE TABLE IF NOT EXISTS level_likes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level_id INTEGER NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, level_id)
);
CREATE INDEX IF NOT EXISTS level_likes_level ON level_likes(level_id);
CREATE TABLE IF NOT EXISTS level_plays (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level_id INTEGER NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
  first_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, level_id)
);
CREATE INDEX IF NOT EXISTS level_plays_level ON level_plays(level_id, last_at);
CREATE TABLE IF NOT EXISTS level_saves (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  level_id INTEGER NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, level_id)
);
CREATE INDEX IF NOT EXISTS level_saves_level ON level_saves(level_id);
CREATE TABLE IF NOT EXISTS bookmarks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, game)
);
CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game TEXT NOT NULL,
  level_key TEXT NOT NULL,
  score INTEGER NOT NULL,
  players INTEGER NOT NULL,
  won INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS scores_game ON scores(game, score DESC);
CREATE TABLE IF NOT EXISTS news (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL DEFAULT 'news',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  is_public INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reports ${REPORTS};
CREATE TABLE IF NOT EXISTS blocks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, blocked_id)
);
CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks(blocked_id);
CREATE TABLE IF NOT EXISTS ai_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  micros INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ai_usage_time ON ai_usage(created_at);
CREATE INDEX IF NOT EXISTS ai_usage_user ON ai_usage(user_id, created_at);
CREATE TABLE IF NOT EXISTS day_totals (
  day INTEGER NOT NULL,
  what TEXT NOT NULL,
  game TEXT NOT NULL DEFAULT '',
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, what, game)
) WITHOUT ROWID;
`);
// day_totals holds the numbers behind the admin pages' Analytics tab: one number for a day, for one thing
// that is counted and, where it is counted per game, for one game. No row names a player. See stats.ts.

// A new creator's first level waits for an admin's approval: see review.ts. A database from before that rule
// gets the two columns a waiting or refused level needs, and whoever had a level published by then is
// approved, so that nobody who was already publishing is sent back to wait.
const levelCols = db.prepare('PRAGMA table_info(levels)').all() as { name: string }[];
if (!levelCols.some((c) => c.name === 'asked_at')) {
  tx(() =>
    db.exec(`
      ALTER TABLE levels ADD COLUMN asked_at INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE levels ADD COLUMN review_note TEXT NOT NULL DEFAULT '';
      INSERT OR IGNORE INTO approved_creators (user_id, approved_at) SELECT DISTINCT creator_id, ${Date.now()} FROM levels WHERE status = 'published';
    `));
}

// Columns added after the first schema.
const userCols = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
// Where a creator can be given money: the sites they picked and their name on each. See support.ts.
if (!userCols.some((c) => c.name === 'support')) db.exec("ALTER TABLE users ADD COLUMN support TEXT NOT NULL DEFAULT '[]'");
// Tips once went through a PayPal checkout started by this server, which kept each creator's PayPal email
// address and a list of the tips. Tips are plain links to the creator's own page now, so neither is needed
// and both are erased from a database that still has them.
if (userCols.some((c) => c.name === 'paypal_email')) db.exec('ALTER TABLE users DROP COLUMN paypal_email');
db.exec('DROP TABLE IF EXISTS payments');
// When the profile agreed to the terms. Profiles from before this was recorded keep 0: see agreedToTerms in auth.ts.
if (!userCols.some((c) => c.name === 'terms_at')) db.exec('ALTER TABLE users ADD COLUMN terms_at INTEGER NOT NULL DEFAULT 0');
// How a creator set up their public page: the band's pattern, the order of their levels, and the level kept first (0 for none).
if (!userCols.some((c) => c.name === 'banner')) db.exec("ALTER TABLE users ADD COLUMN banner TEXT NOT NULL DEFAULT 'plain'");
if (!userCols.some((c) => c.name === 'level_order')) db.exec("ALTER TABLE users ADD COLUMN level_order TEXT NOT NULL DEFAULT 'popular'");
if (!userCols.some((c) => c.name === 'pinned_level')) db.exec('ALTER TABLE users ADD COLUMN pinned_level INTEGER NOT NULL DEFAULT 0');
// An address to send a password reset link to, if the player gave one, and when they confirmed that it is theirs. See recovery.ts.
if (!userCols.some((c) => c.name === 'email')) db.exec("ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''");
if (!userCols.some((c) => c.name === 'email_confirmed_at')) db.exec('ALTER TABLE users ADD COLUMN email_confirmed_at INTEGER NOT NULL DEFAULT 0');
// Most profiles have no address, so only the ones that do are listed.
db.exec("CREATE INDEX IF NOT EXISTS users_email ON users(email) WHERE email != ''");

// Reports were about levels only at first. SQLite cannot loosen a column, so the table is copied into its new shape.
const reportCols = db.prepare('PRAGMA table_info(reports)').all() as { name: string }[];
if (!reportCols.some((c) => c.name === 'user_id')) {
  tx(() =>
    db.exec(`
      CREATE TABLE reports_new ${REPORTS};
      INSERT INTO reports_new (id, level_id, reporter_id, reason, status, created_at) SELECT id, level_id, reporter_id, reason, status, created_at FROM reports;
      DROP TABLE reports;
      ALTER TABLE reports_new RENAME TO reports;
    `));
}

// When a level was liked, so that the gallery can tell what is popular now. Likes from before this was recorded keep 0.
const likeCols = db.prepare('PRAGMA table_info(level_likes)').all() as { name: string }[];
if (!likeCols.some((c) => c.name === 'created_at')) db.exec('ALTER TABLE level_likes ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0');

/** Run several changes as one: either all of them happen or none do. */
export function tx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

type Param = string | number | null;

/** First row or undefined. */
export function one<T = any>(sql: string, ...params: Param[]): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

export function all<T = any>(sql: string, ...params: Param[]): T[] {
  return db.prepare(sql).all(...params) as T[];
}

export function run(sql: string, ...params: Param[]): { changes: number; id: number } {
  const r = db.prepare(sql).run(...params);
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
}

export const now = () => Date.now();
