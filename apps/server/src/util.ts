import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

// ---------------------------------------------------------------- ids and passwords

export function newId(bytes = 9): string {
  return randomBytes(bytes).toString('base64url');
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function checkPassword(password: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const want = Buffer.from(hashHex, 'hex');
  const got = scryptSync(password, Buffer.from(saltHex, 'hex'), want.length);
  return got.length === want.length && timingSafeEqual(got, want);
}

// ---------------------------------------------------------------- request helpers

/** An error with an HTTP status, turned into a JSON response by the error handler. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const bad = (msg: string) => new HttpError(400, msg);

/** Wrap a handler so thrown errors (sync or async) reach the error middleware. */
export function wrap(fn: (req: Request, res: Response) => unknown) {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      Promise.resolve(fn(req, res)).catch(next);
    } catch (e) {
      next(e);
    }
  };
}

/** Required trimmed string within a length range. */
export function str(v: unknown, name: string, max: number, min = 1): string {
  if (typeof v !== 'string') throw bad(`${name} is required`);
  const s = v.trim();
  if (s.length < min) throw bad(min === 1 ? `${name} is required` : `${name} must be at least ${min} characters`);
  if (s.length > max) throw bad(`${name} must be at most ${max} characters`);
  return s;
}

export function optStr(v: unknown, name: string, max: number): string | undefined {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw bad(`${name} must be text`);
  if (v.length > max) throw bad(`${name} must be at most ${max} characters`);
  return v.trim();
}

export function int(v: unknown, name: string, lo: number, hi: number): number {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < lo || n > hi) throw bad(`${name} must be a whole number from ${lo} to ${hi}`);
  return n;
}

export const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v);

/** Simple fixed-window rate limiter keyed by an arbitrary string. */
const windows = new Map<string, { n: number; reset: number }>();
export function rateLimit(key: string, max: number, windowMs: number): void {
  const t = Date.now();
  const w = windows.get(key);
  if (!w || w.reset < t) {
    windows.set(key, { n: 1, reset: t + windowMs });
    return;
  }
  if (++w.n > max) throw new HttpError(429, 'Too many requests. Try again in a moment.');
}
/** The same count for where going over must not show: true while there is room, false once there is none. */
export function underLimit(key: string, max: number, windowMs: number): boolean {
  try {
    rateLimit(key, max, windowMs);
    return true;
  } catch {
    return false;
  }
}
setInterval(() => {
  const t = Date.now();
  for (const [k, w] of windows) if (w.reset < t) windows.delete(k);
}, 60_000).unref();

// ---------------------------------------------------------------- pixel art → PNG

export interface PixelSprite {
  palette: Record<string, string>;
  rows: string[];
}

/** Check and normalise a sprite coming from a client. Throws HttpError when malformed. */
export function cleanSprite(v: unknown, maxSize = 64): PixelSprite {
  const s = v as PixelSprite;
  if (!s || typeof s !== 'object' || !Array.isArray(s.rows) || typeof s.palette !== 'object' || !s.palette) throw bad('Sprite is malformed');
  if (s.rows.length < 1 || s.rows.length > maxSize) throw bad(`Sprite height must be 1-${maxSize}`);
  const w = typeof s.rows[0] === 'string' ? s.rows[0].length : 0;
  if (w < 1 || w > maxSize) throw bad(`Sprite width must be 1-${maxSize}`);
  const palette: Record<string, string> = {};
  for (const [k, c] of Object.entries(s.palette)) {
    if (k.length !== 1 || k === '.' || !isColor(c)) throw bad('Sprite palette is malformed');
    palette[k] = c.toLowerCase();
  }
  if (Object.keys(palette).length > 48) throw bad('Sprite uses too many colours');
  for (const row of s.rows) {
    if (typeof row !== 'string' || row.length !== w) throw bad('Sprite rows must all be the same width');
    for (const ch of row) if (ch !== '.' && !(ch in palette)) throw bad('Sprite uses a colour missing from its palette');
  }
  return { palette, rows: s.rows.slice() };
}

function hexRgb(c: string): [number, number, number] {
  const h = c.replace('#', '');
  const f = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
  const n = parseInt(f, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** A small RGBA image that sprites can be stamped onto. */
export class Bitmap {
  readonly data: Uint8Array;
  constructor(
    readonly w: number,
    readonly h: number,
    bg?: string,
  ) {
    this.data = new Uint8Array(w * h * 4);
    if (bg) this.fill(0, 0, w, h, bg);
  }

  fill(x: number, y: number, w: number, h: number, color: string): void {
    const [r, g, b] = hexRgb(color);
    for (let yy = Math.max(0, y); yy < Math.min(this.h, y + h); yy++) {
      for (let xx = Math.max(0, x); xx < Math.min(this.w, x + w); xx++) {
        const i = (yy * this.w + xx) * 4;
        this.data[i] = r;
        this.data[i + 1] = g;
        this.data[i + 2] = b;
        this.data[i + 3] = 255;
      }
    }
  }

  /** Draw sprite rows at (x, y), each sprite pixel `scale` image pixels wide. */
  stamp(rows: string[], palette: Record<string, string>, x: number, y: number, scale = 1): void {
    for (let ry = 0; ry < rows.length; ry++) {
      const row = rows[ry];
      for (let rx = 0; rx < row.length; rx++) {
        const col = palette[row[rx]];
        if (row[rx] !== '.' && col) this.fill(x + rx * scale, y + ry * scale, scale, scale, col);
      }
    }
  }

  png(): Buffer {
    return encodePng(this.w, this.h, this.data);
  }
}

const CRC = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC[n] = c >>> 0;
}
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** Encode 8-bit RGBA pixels as a PNG file. */
export function encodePng(w: number, h: number, rgba: Uint8Array): Buffer {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8; // bit depth
  head[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0; // no filter
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
