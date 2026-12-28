import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BANNERS, LEVEL_ORDERS, MAX_LINKS, SOCIAL_SITES, isBanner, isLevelOrder, readHandle, socialSite } from './index.ts';

const site = (id: string) => socialSite(id)!;
const read = (id: string, typed: string) => readHandle(site(id), typed);

test('the sites a creator can link to are a fixed list, each with a name, a hint and an address of its own', () => {
  assert.deepEqual(SOCIAL_SITES.map((s) => s.id), ['youtube', 'twitch', 'tiktok', 'instagram', 'x', 'threads', 'bluesky', 'reddit', 'github', 'itch']);
  assert.equal(MAX_LINKS, 6);
  for (const s of SOCIAL_SITES) {
    // The hint in the form is itself something the form takes.
    const name = readHandle(s, s.example);
    assert.ok(name, s.id);
    const url = new URL(s.url(name));
    assert.equal(url.protocol, 'https:', s.id);
    assert.equal(url.search + url.hash + url.username + url.port, '', s.id);
    assert.ok(s.show(name).includes('pixelpat'), s.id);
  }
  assert.equal(socialSite('discord'), undefined);
  assert.equal(socialSite(undefined), undefined);
});

test('a name is read from the bare name, the name with its @, or the pasted address of the profile', () => {
  for (const typed of ['pixelpat', '@pixelpat', ' @pixelpat ', 'https://www.youtube.com/@pixelpat', 'youtube.com/@pixelpat/videos', 'http://m.youtube.com/@pixelpat?si=abc']) {
    assert.equal(read('youtube', typed), 'pixelpat', typed);
  }
  assert.equal(read('twitch', 'https://www.twitch.tv/Pixel_Pat'), 'Pixel_Pat');
  assert.equal(read('tiktok', 'https://www.tiktok.com/@pixel.pat?lang=en'), 'pixel.pat');
  assert.equal(read('instagram', 'https://www.instagram.com/pixel.pat/'), 'pixel.pat');
  assert.equal(read('x', 'https://x.com/pixelpat'), 'pixelpat');
  assert.equal(read('x', 'https://twitter.com/pixelpat/status/1'), 'pixelpat');
  assert.equal(read('threads', 'https://www.threads.net/@pixelpat'), 'pixelpat');
  assert.equal(read('threads', 'threads.com/@pixelpat'), 'pixelpat');
  assert.equal(read('bluesky', 'https://bsky.app/profile/PixelPat.bsky.social'), 'pixelpat.bsky.social');
  assert.equal(read('bluesky', '@pixelpat.example.com'), 'pixelpat.example.com');
  assert.equal(read('reddit', 'u/pixel-pat'), 'pixel-pat');
  assert.equal(read('reddit', 'https://old.reddit.com/user/pixel-pat/'), 'pixel-pat');
  assert.equal(read('reddit', 'reddit.com/u/pixel-pat'), 'pixel-pat');
  assert.equal(read('github', 'https://github.com/pixel-pat'), 'pixel-pat');
  assert.equal(read('itch', 'https://PixelPat.itch.io/some-game'), 'pixelpat');
  assert.equal(read('itch', 'pixelpat.itch.io'), 'pixelpat');
});

test('the addresses and the names shown are built from the name alone', () => {
  const built = (id: string, name: string) => [site(id).show(name), site(id).url(name)];
  assert.deepEqual(built('youtube', 'pixelpat'), ['@pixelpat', 'https://www.youtube.com/@pixelpat']);
  assert.deepEqual(built('twitch', 'pixelpat'), ['pixelpat', 'https://www.twitch.tv/pixelpat']);
  assert.deepEqual(built('tiktok', 'pixel.pat'), ['@pixel.pat', 'https://www.tiktok.com/@pixel.pat']);
  assert.deepEqual(built('instagram', 'pixel.pat'), ['@pixel.pat', 'https://www.instagram.com/pixel.pat']);
  assert.deepEqual(built('x', 'pixelpat'), ['@pixelpat', 'https://x.com/pixelpat']);
  assert.deepEqual(built('threads', 'pixelpat'), ['@pixelpat', 'https://www.threads.com/@pixelpat']);
  assert.deepEqual(built('bluesky', 'pixelpat.bsky.social'), ['@pixelpat.bsky.social', 'https://bsky.app/profile/pixelpat.bsky.social']);
  assert.deepEqual(built('reddit', 'pixel-pat'), ['u/pixel-pat', 'https://www.reddit.com/user/pixel-pat']);
  assert.deepEqual(built('github', 'pixel-pat'), ['pixel-pat', 'https://github.com/pixel-pat']);
  assert.deepEqual(built('itch', 'pixelpat'), ['pixelpat.itch.io', 'https://pixelpat.itch.io']);
  // A YouTube handle can be in any script, and its address is written the way a browser sends it.
  const hindi = read('youtube', '@पिक्सलपैट')!;
  assert.equal(hindi, 'पिक्सलपैट');
  assert.equal(site('youtube').url(hindi), `https://www.youtube.com/@${encodeURIComponent('पिक्सलपैट')}`);
  assert.equal(read('youtube', `https://www.youtube.com/@${encodeURIComponent('पिक्सलपैट')}`), 'पिक्सलपैट');
});

test('nothing that could lead somewhere else is taken for a name', () => {
  const never = [
    '', ' ', '@', 'a b', 'a/b', 'a?b=c', 'a#b', 'a%2Fb', 'a\\b', 'a:b', '../x', 'javascript:alert(1)', '<b>x</b>', 'a"b', "a'b",
    'https://example.com/pixelpat', 'https://example.com/@pixelpat', '//example.com', 'pixelpat@example.com',
    'x'.repeat(300),
  ];
  for (const s of SOCIAL_SITES) {
    for (const typed of never) assert.equal(readHandle(s, typed), null, `${s.id}: ${typed.slice(0, 40)}`);
    // An address of one of the other sites is not this site's name either. Threads and Instagram share their names, but not their addresses.
    for (const other of SOCIAL_SITES) {
      if (other === s) continue;
      const address = other.url(readHandle(other, other.example)!);
      assert.equal(readHandle(s, address), null, `${s.id} given ${address}`);
    }
  }
  // A pasted address that is not a profile page.
  assert.equal(read('youtube', 'https://www.youtube.com/channel/UC1234567890'), null);
  assert.equal(read('youtube', 'https://www.youtube.com/watch?v=abc'), null);
  assert.equal(read('bluesky', 'pixelpat'), null);
  assert.equal(read('bluesky', '127.0.0.1'), null);
  assert.equal(read('twitch', 'ab'), null);
  assert.equal(read('x', 'a_name_that_is_too_long'), null);
  assert.equal(read('github', '-pixelpat'), null);
  assert.equal(read('tiktok', 'pixelpat.'), null);
  assert.equal(read('youtube', '.pixelpat'), null);
  assert.equal(read('youtube', `https://www.youtube.com/@%E0%A4%A`), null);
});

test('banners and level orders are short fixed lists', () => {
  assert.deepEqual(BANNERS.map((b) => b.id), ['plain', 'stripes', 'checks', 'dots', 'bricks', 'zigzag', 'sparks']);
  assert.deepEqual(LEVEL_ORDERS.map((o) => o.id), ['popular', 'new', 'name']);
  assert.ok(isBanner('bricks') && !isBanner('flames') && !isBanner(undefined) && !isBanner(3));
  assert.ok(isLevelOrder('name') && !isLevelOrder('random') && !isLevelOrder(null));
});
