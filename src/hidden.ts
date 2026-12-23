// What of a note is not prose, or is private, decided once for the whole note.
//
// Obsidian's two views disagree. A comment that opens in the middle of a
// paragraph and closes in the next one is hidden in the editor and shown in
// the reading view; for code in a list it can be the other way round. Here a
// text is hidden if either view hides it. Where it is not clear what a mark
// hides, the text after it is hidden too, as "unclear text", up to the first
// blank line where both views are out of all comments again. The one exception
// is "100%%": see `isPerCent`.
//
// Each hidden character becomes a `HOLE`, so each place in the result is the
// same place in the note, and nothing that is cut from it later can hold a
// hidden word. Checked against Obsidian itself: ledger of 0.6.0,
// replay/hidden/.
//
// No import from "obsidian".

export type Skipped = 'property block' | 'quote' | 'table' | 'code block' | 'inline code' | 'formula' | 'comment' | 'footnote' | 'picture' | 'HTML block' | 'HTML tag' | 'link address' | 'line of links' | 'unclear text';

export interface Hole {
  from: number;
  to: number;
  kind: Skipped;
}

export interface Block {
  from: number;
  to: number;
  kind: 'text' | 'heading' | 'break' | Skipped;
}

export interface Seen {
  /** The note with a `HOLE` for each character that is hidden. A sign of `STANDS_FOR` is where a word may be missed in a sentence. */
  shown: string;
  /** In their order; they do not overlap. */
  holes: Hole[];
  /** What the note is made of, without what is empty. */
  blocks: Block[];
  /** Where nobody can say what is hidden, in their order. */
  unclear: Unclear[];
  /** Where a "%%" is the per cent sign, typed twice. */
  perCents: number[];
}

/** From `from` to `to` nothing is shown, because of the mark at `from`. */
export interface Unclear {
  from: number;
  to: number;
  mark: string;
  /** The first line and the last one, counted from 1. */
  lines: [number, number];
  isToEnd: boolean;
}

/** This and the signs below are characters that Unicode keeps out of texts. */
export const HOLE = '\uFDD3';
/** What the signs say to the model. */
export const STANDS_FOR: Record<string, string> = { '\uFDD0': '(code)', '\uFDD1': '(formula)', '\uFDD2': '(link)' };
const SIGN: Partial<Record<Skipped, string>> = { 'inline code': '\uFDD0', formula: '\uFDD1', 'link address': '\uFDD2' };

const LIST = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])([ \t]+|$)/;
const FENCE = /^(?:(`{3,})[^`\n]*|(~{3,}).*)$/;
const HEADING = /^[ \t]*#{1,6}(?:[ \t]|$)/;
const RULE = /^[ \t]*(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|=+[ \t]*)$/;
const TABLE_RULE = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const FOOTNOTE = /^\[\^[^\]\n]+\]:/;
/** A link's address on a line of its own: a name, one word, and perhaps a title. */
const ADDRESS = /^\[[^\]\n]+\]:[ \t]*(?:$|<[^>\n]*>[ \t]*$|\S+[ \t]*(?:$|["'(]))/;
/** An address in a sentence. */
const BARE = /(?:[a-z][a-z0-9+.-]*:\/\/|www\.|mailto:)[^\s<>]+/iy;
/** In a formula, "%" begins a comment up to the end of its line. In the editor it takes the mark that closes the formula with it. */
const HOLDS_TEX_COMMENT = /(?<!\\)%[^\n]*$/;
/** What can close a formula in a sentence. In "$5 or $10" nothing does. */
const ENDS_MATH = /(?<![\s\\])\$(?!\d)/g;
/** All tags that change how text looks or where it stands. Another one, as in "Dear <name>", hides only itself. */
const KNOWN = /^(?:a|abbr|address|article|aside|b|bdi|bdo|big|blockquote|body|button|canvas|center|cite|code|dd|del|details|dfn|dialog|div|dl|dt|em|fieldset|figcaption|figure|font|footer|form|h[1-6]|head|header|hgroup|html|i|iframe|ins|kbd|label|legend|li|main|map|mark|math|menu|meter|nav|nobr|noscript|object|ol|optgroup|option|output|p|picture|pre|progress|q|rp|rt|ruby|s|samp|script|section|select|slot|small|span|strike|strong|style|sub|summary|sup|svg|table|tbody|td|template|textarea|tfoot|th|thead|time|title|tr|tt|u|ul|var|video|audio|xmp|plaintext|listing|frameset|noembed|noframes|marquee|applet)$/;
const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
const INLINE = /^(?:a|abbr|b|cite|code|del|em|font|i|ins|kbd|mark|q|s|small|span|strong|sub|sup|u)$/;
/** A line that begins with a tag of its own block, or with a comment of HTML. */
const BEGINS_HTML = /(?:^|\n)[ \t]*<(?:!--|\/?(?!(?:a|abbr|b|cite|code|del|em|font|i|ins|kbd|mark|q|s|small|span|strong|sub|sup|u|br)(?![\w-]))[a-z])/i;
/** What stands between two of these can have blank lines in it. */
const RAW_NAMES = '(?:script|style|pre|textarea|details|svg|template|title|iframe|object|video|audio)';
const RAW = new RegExp(`^${RAW_NAMES}$`);
const NESTED = new RegExp(`.<${RAW_NAMES}\\b`, 'is');

/** Left open, these change all that follows in the reading view, also after a blank line. */
const FORMATTING = '(?:a|b|big|code|em|font|i|nobr|s|small|strike|strong|tt|u)';
/** All signs of lists, and boxes of tasks, that a line begins with. */
const SIGNS = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[^\]\n]\][ \t]+)?)*/;

