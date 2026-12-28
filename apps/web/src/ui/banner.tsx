/** The band across the top of a creator's page: a pattern from a short list, drawn in the creator's own colour. */
import { useId } from 'react';
import type { BannerId } from '@retro/engine';

/** One tile of each pattern as rows of pixels: # takes the creator's colour and . stays dark. All are original. */
const TILES: Record<Exclude<BannerId, 'plain'>, string[]> = {
  stripes: ['##......', '.##.....', '..##....', '...##...', '....##..', '.....##.', '......##', '#......#'],
  checks: ['##..', '##..', '..##', '..##'],
  dots: ['....', '.##.', '.##.', '....'],
  bricks: ['#######.', '#######.', '#######.', '........', '###.####', '###.####', '###.####', '........'],
  zigzag: ['...##...', '..####..', '.##..##.', '##....##', '#......#', '........', '........', '........'],
  sparks: ['........', '..#.....', '.###....', '..#.....', '........', '......#.', '.....###', '......#.'],
};

/** Screen pixels for one pixel of a tile. Every tile is 16 or 32 across and high at this size, so a band 64 high shows whole tiles. */
const PX = 4;

/** `sample` is for the small pictures in the settings form, where Plain fills its box like the patterns do. */
export function Banner({ kind, color, height = 64, sample }: { kind: BannerId; color: string; height?: number; sample?: boolean }) {
  const id = useId();
  if (kind === 'plain') return <div className="profile-band" style={{ background: color, ...(sample ? { height, boxSizing: 'content-box' } : {}) }} />;
  const rows = TILES[kind];
  return (
    <svg className="profile-band" width="100%" height={height} style={{ display: 'block', boxSizing: 'content-box', height }} aria-hidden="true" shapeRendering="crispEdges">
      <defs>
        <pattern id={id} width={rows[0].length * PX} height={rows.length * PX} patternUnits="userSpaceOnUse">
          {rows.flatMap((row, y) => [...row.matchAll(/#+/g)].map((run) => <rect key={`${y} ${run.index}`} x={run.index * PX} y={y * PX} width={run[0].length * PX} height={PX} fill={color} />))}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="var(--deep)" />
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}
