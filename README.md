# Project Retro

Original 8-bit party games you play with friends from anywhere: one player opens a room, shares the
four-letter code, and up to four people are in the same match. A phone app for players, a website that
promotes the app and can open a studio for creators, and one shared rules engine so every device runs
exactly the same game.

## The name

The app is called **Yaar Code**: "yaar" is Hindi and Urdu for a friend, and a room is joined with a code
from one. Project Retro is the working title. This repository, its packages and its settings files keep
it, and players never see it.

- **In one place.** `packages/engine/src/name.ts` holds the name (`APP_NAME`), and the app, the website,
  the play page and the emails read it from there. Three files cannot, and spell it out themselves:
  `apps/mobile/app.json` (the name under the app's icon, and the sentence that asks for the microphone),
  `apps/web/index.html` and `packages/runtime/src/index.html`. `npm test` fails while one of them says
  something else.
- **How it is drawn.** YAAR in the games' own letters, then CODE as four tiles, the way a room's
  four-letter code is shown. It is one colour and the tiles' letters are holes, so it sits on any
  background. The pixels are `WORDMARK_ROWS` in the same file. `Wordmark` draws them on the website
  (`apps/web/src/ui/pixel.tsx`) and in the app's pixel look (`apps/mobile/src/ui/pixel.tsx`); the app's
  smooth look, the play page and the emails build the same shape from their own lettering.
- **The icon and the opening picture.** The icon is a dark gamepad on a gold square: one tile of the
  name, with a gamepad for its letter. The opening picture, which a phone shows before the app's code
  runs, is the name on the app's dark background. `tools/appicon.ts` draws both, and the website's tab
  icons, into `apps/mobile/assets/images` and `apps/web/public`, and `npm test` fails while a file is not
  what the tool draws. The app draws the name again over the opening picture at the same place as soon
  as it starts (`Gate` in `apps/mobile/src/app/_layout.tsx`), so a slow connection shows a loading mark
  under the name and not a still picture. Expo Go has its own icon and shows no opening picture, so
  both are first seen in a build.
- **What does not follow it.** The app's identifier in the stores and the start of its own addresses are
  set by themselves: see [Invite links](#invite-links). `MAIL_FROM`, the name emails come from, is a
  setting. The text of the store listings is typed into the stores.

## What is in here

| Folder | What it is |
|---|---|
| `packages/engine` | The games and everything they share: fixed 60 Hz simulation, seeded randomness, sprites as text grids, bitmap font, level validation and generators, netcode (server-authoritative with client prediction). |
| `packages/runtime` | The play screen: a canvas page with touch controls for a phone held either way, lobby, results, sound and voices. The phone app shows it in a web view; the level editor uses it for test play. |
| `apps/server` | Accounts, friends, invites, rooms over WebSocket, levels, leaderboards, news, AI generators (switched off unless a setting turns them on), admin API. SQLite file database, no external services needed. Also serves the play page and, once it is built, the website. |
| `apps/web` | The website. It always has the landing page that promotes the app, the privacy, terms, contact and delete-account pages, the pages that emailed links and invite links open, and the admin dashboard. Where the server has [the creator side](#the-creator-side) switched on it also has the studio: level editor, pixel sprite editor, AI generators where the server offers them, and creator pages with support links. Games are not playable here beyond the editor's test play and a bots-only demo on the landing page. |
| `apps/mobile` | The player app (Expo / React Native): Home, Gallery, Social and Settings tabs, the player's profile behind their picture at the top right, plus the room screen. |
| `tools` | `shot.ts` renders any game to PNG for checking; `appicon.ts` draws the app's icon set and opening picture and the website's tab icons. |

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

A game also says what its two action buttons do: `buttons` in its `GameDef` gives each one a word (FIRE,
JUMP) and a drawing. The drawing is one of the game's own sprites, nine pixels square (`btnA`, `btnB`;
the shared shapes are in `packages/engine/src/buttons.ts`). The play screen stamps it on the button in one
dark colour under the letter, and the lobby shows both with their words. Being a sprite, the game can draw
it in its own picture too (Nova Swarm, Neon Trails and Bounce Heist use theirs as counters), and a creator
can redraw it for a level under Custom art in the editor. A button a game leaves out is dimmed and does
nothing; `npm test` fails if a game reacts to a button it has not described.

A game also says how a thumb on the d-pad is read (`ways` in its `GameDef`), because a thumb is rarely
square on an arrow. `four` is for a game that goes one way at a time (Brick Brigade, Neon Trails): the
nearest direction counts and never two together. `sides` is for a game steered left and right in which up
and down are things done now and then, such as the brake in Turbo Lane or ducking in Lift Agent: left and
right take a thumb well off their line, and up and down count only from their own arms of the cross.
`eight` is for a game that means its diagonals (Boom Room, Nova Swarm, Rift Raiders): a thumb on an arm
presses that arm alone and one between two arms presses both. In all three a direction that is held keeps
hold a little past its edge, so a thumb resting there does not flick between two. The rule is `readDpad`
in `packages/engine/src/controls.ts`. Keys are not changed by it.

A player who chose the thumb knob in Settings gets the same presses from a different control, so a game
needs nothing extra for it. The knob stands where the d-pad would and is read by the same rule, with one
difference: its middle is wherever the thumb took hold of it. A thumb that comes down presses nothing, and
the knob then presses the way it is pushed. A thumb that slides on past the knob's reach drags its hold
along, so turning back takes the same short slide however far it has gone. In the `four` and `sides` games a
swing from one side to the other presses nothing else on the way: the hold moves to the thumb as the knob
passes the middle of its line, and a change of line (or up and down, in `sides`) counts only from a knob
pushed half way along it. That is `holdKnob` and `moveKnob` in the same file.

Sounds are heard by everyone, but a phone only vibrates for its own player's moments. A game marks whose
moment a sound is by raising it with `sfxFor(state, slot, name)` (or `sfxForAll`, or `feelFor` for a
moment with no sound of its own) from `packages/engine/src/core.ts` instead of adding to `sfx` itself.

Those are short sounds, played once. A sound that lasts (an engine, a lift's motor, a tune) is not an
event: a game lists what is sounding right now for one player in `lasting` in its `GameDef`, worked out
from the state the way `draw` works out the picture, and the play screen keeps a voice running for as
long as it stays listed. So a car's engine is as high as the car is fast, with no bookkeeping in the
match. The kinds are `LASTING` in `core.ts`; each is built from oscillators and noise in
`packages/runtime/src/lasting.ts`, with no sound files. Turbo Lane lists its own engine and the two
nearest rivals', Big Top Dash the unicycle's wheel, Brick Brigade the tank, and Lift Agent the motor
of the lift the player is in or on.

A tune is text in the game's file (`tunes` in its `GameDef`): sixteen steps to a bar, a note name to
start a note, `-` to hold it, `.` for silence. `packages/engine/src/tunes.ts` reads and checks it and
`packages/runtime/src/tunes.ts` plays it, always from where the match's clock puts it, so every phone in
a room is on the same beat. `riff` in the engine's `tunes.ts` writes one rhythm over several bars' notes.

Every game has a tune and lists it for the whole match. A game with more than one lists whichever fits
the moment, which is all it takes for a tune to follow the match: Lift Agent's sneaking tune gives way
to the lift's own inside a lift (through a small speaker in the ceiling), Bounce Heist's to a chase
while the alarm rings, Rift Raiders' to the Warden's, and Turbo Lane's, Boom Room's and Neon Trails'
speed up for a player's last lap, for sudden death and for the closing walls (the same notes listed
again with a higher `bpm`). The lobby, the results and the end of a party night have tunes of their own,
`HOUSE_TUNES` in the engine's `tunes.ts`, which the play page plays by its own clock; the party night
one is marked `once` and is a fanfare, after which the lobby's returns.

Every game also has a computer player: `bot` in its `GameDef` looks at the game and answers with the
buttons it would press. It plays the seats a host fills in a room, the other seats of a versus game in
solo practice, and the demo on the website's landing page.

### Party night

A room can play several games in a row, with the points from each adding up to one winner. The host
switches the lobby from One game to Party night, or opens a room that way from the app's Home tab.

- **The list.** Three, five, seven or all ten games, drawn so that co-op and versus games take turns and no
  game comes up twice. Before the first game the host can shuffle the list or change any entry. Each game is
  played once, on one of its built-in levels: any level of a versus game, one of the first three of a co-op
  game, as the later ones are long and hard for a mixed group.
- **Points.** The games keep score on very different scales, so a night counts places and never adds their
  scores together. Every game gives 5, 3, 2 and 1 points for first to fourth place. In a versus game the
  winner the game names is first and the rest go by score. In a co-op game each player is placed by their own
  score, and everyone gets 2 more when the team wins. Players level on score share the better place.
- **Between games** the room is back in its lobby, which shows the standings, the next game and how to play
  it. The host starts each game. After the last one the lobby names the winner: most points, and between
  players level on points, whoever was first in more games. Players level on both share the night.
- **Coming and going.** A night starts with two players or more. Someone who joins later starts with no
  points and plays from the next game. Someone whose connection drops keeps their seat and what that game
  gives them. Someone who leaves the room during a game gets nothing for it, keeps what they had, and picks up
  from there if they come back. If one player is left, a game that needs two (Boom Room, Neon Trails) gives
  its turn to a game that is not in the list, or is dropped when all ten are in it.
- **Nothing is stored.** A night lives in the server's memory like the room it belongs to, so a restart ends
  it. Each of its games still counts for the leaderboard like any other match on a built-in level.

How a night is drawn and what a game is worth are in `packages/engine/src/party.ts`; one room's night is
kept by `apps/server/src/party.ts`.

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

The server is on http://localhost:4000 and the website on http://localhost:5173. The website shows the
studio, the community levels and the creators' pages only while the server runs with `CREATORS=on` in
`apps/server/.env`: see [The creator side](#the-creator-side). `npm run seed`
adds demo accounts (listed in `apps/server/src/seed.ts`), sample levels, one level that waits for approval, scores and news; it is safe
to run again. This is the setup for development, where the website runs separately so that it reloads as
you edit. On a real server one process serves everything: see [Hosting](#hosting). Once `npm run build`
has been run, port 4000 shows that built copy of the website as well; the one on 5173 is the one you are
editing.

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
`EXPO_PUBLIC_WEB_URL` for the website).

The app needs no account: it opens as a guest, and Profile (your picture, top right) has "Save my account" to keep friends and scores.

The first time it opens, before anything else, the app shows one notice: that it is for adults, the rules
in two lines, links to the terms and the privacy policy, and an I agree button (`AgeNotice` in
`apps/mobile/src/ui/terms.tsx`, shown by `Gate` in `apps/mobile/src/app/_layout.tsx`). Tapping the button
is how a guest agrees to the terms and confirms that they are 18 or older: see [Minimum age](#minimum-age).

- **Once for each guest profile.** The server records the answer on the profile, so the notice does not
  come back when the app is opened again. A phone that starts over as a new guest, after signing out or
  deleting the profile, is asked again. Someone signed in to an account is not asked: saving the account
  counted as agreeing, as its form says.
- **Nothing before it.** Until a guest has agreed, the app hands none of its screens the profile (`user`
  in `apps/mobile/src/lib/session.tsx`), which is how they wait while the profile is being fetched too. So
  nothing else can be used, a screen reader is kept off the screens underneath, and an invite link that
  opened the app goes into its room only after the tap.
- **The server's own line.** Whatever is on the other end, the server keeps a guest's made-up name and does
  not pass their voice on until the profile has agreed (`mayPost` in `apps/server/src/api.ts`, `voice` in
  `apps/server/src/rooms.ts`).

A saved account can change its password under Profile in the app, or on the website: under Profile in the
studio (`/studio/profile`), or on the account page (`/account`) where the creator side is switched off. It asks for the current password and signs the account out everywhere else, so other
phones and browsers need the new one. A phone that is in a room at that moment plays on with the connection
it has and is turned away the next time it connects.

A forgotten password is reset with a link sent by email, for an account that has an email address. Giving one
is optional: when saving an account, or later under Profile, Recovery email. "Forgot your password?" on the
app's sign-in screen opens the website's page for it. [An email address and a forgotten password](#an-email-address-and-a-forgotten-password)
has the rules.

In a room, Invite friends has a Share button. It sends the room's code and, when the app was built for a
hosted website, a link that opens the app in that room. [Invite links](#invite-links) has the rest.

Everything the app uses ships inside Expo Go, so no native build is needed while developing. The app
that goes to TestFlight and the App Store is built in Expo's cloud: see [Store builds](#store-builds).
`npm --prefix apps/mobile run build:ios` builds it on this computer instead, which needs Xcode 26.4 or
newer, the oldest Expo SDK 58 supports. With Xcode 26.2 (Swift 6.2.3) the build stops in
`expo-modules-jsi` with `sending 'slot' risks causing data races`.

A standalone build asks the phone for only what the app uses. `apps/mobile/app.json` leaves out two things
that Expo's template and libraries would add: on Android, reading and writing shared storage and drawing
over other apps (`android.blockedPermissions`), and on iPhone the Face ID text of the secure storage
library (`faceIDPermission` set to `false`), which is only needed when a stored value is locked behind
Face ID. Neither changes anything in Expo Go. `npx expo config --type introspect` in `apps/mobile` shows
what a build would declare.

### An email address and a forgotten password

An account can have one email address. It is used to get its owner back in when the password is forgotten and
for nothing else, and no other player and no page shows it. The rules are in `apps/server/src/recovery.ts`.

- **Giving one is optional.** Both sign-up forms have a field for it (Create account on the website, Save my
  account in the app). Later it is added, changed or removed under Profile: on the website the card "Email for
  a forgotten password", in the app Recovery email. That asks for the password again, because whoever sets the
  address can take the account over with a reset link. A guest profile has no password and so no address.
- **An address has to be confirmed.** The server sends it one email with a link to `/confirm-email` on the
  website, good for 24 hours. Until the link is followed, nothing else is ever sent to the address, so a
  mistyped or made-up one never gets a reset link. The profile shows that it is waiting and can send the email
  again, three times an hour at most.
- **Resetting.** `/forgot-password` on the website takes a username or an email address. The answer is the
  same whether or not an email went out, so the form cannot be used to find out who has an account. An account
  with a confirmed address gets a link to `/reset-password`. It works once, for one hour. Choosing a new
  password there signs the account out everywhere. One address on several accounts gets one email with a link
  for each of them.
- **Notices.** The address is told when the password was changed, by a reset link or in the profile, and the
  old address is told when it was replaced or removed, in case its owner did not do it.
- **What is stored.** The address in lower case and when it was confirmed. Of each link only a scrambled copy
  (`mail_links`), so the database or a backup cannot be used to make a working link. The secret part of a
  link follows a `#` in its address, which a browser does not send to any server.
- **Limits.** One visitor may ask for reset links five times in a quarter of an hour and sign up with five new
  addresses an hour. One account is sent three reset links an hour. No address gets more than six emails an hour.
- **Without email set up** the fields, the Recovery email screen's form and the "Forgot your password?" links
  are not shown, and the forgot-password page says that this copy cannot send email. An address that is
  already there can still be removed.
- **An account without a confirmed address** cannot be recovered when its password is forgotten. Nobody, an
  admin included, can see or set a password. An admin can delete the account for someone who writes in.

Sending needs a company that delivers email: see [Email](#email) under Hosting. In development nothing is
needed: `npm run server` prints each email where it runs, link included, and sends nothing.

### Settings and voice

Settings live on the phone (`apps/mobile/src/lib/settings.ts`): look, volumes, voice chat, vibration,
d-pad or thumb knob, its size, the size of A and B, left-handed controls, the colours of the A and B buttons
and screen rotation. The ones the play screen needs are the `Prefs` in
`packages/engine/src/prefs.ts`; the app hands them over when a room opens and again whenever they change.

- **Two looks.** Pixel is the default. Smooth uses the phone's own lettering and rounded shapes, and
  redraws the sprites at four times the detail with their corners rounded. Same art, same rules.
- **D-pad or thumb knob.** The d-pad is what a player starts with. The other choice is a round knob drawn
  in the same place: a raised cap in a well that slides whichever way the thumb pushes it, as far as the
  well's rim, and springs back when the thumb lifts. The games still get up, down, left and right from it
  (and two together where a game means its diagonals), not how hard it is pushed. Four marks on the rim show
  what it is pressing. It takes the d-pad's size setting and its place on the screen, and the control hints
  call it KNOB where they say D-PAD. It has not been tried under a real thumb.
- **Control sizes.** The d-pad and the A and B buttons each come in three sizes, set apart. How big they
  and the picture are drawn on a given screen is worked out in `packages/engine/src/controls.ts`: on a small
  phone held sideways a bigger d-pad takes a little from the picture, and a control that does not fit is
  drawn as big as fits. The d-pad answers to a thumb anywhere in its part of the screen, not only on the
  disc: its half of the controls upright, its bar beside the picture sideways.
- **Button colours.** A and B each take one of eight colours (`BUTTON_COLORS` in `prefs.ts`), chosen so
  the dark letter and drawing stay readable on all of them. They are kept on the phone, not in the account.
- **Volumes.** Music, Effects and Voices each have their own. Music is the tunes, a game's and the
  lobby's and results'; Effects are everything else a game plays. The note button beside a match steps
  through all of a game's sound, the tunes off, and no game sound at all, until the room is left. While someone talks the effects dip
  and the tune dips further, and a limiter keeps many sounds at once from distorting
  (`packages/runtime/src/audio.ts`).
- **Vibration.** Off, Buttons or Everything. Buttons is a tap for every press and for every shot the game
  fires while the button is held. Everything adds the player's own hits, explosions and power-ups, and
  wins and invites. The play screen decides and asks the app (`apps/mobile/src/lib/feel.ts`) for each one.
- **Walkie-talkie.** Hold the talk button in a lobby or match to speak to the room; the speaker button
  silences everyone. The app records (16 kHz, about 11 kB a second once packed, see
  `packages/engine/src/voice.ts`), the server passes each piece straight to the others in the room who
  have not muted, and nothing is stored. One stretch of talking ends after 30 seconds.
- **The talk button.** Round like A and B, in a colour neither of them has: green, or blue or purple when
  the player gave those to A or B (`talkColor` in `prefs.ts`). It is red while the microphone is on. Under a
  match it stands in the gap between the d-pad and the buttons, as high as it stays 20 px clear of each, so
  it costs the picture and the other controls nothing (`fitTouch` in `controls.ts`). Sideways it is above
  the d-pad.
- **One voice at a time.** A phone plays one voice at a time, in the order people began to talk. Whoever
  talks meanwhile waits on the listening phone and follows straight after, and so does everything said while
  the player was talking themselves, when their own speaker is shut. The screen names who is being heard and
  who is next. So a voice can be heard some seconds late, and one that has waited more than 32 seconds loses
  its oldest part. The waiting is in the listening phone's memory only: nothing is written anywhere, and it is
  gone once played or when the room is left. The rules are in `packages/engine/src/turns.ts`, and
  `packages/runtime/src/voice.ts` plays what they hand out.

### The creator side

The creator side is what people make for others on the website: the studio with its level editor and sprite
editor, the list of community levels, each creator's public page with its links and support links, and
signing up on the website. **It is switched off unless the server runs with `CREATORS=on`**, so a new server
promotes the app and nothing else. Switching it off deletes nothing, and switching it on brings everything
back as it was.

Switched off:

- **The website** is the landing page that promotes the app, the privacy, terms, contact and delete-account
  pages, the pages that emailed links open (a new password, confirming an address) and the page an invite
  link opens. The studio, the levels list and the creators' pages answer like an address that does not exist,
  and nothing links to them. `/login` stays, with no link to it, and only signs in: it is how an admin
  reaches the Admin pages. A signed-in account finds its password and recovery email at `/account`.
- **The server** refuses what belongs to the creator side with 403, for admins as well: saving, publishing,
  changing or deleting a level, everything about sprites, a creator's page and what it is made of (picture,
  text, links, support links, banner), and making an account on the website. Accounts are made in the app.
  The AI generators are off with it, whatever `AI_GENERATORS` says. The rule is `creatorSide()` in
  `apps/server/src/api.ts`.
- **What keeps working** is everything the app does. A level that was published before stays in the app's
  lists and can be played, liked, saved and reported, and an admin can still remove it. The Admin pages work
  as before.
- **The app** hides its link to the studio. It shows community levels only where there are any, so on a
  server where none was ever published each game has its built-in levels and nothing else.
- **The privacy policy and the terms** describe levels, sprites and creator pages only where there are any:
  in full while the creator side is on, in one short section while it is off but the server still stores
  some of what was made, and not at all on a server that stores none. The server says which it is at
  `GET /api/app` (`creators.open` and `creators.kept`).

Tests run with it switched on (`apps/server/src/testkit.ts`), because most of them are about making things.
`apps/server/src/creators-off.test.ts` covers a server with it off.

### A new creator's first level

A level from someone who has not published before waits for an admin's approval, so that the gallery is
not filled by whoever opens a free account. The rules are in `apps/server/src/review.ts`.

- **Who waits.** Everyone until a level of theirs has been approved. From then on what they publish is
  live at once. Admins never wait. Accounts that had a published level before this rule existed were
  approved when the server first started with it.
- **Waiting.** Publish puts the level on the waiting list instead of in the gallery. Until an admin
  decides, only its creator and the admins can open it: it is not listed, cannot be played by others,
  liked or reported. Its creator can keep changing it as long as it stays playable, play it in a room they
  host, or take it back. One level of a creator waits at a time, and a creator can send levels for
  approval five times a day.
- **Deciding.** Admin, Levels, Waiting on the website lists the levels, oldest first. Open and play opens
  one in the level editor, where the admin can play it and see its own drawings; nothing they change there
  is saved. Approve publishes it and approves its creator. Refuse sends it back with a reason.
- **After a refusal** the creator sees "Not approved" and the reason in their studio, and can change the
  level and send it again. A refusal approves nobody, so their next level waits as well.
- **By hand.** Under Admin, Users, Approve lets someone's levels go live without waiting, and Unapprove
  makes their next level wait again. Levels that are published already stay.
- **Sprites.** Sharing a sprite with the community opens once a creator is approved. There is no waiting
  list for sprites. Until then they stay in the creator's library and work in their own levels.
- **Hearing about it.** Admins see the number of waiting levels beside the Admin link, together with open
  reports. With `REPORT_WEBHOOK_URL` set, each level that starts waiting also posts one line to that chat:
  its name, its game, its creator's username and a link to the list.

### Computer players in a room

The host can fill empty seats with computer players, so two friends can have a four-player match. In the
lobby an empty seat the game can use reads "+ COMPUTER PLAYER" for the host; a tap seats one, and a tap
on a computer player takes it out again. They are named CPU 1 to CPU 3 and can only be added or removed between matches.

- They count as players of the game: one person and one computer player can start a game that needs two.
- The server presses their buttons (`ServerSim` in `packages/engine/src/net.ts`), so every phone sees the
  same match and a computer player does not depend on anyone's phone or connection.
- A person always comes first. Someone joining a room that is full takes the seat of a computer player.
  During a match that computer player finishes the match and the person watches until the next one.
- They are not people in the room: they are not counted in the room's player count, never become host,
  have no voice, cannot be blocked or reported, and do not keep an empty room open.
- Their scores show on the results screen and go nowhere else. The people in the match still get their
  scores on the leaderboard.
- On a [party night](#party-night) they play along like anyone else: they count toward the two players a
  night needs, earn points, are in the standings and can win the night. One that the host takes out, or
  whose seat a person takes, leaves the standings, and the next one to sit down starts from nothing.

The rules are in `apps/server/src/rooms.ts` (`setBot`, `join`, `start`).

### The community gallery

Published levels are listed in the app's Gallery tab and on the website's Levels page. Three numbers
decide where a level stands, and each is kept so that one person cannot push it up alone.

- **Plays are players, not matches.** A level counts each profile once, the first time that profile starts
  a match on it. Its own creator, computer players and people who joined a room without a profile add
  nothing, so playing a level again and again changes nothing.
- **A like needs a play first.** Only a profile that has played a level can like it, and nobody can like
  their own. The heart in the app and the Like button on the website say so when it is too early.
- **Saved levels** are a list of the player's own, up to 300, under Saved in the app and "My saved levels"
  on the website. Anyone with a profile can save a level, before playing it too, but a save only counts
  for the level once that player has played it.

A play is worth 1, a like 3 and a save 4. The lists come in four orders:

- **Popular**, the one both lists open with, adds up the last 14 days: the players who played the level in
  that time, for the first time or again, and the likes and saves it was given. Levels an admin featured
  come first, and a draw goes to the level that did better over its whole life, then to the newer one.
- **Top** adds up a level's whole life.
- **Newest** is the order the levels were made in, last first.
- **Saved** shows only the player's saved levels, last saved first.

A like or a save can always be taken back, also after the level was unpublished. Deleting an account takes
its plays, likes and saves off the levels they were on. Counts from before these rules stay as they were.

What a play, a like and a save are worth, and the 14 days, are first guesses that no real players have
tested yet. They are `WORTH` and `RECENT_MS` in `apps/server/src/gallery.ts`, which also holds the rules;
the lists themselves are the `/levels` routes in `apps/server/src/api.ts`.

### Blocking, reporting and deleting an account

The rules are in `apps/server/src/safety.ts` and `apps/server/src/rooms.ts`.

- **Block** from the three dots next to a player: in a room, the friends list, the leaderboard or a
  community level, and on creator pages on the website. Neither side hears the other, the friendship and
  any invites end, and the blocked player can no longer find or invite the other, or join a room
  they host. Their levels and scores are hidden from whoever blocked them. They are not told. Blocking
  someone in a room you host puts them out of it. Profile has the list of blocked players.
- **Report** a player or a level from the same places. Reports wait under Admin, Reports on the website,
  where an admin can remove the level, suspend the player, reset their name and picture, or close it.
  Admins see the number of open reports beside the Admin link on every page, counted together with the
  levels that wait for approval.
- **Report alerts.** Set `REPORT_WEBHOOK_URL` to a Slack or Discord incoming-webhook address and each new
  report posts one line there: what was reported, the reason, and a link to the reports page. It never
  says who sent the report. If the chat service is down the report is still saved.
- **Name filter.** Usernames, display names, bios, link labels, level names and sprite names are
  refused when they contain an offensive word, including common disguises such as `sh1t` or `f.u.c.k`.
  The word lists are at the top of `apps/server/src/words.ts`. Names that were saved before stay as they
  are until changed.
- **Delete** under Profile in the app, or at `/delete-account` on the website, which is the public page app
  stores ask for. It asks for the password and takes effect at once: profile, friends, scores, levels,
  sprites and the creator page go. Reports the person sent stay without their name. The only admin account
  cannot be deleted.
- **Deleting for someone who writes in.** A guest profile has no password, so it cannot sign in on the
  website, and Google Play wants deletion to be possible without going back to the app. The delete page
  therefore also gives the support address (`VITE_SUPPORT_EMAIL`) and asks for the name that starts with
  @ on the profile, such as `@player_123456`. An admin finds that name under Admin, Users on the website
  and presses Delete, which removes exactly what the person's own delete would. It is refused for another
  admin and for the admin's own account. Whether the request really comes from the profile's owner is for
  whoever answers the mail to judge: a guest profile has nothing to prove it with.
- Players in a room without a profile can listen but not speak, since they could not be blocked or reported.
  The server holds back the voice of a guest profile that has not agreed to the terms in the same way;
  the app lets nobody into a room before they have agreed.
- Friends see whether you are online and which room you are in. A friend request that is still waiting
  shows each side who the other is and nothing more.

### Support links on creator pages

A creator can be given money on a site of their own, and none of it passes through Yaar Code. Under
Edit profile on the website a creator types the name they have on Buy Me a Coffee, Ko-fi, PayPal (a
PayPal.Me name), Patreon or GitHub Sponsors, and their public page (`/c/<username>`) shows a Support
button for each, which opens their page on that site in a new tab. There is nothing to set up on the
server for it: no account with any of those sites and no keys.

- The list of sites, and what a name on each may look like, is at the top of `apps/server/src/support.ts`.
  Adding a site is one line there, plus its name in the terms and the privacy policy.
- The server builds every address from the site and the name. A profile cannot save an address of its own
  under a Support button, and an address pasted into the form is cut down to the name in it.
- Only the creator's page on the website shows the buttons. The app does not show them, and nothing it
  is sent about another player carries them, because both app stores have rules about links that lead
  to a payment.
- A guest profile cannot add them. An admin who resets a profile takes them off together with the name,
  picture and links.
- Tips once went through a PayPal checkout started by the server. A database from that time has the
  PayPal email addresses and the list of tips it kept erased the first time this version opens it.

### Privacy, terms and contact

The website has three public pages that need no sign-in: `/privacy`, `/terms` and `/contact`. They are linked
from the website's footer, from under both sign-up forms (Save my account in the app, and Create account on
the website where the creator side is on), from the notice the app opens with the first time, and from About at the bottom of the app's
settings. The app opens them in the in-app browser.

The pages name whoever runs this copy of Yaar Code. Copy `apps/web/.env.example` to `apps/web/.env` and set:

- `VITE_OPERATOR_NAME`: the person or company responsible for the service.
- `VITE_SUPPORT_EMAIL`: the address players write to.
- `VITE_LEGAL_REGION`: the country or state whose law the terms fall under.

They are read when the website is built or `npm run web` starts, so build or start again after changing them.
Setting them on the running server changes nothing. `npm run build` reads the same file; the container is
given them as build arguments instead, as [Hosting](#hosting) shows. While one is missing, the pages show a
placeholder such as "[operator name not set]" in its place, and the privacy policy and the terms open with a
note that they are a draft.

The texts describe what the code does: what is stored, what is passed on and to whom, and what deleting an
account removes. When that changes, change `apps/web/src/pages/Privacy.tsx` and `Terms.tsx` with it, and the
date in `apps/web/src/ui/legal.tsx`. The privacy policy's statements about the AI generators are shown only
while the server offers them (`AI_GENERATORS`), because only then is anything sent to the AI service.
What both texts say about levels, sprites and creator pages follows [the creator side](#the-creator-side)
in the same way.

#### Minimum age

Yaar Code is for adults: players must be 18 or older. It is a rule that people confirm, not a check. The
terms state it, the privacy policy has a section for people under that age, and each place that asks for
agreement has the player confirm it in the same sentence: the notice the app opens with the first time,
Save my account in the app, and Create account on the website. No age or date of birth is asked for, and
the server stores only when a profile agreed.

The number is `MIN_AGE` in `packages/engine/src/age.ts`, and every one of those texts reads it from there.
The store listings are set by hand and have to say the same: an 18+ age rating on the App Store and an
audience of 18 and over on Google Play.

Both texts say that a profile is deleted when it turns out to belong to someone under 18. An admin does
that with Delete under Admin, Users on the website.

Everyone who uses the app has confirmed it, because the app asks before it shows anything else. Someone
who joins a room without a profile, on the play page opened in a browser, has not: nothing asks them.
`ALLOW_GUESTS=0` turns them away.

### Creator pages

While [the creator side](#the-creator-side) is switched on, every account has a public page on the website at `/c/<username>`: a picture, a colour, a short text, links,
the published levels and the shared sprites. Its owner sets it up under Studio, "Your public page". The app
does not show these pages or their links.

- **Links go to a fixed list of sites**: YouTube, Twitch, TikTok, Instagram, X, Threads, Bluesky, Reddit,
  GitHub and itch.io. The creator picks the site and types their name there, or pastes the address of their
  profile. The server keeps only the site and the name and builds the address itself, so a link cannot lead
  anywhere but to that name on that site. A page carries up to six. Names go through the same word filter as
  everything else a player writes.
- **The list is short on purpose.** It holds places where people show their work in public. Chat invites and
  direct-message apps are left out, and so are ways to pay a creator, which belong with the tip button.
  A site is one entry in `SOCIAL_SITES` in `packages/engine/src/profile.ts`, which the form and the server
  both read.
- **A link from before the list** was a label and any address. It still shows when its address is a profile
  on one of the sites, and is dropped otherwise. Saving the form writes it in the new shape.
- **Banner.** The band across the top of the page takes one of seven patterns, drawn in the creator's colour
  (`apps/web/src/ui/banner.tsx`). They are original and made of a few pixels each.
- **Order and pin.** The creator chooses whether their levels show most played first, newest first or A to Z,
  and can pin one published level of their own, which then comes first in any order. A pinned level that is
  unpublished or deleted simply stops being pinned.

`npm test` checks how a name is read for every site, that nothing else gets through, and the page's settings
(`packages/engine/src/profile.test.ts`, `apps/server/src/creator.test.ts`).

### Analytics

Admin, Analytics on the website shows how many people play, what they play and how busy the server is, over
the last 7, 30 or 90 days. The server counts for itself (`apps/server/src/stats.ts`). No analytics service is
involved, and neither the app nor the website holds an analytics tool. The page works the same with
[the creator side](#the-creator-side) on or off.

- **Only daily totals are kept**, in one table (`day_totals`): a day, what was counted, for some totals the
  game, and a number. No row says who was counted, so there is nothing to remove when an account is deleted.
  The privacy policy describes them under "Totals that name nobody"; a change to what is counted needs a
  change there.
- **What is counted.** Profiles made, saved as accounts and deleted; profiles seen on a day; rooms opened and
  party nights begun; for each game the matches started, the matches the game itself ended, the people and
  computer players in them and how long they ran; and the highest of each day: people in rooms at one
  moment, matches running at one moment, and the busiest minute's processor use, delay and memory.
- **Days are UTC days**, wherever the server runs and whoever reads the page. The page says when such a day
  starts on the reader's clock.
- **Admins are left out** of the active and came-back numbers, because opening the admin pages counts as
  being seen.
- **Came back** is the share of the profiles made in the period, and at least a day old, that were seen
  again half a day or more after they were made.
- **Counting starts on the day this version first runs.** Earlier days stay empty, and nothing is worked out
  from older data. The Overview's two match numbers come from the same totals, so they count every match
  started since that day, where they used to count the results players had saved.
- **How busy the server is** is measured once a minute while it runs: processor time as a share of one core,
  how late the server got to its next job in the minute's slowest moments, and memory. The page calls a
  period calm, busy or near its limit by its worst minute: busy from 50% of the processor or 20 ms of delay,
  near its limit from 80% or 50 ms (`LIMITS`). From the fullest minute it has measured it also estimates how
  many people can play at once. **The limits are first guesses that no real load has tested**, and the
  estimate assumes that every player costs the same, so both are a rough guide until the server has been
  busy for real.
- **Counting stays out of the way of play.** What happens in rooms is added up in memory and written once a
  minute, when the page is opened and when the server stops, as one change. A total that cannot be written is
  reported in the server's log and tried again. A server that is killed instead of stopped loses up to its
  last minute of counts.

`npm test` checks what is counted and on which day, that no total and nothing the page receives names a
player, the walk-outs and party nights, the daily highs, where busy begins and the estimate
(`apps/server/src/stats.test.ts`). The website has no tests of its own, so the page itself is checked by
opening it in a browser.

## Optional services

Copy `apps/server/.env.example` to `apps/server/.env`.

- **AI generators** (a level from a typed description, a sprite from a typed description) are **switched
  off unless `AI_GENERATORS=on`**. Switched off, the website shows nothing of them: no description box in
  the level editor or on the sprites page, no mention on the landing page or in the privacy policy, and
  the server refuses a request for them (403). Claude is never asked, whatever key is set. What stays is
  what takes no description: "Roll the dice" in the level editor, which uses the game's own generator.
  They live in the studio, so they also need [the creator side](#the-creator-side) switched on (`CREATORS=on`).

  Switched on, they call Claude Sonnet. Sign in with `ant auth login`, or set `ANTHROPIC_API_KEY`.
  Without either, the same buttons use the built-in procedural generators and say so. Switching them on
  also brings the statements about them back into the privacy policy, so set the date in
  `apps/web/src/ui/legal.tsx` to that day.

  Every answer from Claude costs money, so two settings cap the bill. `AI_DAILY_LIMIT` (5 unless set) is
  how many AI generations one account gets in any 24 hours. `AI_MONTHLY_BUDGET_USD` (10 unless set) is
  what all accounts together may spend in a calendar month, counted in UTC: once the month's spend
  reaches it, no new AI generation starts until the next month. In both cases the built-in generators
  answer instead and say why. A generation that is already running finishes, so a month can end over
  the budget by the cost of the generations running at that moment: a few cents each as a rule, about
  60 cents at the very most. With either at `0` Claude is never asked and the built-in generators
  answer every time; the description boxes stay, which is the difference from `AI_GENERATORS`.

  The cost of each answer is worked out from the token counts Claude reports and the prices in
  `apps/server/src/ai.ts`; check those against Anthropic's price list when changing the model. Creators
  see how many generations they have left beside the buttons, and the admin Overview shows the month's
  count and cost. The server's figure is its own sum, not the bill: the bill is in the Claude Console.

**Email**, for confirming an account's email address and resetting a forgotten password, is sent through
[Resend](https://resend.com). Set `RESEND_API_KEY` and `MAIL_FROM`. Without them a development server
prints each email where it runs, and a hosted server takes no email addresses and resets no passwords. See
[Email](#email).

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

```bash
npm --prefix apps/mobile run lint
```

GitHub runs all four on every pull request, and on `main` after each merge, from a fresh copy of the code
(`.github/workflows/checks.yml`). The result shows at the bottom of the pull request. Nothing there builds
the app or runs it on a phone.

A second workflow, `.github/workflows/iphone-build.yml`, builds the iPhone app on one of GitHub's Macs
without signing it, and checks what came out. It runs only when something a build is made of changes
(`app.json`, `app.config.ts`, `eas.json`, the app's packages or its pictures) and by hand from the Actions
tab. [Store builds](#store-builds) says what it does and does not show.

On a fresh copy of the repository, run `npx expo customize tsconfig.json` in `apps/mobile` before the app's
type check, as GitHub does. It writes the list of the app's screens, which is not kept in git and is
otherwise only written when the bundler starts. Without that list the type check lets a link to a screen
that does not exist through.

`npm test` plays every game with computer players and checks determinism, state size, level
validation, the generators and that the server playing a seat gives the same match as the game played
directly, that a phone on a slow link draws each moment of a match as the server then plays it, with no
press dropped from the picture on the way, that each game describes the buttons it uses, says how its d-pad
is read and marks whose moment a sound is, that a thumb on an arm of the d-pad presses that arm alone, that the
thumb knob presses nothing when a thumb comes down on it, turns back within the same short slide however far
the thumb has gone and presses nothing else during a swing from side to side, that the
sounds a game lists as lasting are ones the play screen can make and that listing them changes nothing in
the match, that every tune is in time and in its key, that every game plays one of its tunes from the
first moment of a match to the last and changes it when the match does, that the
controls fit beside each other on phones from 360 to 430 points wide, then party night (the list of games, the points, whole nights played in a room), the voice format,
who in a room may hear whom, computer players in a room, blocking, reporting,
a new creator's first level waiting for approval and what an admin can decide about it,
a server with the creator side switched off,
account deletion, changing a password, the name filter and report alerts, what a friend request shows,
what counts as a play, a like and a save of a community level and the orders of the gallery,
agreeing to the terms, the minimum age in every text that asks for agreement, invite links, what a store build of the app is given, the app's name and how it is drawn, and what hosting relies on: the
health check, the website's pages beside the API, the start check, backups, the first admin and stopping.
It also covers an email address on an account, resetting a forgotten password with a link, and what the
company that sends the emails is asked, and the daily totals behind the admin pages' [Analytics](#analytics).
To look at a game without running anything:

```bash
npx tsx tools/shot.ts --file packages/engine/src/games/swarm.ts --players 2 --bot --at 60,600 --out shot.png
```

## Hosting

One process serves everything on one port: the API at `/api`, the play page at `/play`, the sockets at
`/ws` and the website everywhere else. It needs Node 22 or newer and somewhere lasting to keep one
database file. Nothing here is tied to a particular host: use the container, or plain Node.

### Build and start

```bash
npm ci
```

```bash
npm run build
```

```bash
npm start
```

`npm run build` builds the play page and the website. `npm start` runs the server, which serves both
builds. Every website page can be opened directly or refreshed (`/admin?tab=reports`, `/delete-account`,
`/c/<username>`). Until the website is built, `/` shows only the server's name and list of games.

- **No compile step.** The server runs its TypeScript directly through `tsx`, as it does in development.
  That has caused no problem, so it stays; `tsx` is listed as something the server needs to run.
- **One expected warning.** At the start Node prints `ExperimentalWarning: SQLite is an experimental
  feature`. That is its notice about the database module built into Node, which the server has used from
  the beginning.
- **Health.** `GET /healthz` answers 200 with `{"ok":true}` when the database can be read, and 503 when it
  cannot. Point the host's health check at it.
- **Stopping.** On SIGTERM or SIGINT the server takes no new connections, tells players in rooms that it
  is restarting, lets requests that are running finish, closes the database and exits. If something is
  still running after four seconds it exits anyway. Rooms and matches are in memory, so a restart ends
  them; everything else is in the database.
- **Under a process manager,** `npm start` passes the stop signal on to the server. To leave npm out, run
  `node --import tsx apps/server/src/index.ts` from the repository folder, which is all `npm start` does.
  On Windows use `npm run start -w @retro/server` instead.

### Settings

Set these in the host's own settings, or in `apps/server/.env` on a plain Node server (copy
`apps/server/.env.example`).

| Setting | On a hosted server |
|---|---|
| `NODE_ENV` | `production`. The container sets it. |
| `WEB_ORIGIN` | The public address of the site, such as `https://retro.example.com`. The links in report alerts are built from it. |
| `PORT` | The port to listen on. 4000 unless the host sets another. |
| `DB_FILE` | Where the database file is kept: a full path on storage that survives restarts and new versions. Unset, it is `apps/server/data/retro.db`; in the container it is `/data/retro.db`. |
| `REPORT_WEBHOOK_URL` | A Slack or Discord incoming-webhook address, so that someone hears about a report when it is sent, and about a new creator's level when it starts waiting for approval. |
| `CREATORS` | `on` to open the creator side: the studio, the community levels and the creators' pages on the website. Unless it is on, the website promotes the app only and the server refuses to save levels, sprites and creator pages. See [The creator side](#the-creator-side). |
| `AI_GENERATORS` | `on` to offer the AI generators: making a level or a sprite from a typed description. Unless it is on, the website shows nothing of them and the server refuses requests for them. Needs `CREATORS=on` as well. See [Optional services](#optional-services). |
| `ANTHROPIC_API_KEY` | For the AI generators, where they are switched on. Without it the built-in generators answer. |
| `AI_DAILY_LIMIT` | How many AI generations one account gets in any 24 hours. 5 unless set. |
| `AI_MONTHLY_BUDGET_USD` | What the AI generators may cost in a calendar month, in US dollars, for all accounts together. 10 unless set. With this or the daily limit at `0` Claude is never asked. |
| `ALLOW_GUESTS` | `0` to turn away anyone who joins a room without a profile, which is only possible on the play page opened in a browser. The app always has a profile, a guest one at least, so it is not affected. |
| `APPLE_TEAM_ID`, `ANDROID_CERT_SHA256` | Let an invite link open the app. Empty until the store accounts exist. See [Invite links](#invite-links). |
| `APP_STORE_URL`, `PLAY_STORE_URL` | The app's pages in the two stores, for the website's "Get the app" links. Without one, the website says "Coming soon" for that store. |
| `RESEND_API_KEY`, `MAIL_FROM` | For the emails that confirm an account's address and reset a forgotten password. Without both, no account can add an address or reset a password. See [Email](#email). |

- With `NODE_ENV=production` the server refuses to start while `WEB_ORIGIN` is unset or still a localhost
  address, and says so.
- The website has three settings of its own, for the privacy, terms and contact pages:
  `VITE_OPERATOR_NAME`, `VITE_SUPPORT_EMAIL` and `VITE_LEGAL_REGION`. They are read by `npm run build`, not
  by the running server, so they do not belong in this table: put them in `apps/web/.env` before building,
  or pass them to the container build as below. See [Privacy, terms and contact](#privacy-terms-and-contact).
- `npm run seed` refuses to run when `NODE_ENV` is `production` or `WEB_ORIGIN` is a public address, so
  the demo accounts (one is an admin, and the passwords are public) cannot be created there. It cannot
  tell a server with neither of these set from a development machine. Start with a
  fresh database too: one that was seeded during development already has those accounts.

### The first admin

A new database has no admin, so nobody can open the Admin pages or act on reports. Save an account in the
app (your picture at the top right, then Save my account), or sign up on the website where
[the creator side](#the-creator-side) is on, then name it on the server:

```bash
npm run admin -w @retro/server -- <username>
```

The admin then signs in on the website at `/login`. With the creator side off nothing links to that
page, so type the address. After that, an admin can give or remove admin access under Admin, Users.

### The container

`Dockerfile` makes one image from Node 22 slim: it installs with `npm ci`, builds the play page and the
website, and keeps only what the server needs to run.

```bash
docker build -t project-retro \
  --build-arg VITE_OPERATOR_NAME="Example Operator" \
  --build-arg VITE_SUPPORT_EMAIL="help@example.com" \
  --build-arg VITE_LEGAL_REGION="Exampleland" .
```

```bash
docker run -d --name retro -p 4000:4000 -v retro-data:/data -e WEB_ORIGIN=https://retro.example.com project-retro
```

- `NODE_ENV=production`, `PORT=4000` and `DB_FILE=/data/retro.db` are already set. Pass the other
  settings with `-e` or through the host. `.env` files are not copied into the image.
- The three build arguments name whoever runs this copy on the privacy, terms and contact pages. They are
  built into the website, so `-e` on `docker run` cannot set them: build the image again to change one.
  Without them the image still builds, and those pages show placeholders and say they are a draft.
- **The volume.** The database is the only thing that has to outlive the container. Mount lasting storage
  at `/data`; without it, accounts and levels go when the container is replaced. The server runs as the
  image's `node` user (id 1000), not as root, so that storage must be writable by user 1000. A volume
  Docker makes itself is; a disk or folder attached by a host may need its owner changed.
- The image's health check calls `/healthz`. A host that brings its own check should use the same path.
- Commands run inside it, for example `docker exec retro npm run admin -w @retro/server -- <username>`.

### Backups

```bash
npm run backup -w @retro/server -- <file>
```

writes a complete copy of the database while the server keeps running, using SQLite's `VACUUM INTO`, so
the copy never holds a half-finished write. It refuses to write over a file that is already there. A name
without a folder lands where the command was typed. In the container, write it to the volume
(`docker exec retro npm run backup -w @retro/server -- /data/backup-1.db`) and then move it off that
machine: a backup kept beside the database is lost with it.

- To restore, stop the server, put the backup where `DB_FILE` points (removing any `-wal` and `-shm`
  files left beside the old database) and start it again.
- A deleted account is still in any backup made before, until that backup is replaced.

### HTTPS in front

The server speaks plain HTTP and expects a proxy in front of it that holds the certificate, which is what
hosts provide (on a server of your own, Caddy or nginx; the next part sets Caddy up). The proxy must pass
WebSocket connections through to `/ws`. `trust proxy` is already set for one proxy, so rate limits count the
visitor's address and not the proxy's. The server does not compress what it sends; leave that to the proxy.
Everything has to be reached over HTTPS: the phone app allows plain HTTP to local addresses only, for
development.

### A server you run

`compose.yaml` runs the container on one Linux server of your own, with [Caddy](https://caddyserver.com)
in front of it as the proxy. Caddy gets the HTTPS certificate for the site's address from Let's Encrypt by
itself and renews it; there is no account to open for that. The server needs Docker with its compose
plugin. One with 1 GB of memory is enough.

Before the first start:

- **Point the domain at the server** and wait until it answers there. The certificate is asked for at the
  first start and cannot be issued for a domain that leads somewhere else.
- **Open ports 80 and 443** in the firewall, and 22 for your own access. Nothing else has to be reachable:
  the server's own port 4000 is open to the proxy only.
- **Put this repository on the server** with `git clone`, and work in its folder.

```bash
cp .env.example .env
```

Fill in `WEB_ORIGIN` with the site's address (`https://`, then the domain, no slash at the end) and the
three settings that name who runs it. The rest are the optional services from [Settings](#settings).

```bash
docker compose up -d --build
```

That builds the image and starts the server and the proxy. Both come back by themselves after a crash and
after the machine restarts. The database is in the Docker volume `retro_data` and the certificate in
`retro_proxy-data`.

- **The first admin:** `docker compose exec server npm run admin -w @retro/server -- <username>`
- **A new version:** `git pull`, then `docker compose up -d --build` again. Only the server is replaced. That
  takes a few seconds and ends the matches being played, so pick a quiet moment. Each build leaves its steps
  in Docker's build cache: `docker system df` shows how much disk that takes and `docker builder prune -f`
  empties it.
- **A changed setting:** edit `.env`, then `docker compose up -d`. The three settings that name who runs it
  are built into the website, so they need `--build` as well.
- **A backup:** `docker compose exec server npm run backup -w @retro/server -- /data/backup-1.db` writes it,
  and `docker compose cp server:/data/backup-1.db .` brings it out of the container. Copy it off the server
  from there, and use a new name each time.
- **What the server printed:** `docker compose logs server`. Docker keeps the last 30 MB for each of the two.
- **Stopping:** `docker compose down` stops both and keeps the database and the certificate. Never add `-v`
  to it: that deletes the volumes, and the database with them.

The machine itself is yours to look after: keep its system and Docker up to date, and turn on the
provider's own backups of the whole disk if it offers them.

### Email

The server sends four kinds of email: the link that confirms an address, the link that resets a forgotten
password, a notice that a password was changed, and a notice to an address that was replaced or removed. It
cannot deliver them by itself. Hosts close the mail ports (DigitalOcean does on every server), and mail from
an unknown machine is taken for spam. So each email is handed to [Resend](https://resend.com) over HTTPS,
which needs an account there and a domain of your own. Its free plan allows 3,000 emails a month and 100 a
day at the time of writing.

1. **Open a Resend account** and add a domain under Domains. Resend recommends a subdomain kept for sending,
   such as `mail.example.com`, over the site's own address.
2. **Add the DNS records** Resend then shows, where the domain's DNS is managed, exactly as shown. They let
   mail servers check that Resend may send for the domain (SPF and DKIM). Verification usually takes a few
   minutes and can take up to three days.
3. **Add a DMARC record** as well. Resend sends without one, but mailboxes are slower to trust a new domain
   that has none. It is a single TXT record named `_dmarc` on the site's own domain (`example.com`; a record
   there covers `mail.example.com` too) with the value `v=DMARC1; p=none;`. `p=none` only watches: it blocks
   no mail, whoever sends it for the domain. Adding `rua=mailto:<an address>;` makes mail providers send that
   address a report a day, and makes the address public.
4. **Leave open and click tracking off** for the domain, as they are unless switched on. Click tracking would
   send every link in an email through another address first, and the privacy policy says nothing is tracked.
5. **Create an API key** with "Sending access", limited to that domain. It can send and do nothing else.
6. **Set the two settings** and restart the server:

| Setting | What to put in |
|---|---|
| `RESEND_API_KEY` | The key from step 5. Treat it like a password. |
| `MAIL_FROM` | Who the emails come from: an address on the verified domain, with a name if you like, such as `Yaar Code <no-reply@mail.example.com>`. Nobody reads replies to it, so the emails point to the contact page instead. |

A hosted server says at each start whether email is on. With one setting missing, or a `MAIL_FROM` that is
not an address, it says which and sends nothing. The website and the app ask the server and show the email
field, the Recovery email form and "Forgot your password?" only while email is on.

- **Try it once it is set up:** add an address to an account of your own, follow the confirmation, then use
  `/forgot-password`. The emails also show in Resend's dashboard, with why one was not delivered.
- **Links in the emails** are built from `WEB_ORIGIN`, so it has to be the address people open the site at.
- **When Resend says no,** the server prints one line with Resend's own word for it, such as
  `daily_quota_exceeded` or `validation_error` (which is also what an unverified domain gets), and never the
  address the email was for. A busy or unreachable Resend is tried three times. The player is not told: the
  pages say to ask again if nothing arrives.
- **What Resend gets:** the address, and the email itself with the username and its link. Nothing else about
  the player. The privacy policy names Resend; if you send through another company, change both.

### One server process

Rooms, matches and rate limits live in the server's memory and everything else in one SQLite file, so
exactly one server process is assumed. Do not run several copies or let the host add more under load:
players on different copies could not join each other's rooms. Admin, [Analytics](#analytics) on the website
shows how busy that one process is.

### The phone app

The app is given the server's address when it is built, in two settings. With one process serving
everything they are the same address:

```bash
EXPO_PUBLIC_API_URL=https://retro.example.com
EXPO_PUBLIC_WEB_URL=https://retro.example.com
```

`EXPO_PUBLIC_API_URL` is where the app finds the API, the play page and the sockets.
`EXPO_PUBLIC_WEB_URL` is the website, which the app opens for the privacy policy, the terms, the contact
page, a forgotten password and, where it is switched on, the creator studio. Invite links point there too.

### Invite links

In a room, Share under Invite friends sends a link with the code in it: `https://retro.example.com/join/KZPW`.
The link is made from `EXPO_PUBLIC_WEB_URL`, so the app has to be built for a hosted site: an `https://`
address on a domain, with no port and nothing after it. Without one, as in development, Share sends the code
alone.

A tap on the link opens one of two things:

- **The website's page for the code**, on any phone or computer, from the day the site is hosted. It says
  whether the room is still open, has an "Open in the app" button (the app's own address,
  `yaarcode://join/KZPW`) and says where to get the app. Nothing is played there.
- **The app itself, in that room**, once the phone knows that the site and the app belong together. That
  takes the two steps below. A player who is already in another room is asked before being taken out of it,
  and a link to a room that has closed says so.

**1. The site vouches for the app.** Two more settings on the server, set like the ones in [Settings](#settings):

| Setting | What to put in | The server then answers |
|---|---|---|
| `APPLE_TEAM_ID` | The team id of the Apple developer account the app is signed with: ten letters and digits, under Membership details at developer.apple.com. | `/.well-known/apple-app-site-association` |
| `ANDROID_CERT_SHA256` | The SHA-256 fingerprint of the certificate the Android app is signed with. For an app from Google Play that is Google's certificate, shown in Play Console under App signing. `eas credentials -p android` shows the one EAS builds with. Several are separated by commas. | `/.well-known/assetlinks.json` |

Until a setting is filled in, its address answers "not found" and links keep opening the website's page. A
value that cannot be right is reported when the server starts and counts as unset. A hosted server says at
each start which phones a link can open the app on. The two addresses are answered by the server, so the
site in `EXPO_PUBLIC_WEB_URL` has to be the address the server is reached at, as it is when one process
serves everything.

**2. The app is built for the site.** `apps/mobile/app.config.ts` adds the site to what a build declares, for
addresses made of `/join/` and four characters and for nothing else on the site. It reads two settings when
the app is built:

```bash
EXPO_PUBLIC_WEB_URL=https://retro.example.com
APPLE_TEAM_ID=ABCDE12345
```

- Android needs `EXPO_PUBLIC_WEB_URL` alone.
- The iPhone app claims the site only when the build is also given `APPLE_TEAM_ID`, the same value as on the
  server. The account the app is signed with has to allow the claim, and a build that asks for something its
  signing does not allow fails. A free Apple account is not expected to allow it, so leave `APPLE_TEAM_ID`
  out of a build made with one. Links then open the website's page on that phone, and its "Open in the app"
  button does the rest.
- `npx expo config --type introspect` in `apps/mobile`, run with the same two settings, shows what a build
  would declare. Expo Go takes no notice of either.

The order matters. A phone asks the site when the app is installed or updated, not at each tap, so fill in
the server's settings first and install the app after. An iPhone asks through Apple's servers, which fetch
the file within a day and look again about once a week. An Android phone checks shortly after the install.

To check the site's half:

```bash
curl -i https://retro.example.com/.well-known/apple-app-site-association
```

```bash
curl -i https://retro.example.com/.well-known/assetlinks.json
```

Each must answer 200 with JSON and without a redirect. On an Android phone that has the app,
`adb shell pm get-app-links com.yaarcode.app` shows `verified` beside the domain. On an iPhone, tap the
link in Notes or in a chat: a link typed into Safari's address bar always opens the page.

- **The app's identifier in both files** is `com.yaarcode.app`, kept in `apps/server/src/app-links.ts`. If
  `bundleIdentifier` or `package` in `apps/mobile/app.json` changes, change it there too. `npm test` fails
  until they match. Neither store lets an app's identifier change once the app has been uploaded there,
  so settle it before the first upload. On Android it is part of the app's address in Google Play.
- **The app's own addresses** start with `yaarcode://`: `scheme` in `apps/mobile/app.json` and
  `APP_SCHEME` in `packages/engine/src/invite.ts`, which `npm test` also holds together. An installed app
  answers only the one it was built with.
- **Where to get the app.** `APP_STORE_URL` and `PLAY_STORE_URL` on the server are the app's pages in the two
  stores. The invite page and "Get the app" on the front page link to each one that is set, and say "Coming
  soon" for the other.
- **In development** the website's page is at http://localhost:5173/join/KZPW. Expo Go cannot be opened by a
  website link or by `yaarcode://`. To see what the app does with a link, hand it one in Expo Go's own
  form: `npx uri-scheme open "exp://127.0.0.1:8081/--/join/KZPW" --ios`.

### Store builds

The app that goes to TestFlight and the App Store is built in Expo's cloud (EAS Build), not on this
computer. `apps/mobile/eas.json` is what the cloud reads, and its `production` profile is the store build:

- **The site.** `env` gives the build `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_WEB_URL`. An installed app has no
  bundler to find a server through, so a build made without them looks for its server on the phone itself.
  `npm test` fails unless both are the same `https://` address on a domain.
- **Invite links.** The same `env` gives the build `APPLE_TEAM_ID`, the Apple team that signs the app, so
  the iPhone app claims the site. The server has to be given the same value, and before the app is installed
  (see [Invite links](#invite-links)). `npm test` fails when the build would not claim the site. Each build
  makes Apple's settings for the app's identifier match what the build claims: with the team named it
  switches Associated Domains on there, and without it switches them off.
- **Build numbers.** Apple wants a new build number with every upload. Expo keeps count
  (`appVersionSource` and `autoIncrement`), starting at 1. The version people see is `version` in
  `apps/mobile/app.json` and is raised by hand for each release.
- **iPhones only.** `ios.supportsTablet` in `app.json` is `false`, because the app has never been tried on an
  iPad. iPad support can be added in a later version. Taking it away again is another matter: by developers'
  reports, Apple refuses an upload that drops a kind of device the released version supports.

From `apps/mobile`, signed in to Expo (`npx eas-cli@latest whoami` says who):

```bash
npx eas-cli@latest build --platform ios --profile production --auto-submit
```

The builds belong to one project in the Expo account, named by its id in `app.json`
(`extra.eas.projectId`). That project keeps the count of build numbers and the app's signing, and the
command works only for someone signed in to the Expo account that owns it. `npm test` fails when the id is
missing: without it the command offers to make a new project, which would count build numbers from 1 again.

The first build asks to sign in to the Apple developer account, makes the certificate and the profile the
app is signed with, and keeps them with Expo, so later builds can be made without that sign-in.
`--auto-submit` hands the finished build to App Store Connect, where it appears under TestFlight
once Apple has processed it. Releasing to the App Store is a separate step taken there by hand.

Expo picks the build machine by the Expo version. For SDK 58 it has Xcode 27.1. Apple takes uploads built
with Xcode 26 or newer, and from April 2027 only ones built with the iOS 27 SDK
([Apple's list](https://developer.apple.com/news/upcoming-requirements/)), so the build meets both.

`.github/workflows/iphone-build.yml` makes the same build on one of GitHub's Macs with that Xcode, from the
same `production` settings, and stops before signing. It fails when the app does not compile, when the
result has the wrong identifier, name, version or kinds of device, when the site's address is not inside
it, when the iPhone project does not claim the site for invite links, or when it lacks the file that gives
Apple the reasons for the system calls its libraries make. It
also runs Expo's own project check (`npx expo-doctor`), which fails it too, for example when a native
library the app needs is not among the app's own packages. It
cannot show that Apple accepts the build or that the app runs: only a signed build on a phone shows that.

Expo brings out fixed releases of its packages between Expo versions. When the app's packages are behind
them the same workflow says so as a warning, with the list in the run's summary, and does not fail.
`npx expo install --fix` in `apps/mobile` takes the newer releases. Try the app in Expo Go afterwards: the
Expo Go app has its own copy of the native libraries, and it has to be recent enough for them.

The same profile would build the Android app (`--platform android`). That has not been tried.

## Before going live

- Friend and invite updates reach the app by polling every few seconds; push notifications are not set up.
- Difficulty and level length were tuned against the computer players only. Play each game with people and adjust.
- Computer players in a room have only played each other and a stand-in that presses random buttons. How
  strong they feel next to people, in each game, still needs playing with people.
- The app has been run on the iOS simulator in Expo Go. Android and real phones have not been tried yet, so
  vibration, the microphone and how voices share the speaker with the game still need checking on real ones.
- Voices taking turns has been checked in desktop browser pages only: four pages in one room, three talking
  at once and then all four talking whenever they liked, with what each page played and when read from its
  sound output. It has never been heard on a phone, with real voices or with a real microphone closing.
- No signed build of the app exists yet. The iPhone app has been compiled unsigned on one of GitHub's Macs
  and never signed, uploaded to Apple or opened on a phone outside Expo Go. See [Store builds](#store-builds).
- Vibration has only been checked as far as the play screen asking the app for it. An iPhone gives none in
  Low Power Mode, and probably none while the talk button is held, because iOS keeps vibration quiet while
  the microphone records. Neither has been tried on a phone.
- The engines, the wheel, the lift's motor, every tune and the three volumes have been measured in a
  desktop browser (what plays, when, how loud and at what pitch) and never heard, on a phone or anywhere
  else. The tunes were written as notes and checked for time, key and clashing notes, which says nothing
  about whether they are good tunes. Whether any of it sounds right, how it balances on a phone's small
  speaker, whether a tune wears thin over a long evening and what it all costs a battery still need a
  phone and ears.
- Invite links have been tried in a desktop browser only: the website's page for a code, what the app does
  with a link, and what a build would declare. That a tapped link opens the installed app has not been tried
  on any phone. It cannot be until the app is built for a hosted site and, on iPhone, signed by a paid
  developer team. See [Invite links](#invite-links).
- Set `REPORT_WEBHOOK_URL` so someone hears about a report when it is sent; without it, reports only show
  on the website. The alert has only been checked against a stand-in, so send one test report after setting it.
- The creator side is switched off on a new server (`CREATORS`), so the website promotes the app and nobody
  can make levels, sprites or a creator page. See [The creator side](#the-creator-side) before switching it on.
- Once it is on, a new creator's first level stays out of the gallery until an admin approves it, so someone has to look
  at Admin, Levels, Waiting on the website. Without `REPORT_WEBHOOK_URL` nothing says a level is waiting
  except the number beside the Admin link. See [A new creator's first level](#a-new-creators-first-level).
- The name filter is a short English word list. It will miss other languages and clever spellings, and
  cannot see what is drawn in a level or a sprite, so reports still need watching.
- Suspending a guest does not keep them out: the app can start over as a new guest.
- Password reset by email is off until `RESEND_API_KEY` and `MAIL_FROM` are set, which needs a Resend account
  and DNS records on the site's domain. See [Email](#email). On the first hosted server the confirmation
  email arrived, but the mailbox filed it under junk, as mailboxes often do with a domain that has never sent
  mail before. The DMARC record and time both help and neither promises the inbox, so the app and the website
  tell people to look in their junk or spam folder. The other three emails have only been checked against a
  stand-in for Resend. Try each of the four once it is set up.
- An account without a confirmed email address still cannot be recovered when its password is forgotten: the
  player has to start a new one. Accounts made before this have no address until their owner adds one.
- The privacy policy and the terms are drafts. Set the three operator settings (in `apps/web/.env`, or as
  build arguments for the container) and have both texts reviewed by a lawyer before release. Until the
  settings are filled in, both pages say so at the top.
