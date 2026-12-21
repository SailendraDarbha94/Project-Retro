/**
 * Refuses names and other short text that contain offensive words.
 *
 * The lists are short, English only and meant to be edited. They aim at slurs, sexual words and strong
 * swearing, and lean towards letting a mild word through rather than refusing somebody's real name.
 * Anyone determined will get around a list like this; reporting is what catches the rest.
 */
import { bad } from './util.ts';

/**
 * Refused wherever they appear, even inside a longer word ("xXfuckerXx"). Only words that innocent
 * words and names almost never contain belong here; everything else goes in WHOLE.
 */
const ANYWHERE = [
  'fuck', 'fvck', 'phuck', 'cunt', 'bitch', 'asshole', 'arsehole', 'bastard', 'bullshit', 'shithead', 'shitface', 'dipshit',
  'cocksucker', 'dickhead', 'wanker', 'whore', 'slut', 'blowjob', 'handjob', 'dildo', 'jizz', 'penis', 'vagina', 'porno', 'pornhub',
  'nigger', 'nigga', 'faggot', 'wetback', 'hitler', 'pedophile', 'paedophile', 'molest',
];

/**
 * Refused only as a word on its own, with or without a final s. This is the place for anything that
 * sits inside innocent words and names: "cock" in "cockpit", "shit" in "Harshit", "rapist" in "therapist".
 */
const WHOLE = [
  'shit', 'shitty', 'shite', 'cock', 'dick', 'pussy', 'pussies', 'cum', 'tits', 'titties', 'boob', 'boobies', 'anal', 'anus', 'sex', 'porn',
  'hentai', 'milf', 'wank', 'wanking', 'twat', 'rape', 'raped', 'raping', 'rapist', 'nazi', 'fag', 'spic', 'chink', 'gook',
  'retard', 'retarded', 'tranny', 'trannies', 'pedo', 'paedo',
];

/** Innocent words that happen to contain an ANYWHERE word. */
const INNOCENT = ['scunthorpe', 'sniggering', 'sniggered', 'sniggers', 'snigger'];

/** Look-alikes people type in place of letters. */
const SWAPS: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', $: 's', '!': 'i', '|': 'i', '+': 't' };

/** Each letter may be held down: "fuuuck" still matches "fuck", while "bob" does not match "boob". */
const stretched = (word: string) => [...word].map((ch) => `${ch}+`).join('');
const anywhere = new RegExp(ANYWHERE.map(stretched).join('|'));
const whole = new RegExp(`^(?:${WHOLE.map(stretched).join('|')})s*$`);
const innocent = new RegExp(INNOCENT.join('|'), 'g');

/**
 * The words of a text in plain lower-case letters. With `swap`, look-alike digits and signs count as
 * the letters they stand for ("sh1t"); without, they only separate words ("shit1"). With `split`, a
 * capital after a small letter starts a new word ("BigWord"); without, it does not ("wOrD").
 */
function wordsOf(text: string, swap: boolean, split: boolean): string[] {
  let s = text.normalize('NFKD').replace(/\p{M}/gu, ''); // drops accents
  if (split) s = s.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2');
  s = s.toLowerCase();
  if (swap) s = s.replace(/[013578@$!|+4]/g, (ch) => SWAPS[ch]);
  const out: string[] = [];
  let spelled = '';
  for (const w of s.split(/[^a-z]+/)) {
    if (!w) continue;
    // Letters given one at a time ("f.u.c.k", "f u c k") are read as one word.
    if (w.length === 1) {
      spelled += w;
      continue;
    }
    if (spelled) out.push(spelled);
    spelled = '';
    out.push(w);
  }
  if (spelled) out.push(spelled);
  return out;
}

export function offensive(text: string): boolean {
  const ways = [[true, true], [true, false], [false, true], [false, false]];
  return ways.some(([swap, split]) =>
    wordsOf(text, swap, split).some((w) => whole.test(w) || anywhere.test(w.replace(innocent, ' '))));
}

/** Passes text through, or refuses it with a message that names what was typed ("name", "bio", "level name"). */
export function clean(text: string, what = 'name'): string {
  if (offensive(text)) throw bad(`That ${what} is not allowed. Try another.`);
  return text;
}

/** For names the server makes up or receives from a generator: a plain one instead of an error. */
export const safeName = (name: string, fallback: string): string => (offensive(name) ? fallback : name);
