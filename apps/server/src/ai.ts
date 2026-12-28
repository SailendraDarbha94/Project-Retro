/**
 * AI generators for the creator tools: a level from a description and a pixel
 * sprite from a description.
 *
 * Both ask Claude for structured output, then check it with the same code the
 * rest of the platform uses (the game's own level validator, the sprite checker).
 * A level that fails validation is sent back with the validator's messages for
 * a fix. When no credentials are configured, or the model cannot produce a valid
 * result, the built-in procedural generators answer instead and the response
 * says so.
 *
 * Every answer comes with what it cost, worked out from the tokens the API
 * reports, so that the limits in ai-limits.ts can keep the month's bill bounded.
 */
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { validateLevel, type GameDef, type LevelData } from '@retro/engine';
import { cleanSprite, type PixelSprite } from './util.ts';

const MAX_FIX_ROUNDS = 2;

/**
 * What a token costs, in millionths of a dollar: the same number as the price list's dollars for a
 * million tokens (https://platform.claude.com/docs/en/about-claude/pricing, read on 28 December 2026).
 * A request the model declines can be passed on to an earlier Sonnet (`fallbacks: 'default'` below),
 * which then bills at its own price, so those are listed too.
 */
interface Price { input: number; output: number; cacheWrite5m: number; cacheWrite1h: number; cacheRead: number }
const PRICES = {
  'claude-sonnet-5-6': { input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1 },
  'claude-sonnet-5': { input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.2 },
} satisfies Record<string, Price>;

/** The model the generators ask. It has to be on the price list, or its answers could not be costed. */
export const MODEL: keyof typeof PRICES = 'claude-sonnet-5-6';
const priceOf = (model: string): Price | undefined => (PRICES as Record<string, Price>)[model];

/** The token counts of one attempt, as the API reports them. */
interface Tokens {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation?: { ephemeral_5m_input_tokens: number; ephemeral_1h_input_tokens: number } | null;
  model?: string | null;
}

/**
 * What one answer cost, in millionths of a dollar, rounded up. When the API lists each attempt behind
 * the answer (`usage.iterations`), those are what is billed, each at the price of the model that ran it:
 * the totals beside them cover the last attempt only. A declined attempt reports its tokens whether or
 * not it is billed, and nothing says which, so it is counted: the figure can be a little over the bill
 * and is never under it.
 */
export function costMicros(usage: Tokens & { iterations?: Tokens[] | null }, model: string): number {
  const attempts = usage.iterations?.length ? usage.iterations : [usage];
  let micros = 0;
  for (const u of attempts) {
    // A model that is not on the list is charged as the one that was asked for.
    const p = priceOf(u.model ?? model) ?? priceOf(model) ?? PRICES[MODEL];
    const written = u.cache_creation
      ? u.cache_creation.ephemeral_5m_input_tokens * p.cacheWrite5m + u.cache_creation.ephemeral_1h_input_tokens * p.cacheWrite1h
      : (u.cache_creation_input_tokens ?? 0) * p.cacheWrite5m;
    micros += u.input_tokens * p.input + u.output_tokens * p.output + written + (u.cache_read_input_tokens ?? 0) * p.cacheRead;
  }
  return Math.ceil(micros);
}

/** The one call the generators make, so that a test can answer it without the network. */
export interface AiClient {
  beta: { messages: { create(body: Anthropic.Beta.MessageCreateParamsNonStreaming): PromiseLike<Anthropic.Beta.BetaMessage> } };
}

/** undefined until the real client is first needed; null when there is none. */
let client: AiClient | null | undefined;
/** True while a test has put its own client, or none, in place of the real one. */
let standIn = false;
let authFailedAt = 0;

function getClient(): AiClient | null {
  if (client === undefined) {
    try {
      // Credentials come from the environment (ANTHROPIC_API_KEY, or an `ant auth login` profile).
      client = new Anthropic({ maxRetries: 1, timeout: 180_000 });
    } catch {
      client = null;
    }
  }
  return client;
}

/**
 * For tests: answer the generators with this instead of calling Claude, or with `null` leave them with
 * no AI at all, whatever credentials the machine has. `undefined` puts the real client back.
 */
export function useAiClient(instead: AiClient | null | undefined): void {
  client = instead;
  standIn = instead !== undefined;
  authFailedAt = 0;
}

