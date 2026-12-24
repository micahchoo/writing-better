// Words that a model copies from the text can come back with other signs: it
// types ' for ’, " for “ and ”, - for — and ... for …. They are the same words
// then, and what is shown is the text's own.
//
// No import from "obsidian".

const PLAIN: [RegExp, string][] = [[/[‘’‚‛ʼ`´]/, "'"], [/[“”„‟]/, '"'], [/[‐-―−]/, '-'], [/…/, '...'], [/\s/, ' ']];
/** One of these after itself says nothing more: "--" stands for a dash, and a line break with an indent is one space. */
const ONCE = ' -';

/** The text with one kind of each sign, and for each letter of it the place in `text` that it comes from. */
function plainly(text: string): { plain: string; from: number[] } {
  let plain = '';
  const from: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    const p = PLAIN.find(([sign]) => sign.test(c))?.[1] ?? c;
    if (ONCE.includes(p) && plain.endsWith(p)) continue;
    plain += p;
    for (let k = 0; k < p.length; k++) from.push(i);
  }
  return { plain, from };
}

export const plainSigns = (text: string): string => plainly(text).plain;

const LETTER = /[\p{L}\p{M}\p{N}]/u;
/** Where no space stands between words, a letter beside it does not make it a half word. */
const SPACED = /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Devanagari}\p{N}\p{M}]+$/u;

/** `phrase` as it stands in `text`, with the signs of the text; null if it is not there. A phrase holds a word, and one word is a whole one. */
export function asInText(text: string, phrase: string): string | null {
  const wanted = plainSigns(phrase).trim();
  if (!LETTER.test(wanted)) return null;
  const { plain, from } = plainly(text);
  for (let at = plain.indexOf(wanted); at >= 0; at = plain.indexOf(wanted, at + 1)) {
    const end = at + wanted.length;
    if (SPACED.test(wanted) && (LETTER.test(plain.charAt(at - 1)) || LETTER.test(plain.charAt(end)))) continue;
    return text.slice(from[at], (from[end - 1] ?? 0) + 1);
  }
  return null;
}
