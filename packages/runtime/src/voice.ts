import { VOICE_RATE, decodeVoice } from '@retro/engine';
import type { Audio } from './audio';

/** Audio held back before a voice starts, to ride out uneven arrival. */
const CUSHION = 0.18;
/** A voice running further behind than this skips ahead instead of lagging for the rest of the sentence. */
const MAX_LAG = 1.2;
/** Someone counts as finished when nothing has come from them for this long. */
const QUIET_MS = 700;

/** Plays the other players' voices as they arrive and keeps track of who is talking. */
export class VoicePlayer {
  private next = new Map<number, number>();
  private talking = new Map<number, number>();

  constructor(
    private audio: Audio,
    /** Called whenever the set of people talking changes. */
    private onChange: (slots: number[]) => void,
  ) {}

  frame(slot: number, d: string): void {
    const pcm = decodeVoice(d);
    if (!pcm) return;
    const fresh = !this.talking.has(slot);
    clearTimeout(this.talking.get(slot));
    this.talking.set(slot, window.setTimeout(() => this.end(slot), QUIET_MS));
    if (fresh) {
      this.next.delete(slot);
      this.audio.play('radio');
      this.changed();
    }

    const out = this.audio.voiceOut();
    if (!out) return;
    const { ctx, node } = out;
    let at = this.next.get(slot) ?? 0;
    if (at < ctx.currentTime + 0.01) at = ctx.currentTime + CUSHION;
    if (at > ctx.currentTime + MAX_LAG) return;
    const buf = ctx.createBuffer(1, pcm.length, VOICE_RATE);
    buf.getChannelData(0).set(pcm);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(node);
    src.start(at);
    this.next.set(slot, at + buf.duration);
  }

  end(slot: number): void {
    const timer = this.talking.get(slot);
    if (timer === undefined) return;
    clearTimeout(timer);
    this.talking.delete(slot);
    this.audio.play('over');
    // What has arrived but not been played yet still counts as talking.
    const left = (this.next.get(slot) ?? 0) - (this.audio.voiceOut()?.ctx.currentTime ?? 0);
    window.setTimeout(() => this.changed(), Math.max(0, Math.min(MAX_LAG, left)) * 1000);
  }

  clear(): void {
    if (!this.talking.size) return;
    for (const t of this.talking.values()) clearTimeout(t);
    this.talking.clear();
    this.next.clear();
    this.changed();
  }

  private changed(): void {
    this.audio.setLevels({ listening: this.talking.size > 0 });
    this.onChange([...this.talking.keys()].sort());
  }
}