/** Whether AI generation looks usable. A failed sign-in turns it off for five minutes. */
export function aiConfigured(): boolean {
  if (Date.now() - authFailedAt < 300_000) return false;
  if (standIn) return client !== null;
  return !!(
    process.env.ANTHROPIC_API_KEY ||
    process.env.ANTHROPIC_AUTH_TOKEN ||
    process.env.ANTHROPIC_PROFILE ||
    existsSync(join(homedir(), '.config', 'anthropic'))
  );
}

export interface AiResult<T> {
  value: T;
  /** 'ai' when Claude produced it, 'builtin' when the procedural generator did. */
  source: 'ai' | 'builtin';
  /** Why the built-in generator was used, when it was. */
  note?: string;
  /** What Claude's answers cost in millionths of a dollar, also when the built-in generator answered in the end. */
  micros: number;
  /** How many answers came back from Claude. None means it was never reached, so nothing was charged. */
  answers: number;
}

interface Reply<T> {
  /** The answer in the asked-for shape, or null when there is none to use. */
  out: T | null;
  stop: Anthropic.Beta.BetaMessage['stop_reason'];
  content: Anthropic.Beta.BetaMessage['content'];
  micros: number;
}

/**
 * One request for an answer in a fixed shape. The answer is only read when the model finished it: one
 * that was declined, cut short or never fitted the shape is not, but its cost is still reported. That
 * is why this reads the answer itself and does not use the SDK's `parse()`, which throws on a broken
 * answer and loses the token counts with it.
 */
async function ask<T>(c: AiClient, shape: z.ZodType<T>, system: string, messages: Anthropic.Beta.BetaMessageParam[]): Promise<Reply<T>> {
  const format = betaZodOutputFormat(shape);
  const res = await c.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    // A request the model declines on policy grounds is tried once more on the model Anthropic names for that.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system,
    messages,
    output_config: { effort: 'medium', format },
  });
  let out: T | null = null;
  if (res.stop_reason === 'end_turn') {
    const text = res.content.filter((b) => b.type === 'text').at(-1)?.text;
    try {
      if (text) out = format.parse(text);
    } catch {
      out = null;
    }
  }
  return { out, stop: res.stop_reason, content: res.content, micros: costMicros(res.usage, res.model) };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h;
}

/** Turn an SDK failure into a short reason a creator can read. Marks sign-in failures. */
function reason(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
    authFailedAt = Date.now();
    return 'The AI service rejected the server credentials.';
  }
  if (e instanceof Anthropic.RateLimitError) return 'The AI service is busy right now.';
  if (e instanceof Anthropic.APIConnectionError) return 'The AI service could not be reached.';
  if (e instanceof Anthropic.APIError) return `The AI service returned an error (${e.status ?? 'unknown'}).`;
  console.error('AI generator failed:', e);
  return 'The AI generator failed.';
}

// ---------------------------------------------------------------- levels

const LevelOut = z.object({
  name: z.string().describe('Short level name, at most 30 characters'),
  rows: z.array(z.string()).describe('Top to bottom; every row exactly the same length; one character per tile'),
  props: z.array(z.object({ key: z.string(), value: z.string() })).describe('Optional level settings; use only the keys listed in the brief'),
});

function sizeText(g: GameDef): string {
  const s = g.levelSize;
  const w = s.minW || s.maxW ? `${s.minW ?? s.w} to ${s.maxW ?? s.w} tiles wide (default ${s.w})` : `exactly ${s.w} tiles wide`;
  const h = s.minH || s.maxH ? `${s.minH ?? s.h} to ${s.maxH ?? s.h} tiles tall (default ${s.h})` : `exactly ${s.h} tiles tall`;
  return `${w} and ${h}`;
}

/** Prop keys the game's own levels use, with an example value each. */
function knownProps(g: GameDef): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const lv of [...g.levels, g.generate(1, 1), g.generate(2, 5)]) Object.assign(out, lv.props ?? {});
  return out;
}

