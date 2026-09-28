// The two prompts of ADR 0003 and their schemas.
//
// READ is reading prompt v4 from the bank's probes (probes/retrieval/read20.mjs),
// the one the retrieval climb and the real-prose set were measured with. The
// only change: the job is read from the title and the paragraph before; a
// description is not asked for, because frontmatter is unreliable.
//
// NOTE is the note-writer of the note-quality test (probes/retrieval/notes.mjs,
// arm A, top three Cards), given the reader's claim it answers.

import type { Family } from './cards';

export function readSystem(families: Family[]): string {
  return `You are an editor reading one paragraph of a stranger's piece. You do not know what the writer meant; you know only what is on the page.

1. sayback: one or two sentences on what this paragraph does to a reader. Describe; do not judge.
2. job: one sentence on what this paragraph must do for the piece at this point, read from the piece's title and the paragraph before.
3. claims: the distinct problems in THIS paragraph, from zero to four. For each:
   - level: "idea" (what is said), "structure" (where and in what order), or "line" (how a sentence says it).
   - family: the one id from the menu that fits best.
   - severity: "primary" if fixing it would change the paragraph most, otherwise "secondary". At most two primaries.
   - claim: one plain sentence naming ONE problem: what these words do to a reader and why that is a problem. It must make sense on its own, to someone who has not read the other claims. No "also", no "as above".
   - quote: the exact words from the paragraph where it shows, copied character for character, 3 to 25 words.
   Rules: every claim names a different problem. List idea and structure claims before line claims. Do not judge the piece as a whole, only this paragraph. If the paragraph does its job well, return no claims; an editor who always finds something is useless.

Families:
${families.map((f) => `- ${f.id}: ${f.text}`).join('\n')}`;
}

export function readSchema(families: Family[]): object {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['sayback', 'job', 'claims'],
    properties: {
      sayback: { type: 'string', maxLength: 400 },
      job: { type: 'string', maxLength: 300 },
      claims: {
        type: 'array',
        maxItems: 4,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['level', 'family', 'severity', 'claim', 'quote'],
          properties: {
            level: { enum: ['idea', 'structure', 'line'] },
            family: { enum: families.map((f) => f.id) },
            severity: { enum: ['primary', 'secondary'] },
            claim: { type: 'string', maxLength: 300 },
            quote: { type: 'string', maxLength: 200 },
          },
        },
      },
    },
  };
}

export function readUser(title: string, before: string, paragraph: string): string {
  return `Title: ${title}\n\nThe paragraph before:\n${before || '(none: this is the first paragraph)'}\n\nParagraph:\n${JSON.stringify(paragraph)}`;
}

export const NOTE_SYSTEM = `You are an editor writing ONE note to help a writer revise a paragraph. A reader has said what goes wrong in it. You are given craft cards that may or may not apply; use one if it fits, or write your own note if none does.
The note has:
- source: the id of the card it draws on, or "own".
- quote: the exact words from the paragraph where the problem shows, copied character for character, 3 to 25 words.
- diagnosis: one sentence, at most 25 words, on what these words do to a reader, specific to this paragraph.
- move: one edit to try, at most 25 words; say when to keep it if the choice may be deliberate. Never write replacement sentences for the writer.
- check: at most 15 words the writer can use to tell whether the edit worked, or "" if the move says it.`;

export function noteSchema(ids: string[]): object {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['source', 'quote', 'diagnosis', 'move', 'check'],
    properties: {
      source: { enum: [...ids, 'own'] },
      quote: { type: 'string', maxLength: 300 },
      diagnosis: { type: 'string', maxLength: 300 },
      move: { type: 'string', maxLength: 300 },
      check: { type: 'string', maxLength: 150 },
    },
  };
}

export function noteUser(claim: string, cards: string[], paragraph: string): string {
  return `The reader's concern: ${claim}\n\nCards:\n${cards.map((c) => `- ${c}`).join('\n')}\n\nParagraph:\n${paragraph}`;
}

export function retryUser(reason: string): string {
  return `That note was refused: ${reason} Write the note again.`;
}
