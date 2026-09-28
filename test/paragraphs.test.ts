import { describe, expect, test } from 'bun:test';
import { paragraphAt, paragraphs } from '../src/paragraphs';

const DOC = `---
title: Harbour
---
# Harbour

I walked to the harbour before dawn. The boats were already out.

\`\`\`
code block, not prose
\`\`\`

The gulls followed them
all the way to the breakwater.

| a | b |
| - | - |
`;

describe('paragraphs', () => {
  test('finds prose blocks and skips frontmatter, headings, code and tables', () => {
    expect(paragraphs(DOC).map((p) => p.text)).toEqual([
      'I walked to the harbour before dawn. The boats were already out.',
      'The gulls followed them\nall the way to the breakwater.',
    ]);
  });
  test('offsets slice the document back to the text', () => {
    for (const p of paragraphs(DOC)) expect(DOC.slice(p.from, p.to)).toBe(p.text);
  });
  test('the paragraph before is the previous prose block, or empty', () => {
    const [a, b] = paragraphs(DOC);
    expect(a?.before).toBe('');
    expect(b?.before).toBe(a?.text ?? 'missing');
  });
  test('images, embeds and raw HTML are not prose', () => {
    const doc = '![A picture](https://example.com/a.jpg)\n\n<iframe src="x"></iframe>\n\n<figure>\ncaption\n</figure>\n\nProse here.';
    expect(paragraphs(doc).map((p) => p.text)).toEqual(['Prose here.']);
  });
  test('a paragraph that only links is not prose', () => {
    const doc = '[Read the original](https://example.com)\n\nProse here.';
    expect(paragraphs(doc).map((p) => p.text)).toEqual(['Prose here.']);
  });
  test('a code fence with a blank line inside is still skipped whole', () => {
    const doc = 'Prose one here.\n\n```\nx\n\ny\n```\n\nProse two here.';
    expect(paragraphs(doc).map((p) => p.text)).toEqual(['Prose one here.', 'Prose two here.']);
  });
});

describe('paragraphAt', () => {
  test('returns the paragraph holding the offset', () => {
    const at = DOC.indexOf('gulls');
    expect(paragraphAt(DOC, at)?.text).toStartWith('The gulls');
  });
  test('returns null on a heading or blank line', () => {
    expect(paragraphAt(DOC, DOC.indexOf('# Harbour') + 2)).toBeNull();
    expect(paragraphAt(DOC, DOC.indexOf('\n\nI walked') + 1)).toBeNull();
  });
});
