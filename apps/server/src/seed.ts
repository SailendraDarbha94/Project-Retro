/**
 * Demo data for LOCAL DEVELOPMENT ONLY. Run with `npm run seed`.
 * Creates the accounts below, a few friendships, news items, published community
 * levels, one level that waits for an admin's approval, and leaderboard scores. Safe to run
 * again: existing accounts are left alone.
 *
 * Never run this against a real deployment; these passwords are public. dev-only.ts stops the
 * script when the settings look like one, and must stay above the database import.
 */
import './env.ts';
import './dev-only.ts';
import { APP_NAME, GAMES } from '@retro/engine';
import { all, now, one, run } from './db.ts';
import { hashPassword, newId } from './util.ts';

export const DEMO_ACCOUNTS = [
  { username: 'admin', password: 'retro-admin-4821', display: 'Arcade Admin', admin: true, creator: true, bio: 'Keeps the cabinets running.' },
  { username: 'pixelpat', password: 'retro-maker-7310', display: 'Pixel Pat', admin: false, creator: true, bio: 'I build levels that are fair but mean. Tanks, mostly.' },
  { username: 'sam', password: 'retro-player-1954', display: 'Sam', admin: false, creator: false, bio: '' },
  { username: 'riya', password: 'retro-player-6602', display: 'Riya', admin: false, creator: false, bio: '' },
];

const ids: Record<string, string> = {};
for (const a of DEMO_ACCOUNTS) {
  const existing = one<{ id: string }>('SELECT id FROM users WHERE username = ?', a.username);
  if (existing) {
    ids[a.username] = existing.id;
    continue;
  }
  const id = newId();
  ids[a.username] = id;
  run('INSERT INTO users (id, username, pass_hash, display_name, bio, is_creator, is_admin, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, a.username, hashPassword(a.password), a.display, a.bio, a.creator ? 1 : 0, a.admin ? 1 : 0, now(), 0);
  // The demo creators have had a level approved, so what they publish is live at once. See review.ts.
  if (a.creator) run('INSERT INTO approved_creators (user_id, approved_at) VALUES (?, ?)', id, now());
  console.log(`created account ${a.username}`);
}

function befriend(a: string, b: string): void {
  for (const [x, y] of [[a, b], [b, a]]) {
    run("INSERT OR IGNORE INTO friends (user_id, friend_id, status, created_at) VALUES (?, ?, 'accepted', ?)", ids[x], ids[y], now());
  }
}
befriend('sam', 'riya');
befriend('sam', 'pixelpat');
// A pending request so the Social tab has something to accept.
run("INSERT OR IGNORE INTO friends (user_id, friend_id, status, created_at) VALUES (?, ?, 'pending', ?)", ids.admin, ids.sam, now());

if (!one('SELECT 1 FROM news')) {
  const items: [string, string, string, number][] = [
    ['announcement', `Welcome to ${APP_NAME}`, 'Grab a room code, call your friends and play. New games and community levels land here first.', 1],
    ['news', 'Level editor is open', 'Build your own levels on the creator site, test them in the browser, then publish them for everyone.', 0],
    ['promo', 'Creator spotlight: Pixel Pat', 'Three new Brick Brigade sectors this week. Find them under Community Levels.', 0],
  ];
  items.forEach(([kind, title, body, pinned], i) =>
    run('INSERT INTO news (kind, title, body, pinned, created_at) VALUES (?, ?, ?, ?, ?)', kind, title, body, pinned, now() - i * 3_600_000));
  console.log('added news');
}

// Sample levels and scores are added game by game, so running this again after new games
// are registered fills in just the ones that have none.
{
  let levels = 0;
  let scores = 0;
  GAMES.forEach((g, gi) => {
    if (!one('SELECT 1 FROM levels WHERE game = ? AND creator_id = ?', g.id, ids.pixelpat)) {
      for (let i = 0; i < 2; i++) {
        const n = gi * 2 + i;
        const lv = g.generate(1000 + n * 37, 2 + i);
        lv.name = `${['Pat', 'Midnight', 'Sunday', 'Tricky'][n % 4]} ${g.name.split(' ')[0]} ${i + 1}`;
        run("INSERT INTO levels (game, creator_id, name, data, status, featured, plays, likes, created_at, updated_at) VALUES (?, ?, ?, ?, 'published', ?, ?, ?, ?, ?)",
          g.id, ids.pixelpat, lv.name, JSON.stringify(lv), i === 0 ? 1 : 0, 12 + n * 3, 2 + (n % 5), now() - n * 7_200_000, now() - n * 7_200_000);
        levels++;
      }
    }
    if (!one('SELECT 1 FROM scores WHERE game = ? AND user_id IN (?, ?, ?)', g.id, ids.sam, ids.riya, ids.pixelpat)) {
      ([['sam', 4200], ['riya', 5100], ['pixelpat', 6900]] as const).forEach(([name, base], i) => {
        const n = gi * 3 + i;
        run('INSERT INTO scores (user_id, game, level_key, score, players, won, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          ids[name], g.id, 'b0', base + ((n * 371) % 900), 1 + (n % 2), 1, now() - n * 3_600_000);
        scores++;
      });
    }
  });
  console.log(`published ${levels} community levels, added ${scores} leaderboard scores`);
}

// A first level from someone who has not published before, so the admin's waiting list has something to decide.
if (!one('SELECT 1 FROM levels WHERE creator_id = ?', ids.riya)) {
  const lv = GAMES[0].generate(4242, 2);
  lv.name = "Riya's First Try";
  run("INSERT INTO levels (game, creator_id, name, data, status, asked_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)",
    GAMES[0].id, ids.riya, lv.name, JSON.stringify(lv), now(), now(), now());
  console.log('added one level that waits for approval');
}

console.log(`\nDemo accounts are listed in apps/server/src/seed.ts (${all('SELECT 1 FROM users').length} users in the database).`);
