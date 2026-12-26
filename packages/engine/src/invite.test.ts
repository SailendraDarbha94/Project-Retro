import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_SCHEME, CODE_ALPHABET, CODE_LENGTH, appLink, inviteHost, inviteLink, inviteMessage, invitePath, roomCode } from './index.ts';

test('a room code is tidied the way the server reads it, and anything else is refused', () => {
  assert.equal(roomCode('KZPW'), 'KZPW');
  assert.equal(roomCode(' kzpw\n'), 'KZPW');
  for (const bad of ['', 'KZP', 'KZPWX', 'KZ W', 'KZ1W', 'KZPW/', '../..', undefined, null, 42, ['KZPW', 'QRST']]) assert.equal(roomCode(bad), null, String(bad));
  // Every code the server can hand out passes.
  for (const letter of CODE_ALPHABET) assert.equal(roomCode(letter.repeat(CODE_LENGTH)), letter.repeat(CODE_LENGTH));
});

test('an invite link is the website address followed by /join and the code', () => {
  assert.equal(invitePath('KZPW'), '/join/KZPW');
  assert.equal(inviteLink('https://retro.example.com', 'KZPW'), 'https://retro.example.com/join/KZPW');
  assert.equal(inviteLink('https://retro.example.com/', 'KZPW'), 'https://retro.example.com/join/KZPW');
  assert.equal(inviteLink(' HTTPS://Retro.Example.COM ', 'KZPW'), 'https://retro.example.com/join/KZPW');
  assert.equal(inviteLink('https://play.retro-games.example.co.uk', 'QRST'), 'https://play.retro-games.example.co.uk/join/QRST');
});

test('no link is made for an address that could not open the app on a friend\'s phone', () => {
  for (const site of [
    'http://192.168.1.20:5173', // the website on a development computer
    'http://localhost:5173',
    'http://retro.example.com', // not https
    'https://localhost',
    'https://retro.example.com:8443', // phones only check the usual https port
    'https://retro.example.com/app', // the site has to be at the top of its domain
    'https://retro.example.com/?x=1',
    'https://user@retro.example.com',
    'retro.example.com',
    '',
  ]) {
    assert.equal(inviteHost(site), null, site);
    assert.equal(inviteLink(site, 'KZPW'), null, site);
  }
});

test('the app has an address of its own for a room', () => {
  assert.equal(APP_SCHEME, 'projectretro');
  assert.equal(appLink('KZPW'), 'projectretro://join/KZPW');
});

test('the shared message carries the link and the code, or the code alone when there is no link', () => {
  const withLink = inviteMessage('KZPW', 'https://retro.example.com/join/KZPW');
  assert.equal(withLink, 'Join my Project Retro room. Tap https://retro.example.com/join/KZPW or type the code KZPW in the app.');
  // Chat apps end a link at the first space, so one must follow it.
  assert.match(withLink, /https:\/\/retro\.example\.com\/join\/KZPW /);
  assert.equal(inviteMessage('KZPW', null), 'Join my Project Retro room. The code is KZPW');
});
