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
