// Bake the shipped data from the Writing Better bank:
//   data/cards.json    every Card, in id order
//   data/families.json the family menu (FAMILIES.md table)
//   data/space.json    Card vectors + background statistics (src/retrieve.ts)
//
//   bun scripts/bake.ts
//
// The vectors come from the same model, revision, quantisation and pooling
// the plugin runs (src/embed-worker.ts), so a query embedded in Obsidian lands
// in the same space. Then it re-scores the dev set through `rankCards` and
// prints hit@1 / hit@4: the bench measured 0.271 / 0.500 for this config.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from '@huggingface/transformers';
import { buildSpace, rankCards } from '../src/retrieve';
import { MODEL } from '../src/model-files';
import { CARD_PREFIX, QUERY_PREFIX, cardText } from '../src/cards';
import type { Card } from '../src/cards';

const BANK = join(import.meta.dir, '../../../Writing Better');
const PROBES = join(BANK, 'probes/retrieval');
const OUT = join(import.meta.dir, '../data');
mkdirSync(OUT, { recursive: true });

const cards: Card[] = readdirSync(join(BANK, 'bank/cards')).sort()
  .flatMap((f) => JSON.parse(readFileSync(join(BANK, 'bank/cards', f), 'utf8')) as Omit<Card, 'symptoms'>[])
  .map((c) => c as Card);
const symptoms = JSON.parse(readFileSync(join(PROBES, 'symptoms.json'), 'utf8')) as Record<string, string[]>;
for (const c of cards) {
  const s = symptoms[c.id];
  if (!s) throw new Error(`no symptoms for ${c.id}`);
  c.symptoms = s.join(' ');
}
cards.sort((a, b) => a.id.localeCompare(b.id));

const families = readFileSync(join(BANK, 'FAMILIES.md'), 'utf8').split('\n')
  .map((l) => l.match(/^\| `([a-z]+)` \| ([a-z]+) \| (.+) \|$/)).filter((m) => m !== null)
  .map(([, id, level, text]) => ({ id, level, text }));
if (families.length !== 16) throw new Error(`expected 16 families, read ${families.length}`);

type Reading = { sayback: string; hypotheses: { claim: string }[] };
const dev = readFileSync(join(PROBES, 'dev.jsonl'), 'utf8').trim().split('\n')
  .map((l) => JSON.parse(l) as { card: string; passage: string; reading: Reading });
const background = dev.map((d) => `${d.passage} ${d.reading.sayback} ${d.reading.hypotheses.map((h) => h.claim).join(' ')}`);

const embed = await pipeline('feature-extraction', MODEL.repo, { dtype: MODEL.dtype, model_file_name: MODEL.file, revision: MODEL.revision });
async function vectors(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 8) {
    const t = await embed(texts.slice(i, i + 8), { pooling: 'mean', normalize: true });
    out.push(...(t.tolist() as number[][]));
  }
  return out;
}
const cardVecs = await vectors(cards.map((c) => CARD_PREFIX + cardText(c)));
const bgVecs = await vectors(background.map((q) => QUERY_PREFIX + q));
const space = buildSpace(cards.map((c) => c.id), cardVecs, bgVecs, 1);
const round = (v: number[]) => v.map((x) => +x.toFixed(5));
writeFileSync(join(OUT, 'space.json'), JSON.stringify({ ...space, mu: round(space.mu), pcs: space.pcs.map(round), cards: space.cards.map(round) }));
writeFileSync(join(OUT, 'cards.json'), JSON.stringify(cards, null, 1));
writeFileSync(join(OUT, 'families.json'), JSON.stringify(families, null, 1));

// Regression: the dev set through the shipped space.
const shipped = JSON.parse(readFileSync(join(OUT, 'space.json'), 'utf8'));
let h1 = 0, h4 = 0;
bgVecs.forEach((v, i) => {
  const r = rankCards(shipped, v).indexOf(dev[i]?.card ?? '');
  if (r === 0) h1++;
  if (r >= 0 && r < 4) h4++;
});
console.log(`${cards.length} cards, ${families.length} families, background ${background.length}; dev hit@1 ${(h1 / dev.length).toFixed(3)} hit@4 ${(h4 / dev.length).toFixed(3)} (bench: 0.271 / 0.500)`);
