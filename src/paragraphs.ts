// A note's prose paragraphs, with their offsets in the document.
//
// A paragraph is a run of non-blank lines. Frontmatter, headings, code fences,
// tables, images, embeds, raw HTML and a block that is only links are not
// prose and are never read. No import from "obsidian".

export interface Paragraph {
  text: string;
  /** Offset of the first character in the document. */
  from: number;
  /** Offset one past the last character. */
  to: number;
  /** The previous prose paragraph, or '' for the first. */
  before: string;
}

const NOT_PROSE = /^(?:#{1,6}\s|\||!\[|<[a-zA-Z/!]|\$\$|---\s*$)/;
const LINKS = /\[\[[^\]]*\]\]|\[[^\]]*\]\([^)]*\)/g;

export function paragraphs(doc: string): Paragraph[] {
  const lines = doc.split('\n');
  const out: Paragraph[] = [];
  let offset = 0;
  let i = 0;
  const advance = () => { offset += (lines[i] ?? '').length + 1; i++; };

  if (lines[0]?.trim() === '---') {
    advance();
    while (i < lines.length && lines[i]?.trim() !== '---') advance();
    advance();
  }
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (/^\s*(```|~~~)/.test(line)) {
      const fence = line.trim().slice(0, 3);
      advance();
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith(fence)) advance();
      advance();
      continue;
    }
    if (!line.trim()) { advance(); continue; }
    const from = offset;
    let block: string[] = [];
    while (i < lines.length && (lines[i] ?? '').trim() && !/^\s*(```|~~~)/.test(lines[i] ?? '')) {
      block.push(lines[i] ?? '');
      advance();
    }
    const text = block.join('\n');
    block = [];
    if (NOT_PROSE.test(text.trimStart()) || !text.replace(LINKS, '').trim()) continue;
    out.push({ text, from, to: from + text.length, before: out.at(-1)?.text ?? '' });
  }
  return out;
}

/** The prose paragraph holding `offset`, or null when the offset is not inside one. */
export function paragraphAt(doc: string, offset: number): Paragraph | null {
  return paragraphs(doc).find((p) => offset >= p.from && offset <= p.to) ?? null;
}
