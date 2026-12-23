// What the model is asked about the parts of a piece, and the shape of its answer.
//
// A server can cut a long request without an error: Ollama keeps the end and
// drops the beginning, with the instructions in it. So each request begins
// with a code that the answer must end with, and each part has a label drawn
// by lot. A model that did not get the beginning, or lost it while it wrote,
// cannot give the code. A part that was cut out cannot be named.
//
// No import from "obsidian".

import type { Message } from './llm';

/** A part as a request names it. */
export interface Shown {
  label: string;
  text: string;
  before: string[];
}

const coded = (code: string, system: string, user: string): Message[] => [
  { role: 'system', content: `The code of this request is ${code}.\n\n${system}\n\nLast of all, code: the code from the first line.` },
  { role: 'user', content: user },
];

const shown = (parts: Shown[]) => parts.map((p) => [...p.before, `[${p.label}] ${p.text}`].join('\n')).join('\n\n');

const CODE = { type: 'string', maxLength: 12 };
const object = (properties: Record<string, object>) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });

export function partsRequest(code: string, title: string, parts: Shown[]): { messages: Message[]; schema: object } {
  return {
    messages: coded(code, `You are the first reader of a stranger's piece. You get some parts of it, in their order. Each part begins with its label in square brackets. Give one entry for each part, in the same order, and leave none out:
- label: the label of the part, copied.
- says: what this part tells the reader, in at most 14 words. Say the thing itself ("the boat cost his savings"), not what the writer does ("the author describes a boat"). Use only what stands there.
- person: how the narrator speaks outside quoted speech: "I", "we", "you", or "none" if there is only he, she, it or they.
- tense: the tense of the narration outside quoted speech: "past", "present", "future" or "mixed".`, `Title of the piece: ${title}\n\n${shown(parts)}`),
    schema: object({
      parts: {
        type: 'array',
        maxItems: parts.length,
        items: object({
          label: { type: 'string', maxLength: 6 },
          says: { type: 'string', maxLength: 140 },
          person: { enum: ['I', 'we', 'you', 'none'] },
          tense: { enum: ['past', 'present', 'future', 'mixed'] },
        }),
      },
      code: CODE,
    }),
  };
}
