/**
 * Tile collision for side-view games. Integer maths only, so results are
 * identical on every device.
 *
 * Positions and speeds are in sub-pixels (FP per pixel); sizes are in pixels.
 */

/** Sub-pixel units per pixel. */
export const FP = 256;

export interface Body {
  /** Left edge, in sub-pixels. */
  x: number;
  /** Top edge, in sub-pixels. */
  y: number;
  /** Speed in sub-pixels per tick. */
  vx: number;
  vy: number;
  /** Size in pixels. */
  w: number;
  h: number;
  /** Standing on something after the latest move. */
  ground: boolean;
}

/** What a tile is to a moving body. */
export const AIR = 0;
export const SOLID = 1;
/** Solid only when landed on from above (jump-through ledge). */
export const LEDGE = 2;

export type TileKind = (tx: number, ty: number) => number;

export interface MoveResult {
  /** -1 hit a wall on the left, 1 on the right, 0 none. */
  hitX: number;
  /** -1 bumped a ceiling, 1 landed, 0 none. */
  hitY: number;
  /** Tile that stopped vertical movement (the one landed on or bumped), when hitY != 0. */
  tileX: number;
  tileY: number;
}

/**
 * Move a body by its velocity against a tile grid, X axis first, then Y.
 * Stops at solid tiles, zeroes the blocked velocity component and sets `ground`.
 * `ts` is the tile size in pixels. Speeds must stay below one tile per tick.
 */
export function moveBody(b: Body, kind: TileKind, ts = 16): MoveResult {
  const T = ts * FP;
  const res: MoveResult = { hitX: 0, hitY: 0, tileX: 0, tileY: 0 };

  if (b.vx !== 0) {
    let nx = b.x + b.vx;
    const ty0 = Math.floor(b.y / T);
    const ty1 = Math.floor((b.y + b.h * FP - 1) / T);
    if (b.vx > 0) {
      const oldEdge = b.x + b.w * FP;
      const newEdge = nx + b.w * FP;
      for (let cx = Math.ceil(oldEdge / T); cx * T < newEdge && !res.hitX; cx++) {
        for (let ty = ty0; ty <= ty1; ty++) {
          if (kind(cx, ty) === SOLID) {
            nx = cx * T - b.w * FP;
            res.hitX = 1;
            break;
          }
        }
      }
    } else {
      for (let cx = Math.floor(b.x / T) - 1; (cx + 1) * T > nx && !res.hitX; cx--) {
        for (let ty = ty0; ty <= ty1; ty++) {
          if (kind(cx, ty) === SOLID) {
            nx = (cx + 1) * T;
            res.hitX = -1;
            break;
          }
        }
      }
    }
    b.x = nx;
    if (res.hitX) b.vx = 0;
  }

  b.ground = false;
  if (b.vy !== 0) {
    let ny = b.y + b.vy;
    const tx0 = Math.floor(b.x / T);
    const tx1 = Math.floor((b.x + b.w * FP - 1) / T);
    if (b.vy > 0) {
      const oldEdge = b.y + b.h * FP;
      const newEdge = ny + b.h * FP;
      for (let cy = Math.ceil(oldEdge / T); cy * T < newEdge && !res.hitY; cy++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const k = kind(tx, cy);
          if (k === SOLID || k === LEDGE) {
            ny = cy * T - b.h * FP;
            res.hitY = 1;
            res.tileX = tx;
            res.tileY = cy;
            break;
          }
        }
      }
    } else {
      for (let cy = Math.floor(b.y / T) - 1; (cy + 1) * T > ny && !res.hitY; cy--) {
        for (let tx = tx0; tx <= tx1; tx++) {
          if (kind(tx, cy) === SOLID) {
            ny = (cy + 1) * T;
            res.hitY = -1;
            res.tileX = tx;
            res.tileY = cy;
            break;
          }
        }
      }
    }
    b.y = ny;
    if (res.hitY) {
      b.vy = 0;
      if (res.hitY > 0) b.ground = true;
    }
  }
  return res;
}

/** Is there something to stand on directly below the body? (Does not move it.) */
export function onGround(b: Body, kind: TileKind, ts = 16): boolean {
  const T = ts * FP;
  const edge = b.y + b.h * FP;
  if (edge % T !== 0) return false;
  const cy = edge / T;
  const tx0 = Math.floor(b.x / T);
  const tx1 = Math.floor((b.x + b.w * FP - 1) / T);
  for (let tx = tx0; tx <= tx1; tx++) {
    const k = kind(tx, cy);
    if (k === SOLID || k === LEDGE) return true;
  }
  return false;
}

/** Pixel position of a body's left/top edge (for drawing and overlap tests). */
export const pxOf = (sub: number): number => Math.floor(sub / FP);
