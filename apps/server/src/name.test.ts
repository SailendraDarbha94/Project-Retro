/** The app's name: the few files that have to spell it out themselves say what the shared code says. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { APP_NAME } from '@retro/engine';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), 'utf8');
const titleOf = (html: string): string | undefined => /<title>([^<]*)<\/title>/.exec(html)?.[1];

test('the phone shows the app under its name, and asks for the microphone in its name', () => {
  const app = JSON.parse(read('apps/mobile/app.json')).expo;
  assert.equal(app.name, APP_NAME);
  const audio = app.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-audio');
  assert.ok(audio[1].microphonePermission.startsWith(`${APP_NAME} uses the microphone only while`));
});

test('the website and the play page carry the name in the browser tab, and the website in its description', () => {
  const web = read('apps/web/index.html');
  assert.equal(titleOf(web), APP_NAME);
  assert.ok(/<meta name="description" content="([^"]*)"/.exec(web)?.[1].startsWith(`${APP_NAME}: `));
  assert.equal(titleOf(read('packages/runtime/src/index.html')), APP_NAME);
});
