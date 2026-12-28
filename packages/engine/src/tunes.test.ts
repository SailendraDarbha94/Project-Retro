import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BAR, GAMES, HOUSE_TUNES, noteHz, riff, tuneProblems, tuneRows, tuneSeconds, type Tune } from './index.ts';

const bar = (w: string) => new Array(BAR).fill(w).join(' ');
const tune = (over: Partial<Tune> = {}): Tune => ({
  bpm: 120,
  key: 'C E G',
  tracks: [{ wave: 'square', env: 'pluck', vol: 0.1, notes: `C4 - - - E4 - . . G4 . . . x - - - | ${bar('.')}`, set: { x: 'C4+E4+G4' } }],
  drums: `${bar('k')} | ${bar('.')}`,
  ...over,
});

test('a note name gives its pitch', () => {
  assert.equal(noteHz('A4'), 440);
  assert.ok(Math.abs(noteHz('C4') - 261.63) < 0.01);
  assert.ok(Math.abs(noteHz('F#5') - 739.99) < 0.01);
  assert.equal(noteHz('A3') * 2, noteHz('A4'));
  for (const not of ['H4', 'A', '4', 'Bb3', '-', '.']) assert.equal(noteHz(not), 0, not);
});

test('a tune is laid out one step to a sixteenth, with held notes and chords', () => {
  const r = tuneRows(tune());
  assert.equal(r.steps, 2 * BAR);
  // 120 beats a minute: a beat is half a second and a sixteenth an eighth of one.
  assert.equal(r.stepS, 0.125);
  assert.equal(tuneSeconds(tune()), 4);
  const t = r.tracks[0];
  assert.deepEqual(t.starts[0], ['C4']);
  assert.equal(t.lasts[0], 4);
  assert.deepEqual(t.starts[1], []);
  assert.equal(t.lasts[4], 2);
  assert.equal(t.lasts[8], 1);
  assert.deepEqual(t.starts[12], ['C4', 'E4', 'G4']);
  assert.equal(t.lasts[12], 4);
  assert.equal(r.drums.length, 2 * BAR);
  assert.equal(r.drums[0], 'k');
});

test('a well written tune has no problems', () => {
  assert.deepEqual(tuneProblems(tune()), []);
});

test('a bar written short or long is found, also when the total still comes out right', () => {
  const short = `${new Array(BAR - 1).fill('.').join(' ')} | ${new Array(BAR + 1).fill('.').join(' ')}`;
  const errs = tuneProblems(tune({ tracks: [{ wave: 'square', env: 'pluck', vol: 0.1, notes: short }] }));
  assert.ok(errs.some((e) => e.includes('bar 1 has 15 steps')), errs.join('; '));
  assert.ok(errs.some((e) => e.includes('bar 2 has 17 steps')), errs.join('; '));
});

test('a note outside the key, a word that is no note, and tracks of different lengths are found', () => {
  const one = (notes: string) => tuneProblems(tune({ tracks: [{ wave: 'square', env: 'pluck', vol: 0.1, notes }] }));
  assert.ok(one(`D4 ${new Array(BAR - 1).fill('.').join(' ')} | ${bar('.')}`).some((e) => e.includes('D4 is outside the key')));
  assert.ok(one(`q ${new Array(BAR - 1).fill('.').join(' ')} | ${bar('.')}`).some((e) => e.includes('"q" is neither a note nor one of its chords')));
  assert.ok(tuneProblems(tune({ drums: bar('k') })).some((e) => e.includes('drums is 16 steps long and track 1 is 32')));
  assert.ok(tuneProblems(tune({ drums: `${bar('z')} | ${bar('.')}` })).some((e) => e.includes('"z" is not a drum')));
  assert.ok(tuneProblems(tune({ bpm: 0 })).length > 0);
  assert.ok(tuneProblems(tune({ tracks: [] })).includes('no tracks'));
});

test('bars that share a rhythm are written once', () => {
  assert.equal(riff('1 . 2 . 3 - x .', 'E4 G4 B4', 'C4 E4 G4'), 'E4 . G4 . B4 - x . | C4 . E4 . G4 - x .');
  assert.equal(riff('1 1', 'k'), 'k k');
  // A figure that asks for a note its bar does not have is caught as a wrong note, not passed over.
  const short = tune({ tracks: [{ wave: 'square', env: 'pluck', vol: 0.1, notes: riff(bar('2'), 'C4') }], drums: undefined });
  assert.ok(tuneProblems(short).length > 0);
});

test("every game's tunes and the tunes around the games are well written, quiet enough together, and neither a jingle nor endless", () => {
  const all: [string, Tune][] = Object.entries(HOUSE_TUNES).map(([name, t]) => [`around the games: ${name}`, t]);
  for (const g of GAMES) {
    assert.ok(Object.keys(g.tunes ?? {}).length > 0, `${g.id} has no tune`);
    for (const [name, t] of Object.entries(g.tunes!)) all.push([`${g.id}: ${name}`, t]);
  }
  for (const [name, t] of all) {
    assert.deepEqual(tuneProblems(t), [], name);
    const secs = tuneSeconds(t);
    assert.ok(secs >= 6 && secs <= 60, `${name} lasts ${secs}s`);
    // Notes of every track can land on one step; together they must leave room for the effects.
    assert.ok(t.tracks.reduce((sum, tr) => sum + tr.vol * (tr.set ? 3 : 1), 0) <= 0.8, `${name} is too loud`);
  }
  // Only the fanfare at the end of a party night stops by itself.
  assert.deepEqual(all.filter(([, t]) => t.once).map(([name]) => name), ['around the games: night']);
});
