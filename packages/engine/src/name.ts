/**
 * What the app is called, in one place, so that the app, the website, the play page and the emails cannot
 * come to disagree. "Project Retro" is the name of this repository and its code; players never see it.
 *
 * Three files cannot read this one and spell the name out themselves: apps/mobile/app.json, and the
 * index.html of the website and of the play page. `npm test` fails while one of them says something else
 * (apps/server/src/name.test.ts).
 *
 * The only thing here that needs anything else from the engine is the font, so the phone app can use this
 * file by itself.
 */
import { FONT, FONT_ADVANCE, FONT_H, FONT_W } from './font.ts';

export const APP_NAME = 'Yaar Code';

/**
 * How the name is drawn. The first word is written out. The second is four tiles with a letter each, the
 * way a room's four-letter code is shown, because a code from a friend is what the app is about.
 */
export const WORDMARK = { word: 'Yaar', code: 'CODE' } as const;

/** One tile is its letter with a pixel of tile all round. */
const TILE_W = FONT_W + 2;
const TILE_H = FONT_H + 2;
/** Between the word and the first tile, and between two tiles. */
const WORD_GAP = 3;
const TILE_GAP = 1;

function drawWordmark(): string[] {
  const word = [...WORDMARK.word.toUpperCase()];
  const code = [...WORDMARK.code.toUpperCase()];
  const wordW = word.length * FONT_ADVANCE - 1;
  const width = wordW + WORD_GAP + code.length * TILE_W + (code.length - 1) * TILE_GAP;
  const grid = Array.from({ length: TILE_H }, () => Array<string>(width).fill('.'));
  // The word, in the games' own letters, a pixel down so that it sits in the middle of the tiles' height.
  word.forEach((ch, i) => {
    FONT[ch].forEach((row, y) => [...row].forEach((dot, x) => {
      if (dot === '#') grid[1 + y][i * FONT_ADVANCE + x] = '#';
    }));
  });
  // The tiles: lit all over, with the letter left empty so that whatever is behind shows through.
  code.forEach((ch, i) => {
    const left = wordW + WORD_GAP + i * (TILE_W + TILE_GAP);
    for (let y = 0; y < TILE_H; y++) {
      for (let x = 0; x < TILE_W; x++) {
        const inLetter = y >= 1 && y <= FONT_H && x >= 1 && x <= FONT_W && FONT[ch][y - 1][x - 1] === '#';
        grid[y][left + x] = inLetter ? '.' : '#';
      }
    }
  });
  return grid.map((row) => row.join(''));
}

/**
 * The wordmark as pixels, in one colour: '#' is lit and '.' is empty. 57 pixels wide and 9 tall. The
 * website and the app's pixel look draw it from these rows; the smooth look and the emails build the same
 * shape from their own lettering.
 */
export const WORDMARK_ROWS: readonly string[] = drawWordmark();

/**
 * How large the wordmark is on the phone's opening picture, in points to the pixel. The phone shows that
 * picture before any of the app's code runs, and the app then draws the same name over it at the same
 * place. Android trims the picture to a circle 192 points across, which the name fits at 3 and not at 4.
 *
 * apps/mobile/app.json gives the picture's width on each kind of phone and cannot read this file.
 * `npm test` fails while the two disagree (apps/server/src/icons.test.ts).
 */
export const OPENING_PX = { ios: 4, android: 3 } as const;
