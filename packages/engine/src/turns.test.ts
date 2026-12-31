import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VOICE_CUSHION, VOICE_FRAME, VOICE_MAX_SECONDS, VOICE_MAX_WAIT, VOICE_QUIET, VOICE_RATE, VoiceTurns, type VoiceStep } from './index.ts';

const FRAME = VOICE_FRAME / VOICE_RATE;
/** How often the page asks what to play. */
const TICK = 0.05;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

type Said = { slot: number; from: number; to: number; end?: boolean };
type Heard = { slot: number; d: string; at: number; joined: boolean };

/**
 * Play a conversation through to `until`, the way the page does: a frame every 100 ms from everyone who is
 * talking, a question to the queue with each frame and on every tick. Each frame is named after its
 * speaker and its number, so the test can tell what was played and when. `mine` is when this player talks.
 */
function listen(said: Said[], until: number, mine: [number, number][] = [], turns = new VoiceTurns()) {
  const heard: Heard[] = [];
  const began: [number, number][] = [];
  const ended: [number, number][] = [];
  const shown: { t: number; now: number | null; next: number[] }[] = [];
  const take = (t: number, s: VoiceStep) => {
    heard.push(...s.play);
    for (const slot of s.began) began.push([slot, t]);
    for (const slot of s.ended) ended.push([slot, t]);
    const w = turns.who();
    const last = shown.at(-1);
    if (!last || last.now !== w.now || last.next.join() !== w.next.join()) shown.push({ t, ...w });
  };
  const sent = said.map(() => 0);
  for (let i = 0; i * TICK <= until + 1e-9; i++) {
    const t = Math.round(i * TICK * 1000) / 1000;
    for (const [a, b] of mine) {
      if (near(t, a)) turns.hold(true, t);
      if (near(t, b)) turns.hold(false, t);
    }
    said.forEach((s, k) => {
      const due = s.from + sent[k] * FRAME;
      if (due < s.to - 1e-9 && due <= t + 1e-9) {
        turns.frame(s.slot, `${s.slot}:${sent[k]++}`, t);
        take(t, turns.step(t));
      } else if (s.end !== false && sent[k] > 0 && near(t, Math.round(s.to * 1000) / 1000 + TICK)) turns.end(s.slot);
    });
    take(t, turns.step(t));
  }
  return { heard, began, ended, shown, turns };
}

/** No two frames sound at the same moment. */
function assertOneAtATime(heard: Heard[]) {
  const sorted = [...heard].sort((a, b) => a.at - b.at);
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(sorted[i].at >= sorted[i - 1].at + FRAME - 1e-6, `${sorted[i].d} starts at ${sorted[i].at.toFixed(3)}, before ${sorted[i - 1].d} from ${sorted[i - 1].at.toFixed(3)} has finished`);
  }
}

const of = (heard: Heard[], slot: number) => heard.filter((f) => f.slot === slot);
const names = (heard: Heard[]) => heard.map((f) => f.d);
const numbered = (slot: number, n: number) => Array.from({ length: n }, (_, i) => `${slot}:${i}`);

test('one voice alone is played as it arrives: after a short cushion, then without a gap', () => {
  const { heard, began, ended, turns } = listen([{ slot: 1, from: 0, to: 3 }], 5);
  assert.deepEqual(names(heard), numbered(1, 30));
  assert.ok(near(heard[0].at, VOICE_CUSHION));
  assert.equal(heard[0].joined, false);
  for (let i = 1; i < heard.length; i++) {
    assert.ok(heard[i].joined && near(heard[i].at, heard[i - 1].at + FRAME), `frame ${i} at ${heard[i].at}`);
  }
  assert.deepEqual(began, [[1, 0]]);
  // Heard out a moment after the last frame has sounded, and then nothing is left.
  assert.equal(ended.length, 1);
  assert.ok(ended[0][1] >= heard.at(-1)!.at + FRAME - 1e-6 && ended[0][1] < heard.at(-1)!.at + FRAME + 2 * TICK);
  assert.ok(turns.idle);
});

test('two people talking at once are heard one after the other, the one who began first going first', () => {
  const { heard, began, ended } = listen([{ slot: 2, from: 0.5, to: 2.5 }, { slot: 0, from: 0, to: 3 }], 10);
  assertOneAtATime(heard);
  // Nothing either of them said is lost, and nothing is played twice.
  assert.deepEqual(names(of(heard, 0)), numbered(0, 30));
  assert.deepEqual(names(of(heard, 2)), numbered(2, 20));
  assert.deepEqual(names(heard), [...numbered(0, 30), ...numbered(2, 20)]);
  // The second voice starts once the first has finished, behind its own short pause, and then runs without a gap.
  const first = of(heard, 0).at(-1)!;
  const second = of(heard, 2);
  assert.ok(second[0].at >= first.at + FRAME && second[0].at < first.at + FRAME + VOICE_CUSHION + 2 * TICK, `the second voice starts at ${second[0].at}`);
  for (let i = 1; i < second.length; i++) assert.ok(second[i].joined && near(second[i].at, second[i - 1].at + FRAME));
  assert.deepEqual(began.map(([slot]) => slot), [0, 2]);
  assert.deepEqual(ended.map(([slot]) => slot), [0, 2]);
});

