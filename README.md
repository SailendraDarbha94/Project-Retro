# Project Retro

Original 8-bit party games you play with friends from anywhere: one player opens a room, shares the
four-letter code, and up to four people are in the same match. A phone app for players, a website for
creators, and one shared rules engine so every device runs exactly the same game.

## What is in here

| Folder | What it is |
|---|---|
| `packages/engine` | The games and everything they share: fixed 60 Hz simulation, seeded randomness, sprites as text grids, bitmap font, level validation and generators, netcode (server-authoritative with client prediction). |
| `packages/runtime` | The play screen: a canvas page with touch controls, lobby, results and sound. The phone app shows it in a web view; the level editor uses it for test play. |
| `apps/server` | Accounts, friends, invites, rooms over WebSocket, levels, leaderboards, news, AI generators, PayPal tips, admin API. SQLite file database, no external services needed. |
| `apps/web` | Creator website: level editor, pixel sprite editor, AI generators, creator pages with tips, admin dashboard. Games are not playable here beyond the editor's test play and a bots-only demo on the landing page. |
| `apps/mobile` | The player app (Expo / React Native): Home, Profile, Gallery and Social tabs, plus the room screen. |
| `tools` | `shot.ts` renders any game to PNG for checking; `appicon.ts` draws the app icon set. |

## The games

All ten are original designs with original pixel art (defined as text in each game file). No assets
are downloaded or taken from other games.

| Id | Name | Kind |
|---|---|---|
| `tanks` | Brick Brigade | Co-op tank defence |
| `swarm` | Nova Swarm | Co-op fixed shooter |
| `boom` | Boom Room | Versus bomb arena |
| `neon` | Neon Trails | Versus light-trail arena |
| `island` | Coconut Run | Co-op platformer |
| `bounce` | Bounce Heist | Co-op multi-floor chase |
| `lift` | Lift Agent | Co-op vertical infiltration |
| `racer` | Turbo Lane | Versus top-down racer |
| `rift` | Rift Raiders | Co-op run-and-gun |
| `bigtop` | Big Top Dash | Versus circus stunt race |

A game is one file in `packages/engine/src/games/` exporting a `GameDef`, registered in
`packages/engine/src/index.ts`. Levels are plain text grids, which is what the editor, the
generators and the AI all read and write.

## Run it

Needs Node 22 or newer.

```bash
npm install
```

```bash
npm run build:runtime
```

```bash
npm run seed
```

```bash
npm run server
```

```bash
npm run web
```

The server is on http://localhost:4000 and the creator site on http://localhost:5173. `npm run seed`
adds demo accounts (listed in `apps/server/src/seed.ts`), sample levels, scores and news; it is safe
to run again.

### The phone app

The app has its own install because React Native pins its own toolchain.

```bash
npm --prefix apps/mobile install
```

```bash
npm --prefix apps/mobile run ios
```

That starts the bundler and opens the app in Expo Go on the iOS simulator (`run android` for an
Android emulator). On a real phone, install Expo Go, run `npm run mobile` and scan the QR code; the
phone must be on the same network as this computer. In development the app finds the game server on
the computer running the bundler. For a hosted server set `EXPO_PUBLIC_API_URL` (and
`EXPO_PUBLIC_WEB_URL` for the creator site link).

The app opens as a guest straight away; Profile has "Save my account" to keep friends and scores.

Everything the app uses ships inside Expo Go, so no native build is needed while developing. For a
standalone app use EAS Build, or `npm --prefix apps/mobile run build:ios` locally. The local build
needs a newer Xcode than 26.2: with Swift 6.2.3 it stops in `expo-modules-jsi` (Expo SDK 58) with
`sending 'slot' risks causing data races`.

## Optional services

Copy `apps/server/.env.example` to `apps/server/.env`.

- **AI generators** (levels from a description, sprites from a description) call Claude. Sign in with
  `ant auth login`, or set `ANTHROPIC_API_KEY`. Without either, the same buttons use the built-in
  procedural generators and say so.
- **Creator tips** go through PayPal checkout, from the supporter straight to the creator's PayPal
  address; the platform never holds the money. Set `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET`
  (sandbox by default, `PAYPAL_ENV=live` for real payments). Without them, tipping is switched off.

## Checks

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm --prefix apps/mobile run typecheck
```

`npm test` plays every game with computer players and checks determinism, state size, level
validation and the generators. To look at a game without running anything:

```bash
npx tsx tools/shot.ts --file packages/engine/src/games/swarm.ts --players 2 --bot --at 60,600 --out shot.png
```

## Before going live

- Set `NODE_ENV=production` and `WEB_ORIGIN` to the creator site's address. `npm run seed` then refuses to
  run, so the demo accounts (one is an admin, and the passwords are public) cannot be created there. It
  cannot tell a server with neither set from a development machine. Start with a fresh database too: one
  that was seeded during development already has those accounts.
- Serve everything over HTTPS; the app allows plain HTTP to local addresses for development only.
- Put the server behind a process manager and back up `apps/server/data/`.
- Rate limits and sessions are in memory or SQLite; one server process is assumed.
- Friend and invite updates reach the app by polling every few seconds; push notifications are not set up.
- Difficulty and level length were tuned against the computer players only. Play each game with people and adjust.
- The app has been run on the iOS simulator in Expo Go. Android and real phones have not been tried yet.
