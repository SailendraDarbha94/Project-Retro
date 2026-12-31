/**
 * The pictures that stand for the app outside its own screens: the phone app's icon and opening picture,
 * and the website's tab icons. They are drawn by tools/appicon.ts and kept in the repository as files,
 * and two settings files name them. This holds the three together, and to what Apple asks of an icon.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { OPENING_PX, WORDMARK_ROWS } from '@retro/engine';
import { enlarge, PICTURES, type Picture } from '../../../tools/appicon.ts';

const at = (path: string): string => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const picture = (file: string): Picture => {
  const found = PICTURES.find((p) => p.file === file);
  assert.ok(found, `${file} is not one of the pictures tools/appicon.ts draws`);
  return found;
};

/** The pixels of a PNG as the tool writes them: eight bits each of red, green, blue and alpha, rows unfiltered. */
function pixelsOf(png: Buffer, name: string): { size: number; rgba: Uint8Array } {
  assert.equal(png.subarray(1, 4).toString('latin1'), 'PNG', `${name} is not a PNG`);
  const width = png.readUInt32BE(16);
  assert.equal(png.readUInt32BE(20), width, `${name} is not square`);
  assert.deepEqual([png[24], png[25]], [8, 6], `${name} was not written by tools/appicon.ts`);
  const data: Buffer[] = [];
  for (let i = 8; i < png.length; ) {
    const length = png.readUInt32BE(i);
    if (png.subarray(i + 4, i + 8).toString('latin1') === 'IDAT') data.push(png.subarray(i + 8, i + 8 + length));
    i += 12 + length;
  }
  const rows = inflateSync(Buffer.concat(data));
  const rgba = new Uint8Array(width * width * 4);
  for (let y = 0; y < width; y++) {
    const start = y * (width * 4 + 1);
    assert.equal(rows[start], 0, `${name} was not written by tools/appicon.ts`);
    rgba.set(rows.subarray(start + 1, start + 1 + width * 4), y * width * 4);
  }
  return { size: width, rgba };
}

/** The PNGs inside a file: itself, or each size held by an .ico. */
function pngsIn(file: string): Buffer[] {
  const bytes = readFileSync(at(file));
  if (!file.endsWith('.ico')) return [bytes];
  return Array.from({ length: bytes.readUInt16LE(4) }, (_, i) => {
    const entry = 6 + 16 * i;
    const start = bytes.readUInt32LE(entry + 12);
    return bytes.subarray(start, start + bytes.readUInt32LE(entry + 8));
  });
}

const alphas = (file: string): number[] => {
  const { rgba } = pixelsOf(pngsIn(file)[0], file);
  return Array.from({ length: rgba.length / 4 }, (_, i) => rgba[i * 4 + 3]);
};

test('every picture in the repository is the one tools/appicon.ts draws', () => {
  for (const { file, grid, sizes } of PICTURES) {
    const pngs = pngsIn(file);
    assert.equal(pngs.length, sizes.length, file);
    sizes.forEach((size, i) => {
      const { size: found, rgba } = pixelsOf(pngs[i], file);
      assert.equal(found, size, file);
      // Compared as one yes or no: a mismatch would otherwise print a million numbers.
      assert.ok(Buffer.from(rgba).equals(Buffer.from(enlarge(grid, size))), `${file} at ${size} is not what the tool draws. Run: npx tsx tools/appicon.ts`);
    });
  }
});

test('the phone app names pictures that are there, and the icon is one Apple accepts', () => {
  const app = JSON.parse(readFileSync(at('apps/mobile/app.json'), 'utf8')).expo;
  const named: string[] = [app.icon, ...Object.values<string>(app.ios.icon), app.android.adaptiveIcon.foregroundImage, app.android.adaptiveIcon.monochromeImage, app.web.favicon];
  for (const path of named) picture(`apps/mobile/${path.replace('./', '')}`);

  // The icon on the home screen and in the store: 1024 across with nothing see-through, or Apple refuses the upload.
  assert.equal(app.ios.icon.light, app.icon);
  const icon = `apps/mobile/${app.icon.replace('./', '')}`;
  assert.deepEqual(picture(icon).sizes, [1024]);
  assert.ok(alphas(icon).every((a) => a === 255), 'the icon has see-through pixels');
  // The tinted one is filled too. The dark one is the gamepad alone: the phone puts its own dark background behind it.
  assert.ok(alphas(`apps/mobile/${app.ios.icon.tinted.replace('./', '')}`).every((a) => a === 255));
  assert.ok(alphas(`apps/mobile/${app.ios.icon.dark.replace('./', '')}`).some((a) => a === 0));
});

test('the opening picture is the name, as wide as the app draws it over the picture', () => {
  const app = JSON.parse(readFileSync(at('apps/mobile/app.json'), 'utf8')).expo;
  const [, opening] = app.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-splash-screen');
  picture(`apps/mobile/${opening.image.replace('./', '')}`);
  const across = WORDMARK_ROWS[0].length;
  assert.equal(opening.imageWidth, across * OPENING_PX.ios);
  assert.equal(opening.android.imageWidth, across * OPENING_PX.android);
  // Android shows only what falls inside a circle 192 points across, so the name's corners have to be inside it.
  const corner = Math.hypot(across * OPENING_PX.android, WORDMARK_ROWS.length * OPENING_PX.android) / 2;
  assert.ok(corner < 96, `the name reaches ${corner} points from the middle`);
  // The same colour behind the picture as behind the app's first screen.
  assert.equal(opening.backgroundColor, app.backgroundColor);
});

test('the website links tab icons that are there', () => {
  const page = readFileSync(at('apps/web/index.html'), 'utf8');
  const links = [...page.matchAll(/<link rel="(icon|apple-touch-icon)"[^>]*href="\/([^"]+)"/g)].map((m) => m[2]);
  assert.deepEqual(links.sort(), ['apple-touch-icon.png', 'favicon.ico', 'icon-192.png']);
  for (const name of links) {
    picture(`apps/web/public/${name}`);
    assert.ok(existsSync(at(`apps/web/public/${name}`)), name);
  }
  // A browser asks for this one by name even on a page that links nothing, so it has to be at the top of the site.
  assert.ok(existsSync(at('apps/web/public/favicon.ico')));
});