test('three people talking at once: each is heard whole, in the order they began', () => {
  const { heard, shown, turns } = listen([{ slot: 3, from: 0.2, to: 4.2 }, { slot: 1, from: 0, to: 5 }, { slot: 2, from: 0.1, to: 2.1 }], 20);
  assertOneAtATime(heard);
  assert.deepEqual(names(heard), [...numbered(1, 50), ...numbered(2, 20), ...numbered(3, 40)]);
  // The screen can say who is being heard and who comes next.
  assert.ok(shown.some((s) => s.now === 1 && s.next.join() === '2,3'), JSON.stringify(shown));
  assert.ok(shown.some((s) => s.now === 2 && s.next.join() === '3'));
  assert.ok(shown.some((s) => s.now === 3 && s.next.length === 0));
  assert.deepEqual(shown.at(-1), { t: shown.at(-1)!.t, now: null, next: [] });
  assert.ok(turns.idle);
});

test('what is said while this player talks waits for them to finish, and none of it is lost', () => {
  // The other two talk over this player, who holds the button from 0.5 to 4.
  const { heard, shown } = listen([{ slot: 1, from: 1, to: 3 }, { slot: 2, from: 2, to: 3.5 }], 12, [[0.5, 4]]);
  assert.ok(heard.every((f) => f.at >= 4), `something was played at ${Math.min(...heard.map((f) => f.at))} into a shut speaker`);
  assertOneAtATime(heard);
  assert.deepEqual(names(heard), [...numbered(1, 20), ...numbered(2, 15)]);
  assert.ok(near(heard[0].at, 4 + VOICE_CUSHION));
  // While talking, the player is shown who is waiting for them.
  assert.ok(shown.some((s) => s.t < 4 && s.now === null && s.next.join() === '1,2'), JSON.stringify(shown));
});

test('starting to talk in the middle of someone takes back what has not started, and they carry on afterwards from there', () => {
  const { heard, shown } = listen([{ slot: 1, from: 0, to: 4 }], 12, [[2, 3]]);
  const before = heard.filter((f) => f.at <= 2);
  const after = heard.filter((f) => f.at >= 3);
  // Handed out before the button was pressed but due after it: these are the ones the page has to stop.
  const stopped = heard.filter((f) => f.at > 2 && f.at < 3);
  assert.ok(stopped.length > 0 && stopped.length <= 4, `${stopped.length} frames were handed out ahead`);
  assert.equal(before.length + stopped.length + after.length, heard.length);
  // Every one of them comes round again, and with the rest nothing is missing and nothing in the wrong order.
  assert.deepEqual(names(after).slice(0, stopped.length), names(stopped));
  assert.deepEqual([...names(before), ...names(after)], numbered(1, 40));
  assert.ok(near(after[0].at, 3 + VOICE_CUSHION) && after[0].joined === false);
  assertOneAtATime([...before, ...after]);
  // While the button is held nobody is shown as heard: the voice that was cut is waiting like any other.
  assert.deepEqual(shown.map(({ now, next }) => `${now}|${next}`), ['1|', 'null|1', '1|', 'null|']);
  assert.ok(near(shown[1].t, 2) && near(shown[2].t, 3));

  // After the shortest press the voice picks up again a cushion later, not when its cut sound would have run out.
  const short = listen([{ slot: 1, from: 0, to: 4 }], 12, [[2, 2.05]]);
  const again = short.heard.filter((f) => f.at >= 2.05 && !f.joined);
  assert.equal(again.length, 1);
  assert.ok(near(again[0].at, 2.05 + VOICE_CUSHION), `it picked up again at ${again[0].at}`);
});

test('someone who talks twice is heard twice, and others who began in between come in between', () => {
  const { heard, began } = listen([{ slot: 1, from: 0, to: 2 }, { slot: 2, from: 1, to: 2 }, { slot: 1, from: 2.5, to: 3.5 }], 12);
  assertOneAtATime(heard);
  assert.deepEqual(names(heard), [...numbered(1, 20), ...numbered(2, 10), ...numbered(1, 10)]);
  assert.deepEqual(began.map(([slot]) => slot), [1, 2, 1]);

  // Also when their first remark is still waiting as they make the second: it does not grow, and nobody is passed over.
  const waiting = listen([{ slot: 2, from: 0, to: 3 }, { slot: 1, from: 0.5, to: 1 }, { slot: 3, from: 1.2, to: 1.7 }, { slot: 1, from: 2, to: 2.5 }], 12);
  assertOneAtATime(waiting.heard);
  assert.deepEqual(names(waiting.heard), [...numbered(2, 30), ...numbered(1, 5), ...numbered(3, 5), ...numbered(1, 5)]);
  assert.deepEqual(waiting.began.map(([slot]) => slot), [2, 1, 3, 1]);
  // On the screen they are named once among those waiting.
  assert.ok(waiting.shown.some((w) => w.now === 2 && w.next.join() === '1,3'), JSON.stringify(waiting.shown));
  assert.ok(waiting.shown.every((w) => new Set(w.next).size === w.next.length));
});