function levelBrief(g: GameDef): string {
  const legend = g.tiles.map((t) => `  '${t.ch}'  ${t.name}${t.hint ? ` - ${t.hint}` : ''}`).join('\n');
  const props = knownProps(g);
  const propLines = Object.entries(props).map(([k, v]) => `  ${k} (${typeof v === 'number' ? 'number' : 'text'}, e.g. ${v})`).join('\n');
  // Two reference levels: the first built-in one and the smallest of the rest, to keep the brief short.
  const rest = g.levels.slice(1).sort((a, b) => a.w * a.h - b.w * b.h);
  const examples = [g.levels[0], rest[0]].filter(Boolean).map((lv) =>
    `"${lv.name}" (${lv.w}x${lv.h})${lv.props ? ` props ${JSON.stringify(lv.props)}` : ''}\n${lv.tiles.join('\n')}`).join('\n\n');
  return [
    `You design levels for "${g.name}", a ${g.genre.toLowerCase()} game on a retro party-games platform played online by ${g.minPlayers === g.maxPlayers ? g.maxPlayers : `${g.minPlayers} to ${g.maxPlayers}`} players (${g.coop ? 'co-operative' : 'competitive'}).`,
    `${g.tagline} Controls: ${g.howTo.join('; ')}.`,
    '',
    `A level is a grid of single-character tiles, ${sizeText(g)}. Every row must have exactly the same number of characters.`,
    '',
    'Tile legend (use only these characters):',
    legend,
    '',
    propLines ? `Level settings you may set in "props" (leave out any you do not need):\n${propLines}` : 'This game has no level settings; return an empty "props" list.',
    '',
    'Reference levels that pass the game\'s validator. Learn the rules of a playable level from them, but do not copy their layouts:',
    examples,
    '',
    'Work from the creator\'s description: its theme, shape and difficulty. Make the level fair, readable and fun, with a clear idea behind it rather than random scatter. Unless the creator asks for a big level, keep scrolling levels at a modest width so they stay tight. Count characters carefully: a row that is too short or too long breaks the level.',
    'Your level is run through the game\'s validator. If it reports problems you will get them back and must return the complete corrected level.',
  ].join('\n');
}

/** Build LevelData from model output, repairing uneven rows the way a level designer would expect. */
function toLevel(g: GameDef, out: z.infer<typeof LevelOut>, fallbackName: string): LevelData {
  const s = g.levelSize;
  let rows = out.rows.map((r) => r.replace(/[\r\n]/g, ''));
  const minH = s.minH ?? s.h;
  const maxH = s.maxH ?? s.h;
  const minW = s.minW ?? s.w;
  const maxW = s.maxW ?? s.w;
  if (rows.length > maxH) rows = rows.slice(0, maxH);
  // Width: the most common row length, kept inside the game's limits.
  const counts = new Map<number, number>();
  for (const r of rows) counts.set(r.length, (counts.get(r.length) ?? 0) + 1);
  let w = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? s.w;
  w = Math.min(maxW, Math.max(minW, w));
  // A short row continues with its own last tile (ground stays ground, sky stays sky).
  rows = rows.map((r) => (r.length >= w ? r.slice(0, w) : r + (r.slice(-1) || g.tiles[0].ch).repeat(w - r.length)));
  while (rows.length < minH) rows.unshift(g.tiles[0].ch.repeat(w));
  const known = knownProps(g);
  const props: Record<string, number | string> = {};
  for (const p of out.props) {
    if (!(p.key in known)) continue;
    if (typeof known[p.key] === 'number') {
      const n = Number(p.value);
      if (Number.isFinite(n)) props[p.key] = n;
    } else props[p.key] = p.value.slice(0, 60);
  }
  const name = out.name.trim().slice(0, 40) || fallbackName;
  return { game: g.id, name, w, h: rows.length, tiles: rows, ...(Object.keys(props).length ? { props } : {}) };
}

function builtinLevel(g: GameDef, prompt: string, difficulty: number): LevelData {
  const lv = g.generate(hash(prompt) & 0x7fffffff, difficulty);
  const words = prompt.replace(/[^a-zA-Z0-9 ]/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 3).join(' ');
  if (words) lv.name = words.slice(0, 40).replace(/\b\w/g, (c) => c.toUpperCase());
  return lv;
}

