import { FONT, FONT_ADVANCE, FONT_H } from '@engine/font';
import { View, type ColorValue, type StyleProp, type ViewStyle } from 'react-native';

import { C } from '@/lib/theme';

interface Run { x: number; y: number; w: number }

/** Horizontal runs of lit pixels in a text grid, so a row of eight pixels is one view, not eight. */
function runsOf(rows: string[], offsetX = 0, out: Run[] = []): Run[] {
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] === '.' || row[x] === ' ') {
        x++;
        continue;
      }
      let end = x;
      while (end < row.length && row[end] !== '.' && row[end] !== ' ') end++;
      out.push({ x: offsetX + x, y, w: end - x });
      x = end;
    }
  });
  return out;
}

function Pixels({ runs, px, color }: { runs: Run[]; px: number; color: ColorValue }) {
  return runs.map((r, i) => (
    <View key={i} style={{ position: 'absolute', left: r.x * px, top: r.y * px, width: r.w * px, height: px, backgroundColor: color }} />
  ));
}

/** Text set in the games' own 5x7 bitmap font. */
export function PixelText({ text, px = 3, color = C.ink, style }: { text: string; px?: number; color?: ColorValue; style?: StyleProp<ViewStyle> }) {
  const chars = [...text.toUpperCase()];
  const runs: Run[] = [];
  chars.forEach((ch, i) => runsOf(FONT[ch] ?? FONT['?'] ?? FONT[' '], i * FONT_ADVANCE, runs));
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={text} style={[{ width: Math.max(0, chars.length * FONT_ADVANCE - 1) * px, height: FONT_H * px }, style]}>
      <Pixels runs={runs} px={px} color={color} />
    </View>
  );
}

/** A one-colour pixel drawing from rows of text ('.' is empty). */
export function PixelIcon({ rows, px = 3, color = C.ink, style }: { rows: string[]; px?: number; color?: ColorValue; style?: StyleProp<ViewStyle> }) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no" style={[{ width: rows[0].length * px, height: rows.length * px }, style]}>
      <Pixels runs={runsOf(rows)} px={px} color={color} />
    </View>
  );
}

export const ICONS = {
  home: ['....#....', '...###...', '..#####..', '.#######.', '#########', '.#######.', '.###.###.', '.###.###.', '.###.###.'],
  profile: ['...###...', '..#####..', '..#####..', '...###...', '.........', '..#####..', '.#######.', '#########', '#########'],
  gallery: ['####.####', '####.####', '####.####', '####.####', '.........', '####.####', '####.####', '####.####', '####.####'],
  social: ['.##...##.', '####.####', '####.####', '.##...##.', '.........', '####.####', '####.####', '####.####', '####.####'],
  star: ['...#...', '...#...', '#######', '.#####.', '..###..', '.##.##.', '.#...#.'],
  heart: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'],
  close: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'],
  back: ['..#..', '.#...', '#####', '.#...', '..#..'],
};
