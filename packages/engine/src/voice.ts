/**
 * Walkie-talkie audio: 16 kHz mono, IMA ADPCM (4 bits a sample), cut into 100 ms frames.
 * Every frame stands alone, so a lost or skipped one is only a short gap. A frame travels as
 * base64 text in the room's ordinary messages, about 11 kB for each second of talking.
 */
export const VOICE_RATE = 16000;
/** Samples in one frame. */
export const VOICE_FRAME = 1600;
export const VOICE_FRAMES_PER_SECOND = VOICE_RATE / VOICE_FRAME;
/** Longest single stretch of talking. */
export const VOICE_MAX_SECONDS = 30;

const HEADER = 4;
const FRAME_BYTES = HEADER + VOICE_FRAME / 2;
/** Every frame is exactly this many characters. */
export const VOICE_FRAME_CHARS = Math.ceil(FRAME_BYTES / 3) * 4;

const STEPS = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143,
  157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552,
  1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487,
  12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];
const INDEX_STEP = [-1, -1, -1, -1, 2, 4, 6, 8];

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

interface Coder { pred: number; index: number }

/** The change a 4-bit code stands for, applied to `c`. Encoder and decoder share it so they cannot drift apart. */
function apply(c: Coder, code: number): number {
  const step = STEPS[c.index];
  let diff = step >> 3;
  if (code & 4) diff += step;
  if (code & 2) diff += step >> 1;
  if (code & 1) diff += step >> 2;
  c.pred = clamp(code & 8 ? c.pred - diff : c.pred + diff, -32768, 32767);
  c.index = clamp(c.index + INDEX_STEP[code & 7], 0, STEPS.length - 1);
  return c.pred;
}

function quantise(c: Coder, sample: number): number {
  let step = STEPS[c.index];
  let diff = sample - c.pred;
  let code = 0;
  if (diff < 0) {
    code = 8;
    diff = -diff;
  }
  if (diff >= step) { code |= 4; diff -= step; }
  step >>= 1;
  if (diff >= step) { code |= 2; diff -= step; }
  step >>= 1;
  if (diff >= step) code |= 1;
  return code;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_REV = new Map([...B64].map((ch, i) => [ch.charCodeAt(0), i]));

function toBase64(b: Uint8Array): string {
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '=');
  }
  return out;
}

function fromBase64(s: string): Uint8Array {
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((s.length / 4) * 3 - pad);
  for (let i = 0, o = 0; i < s.length; i += 4) {
    const n = [0, 1, 2, 3].reduce((acc, k) => (acc << 6) | (B64_REV.get(s.charCodeAt(i + k)) ?? 0), 0);
    out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

/** True for text that has the exact shape of one voice frame. The server relays nothing else. */
export function isVoiceFrame(d: unknown): d is string {
  return typeof d === 'string' && d.length === VOICE_FRAME_CHARS && /^[A-Za-z0-9+/]+={0,2}$/.test(d);
}

/** Turns microphone audio of any rate and buffer size into frames ready to send. */
export class VoiceEncoder {
  private frame = new Int16Array(VOICE_FRAME);
  private fill = 0;
  private coder: Coder = { pred: 0, index: 0 };
  /** Running average for the resampler: sum and count of input samples in the current output sample. */
  private sum = 0;
  private count = 0;
  private phase = 0;
  /** Slowly falling record of how loud the speaker is, used to lift quiet microphones. */
  private peak = 2000;

  push(pcm: Int16Array, rate = VOICE_RATE, channels = 1): string[] {
    const out: string[] = [];
    const ratio = rate / VOICE_RATE;
    for (let i = 0; i + channels <= pcm.length; i += channels) {
      let v = 0;
      for (let c = 0; c < channels; c++) v += pcm[i + c];
      this.sum += v / channels;
      this.count++;
      this.phase += 1;
      // Averaging everything that falls inside one output sample also filters out what 16 kHz cannot carry.
      while (this.phase >= ratio) {
        this.phase -= ratio;
        if (this.count) {
          this.last = this.sum / this.count;
          this.sum = 0;
          this.count = 0;
        }
        this.frame[this.fill++] = this.last;
        if (this.fill === VOICE_FRAME) out.push(this.seal());
      }
    }
    return out;
  }
  private last = 0;

  /** The unfinished last frame, padded with silence. Call when the button is released. */
  flush(): string[] {
    const out: string[] = [];
    if (this.fill > 0) {
      this.frame.fill(0, this.fill);
      out.push(this.seal());
    }
    this.sum = this.count = this.phase = this.last = 0;
    this.coder = { pred: 0, index: 0 };
    return out;
  }

  private seal(): string {
    const f = this.frame;
    let loud = 0;
    for (const v of f) loud = Math.max(loud, Math.abs(v));
    this.peak = Math.max(loud, this.peak * 0.97, 2000);
    const gain = Math.min(8, 24000 / this.peak);

    const bytes = new Uint8Array(FRAME_BYTES);
    const c = this.coder;
    bytes[0] = c.pred & 255;
    bytes[1] = (c.pred >> 8) & 255;
    bytes[2] = c.index;
    for (let i = 0; i < VOICE_FRAME; i++) {
      const code = quantise(c, clamp(Math.round(f[i] * gain), -32768, 32767));
      apply(c, code);
      bytes[HEADER + (i >> 1)] |= i & 1 ? code << 4 : code;
    }
    this.fill = 0;
    return toBase64(bytes);
  }
}

/** Samples between -1 and 1, at VOICE_RATE. Null when `d` is not a voice frame. */
export function decodeVoice(d: string): Float32Array | null {
  if (!isVoiceFrame(d)) return null;
  const bytes = fromBase64(d);
  const c: Coder = { pred: ((bytes[0] | (bytes[1] << 8)) << 16) >> 16, index: clamp(bytes[2], 0, STEPS.length - 1) };
  const out = new Float32Array(VOICE_FRAME);
  for (let i = 0; i < VOICE_FRAME; i++) out[i] = apply(c, (bytes[HEADER + (i >> 1)] >> (i & 1 ? 4 : 0)) & 15) / 32768;
  return out;
}