export async function aiLevel(g: GameDef, prompt: string, difficulty: number): Promise<AiResult<LevelData>> {
  let micros = 0;
  let answers = 0;
  const fallback = (note: string): AiResult<LevelData> => ({ value: builtinLevel(g, prompt, difficulty), source: 'builtin', note, micros, answers });
  const c = aiConfigured() ? getClient() : null;
  if (!c) return fallback('AI generation is not set up on this server, so the built-in generator made this level.');

  const messages: Anthropic.Beta.BetaMessageParam[] = [
    { role: 'user', content: `Creator's description: ${prompt}\nTarget difficulty: ${difficulty} on a scale of 1 (gentle) to 5 (brutal).` },
  ];
  try {
    for (let round = 0; round <= MAX_FIX_ROUNDS; round++) {
      const res = await ask(c, LevelOut, levelBrief(g), messages);
      micros += res.micros;
      answers++;
      if (res.stop === 'refusal') return fallback('The AI declined this description, so the built-in generator made this level.');
      if (res.stop === 'max_tokens') return fallback('The AI answer was cut short, so the built-in generator made this level.');
      if (!res.out) return fallback('The AI answer did not come out as a level, so the built-in generator made this one.');
      const level = toLevel(g, res.out, 'AI Level');
      const problems = validateLevel(g, level);
      if (!problems.length) return { value: level, source: 'ai', micros, answers };
      messages.push({ role: 'assistant', content: res.content });
      messages.push({
        role: 'user',
        content: `The validator rejected that level (${level.w}x${level.h}):\n${problems.slice(0, 12).map((p) => `- ${p}`).join('\n')}\nReturn the complete corrected level.`,
      });
    }
    return fallback('The AI could not produce a level that passes the game\'s checks, so the built-in generator made this one.');
  } catch (e) {
    return fallback(`${reason(e)} The built-in generator made this level.`);
  }
}

// ---------------------------------------------------------------- sprites

const SpriteOut = z.object({
  name: z.string().describe('Short sprite name'),
  colors: z.array(z.object({ key: z.string().describe('One lowercase letter'), hex: z.string().describe('Colour as #rrggbb') })),
  rows: z.array(z.string()).describe("Top to bottom; '.' is transparent; every other character is a colour key"),
});

const SPRITE_BRIEF = [
  'You are a pixel artist drawing small sprites for an 8-bit style party-games platform.',
  "A sprite is a grid of characters: '.' is a transparent pixel and every other character is a key into the colour list you provide.",
  'Rules of the craft: a readable silhouette first; a dark outline around the shape; two or three shades per material with the light coming from the top left; no more than eight colours; fill the canvas well, leaving at most a pixel or two of margin; keep the subject centred.',
  'Every row must be exactly as wide as the requested size, and there must be exactly as many rows as the requested height.',
  'Draw original designs. Do not reproduce characters or logos from existing games, films or brands; if asked for one, draw an original take on the general idea instead.',
].join('\n');

function hsl(h: number, s: number, l: number): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Mirror-symmetric creature from a seed: the classic way to get a plausible sprite from nothing. */
export function builtinSprite(prompt: string, w: number, h: number): PixelSprite {
  let seed = hash(prompt) || 1;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const half = Math.ceil(w / 2);
  const fill: boolean[][] = [];
  for (let y = 0; y < h; y++) {
    fill.push([]);
    for (let x = 0; x < half; x++) {
      const edge = y === 0 || y === h - 1 || x === 0;
      const cx = (half - 1 - x) / half; // 0 at the centre line
      const cy = Math.abs(y - (h - 1) / 2) / (h / 2);
      fill[y].push(!edge && rnd() > 0.18 + cx * 0.55 + cy * 0.35);
    }
  }
  // One smoothing pass so the shape holds together.
  const at = (x: number, y: number) => y >= 0 && y < h && x >= 0 && fill[y][Math.min(x, half - 1)];
  const smooth = fill.map((row, y) => row.map((v, x) => {
    let n = 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (at(x + dx, y + dy)) n++;
    return n >= 3 || (v && n >= 1);
  }));
  const full = smooth.map((row) => {
    const left = row.slice();
    const right = row.slice(0, w - half).reverse();
    return [...left, ...right];
  });
  const hue = Math.floor(rnd() * 360);
  const palette = { k: '#1a1c2c', a: hsl(hue, 0.65, 0.62), b: hsl(hue, 0.6, 0.42), c: hsl((hue + 150) % 360, 0.7, 0.7), w: '#f4f4f4' };
  const on = (x: number, y: number) => y >= 0 && y < h && x >= 0 && x < w && full[y][x];
  const rows: string[] = [];
  for (let y = 0; y < h; y++) {
    let row = '';
    for (let x = 0; x < w; x++) {
      if (on(x, y)) {
        const inner = on(x - 1, y) && on(x + 1, y) && on(x, y - 1) && on(x, y + 1);
        row += !inner ? (y < h / 2 ? 'a' : 'b') : y < h * 0.45 ? 'a' : 'b';
      } else if (on(x - 1, y) || on(x + 1, y) || on(x, y - 1) || on(x, y + 1)) row += 'k';
      else row += '.';
    }
    rows.push(row);
  }
  // Two eyes on the upper third when there is room.
  const ey = Math.max(1, Math.floor(h * 0.35));
  const ex = Math.floor(w / 2) - Math.max(2, Math.floor(w / 6));
  if (w >= 8 && on(ex, ey) && on(w - 1 - ex, ey)) {
    const put = (x: number, ch: string) => (rows[ey] = rows[ey].slice(0, x) + ch + rows[ey].slice(x + 1));
    put(ex, 'w');
    put(w - 1 - ex, 'w');
  }
  const mid = Math.floor(h * 0.6);
  rows[mid] = rows[mid].replace(/b/g, (m, i) => ((i + mid) % 3 === 0 ? 'c' : m));
  return cleanSprite({ palette, rows });
}

