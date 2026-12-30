/**
 * Draws every picture that stands for the app outside its own screens: the phone app's icon set and
 * opening picture into apps/mobile/assets/images, and the website's tab icons into apps/web/public.
 * All of it is original pixel art, defined right here.
 * Run: npx tsx tools/appicon.ts
 *
 * The icon is a dark gamepad on a gold square: one tile of the name, with a gamepad for its letter.
 *
 * Each picture is drawn on a coarse grid of dots and then enlarged, and the grid is chosen so that a dot
 * lands on whole screen pixels at the sizes that matter, which is what keeps pixel art sharp:
 *   20 dots across for the iPhone icon, shown 120 and 180 pixels wide on a home screen;
 *   36 dots across for Android's layers, which the phone draws 108 units wide and trims to the middle 72;
 *   16 dots across for a browser tab, shown 16, 32 or 48 pixels wide.
 *
 * `npm test` holds the files in the repository to what is drawn here (apps/server/src/icons.test.ts).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { encodePng } from '../apps/server/src/util.ts';
import { WORDMARK_ROWS } from '../packages/engine/src/name.ts';

/** The gamepad as one solid shape: '#' its body, 'g' the cross, 'c' and 't' the two buttons. 16 wide, 9 tall. */
const PAD = [
  '..############..',
  '.##############.',
  '.###g#######c##.',
  '.##ggg#########.',
  '.###g######t###.',
  '.##############.',
  '.##############.',
  '.####......####.',
  '..##........##..',
];

const GOLD = '#f2c14e';
const NAVY = '#12122a';
const CREAM = '#f4ecd8';
const CORAL = '#ef6f6c';
const TEAL = '#3ec6b8';
const WHITE = '#ffffff';
const BLACK = '#000000';

/** A colour for each letter of the art. A letter left out is a hole: the background shows through. */
type Palette = Record<string, string>;
/** The icon as the phone shows it by default. */
const ON_GOLD: Palette = { '#': NAVY, g: CREAM, c: CORAL, t: TEAL };
/** One colour, with the cross and the buttons cut out of it. */
const cutOut = (color: string): Palette => ({ '#': color });

/** A picture as dots: a colour, or null where nothing is drawn. */
type Dots = (string | null)[][];

/** A square of `across` dots in the background colour (null for none), with `art` set down at (left, top). */
function dots(across: number, background: string | null, art: readonly string[], palette: Palette, left: number, top: number): Dots {
  const grid: Dots = Array.from({ length: across }, () => Array<string | null>(across).fill(background));
  art.forEach((row, y) => [...row].forEach((letter, x) => {
    if (palette[letter]) grid[top + y][left + x] = palette[letter];
  }));
  return grid;
}

/** The gamepad on a square of `across` dots, in the middle. Where the middle falls between two rows it sits half a dot low: the grips at its foot are slight, and its body is then nearest the middle. */
function pad(across: number, background: string | null, palette: Palette): Dots {
  return dots(across, background, PAD, palette, (across - PAD[0].length) / 2, Math.ceil((across - PAD.length) / 2));
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/**
 * The dots enlarged to `size` pixels across, as RGBA. Where `size` is a whole number of dots every pixel is
 * one dot's colour. Where it is not (1024 across for 20 dots), a pixel on the line between two dots is
 * their mix by area, so that a later reduction to a whole number of pixels per dot comes out sharp.
 */
export function enlarge(grid: Dots, size: number): Uint8Array {
  const n = grid.length;
  const out = new Uint8Array(size * size * 4);
  // For each pixel along one side: the dots it covers, and how much of the pixel each one takes. Counted in
  // whole steps, `n` to a pixel and `size` to a dot, so that nothing is ever a hair over a line.
  const spans = Array.from({ length: size }, (_, p) => {
    const parts: [number, number][] = [];
    for (let d = Math.floor((p * n) / size); d * size < (p + 1) * n; d++) {
      parts.push([d, (Math.min((p + 1) * n, (d + 1) * size) - Math.max(p * n, d * size)) / n]);
    }
    return parts;
  });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (const [dy, wy] of spans[y]) {
        for (const [dx, wx] of spans[x]) {
          const color = grid[dy][dx];
          if (!color) continue;
          const [cr, cg, cb] = rgb(color);
          const w = wy * wx;
          r += cr * w; g += cg * w; b += cb * w; a += w;
        }
      }
      const i = (y * size + x) * 4;
      if (a > 0) {
        out[i] = Math.round(r / a);
        out[i + 1] = Math.round(g / a);
        out[i + 2] = Math.round(b / a);
        out[i + 3] = Math.round(a * 255);
      }
    }
  }
  return out;
}