const isBlank = (line: string) => /^[ \t]*$/.test(line);
const count = (text: string, mark: RegExp) => text.match(mark)?.length ?? 0;

/** A number, "%%", and no word right after it. */
const PER_CENT = /^\d%%(?![\p{L}\p{N}%])/u;
const LONE_PER_CENT = /\d%%(?![\p{L}\p{N}%])/u;

/** How far a line is moved in, with a tab up to the next fourth column. */
function indentOf(line: string): number {
  let n = 0;
  for (const c of line) {
    if (c === ' ') n++;
    else if (c === '\t') n += 4 - (n % 4);
    else break;
  }
  return n;
}

/**
 * Is a mark left open in this text? If one view reads it as code or a comment
 * and the other does not, an even number of marks leaves both in one state.
 */
function isHalved(text: string, names: string): boolean {
  const halves = new Map<string, number>();
  for (const [, slash, name = ''] of text.matchAll(new RegExp(`<(/?)(${names})(?![\\w-])[^<>]*>`, 'gi'))) halves.set(name.toLowerCase(), (halves.get(name.toLowerCase()) ?? 0) + (slash ? -1 : 1));
  return [...halves.values()].some((n) => n !== 0);
}
/** A comment of HTML that is not whole, or that holds half of another comment. */
const areCrossed = (text: string) => /<!--/.test(text.replace(/<!--[^]*?-->/g, (c) => (count(c, /%%/g) % 2 ? '<!--' : '')));
/** Code between two lines of ``` that does not end, or of which it is not clear that it ends. */
function holdsOpenFence(text: string): boolean {
  let fence = '';
  for (const line of text.split('\n')) {
    const [, run = '', tail = ''] = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(`{3,}|~{3,})(.*)$/.exec(line.replace(/\r$/, '')) ?? [];
    if (!run || (fence && !run.startsWith(fence))) continue;
    if (!fence) fence = run;
    else if (tail.trim()) return true;
    else fence = '';
  }
  return fence !== '';
}
/** A formula over lines with text after its last mark: the reading view does not take that mark as the end. */
const isRunOn = (text: string) => [...text.matchAll(/\$\$([^]*?)\$\$(?=([^\n]*))/g)].some(([, inside = '', after = '']) => inside.includes('\n') && !isBlank(after));
const leavesOpen = (text: string) => count(text, /%%/g) % 2 === 1 || count(text.replace(/`[^`\n]*`/g, ''), /%%/g) % 2 === 1 || /\\(?:%%|`)|(?<![(<a-z])[a-z]+:\/\/\S*%%/i.test(text) || count(text, /\$\$/g) % 2 === 1
  || (text.includes('$$') && text.includes('%%')) || isRunOn(text) || areCrossed(text) || holdsOpenFence(text) || text.split('\n').some((l) => !/^[ \t>]*(?:[-*+][ \t]+)?(?:`{3,}|~{3,})/.test(l) && count(l, /`+/g) % 2 === 1)
  || isHalved(text, RAW_NAMES) || isHalved(text, FORMATTING);

/**
 * Could the reading view be in a comment where this text ends? A "%%" that
 * begins a block goes on to the next one, over all blocks. In a sentence, one
 * without its other half is only text. Where it is not sure that a line begins
 * a block, both are looked at.
 */
function endsInComment(text: string): boolean {
  const endOf = (at: number) => (text.indexOf('\n', at) < 0 ? text.length : text.indexOf('\n', at));
  const seen = new Set<string>();
  const from = (start: number, isStartFirst: boolean): boolean => {
    let at = start;
    let isFirst = isStartFirst;
    while (at < text.length) {
      const key = `${at} ${isFirst}`;
      if (seen.has(key)) return false;
      seen.add(key);
      const line = text.slice(at, endOf(at));
      if (line.replace(SIGNS, '').trimStart().startsWith('%%')) {
        const close = text.indexOf('%%', text.indexOf('%%', at) + 2);
        if (close < 0) return true;
        const isAlone = isBlank(text.slice(close + 2, endOf(close)));
        if (from(isAlone ? endOf(close) + 1 : close + 2, isAlone)) return true;
        if (isFirst && /^ {0,3}%%/.test(line)) return false;
      }
      isFirst = isBlank(line);
      at = endOf(at) + 1;
    }
    return false;
  };
  return from(0, true);
}

/** Code with a "%%" in it. Behind another mark, one view can take that for the end of a comment, and the code for text. */
const FENCED_MARK = /(?:^|\n)[ \t>]*(`{3,}|~{3,})(?:(?!\1)[^])*%%/;
const holdsMark = (text: string) => FENCED_MARK.test(text) || [...text.matchAll(/(?<!`)(`+)(?!`)([^\n]*?)(?<!`)\1(?!`)/g)].some(([, , code = '']) => code.includes('%%'));
/** Lines that are code because they are moved in: in the editor, a mark in them ends no comment. */
const MOVED_IN = /\n[ \t]*\r?\n(?: {4}| {0,3}\t)/;
/** A text that begins at `from`, with blanks for its per cent signs. */
function blanked(text: string, from: number, perCents: number[]): string {
  let out = text;
  for (const p of perCents) if (p >= from && p < from + text.length) out = `${out.slice(0, p - from)}  ${out.slice(p - from + 2)}`;
  return out;
}

/** In the editor, a tag in a comment of HTML can keep that comment open, and then a "%%" after it closes nothing. */
const holdsTagsInComment = (text: string) => text.includes('%%') && [...text.matchAll(/<!--([^]*?)-->/g)].some(([, inside = '']) => BEGINS_HTML.test(inside.replace(/\n[ \t>]*/g, '\n')));
/** Can one of the views be in a comment, code, a formula or a tag where this text ends? */
const isDoubtful = (text: string, isQuote: boolean) =>
  leavesOpen(text) || text.includes('$$') || holdsMark(text) || holdsOpenFence(text.replace(/%%/g, ''))
  || (text.includes('%%') && MOVED_IN.test(text))
  || (!isQuote && /\n[ \t]*>[^\n]*%%/.test(text)) // The mark can belong to the quote only.
  || /%%<\/?[a-z]/i.test(text); // The tag can hide the mark from the editor.

/** With their lines. One in another, or with no words in it, says nothing new. */
function named(doc: string, unclear: Pick<Unclear, 'from' | 'to' | 'mark'>[]): Unclear[] {
  const out: Unclear[] = [];
  let line = 1;
  let at = 0;
  const lineOf = (place: number) => {
    line += count(doc.slice(at, place), /\n/g);
    at = place;
    return line;
  };
  for (const u of unclear.sort((a, b) => a.from - b.from || b.to - a.to)) {
    const text = doc.slice(u.from, u.to).trimEnd();
    if (u.from < (out.at(-1)?.to ?? 0) || !/[\p{L}\p{N}]/u.test(text.slice(u.mark.length))) continue;
    out.push({ ...u, lines: [lineOf(u.from), lineOf(u.from + text.length)], isToEnd: !/[\p{L}\p{N}]/u.test(doc.slice(u.to)) });
  }
  return out;
}

/** How far to look for the place where both views are out of all comments again. */
const MOST_STEPS = 40;

export function hiddenIn(doc: string): Seen {
  const holes: Hole[] = [];
  const unclear: Pick<Unclear, 'from' | 'to' | 'mark'>[] = [];
  const perCents: number[] = [];
  const blocks: Block[] = [];
  const endOfLine = (at: number) => {
    const end = doc.indexOf('\n', at);
    return end < 0 ? doc.length : end;
  };
  const lineAt = (at: number) => doc.slice(at, endOfLine(at)).replace(/\r$/, '');
  const hide = (kind: Skipped, from: number, to: number) => {
    if (to > from) holes.push({ kind, from, to });
    return to;
  };
  const OPENS: Partial<Record<Skipped, RegExp>> = { comment: /%%|<!--/, 'inline code': /`+/, formula: /\$+/, 'code block': /`{3,}|~{3,}/, 'HTML block': /<!--|<[^>\s]*>?/, 'HTML tag': /<[^>\s]*>?/, picture: /!\[+/, footnote: /\^\[|%%/, 'link address': /!?\[+|\]\(|\]\[|%%/, 'property block': /---/ };
  const doubtful = (kind: Skipped, from: number, to: number) => {
    const mark = (OPENS[kind] ?? /%%|<!--|`+|\$\$|<[^>\s]*>?/).exec(doc.slice(from, from + 5000));
    unclear.push({ from: from + (mark?.index ?? 0), to, mark: mark?.[0].slice(0, 20) ?? '' });
  };
  /** Nobody can say what stands after `to`. */
  const rest = (kind: Skipped, from: number, to = from, named = from) => {
    doubtful(kind, named, doc.length);
    hide(kind, from, to);
    return hide('unclear text', Math.max(from, to), doc.length);
  };
  const withoutPerCents = (from: number, to: number) => blanked(doc.slice(from, to), from, perCents);
  /**
   * The two views do not agree on what stands from `from` on, but behind the
   * first blank line where both are out of comments they do again. What begins
   * at `from` ends at `to`; the reading view begins anew at one of `anew`.
   */
  let isListOver = false;
  const settle = (kind: Skipped, from: number, to: number, anew = [from], named = -1) => {
    isListOver = true;
    let end = endOfAll(to);
    for (let step = 0; step < MOST_STEPS; step++) {
      const text = withoutPerCents(from, end);
      if (!isDoubtful(text, kind === 'quote') && !anew.some((a) => endsInComment(withoutPerCents(doc.lastIndexOf('\n', a - 1) + 1, end)))) {
        if (named >= 0 || (end > to && !isBlank(doc.slice(to, end)))) doubtful(kind, named < 0 ? from : named, end);
        hide(kind, from, to);
        return hide('unclear text', to, end);
      }
      let next = end + 1;
      while (next < doc.length && isBlank(lineAt(next))) next = endOfLine(next) + 1;
      if (next >= doc.length) break;
      end = endOfAll(next);
    }
    return rest(kind, from, to, named < 0 ? from : named);
  };
  /** The per cent sign typed twice, as in "100%% sure". The reading view shows it. The editor takes it for the begin of a comment, but nothing ends that. */
  const isPerCent = (at: number) => {
    if (perCents.includes(at)) return true;
    if (!PER_CENT.test(doc.slice(at - 1, at + 3)) || doc.slice(at + 2, endOfAll(at)).includes('%%')) return false;
    // Each other mark must have its other half without this one.
    const others = doc.slice(endOfAll(at)).split(/\n[ \t]*\r?\n/).map((run) => run.split('%%').length - 1 - (run.split('%%').length === 2 && LONE_PER_CENT.test(run) ? 1 : 0));
    if (others.reduce((sum, n) => sum + n, 0) % 2) return false;
    perCents.push(at);
    return true;
  };

  /** A line that begins another kind of block, also right after a paragraph. */
  const isStart = (line: string) => {
    const bare = line.replace(SIGNS, '').trim();
    return FENCE.test(bare) || HEADING.test(line) || /^(?:>|\$\$|%%|<|\|)/.test(bare) || FOOTNOTE.test(bare);
  };
  /** Where the lines from this one on end that have no blank line between them, and no line that ends a quote or a table. */
  const endOfRun = (at: number, ends = /^[ \t]*(?:`{3,}|~{3,}|#{1,6}(?:[ \t]|$)|(?:[-*+]|1[.)])[ \t]|\[\^[^\]\n]+\]:)/) => {
    let end = endOfLine(at);
    while (end < doc.length && !isBlank(lineAt(end + 1)) && !ends.test(lineAt(end + 1))) end = endOfLine(end + 1);
    return end;
  };
  /** Up to the next blank line, whatever stands there. */
  const endOfAll = (at: number) => endOfRun(at, /^(?!)/);

  /** Hide a comment that begins here. Gives where it ends. */
  const comment = (at: number, isLineStart: boolean): number => {
    const close = doc.indexOf('%%', at + 2);
    if (close < 0) return rest('comment', at, doc.length);
    const inside = doc.slice(at + 2, close);
    const end = close + 2;
    if (leavesOpen(inside) || count(inside, /\[/g) !== count(inside, /\]/g) || inside.endsWith('\\') || (!isLineStart && inside.includes('$$') && inside.includes('\n')) || /(?<![(<a-z])[a-z]+:\/\/\S*$/i.test(inside) || isBlank(inside.replace(/\s/g, ''))) return settle('comment', at, end);
    if (!inside.includes('\n')) return hide('comment', at, end);
    // The editor can take the closing mark for a part of the HTML.
    if (BEGINS_HTML.test(inside)) return rest('comment', at, end);
    // The editor goes on with a comment if code, or another block with a sense of its own, stands at its marks.
    if (!isLineStart && /\n[ \t]*\r?\n/.test(inside) && inside.includes('<')) return settle('comment', at, end);
    const lines = inside.split('\n');
    const last = lines.at(-1) ?? '';
    const group = inside.trimEnd().split(/\n[ \t]*\r?\n/).at(-1)?.split('\n') ?? [];
    const isCode = indentOf(last) >= 4 || (indentOf(group.at(-1) ?? '') >= 4 && !group.some((l) => LIST.test(l)));
    if (isCode || isStart(lines[0] ?? '') || isStart(last) || last.includes('|')) return settle('comment', at, end);
    if (isLineStart) {
      // What follows on the line of the closing mark can begin a block, or belong to a quote in the comment.
      const to = /^[ \t]*>/m.test(inside) || isStart(lineAt(end)) || LIST.test(lineAt(end).trim()) || ADDRESS.test(lineAt(end).trim()) || lineAt(end).includes('|') || indentOf(lineAt(end)) >= 4 ? endOfAll(end) : end;
      return leavesOpen(doc.slice(end, to)) || ((to > end || !isBlank(lineAt(end))) && doc.slice(end, endOfAll(end)).includes('%%')) || LIST.test(last) || /^[ \t]*(?:`{3}|~{3})/.test(lineAt(end)) ? settle('comment', at, to) : hide('comment', at, to);
    }
    // Only the editor hides it. The reading view can take the mark that closes it for one that opens.
    const line = doc.slice(doc.lastIndexOf('\n', close) + 1, endOfLine(close));
    const isPlain = !/^\s*$/.test(inside.split('\n')[0] ?? '') && !/^[ \t]*%%/.test(line.replace(LIST, '')) && count(line, /%%/g) === 1;
    return isPlain ? hide('comment', at, end) : settle('comment', at, end);
  };

  const htmlComment = (at: number, isLineStart: boolean): number => {
    const close = doc.indexOf('-->', at + 4);
    if (close < 0) return rest('comment', at, doc.length);
    const inside = doc.slice(at + 4, close);
    // In a list, a tag in a comment with blank lines can end the comment in one of the views.
    const isInText = !isBlank(doc.slice(doc.lastIndexOf('\n', at) + 1, at));
    const isOver = (!isLineStart || (isInText && /<[a-z/]/i.test(inside))) && /\n[ \t]*\r?\n/.test(inside);
    if (inside.includes('<!--') && /\n[ \t]*(?:`{3}|~{3})/.test(inside)) return rest('comment', at, close + 3);
    return isOver || inside.includes('<!--') || leavesOpen(inside) || /\n[ \t]*%%/.test(inside) ? settle('comment', at, close + 3) : hide('comment', at, close + 3);
  };

  const formula = (at: number, isLineStart: boolean): number => {
    const close = doc.indexOf('$$', at + 2);
    if (close < 0) return rest('formula', at, doc.length);
    const inside = doc.slice(at + 2, close);
    return !inside.trim() || leavesOpen(inside) || HOLDS_TEX_COMMENT.test(inside) || inside.includes('%%') || (inside.includes('\n') && !isBlank(lineAt(close + 2))) || (!isLineStart && /\n[ \t]*\r?\n/.test(inside)) ? rest('formula', at, close + 2) : hide('formula', at, close + 2);
  };

  /** Where the tag that begins here ends, or -1. */
  const endOfTag = (at: number) => {
    const tag = /^<[/!?]?(?:"[^"]*"|'[^']*'|[^"'<>])*>/.exec(doc.slice(at, at + 4000));
    return tag && !/\n[ \t]*\r?\n/.test(tag[0]) ? at + tag[0].length : -1;
  };
  /** A tag with all that stands between it and its other half. */
  const html = (at: number, isLineStart: boolean, endOfText: number): number => {
    const name = /^<(\/?)([a-zA-Z][\w-]*)/.exec(doc.slice(at, at + 60));
    const tag = name?.[2]?.toLowerCase() ?? '';
    const end = !isLineStart && endOfTag(at) > endOfText ? -1 : endOfTag(at);
    const finish = (to: number, kind: Skipped = 'HTML block') => (leavesOpen(doc.slice(at, to)) || /<[a-zA-Z][^<>"']*</.test(doc.slice(at, to)) || /%%|\$\$/.test(doc.slice(at, to)) || (doc.slice(at, to).includes('$') && doc.slice(to, endOfAll(to)).includes('$')) || ((RAW.test(tag) ? /.<(?:pre|script|style|textarea)\b/is : NESTED).test(doc.slice(at, to)) && /\n[ \t]*\r?\n/.test(doc.slice(at, to))) ? rest(kind, at, to) : hide(kind, at, to));
    const isBlock = isLineStart && !INLINE.test(tag);
    if (end < 0 && !isLineStart && !RAW.test(tag)) return at + 1; // As in "x <y".
    if (end < 0) return RAW.test(tag) ? rest('HTML block', at) : finish(endOfAll(at));
    let to = end;
    if (name && !name[1] && !VOID.test(tag) && !doc.slice(at, end).endsWith('/>')) {
      const halves = new RegExp(`<(/?)${tag}(?![\\w-])[^>]*>`, 'gi');
      halves.lastIndex = end;
      let depth = 1;
      for (let half = halves.exec(doc); half && depth; half = halves.exec(doc)) {
        depth += half[1] ? -1 : 1;
        to = half.index + half[0].length;
      }
      if (depth && !isLineStart && !KNOWN.test(tag) && !doc.slice(at + 1, end).includes('<')) return hide('HTML tag', at, end);
      if (depth) return finish(endOfAll(at));
    }
    return isBlock ? finish(endOfAll(to)) : finish(to, to === end ? 'HTML tag' : 'HTML block');
  };

  /** Code of the plugin Templater: Obsidian shows it as text, the writer never means it as such. */
  const templater = (at: number): number => {
    const to = doc.indexOf('%>', at + 2) + 2;
    const text = doc.slice(at, to);
    const kind = text.includes('\n') ? 'code block' : 'inline code';
    return /%%|\$\$|<!--/.test(text) || leavesOpen(text) ? settle(kind, at, to) : hide(kind, at, to);
  };

  /** Where the bracket that opens here closes, within `end`; -1 when it does not. */
  const closing = (at: number, end: number, open: string, close: string) => {
    let depth = 0;
    for (let i = at; i < end; i++) {
      const c = doc[i];
      if (c === '\\') i++;
      else if (c === open) depth++;
      else if (c === close && --depth === 0) return i;
    }
    return -1;
  };
  /** The end of an address in round brackets that open here, with its title. */
  const endOfAddress = (at: number, end: number) => {
    const known = /^\(\s*(?:<[^>\n]*>|(?:\\.|[^\s()\\]|\((?:[^()\n]|\([^()\n]*\))*\))*)(?:\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\)))?\s*\)/.exec(doc.slice(at, end));
    return known ? at + known[0].length : closing(at, end, '(', ')') + 1;
  };

  /**
   * The reading view drops the whole paragraph if a comment of HTML begins in
   * another one, or if a "<" that begins no whole tag stands on a line with
   * one, as in "a<b". Gives the place of that sign, or -1.
   */
  const dropsAll = (from: number, end: number) => {
    const text = doc.slice(from, end);
    const nested = /<!--(?:(?!-->)[^])*(<!--)/.exec(doc.slice(from, from + 20_000));
    if (nested && nested.index < text.length) return from + nested.index + nested[0].length - 4;
    for (const m of text.matchAll(/<(?!!--)\S/g)) {
      const at = from + m.index;
      const isTag = /^<(?:[/?!]?[a-zA-Z](?:"[^"]*"|'[^']*'|[^"'<>])*|[a-zA-Z][\w+.-]*:[^\s<>]*|[^\s<>@]+@[^\s<>]+)>/.test(doc.slice(at, end));
      if (!isTag && (/[a-zA-Z/]/.test(m[0][1] ?? '') && endOfTag(at) < 0 || /<!--|-->/.test(lineAt(doc.lastIndexOf('\n', at - 1) + 1)))) return at;
    }
    return -1;
  };

  /** Hide what is hidden in a paragraph or a heading. Gives where it ends: a comment can take it past its last line. */
  let isEnded = false;
  const inline = (from: number, limit: (at: number) => number): number => {
    let end = limit(from);
    let i = from;
    isEnded = false;
    let noMath = 0;
    const odd = doc.slice(from, end).includes('<!--') ? dropsAll(from, end) : -1;
    if (odd >= 0) return settle('HTML block', from, end, [from], odd);
    const over = (to: number) => {
      // A comment that ends its line ends the paragraph too.
      if (to >= doc.length) end = doc.length;
      else if (isBlank(lineAt(to)) && (to > end || isBlank(doc.slice(from, i)))) {
        end = endOfLine(to);
        isEnded = true;
      } else if (to > end) end = limit(to);
      return to;
    };
    /** In doubt, all up to the end of the paragraph. */
    const doubt = (kind: Skipped) => {
      const tail = doc.slice(i + 1, end);
      // All its comments stand behind the last mark of code, so the two views see each of them, or none.
      // In the editor the code ends with the line.
      const isEven = count(lineAt(i), /%%/g) % 2 === 0 && !leavesOpen(tail.replace(/(?<!\\)`/g, '')) && !/\$\$|<!--|%%[^]*`|\n[ \t]*%%/.test(tail);
      if (!isEven) return over(rest(kind, i));
      doubtful(kind, i, end);
      return hide(kind, i, end);
    };
    /** What comes next. The rest of a very long line, copied for each sign in it, takes seconds. */
    const near = (most: number) => doc.slice(i, Math.min(end, i + most));
    /** Is it the first thing on its line? */
    const isFirst = (p: number) => /^[ \t]*$/.test(doc.slice(doc.lastIndexOf('\n', p - 1) + 1, p).replace(SIGNS, ''));
    while (i < end) {
      const c = doc[i] ?? '';
      const next = doc.slice(i, i + 4);
      if (c === '\\') i += 2;
      else if (next.startsWith('%%')) i = isPerCent(i) ? i + 2 : over(comment(i, isFirst(i)));
      else if (c === '`') {
        const run = /^`+/.exec(doc.slice(i, end))?.[0] ?? c;
        const line = doc.slice(i + run.length, Math.min(end, endOfLine(i)));
        const close = new RegExp(`(?<!\`)${run}(?!\`)`).exec(line);
        i = close ? hide('inline code', i, i + run.length + close.index + run.length) : doubt('inline code');
      } else if (next.startsWith('$$')) i = over(formula(i, isFirst(i)));
      else if (c === '$') {
        if (i < noMath || /\s/.test(doc[i + 1] ?? ' ')) { i++; continue; }
        ENDS_MATH.lastIndex = i + 2;
        const close = ENDS_MATH.exec(doc)?.index ?? doc.length;
        const math = doc.slice(i, close + 1);
        // The reading view takes no notice of a block that begins here without a blank line.
        if (close >= end && close < endOfAll(i)) i = over(rest('formula', i));
        else if (close >= end) {
          // Then nothing closes another sign in this paragraph either.
          noMath = end;
          i++;
        } else if (HOLDS_TEX_COMMENT.test(math) && !math.includes('%%')) i = over(rest('formula', i, i + math.length));
        else i = leavesOpen(math) || math.includes('%%') ? over((count(math, /%%/g) % 2 ? rest : settle)('formula', i, i + math.length)) : hide('formula', i, i + math.length);
      } else if (next === '<!--') {
        const isBlock = isFirst(i);
        const sign = dropsAll(from, end);
        if (sign >= 0) {
          i = over(settle('HTML block', from, end, [from], sign));
          continue;
        }
        i = over(htmlComment(i, isBlock));
        // In the reading view, the block that it is ends with the line.
        if (isBlock && i < doc.length) {
          end = endOfLine(i);
          isEnded = true;
        }
      }
      else if (next.startsWith('<%') && doc.indexOf('%>', i + 2) > 0) i = over(templater(i));
      else if (c === '<') {
        const link = /^<(?:[a-zA-Z][\w+.-]*:[^\s<>]*|[^\s<>@]+@[^\s<>]+)>/.exec(near(2000))?.[0];
        if (link) i = hide('link address', i, i + link.length);
        else i = /^<[a-zA-Z/!?]/.test(next) ? over(html(i, isFirst(i), end)) : i + 1;
      } else if (next.startsWith('![[') || next.startsWith('[[')) {
        const isPicture = c === '!';
        const close = doc.slice(i, Math.min(end, endOfLine(i))).indexOf(']]');
        if (close < 0) { i += 2; continue; }
        const to = i + close + 2;
        const text = doc.slice(i, to);
        if (/%%|`|.\[\[/.test(text.slice(1))) i = over(rest('link address', i));
        else if (isPicture) i = hide('picture', i, to);
        else {
          if (text.includes('|')) hide('link address', i + 2, i + text.indexOf('|') + 1);
          i = to;
        }
      } else if (next.startsWith('![') || next.startsWith('^[')) {
        const kind = c === '!' ? 'picture' : 'footnote';
        const close = closing(i + 1, end, '[', ']');
        if (close < 0) i = doubt(kind);
        else {
          const [after] = doc.slice(close + 1, close + 2);
          const to = kind === 'footnote' ? close + 1 : after === '(' ? endOfAddress(close + 1, end) : after === '[' ? closing(close + 1, end, '[', ']') + 1 : close + 1;
          if (to <= close || leavesOpen(doc.slice(i, to))) i = doubt(kind);
          else if (kind === 'footnote' && (doc[to] === '`' || count(doc.slice(Math.max(from, i - 2000), i), /\[/g) > count(doc.slice(Math.max(from, i - 2000), i), /\]/g))) i = over(rest(kind, i, to));
          else i = hide(kind, i, to);
        }
      } else if (next.startsWith('[^')) {
        const mark = /^\[\^[^\]\n]*\]/.exec(near(400))?.[0];
        i = mark ? hide('footnote', i, i + mark.length) : i + 1;
      } else if (next.startsWith('](') || next.startsWith('][')) {
        const to = c && next[1] === '(' ? endOfAddress(i + 1, end) : closing(i + 1, end, '[', ']') + 1;
        i = to <= i ? doubt('link address') : /%%|`/.test(doc.slice(i, to)) ? over(rest('link address', i)) : hide('link address', i + 1, to);
      } else {
        BARE.lastIndex = i;
        const address = /[a-z]/i.test(c) && BARE.exec(doc)?.[0];
        if (!address) {
          // To the end of the word.
          i++;
          while (/[a-z]/i.test(c) && i < end && /[\p{L}\p{N}]/u.test(doc[i] ?? '')) i++;
        }
        else if (/%%|`|\$\$/.test(address)) i = over(rest('link address', i));
        else i = hide('link address', i, i + address.replace(/[.,;:!?'"*_~)\]]+$/, '').length);
      }
    }
    return Math.max(i, end);
  };

  let at = doc.startsWith('\uFEFF') ? 1 : 0;
  if (/^---[ \t]*$/.test(lineAt(at))) {
    let end = endOfLine(at);
    while (end < doc.length && !/^---[ \t]*$/.test(lineAt(end + 1))) end = endOfLine(end + 1);
    if (end < doc.length) {
      end = endOfLine(end + 1);
      hide('property block', at, end);
      blocks.push({ kind: 'property block', from: at, to: end });
      at = end + 1;
    } else at = rest('property block', at, endOfLine(at));
  }
  /** The columns where the texts of the open list items begin. */
  let columns: number[] = [];
  /** The kind of the block that a line without a blank line before it still belongs to. */
  let open = null as Block['kind'] | null;
  const follow = (kind: Block['kind'] | null) => { open = kind; };
  const block = (kind: Block['kind'], from: number, to: number) => {
    blocks.push({ kind, from, to });
    // A list that began in what is hidden: nobody can say how far its texts are moved in.
    if ((kind !== 'text' && doc.slice(from, to).split('\n').slice(1).some((l) => LIST.test(l))) || isListOver) columns = [];
    isListOver = false;
    // The next paragraphs of a footnote are moved in, and belong to it.
    follow(kind !== 'text' && doc.slice(from, to).split('\n').some((l) => FOOTNOTE.test(l.replace(SIGNS, ''))) ? 'footnote' : kind);
    at = to >= doc.length ? doc.length : to + 1;
  };
  /** Hide a block of whole lines. If it leaves a mark open, hide what follows too, as far as nobody can say. */
  const whole = (kind: Skipped, from: number, to: number) => {
    for (let p = doc.indexOf('%%', from); p >= 0 && p < to; p = doc.indexOf('%%', p + 2)) isPerCent(p);
    const text = withoutPerCents(from, to);
    // A line that begins with "%%" can end the block in the reading view, and begin a comment.
    const isCut = /(?:^|\n)[ \t]*%%/.test(text);
    block(kind, from, holdsTagsInComment(text) ? rest(kind, from, to) : isCut || leavesOpen(text) ? settle(kind, from, to, isCut ? [from, to + 1] : [to + 1]) : hide(kind, from, to));
  };

  while (at < doc.length) {
    const line = lineAt(at);
    if (isBlank(line)) {
      if (open !== 'footnote') follow(null);
      at = endOfLine(at) + 1;
      continue;
    }
    const indent = indentOf(line);
    const item = LIST.exec(line);
    const isNew = open !== 'text' && !(open === 'quote' && !item);
    if (isNew || item) columns = columns.filter((c) => c <= indent);
    const base = columns.at(-1) ?? 0;
    if (open === 'footnote' && indent > 0 && isBlank(lineAt(Math.max(0, doc.lastIndexOf('\n', at - 2) + 1)))) {
      whole('footnote', at, endOfRun(at));
      continue;
    }
    if (open === 'footnote') follow(null);
    if (isNew && line.slice(0, line.length - line.trimStart().length).replace(/\t/g, '    ').length - base >= 4) {
      const after = lineAt(endOfLine(at) + 1);
      whole('code block', at, endOfLine(at));
      if (/^[ \t]*(?:%%|<!--|\$\$)/.test(after)) at = rest('code block', at);
      follow(null);
      continue;
    }
    if (RULE.test(line)) { block('break', at, endOfLine(at)); continue; }
    let text = line;
    for (let m = LIST.exec(text); m; m = LIST.exec(text)) {
      // Five blanks after the sign of a list make the rest of the line code.
      if ((m[2] ?? '').replace(/\t/g, '    ').length > 4) break;
      text = ' '.repeat(indentOf(text)) + ' '.repeat(m[0].length - (m[1] ?? '').length) + text.slice(m[0].length);
      const [task = ''] = /^[ \t]*\[[^\]\n]\][ \t]+/.exec(text) ?? [];
      const width = indentOf(text);
      text = ' '.repeat(task.length) + text.slice(task.length);
      // The editor counts from the first sign on a line.
      if (m === item || m[0] === item?.[0]) columns.push(width);
    }
    const bare = text.trim();
    const start = at + line.length - line.trimStart().length;
    const isCode = item !== null && LIST.test(text);
    if (isCode && !RULE.test(bare)) { whole('code block', at, endOfRun(at)); continue; }
    if (!bare) { at = endOfLine(at) + 1; continue; }
    if (item && RULE.test(bare)) { block('break', at, endOfLine(at)); continue; }

    const isHtml = /^<(?:[a-zA-Z][\w-]*(?![\w+.:-]|@)|[/!?])/.test(bare) && !bare.startsWith('<!--');
    const [, ticks, waves] = FENCE.exec(bare) ?? [];
    const fence = ticks ?? waves;
    if (fence) {
      const least = columns.length && indentOf(text) >= (columns.at(-1) ?? 0) ? columns.at(-1) ?? 0 : Math.min(indentOf(text), 3);
      let end = endOfLine(at);
      let isClean = indentOf(text) - (columns.at(-1) ?? 0) < 4;
      let isClosed = false;
      while (end < doc.length && !isClosed) {
        const inner = lineAt(end + 1);
        const [, run, tail = ''] = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(inner) ?? [];
        if (!isBlank(inner) && indentOf(inner) < least) isClean = false;
        if (run?.startsWith(fence)) {
          if (tail.trim() || (indentOf(inner) !== indentOf(text) && indentOf(inner) !== least)) isClean = false;
          else isClosed = true;
        }
        end = endOfLine(end + 1);
      }
      block('code block', at, isClosed && isClean ? hide('code block', at, end) : rest('code block', at, end));
      follow('break');
    } else if (HEADING.test(text)) {
      const end = inline(at, endOfLine);
      block('heading', at, end > endOfLine(at) ? settle('comment', end, end, [endOfLine(at) + 1], at) : end);
    } else if (bare.startsWith('>') || (open === 'quote' && !isHtml)) {
      // A heading that is moved in does not end a quote in the editor.
      whole('quote', at, endOfRun(at, /^(?:[ \t]*(?:`{3,}|~{3,}|(?:[-*+]|1[.)])[ \t]|\[\^[^\]\n]+\]:)|#{1,6}(?:[ \t]|$))/));
    } else if (bare.startsWith('|') || (open === 'table' && !isHtml) || (line.includes('|') && TABLE_RULE.test(lineAt(endOfLine(at) + 1)))) {
      // A line after it with a "|", a heading too, can be one more row.
      const end = endOfRun(at);
      whole('table', at, end < doc.length && lineAt(end + 1).includes('|') ? endOfAll(at) : end);
    } else if (FOOTNOTE.test(bare)) {
      whole('footnote', at, endOfAll(at));
    } else if (open === 'HTML block' && !isHtml) {
      whole('HTML block', at, endOfAll(at));
    } else if (ADDRESS.test(bare)) {
      const [, title] = /^[ \t]*(\S)/.exec(lineAt(endOfLine(at) + 1)) ?? [];
      whole('link address', at, /:[ \t]*$/.test(bare) || /["'(]/.test(title ?? '') ? endOfRun(at) : endOfLine(at));
    } else {
      const from = at;
      // A paragraph with a table in it ends where the table begins.
      const limit = (p: number) => {
        let end = endOfLine(p);
        while (end < doc.length) {
          const following = lineAt(end + 1);
          const after = endOfLine(end + 1);
          if (isBlank(following) || isStart(following) || LIST.test(following) || RULE.test(following) || ADDRESS.test(following.trim())) break;
          if (following.includes('|') && after < doc.length && TABLE_RULE.test(lineAt(after + 1))) break;
          end = after;
        }
        return end;
      };
      const before = holes.length;
      const end = inline(start, limit);
      const [only] = holes.slice(before);
      const isOne = only && doc.slice(from, end).trim().replace(LIST, '').length <= only.to - only.from;
      block(isOne ? only.kind : 'text', from, end);
      if (open !== 'footnote' && (isEnded || (isOne && !(isHtml && only.kind === 'HTML block')))) follow('break');
    }
  }

  let shown = '';
  let done = 0;
  const joined: Hole[] = [];
  for (const h of holes.sort((a, b) => a.from - b.from || b.to - a.to)) {
    const from = Math.max(h.from, done);
    if (h.to <= from) continue;
    const sign = doc.slice(from - 2, from) === '](' || doc.slice(from - 1, from) === ']' || doc.slice(from - 2, from) === '[[' ? '' : SIGN[h.kind] ?? '';
    shown += doc.slice(done, from) + sign + doc.slice(from + sign.length, h.to).replace(/[^\n]/g, HOLE);
    done = h.to;
    joined.push({ ...h, from });
  }
  return { shown: shown + doc.slice(done), holes: joined, blocks, unclear: named(doc, unclear), perCents };
}

/**
 * The note with a `HOLE` for each character of its comments. Coaching reads
 * one paragraph as it is, with its code and its quotes, but a comment is
 * private there too.
 */
export function withoutComments(doc: string, { holes, perCents } = hiddenIn(doc)): string {
  const cover = (text: string) => text.replace(/[^\n]/g, HOLE);
  /** Cover the comments, but not from a per cent sign on. */
  const covered = (text: string, from: number, comments: RegExp) => {
    let out = '';
    let done = 0;
    for (const m of blanked(text, from, perCents).matchAll(comments)) {
      out += text.slice(done, m.index) + cover(m[0]);
      done = m.index + m[0].length;
    }
    return out + text.slice(done);
  };
  let out = '';
  let done = 0;
  for (const [i, h] of holes.entries()) {
    const text = doc.slice(h.from, h.to);
    const { from, to } = holes[i - 1] ?? h;
    // Without a mark of a comment before it or in it, text after an open mark holds none.
    const first = h.kind === 'comment' || (h.kind === 'unclear text' && isBlank(doc.slice(to, h.from).replace(/\n/g, '')) && /%%|<!--/.test(doc.slice(from, to))) ? 0 : h.kind === 'unclear text' ? text.search(/%%|<!--/) : text.length;
    const most = first < 0 ? text.length : first;
    // Code in a sentence can hold a mark that is no comment. In a quote or a table, one that is open can hide the rest.
    const comments = h.kind === 'inline code' ? /%%[^]*?%%|<!--[^]*?-->/g : leavesOpen(blanked(text, h.from, perCents)) || (h.kind === 'HTML block' && text.includes('%%')) || holdsTagsInComment(text) || holdsMark(text) || [...text.matchAll(/%%[^]*?%%/g)].some(([c]) => /<!--|-->/.test(c)) || [...text.matchAll(/<!--[^]*?-->/g)].some(([c]) => c.includes('%%')) ? /(?:%%|<!--)[^]*/g : /%%[^]*?%%|<!--[^]*?-->/g;
    out += doc.slice(done, h.from) + covered(text.slice(0, most), h.from, comments) + cover(text.slice(most));
    done = h.to;
  }
  return out + doc.slice(done);
}
