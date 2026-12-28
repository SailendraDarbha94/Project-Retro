/**
 * The small drawings on the A and B buttons: one for each thing a button can do in a game.
 *
 * They are original, one colour, and `BUTTON_ICON` pixels square, drawn as text like every other sprite.
 * A game puts the ones it needs into its own `sprites` with `buttonArt`, in a colour of its palette, and
 * names them in `GameDef.buttons`. The play screen stamps them on the buttons; the game can draw them in
 * its own picture; and because they are ordinary sprites, a level's custom art can replace them.
 */

/** Width and height of a button drawing, in pixels. */
export const BUTTON_ICON = 9;

const ART = {
  /** A tank shell on its way up. */
  shell: [
    '....#....',
    '...###...',
    '..#####..',
    '..#####..',
    '..#####..',
    '..#####..',
    '.........',
    '..#####..',
    '..#####..',
  ],
  /** A ship letting a bolt fly. */
  bolt: [
    '....#....',
    '....#....',
    '.........',
    '....#....',
    '...###...',
    '...###...',
    '.#######.',
    '#########',
    '##..#..##',
  ],
  /** A hand blaster. */
  blaster: [
    '.........',
    '.######.#',
    '#########',
    '########.',
    '.###.#...',
    '.###.....',
    '.###.....',
    '.###.....',
    '.........',
  ],
  /** A feathered dart. */
  dart: [
    '.........',
    '.........',
    '##....#..',
    '.##....#.',
    '#########',
    '.##....#.',
    '##....#..',
    '.........',
    '.........',
  ],
  /** Something round, thrown in an arc. */
  toss: [
    '.....###.',
    '....#####',
    '....#####',
    '....#####',
    '..#..###.',
    '.#.......',
    '#........',
    '#........',
    '.........',
  ],
  /** A handful of glitter. */
  sparkle: [
    '...#.....',
    '...#.....',
    '..###....',
    '#######..',
    '..###....',
    '...#..#..',
    '...#.###.',
    '......#..',
    '.........',
  ],
  /** Up off the ground. */
  jump: [
    '....#....',
    '...###...',
    '..#####..',
    '.#######.',
    '...###...',
    '...###...',
    '...###...',
    '.........',
    '#########',
  ],
  /** Down under a bar. */
  duck: [
    '#########',
    '.........',
    '...###...',
    '...###...',
    '...###...',
    '.#######.',
    '..#####..',
    '...###...',
    '....#....',
  ],
  /** Up and across in one bound. */
  leap: [
    '...######',
    '.....####',
    '....#####',
    '...###.##',
    '..###...#',
    '.###.....',
    '###......',
    '.........',
    '#########',
  ],
  /** A round bomb with its fuse lit. */
  bomb: [
    '......#.#',
    '.....#.#.',
    '....#....',
    '..#####..',
    '.#######.',
    '##.######',
    '#########',
    '.#######.',
    '..#####..',
  ],
  /** The plunger that sets a bomb off from afar. */
  plunger: [
    '.#######.',
    '....#....',
    '....#....',
    '....#....',
    '#########',
    '#########',
    '##.....##',
    '#########',
    '#########',
  ],
  /** Faster, for a while. */
  boost: [
    '.........',
    '##..##...',
    '.##..##..',
    '..##..##.',
    '...##..##',
    '..##..##.',
    '.##..##..',
    '##..##...',
    '.........',
  ],
  /** A ring that spreads out from the ship. */
  pulse: [
    '..#####..',
    '.#.....#.',
    '#.......#',
    '#...#...#',
    '#..###..#',
    '#...#...#',
    '#.......#',
    '.#.....#.',
    '..#####..',
  ],
  /** Foot down. */
  gas: [
    '....#....',
    '...###...',
    '..##.##..',
    '.##...##.',
    '....#....',
    '...###...',
    '..##.##..',
    '.##...##.',
    '.........',
  ],
  /** A burst of flame. */
  flame: [
    '....#....',
    '...##....',
    '...###...',
    '..####.#.',
    '.#######.',
    '.###.###.',
    '.##...##.',
    '.##...##.',
    '..#####..',
  ],
} satisfies Record<string, string[]>;

export type ButtonArt = keyof typeof ART;
export const BUTTON_ART: Record<ButtonArt, string[]> = ART;

/** One of the drawings as sprite rows, in the palette character `ch` of the game that uses it. */
export function buttonArt(name: ButtonArt, ch: string): string[] {
  return ART[name].map((row) => row.replace(/#/g, ch));
}
