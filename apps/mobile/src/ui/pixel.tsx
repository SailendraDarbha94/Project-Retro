import { FONT, FONT_ADVANCE, FONT_H } from '@engine/font';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Text, View, type ColorValue, type StyleProp, type ViewStyle } from 'react-native';

import { C, useLook } from '@/lib/theme';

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

/** A heading in the games' own 5x7 bitmap font, or in the phone's typeface for the smooth look. */
export function PixelText({ text, px = 3, color = C.ink, style }: { text: string; px?: number; color?: ColorValue; style?: StyleProp<ViewStyle> }) {
  const { smooth } = useLook();
  if (smooth) {
    return (
      <View style={style}>
        <Text accessibilityRole="header" maxFontSizeMultiplier={1.3} style={{ color, fontSize: 6 + px * 6, lineHeight: 10 + px * 7, fontWeight: '800', letterSpacing: px > 4 ? 4 : 0 }}>{text}</Text>
      </View>
    );
  }
  const chars = [...text.toUpperCase()];
  const runs: Run[] = [];
  chars.forEach((ch, i) => runsOf(FONT[ch] ?? FONT['?'] ?? FONT[' '], i * FONT_ADVANCE, runs));
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={text} style={[{ width: Math.max(0, chars.length * FONT_ADVANCE - 1) * px, height: FONT_H * px }, style]}>
      <Pixels runs={runs} px={px} color={color} />
    </View>
  );
}

/** Each icon as a pixel drawing ('.' is empty) and as the phone's own symbol for the smooth look. */
const ICONS = {
  home: { rows: ['....#....', '...###...', '..#####..', '.#######.', '#########', '.#######.', '.###.###.', '.###.###.', '.###.###.'], symbol: { ios: 'house.fill', android: 'home', web: 'home' } },
  profile: { rows: ['...###...', '..#####..', '..#####..', '...###...', '.........', '..#####..', '.#######.', '#########', '#########'], symbol: { ios: 'person.fill', android: 'person', web: 'person' } },
  gallery: { rows: ['####.####', '####.####', '####.####', '####.####', '.........', '####.####', '####.####', '####.####', '####.####'], symbol: { ios: 'square.grid.2x2.fill', android: 'grid_view', web: 'grid_view' } },
  social: { rows: ['.##...##.', '####.####', '####.####', '.##...##.', '.........', '####.####', '####.####', '####.####', '####.####'], symbol: { ios: 'person.2.fill', android: 'group', web: 'group' } },
  star: { rows: ['...#...', '...#...', '#######', '.#####.', '..###..', '.##.##.', '.#...#.'], symbol: { ios: 'star.fill', android: 'star', web: 'star' } },
  heart: { rows: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'], symbol: { ios: 'heart.fill', android: 'favorite', web: 'favorite' } },
  close: { rows: ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'], symbol: { ios: 'xmark', android: 'close', web: 'close' } },
  more: { rows: ['##.##.##', '##.##.##'], symbol: { ios: 'ellipsis', android: 'more_horiz', web: 'more_horiz' } },
  back: { rows: ['..#..', '.#...', '#####', '.#...', '..#..'], symbol: { ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' } },
  gear: { rows: ['...###...', '.#.###.#.', '..#####..', '###...###', '###...###', '###...###', '..#####..', '.#.###.#.', '...###...'], symbol: { ios: 'gearshape.fill', android: 'settings', web: 'settings' } },
} satisfies Record<string, { rows: string[]; symbol: SymbolViewProps['name'] }>;
export type IconName = keyof typeof ICONS;

export function Icon({ name, px = 3, color = C.ink }: { name: IconName; px?: number; color?: ColorValue }) {
  const { smooth } = useLook();
  const { rows, symbol } = ICONS[name];
  const width = rows[0].length * px;
  const height = rows.length * px;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width, height }}>
      {smooth ? <SymbolView name={symbol} size={Math.max(width, height)} tintColor={color} /> : <Pixels runs={runsOf(rows)} px={px} color={color} />}
    </View>
  );
}
