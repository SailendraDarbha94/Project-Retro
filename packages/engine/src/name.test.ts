import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APP_NAME, CODE_LENGTH, FONT, FONT_ADVANCE, FONT_H, FONT_W, WORDMARK, WORDMARK_ROWS } from './index.ts';

test('the wordmark spells the app\'s name, and its tiles are as many as a room code has letters', () => {
  assert.equal(`${WORDMARK.word} ${WORDMARK.code}`.toLowerCase(), APP_NAME.toLowerCase());
  assert.equal(WORDMARK.code.length, CODE_LENGTH);
  // Every letter of it is one the games' font can draw.
  for (const ch of (WORDMARK.word + WORDMARK.code).toUpperCase()) assert.ok(FONT[ch], ch);
});

test('the wordmark is drawn as the word in the games\' letters followed by one tile for each letter of the code', () => {
  const word = [...WORDMARK.word.toUpperCase()];
  const code = [...WORDMARK.code.toUpperCase()];
  const wordW = word.length * FONT_ADVANCE - 1;
  const tileW = FONT_W + 2;
  assert.equal(WORDMARK_ROWS.length, FONT_H + 2);
  for (const row of WORDMARK_ROWS) {
    assert.equal(row.length, wordW + 3 + code.length * tileW + (code.length - 1));
    assert.match(row, /^[#.]+$/);
  }
  const part = (left: number, width: number) => WORDMARK_ROWS.map((row) => row.slice(left, left + width));

  // The word: each letter as the font has it, with an empty line above and below and an empty column between.
  word.forEach((ch, i) => assert.deepEqual(part(i * FONT_ADVANCE, FONT_W), ['.....', ...FONT[ch], '.....'], ch));
  for (let i = 1; i < word.length; i++) assert.deepEqual(part(i * FONT_ADVANCE - 1, 1), Array(FONT_H + 2).fill('.'));
  assert.deepEqual(part(wordW, 3), Array(FONT_H + 2).fill('...'));

  // A tile: lit all round, and inside it the letter is what is left empty.
  const inverse = (row: string) => [...row].map((dot) => (dot === '#' ? '.' : '#')).join('');
  code.forEach((ch, i) => {
    const left = wordW + 3 + i * (tileW + 1);
    assert.deepEqual(part(left, tileW), ['#######', ...FONT[ch].map((row) => `#${inverse(row)}#`), '#######'], ch);
    if (i > 0) assert.deepEqual(part(left - 1, 1), Array(FONT_H + 2).fill('.'));
  });
});
