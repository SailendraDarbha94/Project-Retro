import { VOICE_RATE, VoiceTurns, decodeVoice, isVoiceFrame } from '@retro/engine';
import type { Audio } from './audio';

/** How often to ask what to play next while anyone is talking or waiting to be heard. */
const TICK_MS = 50;
const clock = () => performance.now() / 1000;

/**
 * Plays the other players' voices one at a time, in the order they began, and keeps track of who is
 * being heard and who is waiting. Which frame is played when is decided by `VoiceTurns` in the engine.
 */
export class VoicePlayer {
  private turns = new VoiceTurns();
  private timer = 0;
  /** Sound handed to the speaker that may not have started yet, with its start on the speaker's own clock. */
  private sounds: { src: AudioBufferSourceNode; at: number }[] = [];
  /** Where the last frame handed to the speaker ends, on the speaker's own clock. */
  private until = 0;
  private shown = '';

  constructor(
    private audio: Audio,
    /** Called whenever the person being heard or the people waiting change. */
    private onChange: (now: number | null, next: number[]) => void,
  ) {}

  frame(slot: number, d: string): void {
    if (!isVoiceFrame(d)) return;
    this.turns.frame(slot, d, clock());
    this.step();
  }

  end(slot: number): void {
    this.turns.end(slot);
    this.step();
  }

  /**
   * This player has started or stopped talking. Their speaker is shut while they do, so what the others
   * say meanwhile is kept back and played when they have finished.
   */
  hold(on: boolean): void {
    this.turns.hold(on, clock());
    if (on) this.cut();
    this.step();
  }

  clear(): void {
    if (this.turns.idle) return;
    this.turns.clear();
    this.cut();
    this.step();
  }

  /** Stop what was handed to the speaker and has not started yet. */
  private cut(): void {
    const now = this.audio.voiceOut()?.ctx.currentTime ?? 0;
    for (const s of this.sounds) {
      if (s.at <= now) continue;
      s.src.stop();
      s.src.disconnect();
    }
    this.sounds = [];
    this.until = 0;
  }

  private step(): void {
    const now = clock();
    const step = this.turns.step(now);
    // Without sound yet (nothing on the page has been touched) a voice still takes its turn and its time,
    // so that the screen keeps saying who is talking.
    const out = this.audio.voiceOut();
    if (out && step.play.length) {
      const { ctx, node } = out;
      this.sounds = this.sounds.filter((s) => s.at > ctx.currentTime);
      for (const f of step.play) {
        const pcm = decodeVoice(f.d);
        if (!pcm) continue;
        const buf = ctx.createBuffer(1, pcm.length, VOICE_RATE);
        buf.getChannelData(0).set(pcm);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(node);
        // A frame that follows the one before starts exactly where that one ends, whatever the two clocks say.
        const at = f.joined && this.until > ctx.currentTime ? this.until : ctx.currentTime + (f.at - now);
        src.start(at);
        this.until = at + buf.duration;
        this.sounds.push({ src, at });
      }
    }
    if (step.began.length) this.audio.play('radio');
    else if (step.ended.length) this.audio.play('over');

    const who = this.turns.who();
    const shown = `${who.now}|${who.next}`;
    if (shown !== this.shown) {
      this.shown = shown;
      // Only a voice that is being played counts as listening: one kept back while this player talks changes nothing yet.
      this.audio.setLevels({ listening: who.now !== null });
      this.onChange(who.now, who.next);
    }
    if (this.turns.idle) {
      clearInterval(this.timer);
      this.timer = 0;
    } else if (!this.timer) this.timer = window.setInterval(() => this.step(), TICK_MS);
  }
}