function toSprite(out: z.infer<typeof SpriteOut>, w: number, h: number): PixelSprite {
  const palette: Record<string, string> = {};
  for (const c of out.colors) {
    const key = c.key.trim().slice(0, 1);
    const hex = c.hex.trim().toLowerCase();
    if (key && key !== '.' && /^#[0-9a-f]{6}$/.test(hex)) palette[key] = hex;
  }
  let rows = out.rows.map((r) => r.replace(/[\r\n ]/g, '.'));
  rows = rows.slice(0, h).map((r) => (r.length >= w ? r.slice(0, w) : r + '.'.repeat(w - r.length)));
  while (rows.length < h) rows.push('.'.repeat(w));
  // Unknown characters become transparent rather than failing the whole sprite.
  rows = rows.map((r) => [...r].map((ch) => (ch === '.' || ch in palette ? ch : '.')).join(''));
  return cleanSprite({ palette, rows });
}

/** A name for a sprite when the AI gave none: the first words of the description. */
const spriteTitle = (prompt: string): string => prompt.trim().split(/\s+/).slice(0, 4).join(' ').slice(0, 40) || 'Sprite';

export async function aiSprite(prompt: string, w: number, h: number): Promise<AiResult<{ name: string; sprite: PixelSprite }>> {
  const title = spriteTitle(prompt);
  let micros = 0;
  let answers = 0;
  const fallback = (note: string): AiResult<{ name: string; sprite: PixelSprite }> => ({ value: { name: title, sprite: builtinSprite(prompt, w, h) }, source: 'builtin', note, micros, answers });
  const c = aiConfigured() ? getClient() : null;
  if (!c) return fallback('AI generation is not set up on this server, so this is a random built-in shape.');
  try {
    const res = await ask(c, SpriteOut, SPRITE_BRIEF, [{ role: 'user', content: `Draw a ${w}x${h} sprite (${w} characters per row, ${h} rows): ${prompt}` }]);
    micros += res.micros;
    answers++;
    if (res.stop === 'refusal') return fallback('The AI declined this description, so this is a random built-in shape.');
    if (res.stop === 'max_tokens') return fallback('The AI answer was cut short, so this is a random built-in shape.');
    if (!res.out) return fallback('The AI answer did not come out as a sprite, so this is a random built-in shape.');
    const sprite = toSprite(res.out, w, h);
    if (!sprite.rows.some((r) => /[^.]/.test(r))) return fallback('The AI returned an empty sprite, so this is a random built-in shape.');
    return { value: { name: res.out.name.trim().slice(0, 40) || title, sprite }, source: 'ai', micros, answers };
  } catch (e) {
    return fallback(`${reason(e)} This is a random built-in shape.`);
  }
}

/**
 * The built-in generators on their own, for when Claude is not to be asked: a limit in ai-limits.ts has
 * been reached. `why` is a whole sentence for the creator. They cost nothing.
 */
export function freeLevel(g: GameDef, prompt: string, difficulty: number, why: string): AiResult<LevelData> {
  return { value: builtinLevel(g, prompt, difficulty), source: 'builtin', note: `${why} The built-in generator made this level.`, micros: 0, answers: 0 };
}

export function freeSprite(prompt: string, w: number, h: number, why: string): AiResult<{ name: string; sprite: PixelSprite }> {
  return { value: { name: spriteTitle(prompt), sprite: builtinSprite(prompt, w, h) }, source: 'builtin', note: `${why} This is a random built-in shape.`, micros: 0, answers: 0 };
}
