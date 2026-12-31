/**
 * Whose voice a phone plays when several people talk at once: one at a time, in the order they began.
 * The others wait their turn on the listening phone and follow one after another. So does everything said
 * while this player was talking, when their own speaker is shut. Nothing is kept: a frame is handed out
 * once and forgotten, and one that has waited too long is dropped unheard.
 * Kept here, away from the page and its sound, so it can be tested. Times are seconds on any one clock.
 */
import { VOICE_FRAME, VOICE_MAX_SECONDS, VOICE_RATE } from './voice.ts';

/** How long one frame sounds. */
const FRAME = VOICE_FRAME / VOICE_RATE;
/** Audio held back before a voice starts, to ride out uneven arrival. */
export const VOICE_CUSHION = 0.18;
/** Someone counts as finished when nothing has come from them for this long. */
export const VOICE_QUIET = 0.7;
/**
 * A frame that has waited longer than this is not played any more. Long enough to hear one person's longest
 * stretch out first, with the pauses around it.
 */
export const VOICE_MAX_WAIT = VOICE_MAX_SECONDS + 2;
/** Frames are handed out no further ahead of their moment than this, so that little has to be taken back when this player starts to talk. */
const AHEAD = 0.4;
/** A voice whose sound has run out, or is about to, starts again behind a fresh cushion. */
const RUN_DRY = 0.01;

interface Waiting {
  d: string;
  /** When it arrived. */
  came: number;
}

/** One stretch of one person talking. */
interface Turn {
  slot: number;
  /** Arrived and not handed out yet. */
  held: Waiting[];
  /** Handed out and not started yet, in case it has to be taken back. */
  out: (Waiting & { at: number })[];
  /** When the sound handed out so far runs out. */
  until: number;
  /** When the last frame came. */
  last: number;
  /** The speaker has let go of the button, or gone quiet. */
  over: boolean;
  /** Some of it has been handed out. */
  begun: boolean;
}

export interface VoiceStep {
  /** Frames to play, each starting at its own time. A `joined` frame follows the one before it without a gap. */
  play: { slot: number; d: string; at: number; joined: boolean }[];
  /** Whose voice starts with these frames, and whose has just been heard to its end. */
  began: number[];
  ended: number[];
}

export class VoiceTurns {
  private turns: Turn[] = [];
  private shut = false;

  /** A frame from the player in `slot` has arrived. */
  frame(slot: number, d: string, now: number): void {
    let t: Turn | undefined;
    for (const x of this.turns) if (x.slot === slot && !x.over) t = x;
    if (!t) this.turns.push((t = { slot, held: [], out: [], until: 0, last: now, over: false, begun: false }));
    t.held.push({ d, came: now });
    t.last = now;
  }

  /** The player in `slot` has finished talking. What they said is still played to its end. */
  end(slot: number): void {
    for (const t of this.turns) if (t.slot === slot) t.over = true;
  }

  /**
   * This player has started or stopped talking. While they talk their speaker is shut, so nothing is
   * handed out, and what was handed out but has not started yet goes back to wait with the rest.
   */
  hold(on: boolean, now: number): void {
    if (on === this.shut) return;
    this.shut = on;
    const t = this.turns[0];
    if (!on || !t) return;
    t.held.unshift(...t.out.filter((f) => f.at > now).map(({ d, came }) => ({ d, came })));
    t.out = [];
    t.until = 0;
  }

  /** What to play now. Call it whenever a frame has come, and a few times a second while anyone is talking. */
  step(now: number): VoiceStep {
    const step: VoiceStep = { play: [], began: [], ended: [] };
    for (const t of this.turns) {
      if (now - t.last >= VOICE_QUIET) t.over = true;
      while (t.held.length && now - t.held[0].came > VOICE_MAX_WAIT) t.held.shift();
      while (t.out.length && t.out[0].at <= now) t.out.shift();
    }
    // A voice that waited until nothing of it was left drops out without a sound.
    this.turns = this.turns.filter((t) => t.begun || t.held.length || !t.over);
    for (let t = this.turns[0]; t; t = this.turns[0]) {
      while (!this.shut && t.held.length && t.until < now + AHEAD) {
        const f = t.held.shift()!;
        const joined = t.until >= now + RUN_DRY;
        const at = joined ? t.until : now + VOICE_CUSHION;
        if (!t.begun) step.began.push(t.slot);
        t.begun = true;
        t.out.push({ ...f, at });
        step.play.push({ slot: t.slot, d: f.d, at, joined });
        t.until = at + FRAME;
      }
      // The next voice waits until this one has said everything and all of it has been played.
      if (!t.over || t.held.length || now < t.until) break;
      this.turns.shift();
      step.ended.push(t.slot);
    }
    return step;
  }

  /** Who is being heard, and who is waiting to be, in the order they will be. */
  who(): { now: number | null; next: number[] } {
    const head = this.turns[0];
    const now = head?.begun && !this.shut ? head.slot : null;
    const next: number[] = [];
    for (const t of this.turns) if (t.slot !== now && !next.includes(t.slot)) next.push(t.slot);
    return { now, next };
  }

  /** True when nobody is talking and nothing is left to play. */
  get idle(): boolean {
    return this.turns.length === 0;
  }

  /** Forget everything: the room was left, or voices were switched off. */
  clear(): void {
    this.turns = [];
  }
}