test('a voice whose ending never arrives is taken as finished when it goes quiet, and the next one starts', () => {
  const { heard, ended } = listen([{ slot: 1, from: 0, to: 1, end: false }, { slot: 2, from: 0.3, to: 1.3 }], 8);
  assert.deepEqual(names(heard), [...numbered(1, 10), ...numbered(2, 10)]);
  const [, when] = ended.find(([slot]) => slot === 1)!;
  // The last frame came at 0.9.
  assert.ok(when >= 0.9 + VOICE_QUIET - 1e-6 && when <= 0.9 + VOICE_QUIET + 2 * TICK, `taken as finished at ${when}`);
  assert.ok(of(heard, 2)[0].at < when + VOICE_CUSHION + 2 * TICK);
});

test('a voice is never heard much later than the longest stretch of talking: the oldest part of a long wait is dropped', () => {
  assert.ok(VOICE_MAX_WAIT >= VOICE_MAX_SECONDS && VOICE_MAX_WAIT <= VOICE_MAX_SECONDS + 5);
  // Someone talks for the full thirty seconds, a second person for twenty of them, and a third for ten in the middle.
  const said = [{ slot: 1, from: 0, to: 30 }, { slot: 2, from: 0.1, to: 20.1 }, { slot: 3, from: 15, to: 25 }];
  const { heard, turns } = listen(said, 100);
  assertOneAtATime(heard);
  // Whoever waited behind one full stretch is still heard whole.
  assert.deepEqual(names(of(heard, 1)), numbered(1, 300));
  assert.deepEqual(names(of(heard, 2)), numbered(2, 200));
  // The third waited behind both. Its oldest part is gone, the rest is played in order, and no frame of anyone's is late by more than the limit.
  const third = of(heard, 3);
  assert.ok(third.length > 50 && third.length < 80, `${third.length} of the third voice's 100 frames were played`);
  assert.deepEqual(names(third), numbered(3, 100).slice(100 - third.length));
  for (const f of heard) {
    const [slot, n] = f.d.split(':').map(Number);
    const sent = said.find((s) => s.slot === slot)!.from + n * FRAME;
    assert.ok(f.at - sent <= VOICE_MAX_WAIT + 1, `${f.d} was played ${(f.at - sent).toFixed(1)} s late`);
  }
  assert.ok(turns.idle);
  // A short remark behind two full stretches would be a minute late. Nothing of it is played, and it does not hold the line open.
  const long = listen([{ slot: 1, from: 0, to: 30 }, { slot: 2, from: 0.1, to: 30.1 }, { slot: 3, from: 1, to: 3 }], 100);
  assert.equal(of(long.heard, 1).length + of(long.heard, 2).length, 600);
  assert.equal(of(long.heard, 3).length, 0);
  assert.deepEqual(long.began.map(([slot]) => slot), [1, 2]);
  // It ends without the sound that closes a voice, and is off the screen as soon as nothing of it is left.
  assert.deepEqual(long.ended.map(([slot]) => slot), [1, 2]);
  assert.ok(long.shown.some((w) => w.next.includes(3)));
  assert.ok(long.shown.filter((w) => w.t > 3 + VOICE_MAX_WAIT + 1).every((w) => !w.next.includes(3)), 'a voice with nothing left to play is still shown as waiting');
  assert.ok(long.turns.idle);
});

test('a voice that arrives in a burst is played at its own pace, not all at once', () => {
  const turns = new VoiceTurns();
  for (let i = 0; i < 12; i++) turns.frame(1, `1:${i}`, 5);
  const first = turns.step(5).play;
  assert.ok(first.length >= 3 && first.length < 12, `${first.length} frames handed out at once`);
  const heard = [...first];
  for (let t = 5.05; t < 8; t += TICK) heard.push(...turns.step(t).play);
  assert.deepEqual(names(heard), numbered(1, 12));
  assertOneAtATime(heard);
});

test('clearing forgets everyone at once', () => {
  const turns = new VoiceTurns();
  turns.frame(1, 'a', 0);
  turns.frame(2, 'b', 0);
  turns.step(0);
  assert.deepEqual(turns.who(), { now: 1, next: [2] });
  turns.clear();
  assert.ok(turns.idle);
  assert.deepEqual(turns.who(), { now: null, next: [] });
  assert.deepEqual(turns.step(1), { play: [], began: [], ended: [] });
});
