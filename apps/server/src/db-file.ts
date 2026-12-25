/** Where the database lives: the file named by DB_FILE, or apps/server/data/retro.db. */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = join(dirname(fileURLToPath(import.meta.url)), '..');

export function dbFile(): string {
  // An empty DB_FILE counts as unset: SQLite would take an empty name as a database to throw away on exit.
  const named = process.env.DB_FILE?.trim();
  if (!named) return join(serverDir, 'data', 'retro.db');
  // A relative name is taken from apps/server wherever the command was started, so the server and the
  // backup command always mean the same file.
  return named === ':memory:' ? named : resolve(serverDir, named);
}
