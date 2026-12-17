import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_PREFS, VOICE_FRAME, VOICE_FRAME_CHARS, VOICE_RATE, VoiceEncoder, cleanPrefs, decodeVoice, isVoiceFrame } from './index.ts';

const tone = (hz: number, rate: number, seconds: number, amp: number) =>
  Int16Array.from({ length: Math.round(rate * seconds) }, (_, i) => Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * amp));

/** How much of `x` is the given frequency, 0 to 1. */
function purity(x: Float32Array, hz: number): number {
  let re = 0, im = 0, power = 0;
  x.forEach((v, i) => {
    re += v * Math.cos((2 * Math.PI * hz * i) / VOICE_RATE);
    im += v * Math.sin((2 * Math.PI * hz * i) / VOICE_RATE);
    power += v * v;
  });
  return (2 * (re * re + im * im)) / (x.length * power);
}

const decodeAll = (frames: string[]) => {
  const parts = frames.map((f) => decodeVoice(f)!);
  const out = new Float32Array(parts.length * VOICE_FRAME);
  parts.forEach((p, i) => out.set(p, i * VOICE_FRAME));
  return out;
};

for (const rate of [8000, 16000, 44100, 48000]) {
  test(`a tone recorded at ${rate} Hz survives the trip at the right pitch and length`, () => {
    const enc = new VoiceEncoder();
    const pcm = tone(440, rate, 1, 12000);
    const frames: string[] = [];
    // Phones hand over buffers of any size.
    for (let i = 0; i < pcm.length; i += 733) frames.push(...enc.push(pcm.subarray(i, i + 733), rate));
    frames.push(...enc.flush());
    assert.ok(frames.length === 10 || frames.length === 11, `${frames.length} frames`);
    for (const f of frames) assert.equal(f.length, VOICE_FRAME_CHARS);
    assert.ok(purity(decodeAll(frames).subarray(VOICE_FRAME, VOICE_FRAME * 9), 440) > 0.97);
  });
}

test('a frame decodes the same on its own as after the ones before it', () => {
  const enc = new VoiceEncoder();
  const frames = enc.push(tone(300, VOICE_RATE, 1, 9000));
  const alone = decodeVoice(frames[5])!;
  assert.ok(purity(alone, 300) > 0.97);
});

test('quiet speech is lifted and silence stays silent', () => {
  const quiet = decodeAll(new VoiceEncoder().push(tone(440, VOICE_RATE, 1, 1500)));
  assert.ok(Math.max(...quiet) > 0.25);
  const silent = decodeAll(new VoiceEncoder().push(new Int16Array(VOICE_RATE)));
  assert.ok(Math.max(...silent.map(Math.abs)) < 0.001);
});

test('stereo is mixed down to one channel', () => {
  const mono = tone(440, VOICE_RATE, 0.5, 8000);
  const stereo = new Int16Array(mono.length * 2);
  mono.forEach((v, i) => stereo.set([v, v], i * 2));
  assert.deepEqual(new VoiceEncoder().push(stereo, VOICE_RATE, 2), new VoiceEncoder().push(mono));
});

test('anything that is not a frame is turned away', () => {
  const [ok] = new VoiceEncoder().push(tone(440, VOICE_RATE, 0.1, 8000));
  assert.ok(isVoiceFrame(ok));
  for (const bad of [null, 5, '', ok.slice(4), ok + 'AAAA', '<' + ok.slice(1), ok.slice(0, -4) + '====']) {
    assert.equal(isVoiceFrame(bad), false);
    assert.equal(decodeVoice(bad as string), null);
  }
});

test('stored preferences are repaired field by field', () => {
  assert.deepEqual(cleanPrefs(null), DEFAULT_PREFS);
  assert.deepEqual(cleanPrefs({ look: 'smooth', sound: 4, voice: 'loud', talk: 'shout', lefty: true, extra: 1 }), { ...DEFAULT_PREFS, look: 'smooth', lefty: true });
});
