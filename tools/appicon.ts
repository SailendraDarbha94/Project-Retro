/**
 * Draws the mobile app's icon set (original pixel art, defined right here) into apps/mobile/assets/images.
 * Run: npx tsx tools/appicon.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Bitmap } from '../apps/server/src/util.ts';

const PAD = [
  '..oooooooooooo..',
  '.oppppppppppppo.',
  '.oppgpppppppcpo.',
  '.opgggppppppppo.',
  '.oppgpppppptppo.',
  '.oppppppppppppo.',
  '.opppoooooopppo.',
  '.oppo......oppo.',
  '..oo........oo..',
];
const COLORS = { o: '#f2c14e', p: '#27274f', g: '#f4ecd8', c: '#ef6f6c', t: '#3ec6b8' };
const WHITE = { o: '#ffffff', p: '#ffffff', g: '#ffffff', c: '#ffffff', t: '#ffffff' };
const BG = '#12122a';

/** A square image with the gamepad centred; `px` is the size of one art pixel. */
function draw(size: number, px: number, opts: { bg?: string; dots?: boolean; palette?: Record<string, string> } = {}): Buffer {
  const bmp = new Bitmap(size, size, opts.bg);
  if (opts.dots) for (let y = px / 2; y < size; y += px) for (let x = px / 2; x < size; x += px) bmp.fill(x - 3, y - 3, 6, 6, '#22224a');
  const x = Math.round((size - PAD[0].length * px) / 2);
  const y = Math.round((size - PAD.length * px) / 2);
  bmp.stamp(PAD, opts.palette ?? COLORS, x, y, px);
  return bmp.png();
}

const out = join(dirname(fileURLToPath(import.meta.url)), '../apps/mobile/assets/images');
mkdirSync(out, { recursive: true });
const files: Record<string, Buffer> = {
  'icon.png': draw(1024, 56, { bg: BG, dots: true }),
  'android-icon-foreground.png': draw(1024, 36),
  'android-icon-background.png': draw(1024, 64, { bg: BG, dots: true, palette: {} }),
  'android-icon-monochrome.png': draw(1024, 36, { palette: WHITE }),
  'splash-icon.png': draw(512, 28),
  'favicon.png': draw(48, 3, { bg: BG }),
};
for (const [name, png] of Object.entries(files)) writeFileSync(join(out, name), png);
console.log(`wrote ${Object.keys(files).length} images to ${out}`);
