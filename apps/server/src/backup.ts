/**
 * Copies the live database to a new file while the server keeps running.
 * Run with `npm run backup -w @retro/server -- <file>`.
 *
 * The copy is made with SQLite's VACUUM INTO: it holds everything saved up to the moment it starts and
 * nothing half-written, which copying the database file by hand cannot promise.
 */
import './env.ts';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { dbFile } from './db-file.ts';

/** Write a consistent copy of the database at `from` to `to`, which must not exist yet. */
export function backup(from: string, to: string): void {
  if (from === ':memory:') throw new Error('DB_FILE is :memory:, so there is no database file to copy.');
  if (!existsSync(from)) throw new Error(`There is no database at ${from}.`);
  if (existsSync(to)) throw new Error(`${to} already exists. Choose a new name; a backup is never written over another file.`);
  // Read-only, so nothing this script does can change the live database.
  const db = new DatabaseSync(from, { readOnly: true });
  try {
    db.prepare('VACUUM INTO ?').run(to);
  } finally {
    db.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [name, ...rest] = process.argv.slice(2);
  if (!name || rest.length) {
    console.error('Usage: npm run backup -w @retro/server -- <file>');
    process.exit(1);
  }
  // npm runs the script from apps/server; a relative name is meant from where the command was typed.
  const to = resolve(process.env.INIT_CWD || process.cwd(), name);
  try {
    backup(dbFile(), to);
  } catch (e) {
    console.error(`No backup was made. ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
  console.log(`Backup written to ${to}`);
}