/** An .ico file holding each size as a PNG, which every current browser reads. */
function ico(images: { size: number; png: Buffer }[]): Buffer {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2); // an icon, not a cursor
  head.writeUInt16LE(images.length, 4);
  let at = head.length;
  images.forEach(({ size, png }, i) => {
    const entry = 6 + 16 * i;
    head[entry] = size; // width, then height
    head[entry + 1] = size;
    head.writeUInt16LE(1, entry + 4); // colour planes
    head.writeUInt16LE(32, entry + 6); // bits per pixel
    head.writeUInt32LE(png.length, entry + 8);
    head.writeUInt32LE(at, entry + 12);
    at += png.length;
  });
  return Buffer.concat([head, ...images.map((image) => image.png)]);
}

/** The name as the app draws it, in the middle of a square as wide as it is. */
const NAME = dots(WORDMARK_ROWS[0].length, null, WORDMARK_ROWS, cutOut(GOLD), 0, (WORDMARK_ROWS[0].length - WORDMARK_ROWS.length) / 2);

const IPHONE = 20;
const ANDROID = 36;
const TAB = 16;

/** One picture file: where it goes from the repository's root, its dots, and the sizes it holds. An .ico holds several. */
export interface Picture {
  file: string;
  grid: Dots;
  sizes: number[];
}

const MOBILE = 'apps/mobile/assets/images';
const WEB = 'apps/web/public';

export const PICTURES: Picture[] = [
  // The icon on an iPhone and in the stores. Apple takes no transparency here, so the gold fills the square.
  { file: `${MOBILE}/icon.png`, grid: pad(IPHONE, GOLD, ON_GOLD), sizes: [1024] },
  // For someone who has set their iPhone's icons to dark: the gamepad in gold, on the dark background the phone supplies.
  { file: `${MOBILE}/ios-icon-dark.png`, grid: pad(IPHONE, null, cutOut(GOLD)), sizes: [1024] },
  // For tinted icons: shades of grey only, which the phone colours itself.
  { file: `${MOBILE}/ios-icon-tinted.png`, grid: pad(IPHONE, BLACK, cutOut(WHITE)), sizes: [1024] },
  // Android's two layers: this one over the gold named in app.json. 1296 is 36 dots of 36 pixels, and divides evenly into every size Android makes from it.
  { file: `${MOBILE}/android-icon-foreground.png`, grid: pad(ANDROID, null, ON_GOLD), sizes: [1296] },
  // The shape alone, which Android colours to match the wallpaper when the phone's owner asks for themed icons.
  { file: `${MOBILE}/android-icon-monochrome.png`, grid: pad(ANDROID, null, cutOut(WHITE)), sizes: [1296] },
  // The opening picture, shown before the app's own code runs: the name, 12 pixels to the dot.
  { file: `${MOBILE}/splash-icon.png`, grid: NAME, sizes: [NAME.length * 12] },
  // The tab icon of the phone app when it is opened in a browser, which is only done to check its screens.
  { file: `${MOBILE}/favicon.png`, grid: pad(TAB, GOLD, ON_GOLD), sizes: [48] },
  // The website: a browser tab, a search result or bookmark, and a shortcut on an iPhone's home screen.
  { file: `${WEB}/favicon.ico`, grid: pad(TAB, GOLD, ON_GOLD), sizes: [16, 32, 48] },
  { file: `${WEB}/icon-192.png`, grid: pad(TAB, GOLD, ON_GOLD), sizes: [192] },
  { file: `${WEB}/apple-touch-icon.png`, grid: pad(IPHONE, GOLD, ON_GOLD), sizes: [180] },
];

/** The bytes of a picture file. */
export function fileOf({ file, grid, sizes }: Picture): Buffer {
  const images = sizes.map((size) => ({ size, png: encodePng(size, size, enlarge(grid, size)) }));
  return file.endsWith('.ico') ? ico(images) : images[0].png;
}

// Only when run as a script: a test that imports this file writes nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  for (const picture of PICTURES) {
    mkdirSync(dirname(join(root, picture.file)), { recursive: true });
    writeFileSync(join(root, picture.file), fileOf(picture));
  }
  console.log(`wrote ${PICTURES.length} pictures`);
}
