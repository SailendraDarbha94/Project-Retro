/**
 * Reading a tune. A tune is text (see `Tune` in types.ts); this turns it into rows the play screen can
 * step through, and finds what is wrong with one before anybody has to hear it.
 */
import type { Tune, TuneTrack } from './types.ts';

/** Sixteenths in a bar. Every tune is in four-four. */
export const BAR = 16;

const SEMITONE: Record<string, number> = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const NOTE = /^([A-G]#?)(\d)$/;

/** The pitch of a note name such as `A4` (440) in Hz, or 0 for anything that is not one. */
export function noteHz(name: string): number {
  const m = NOTE.exec(name);
  return m ? 440 * 2 ** ((SEMITONE[m[1]] + (Number(m[2]) + 1) * 12 - 69) / 12) : 0;
}

/**
 * Bars that share a rhythm, written once. A digit in `pattern` stands for that note of a bar's own list,
 * so `riff('1 . 2 . 3 . 2 .', 'E4 G4 B4', 'C4 E4 G4')` is the same figure on two chords, one bar each.
 */
export function riff(pattern: string, ...bars: string[]): string {
  const steps = pattern.trim().split(/\s+/);
  return bars
    .map((bar) => {
      const own = bar.trim().split(/\s+/);
      return steps.map((w) => (/^[1-9]$/.test(w) ? own[Number(w) - 1] ?? '?' : w)).join(' ');
    })
    .join(' | ');
}

const words = (text: string): string[] => text.trim().split(/\s+/).filter((w) => w !== '|');

/** A track with its words laid out one to a step, chords spelled out as their notes. */
export interface TuneRow extends TuneTrack {
  /** For each step: the note names that start on it (empty for a rest or a held note). */
  starts: string[][];
  /** For each step: how many steps the notes starting on it last. */
  lasts: number[];
}

export interface TuneRows {
  /** Steps in the tune before it comes round again. */
  steps: number;
  /** Seconds one step lasts. */
  stepS: number;
  tracks: TuneRow[];
  /** One letter for each step, `.` for none. */
  drums: string[];
}

export function tuneRows(tune: Tune): TuneRows {
  const tracks = tune.tracks.map((tr): TuneRow => {
    const row = words(tr.notes);
    const starts = row.map((w) => (w === '.' || w === '-' ? [] : (tr.set?.[w] ?? w).split('+')));
    const lasts = row.map((w, i) => {
      if (w === '.' || w === '-') return 0;
      let n = 1;
      while (i + n < row.length && row[i + n] === '-') n++;
      return n;
    });
    return { ...tr, starts, lasts };
  });
  const steps = tracks[0]?.starts.length ?? 0;
  const drums = tune.drums ? words(tune.drums) : [];
  return { steps, stepS: 60 / tune.bpm / 4, tracks, drums };
}

/** How long the tune lasts before it repeats, in seconds. */
export const tuneSeconds = (tune: Tune): number => {
  const r = tuneRows(tune);
  return r.steps * r.stepS;
};

/** What is wrong with a tune as written; empty when it can be played. */
export function tuneProblems(tune: Tune): string[] {
  const errs: string[] = [];
  if (!(tune.bpm >= 40 && tune.bpm <= 240)) errs.push(`${tune.bpm} beats a minute is not a tempo`);
  if (!tune.tracks.length) return [...errs, 'no tracks'];
  const key = new Set(tune.key.split(/\s+/));
  for (const k of key) if (!(k in SEMITONE)) errs.push(`"${k}" in the key is not a note`);
  const lines: [string, string][] = tune.tracks.map((tr, i) => [`track ${i + 1}`, tr.notes]);
  if (tune.drums) lines.push(['drums', tune.drums]);
  let steps = -1;
  for (const [what, text] of lines) {
    // A bar written short or long throws every bar after it off the beat, which the total can hide.
    const written = text.split('|').map((b) => b.trim()).filter(Boolean);
    written.forEach((b, n) => {
      const len = b.split(/\s+/).length;
      if (len !== BAR) errs.push(`${what}, bar ${n + 1} has ${len} steps, not ${BAR}`);
    });
    const total = words(text).length;
    if (steps < 0) steps = total;
    else if (total !== steps) errs.push(`${what} is ${total} steps long and track 1 is ${steps}`);
  }
  tune.tracks.forEach((tr, i) => {
    if (!(tr.vol > 0 && tr.vol <= 1)) errs.push(`track ${i + 1} has a loudness of ${tr.vol}`);
    for (const w of words(tr.notes)) {
      if (w === '.' || w === '-') continue;
      for (const n of (tr.set?.[w] ?? w).split('+')) {
        const m = NOTE.exec(n);
        if (!m) errs.push(`track ${i + 1}: "${n}" is neither a note nor one of its chords`);
        else if (!key.has(m[1])) errs.push(`track ${i + 1}: ${n} is outside the key (${tune.key})`);
      }
    }
  });
  if (tune.drums) for (const w of words(tune.drums)) if (!'.ksht'.includes(w) || w.length !== 1) errs.push(`drums: "${w}" is not a drum`);
  return [...new Set(errs)];
}

/**
 * The tunes around the games, which belong to no game: `lobby` while a room waits for its players,
 * `results` behind the results of a match, and `night` once, when a party night's final table comes up.
 */
export const HOUSE_TUNES: Record<'lobby' | 'results' | 'night', Tune> = {
  // G major, unhurried: a music box over a held chord. Something to wait to, and to talk over.
  lobby: {
    bpm: 96,
    key: 'G A B C D E F#',
    tracks: [
      {
        wave: 'box', env: 'bell', vol: 0.1,
        notes: `
          B4 - - - D5 - - - G5 - - - D5 - - - |
          E5 - - - - - B4 - G4 - - - B4 - - - |
          C5 - - - E5 - - - G5 - - - E5 - - - |
          F#5 - - - - - D5 - A4 - - - D5 - - - |
          G5 - - - D5 - - - B5 - - - A5 - G5 - |
          E5 - - - - - G5 - B5 - - - G5 - - - |
          E5 - - - C5 - - - D5 - - - F#5 - A5 - |
          G5 - - - - - - - D5 - - - B4 - - -`,
      },
      {
        wave: 'triangle', env: 'soft', vol: 0.045,
        set: { g: 'G3+B3+D4', e: 'E3+G3+B3', c: 'C4+E4+G4', d: 'D4+F#4+A4' },
        notes: [riff('1 - - - - - - - - - - - - - - -', 'g', 'e', 'c', 'd', 'g', 'e'), 'c - - - - - - - d - - - - - - -', riff('1 - - - - - - - - - - - - - - -', 'g')].join(' | '),
      },
      {
        wave: 'bass', env: 'bass', vol: 0.13,
        notes: riff('1 - - - . . . . 2 - - - . . . .', 'G2 D3', 'E2 B2', 'C3 G2', 'D3 A2', 'G2 D3', 'E2 B2', 'C3 D3', 'G2 D3'),
      },
    ],
    drums: new Array(8).fill('k . . . h . . . k . . . h . h .').join(' | '),
    drumVol: 0.5,
  },
  // C major, four bars that neither gloat nor sulk, since the winner and the loser both hear them.
  results: {
    bpm: 92,
    key: 'C D E F G A B',
    tracks: [
      {
        wave: 'box', env: 'bell', vol: 0.1,
        notes: `
          E5 - - - G5 - - - C6 - - - G5 - - - |
          E5 - - - A5 - - - C6 - - - A5 - - - |
          F5 - - - A5 - - - C6 - - - A5 - F5 - |
          D5 - - - G5 - - - B5 - - - D6 - - -`,
      },
      {
        wave: 'bass', env: 'bass', vol: 0.12,
        notes: riff('1 - - - - - - - 2 - - - - - - -', 'C3 G2', 'A2 E3', 'F2 C3', 'G2 D3'),
      },
    ],
  },
  // The end of a party night: four bars of fanfare, once.
  night: {
    bpm: 132,
    key: 'C D E F G A B',
    once: true,
    tracks: [
      {
        wave: 'pulse25', env: 'lead', vol: 0.085,
        notes: `
          C5 - E5 - G5 - C6 - - - G5 - C6 - - - |
          A5 - - - F5 - A5 - C6 - - - A5 - - - |
          B5 - - - G5 - B5 - D6 - - - B5 - D6 - |
          E6 - - - - - - - C6 - - - - - - -`,
      },
      {
        wave: 'square', env: 'pluck', vol: 0.03,
        set: { c: 'E4+G4+C5', f: 'F4+A4+C5', g: 'D4+G4+B4' },
        notes: [riff('1 - . . 1 - . . 1 - . . 1 - . .', 'c', 'f', 'g'), 'c - - - - - - - c - - - - - - -'].join(' | '),
      },
      {
        wave: 'bass', env: 'bass', vol: 0.16,
        notes: [riff('1 - . . 2 - . . 1 - . . 2 - . .', 'C3 G2', 'F2 C3', 'G2 D3'), 'C3 - - - - - - - C2 - - - - - - -'].join(' | '),
      },
    ],
    drums: [...new Array(3).fill('k . h . s . h . k . h . s . h .'), 'k . . . s . . . k . . . . . . .'].join(' | '),
  },
};
