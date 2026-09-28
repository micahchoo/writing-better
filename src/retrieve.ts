// Retrieval (ADR 0003, step 2): rank every Card against one query vector.
//
// Raw cosine lets generic Cards win every query (hubness). Each Card's score
// is therefore z-scored against how that Card scores on a fixed background of
// readings, measured once at build time (scripts/bake.mjs) and shipped as a
// `Space`. The vectors are also centred and their top principal component
// removed, which the climb found helps embeddinggemma.
//
// `buildSpace` runs at build time and in tests; the plugin only loads a Space
// and calls `rankCards`. No import from "obsidian".

export interface Space {
  ids: string[];
  /** Mean of every Card and background vector; empty when not centred. */
  mu: number[];
  /** Principal components removed after centring. */
  pcs: number[][];
  /** Card vectors, already transformed and unit length. */
  cards: number[][];
  /** Per Card: mean and standard deviation of its score over the background. */
  mean: number[];
  sd: number[];
}

const dot = (a: number[], b: number[]) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] ?? 0) * (b[i] ?? 0);
  return s;
};
const unit = (v: number[]) => {
  const n = Math.sqrt(dot(v, v)) || 1;
  return v.map((x) => x / n);
};

function transform(v: number[], mu: number[], pcs: number[][]): number[] {
  let w = mu.length ? v.map((x, i) => x - (mu[i] ?? 0)) : [...v];
  for (const c of pcs) {
    const p = dot(w, c);
    w = w.map((x, i) => x - p * (c[i] ?? 0));
  }
  return unit(w);
}

/** Top `n` principal components by power iteration, deterministic start. */
function topComponents(X: number[][], n: number): number[][] {
  const dim = X[0]?.length ?? 0;
  const comps: number[][] = [];
  for (let d = 0; d < n; d++) {
    let v = unit(Array.from({ length: dim }, (_, i) => Math.sin(i * 7.13 + d + 1)));
    for (let it = 0; it < 30; it++) {
      const w = new Array<number>(dim).fill(0);
      for (const x of X) {
        const p = dot(x, v);
        for (let i = 0; i < dim; i++) w[i] = (w[i] ?? 0) + p * (x[i] ?? 0);
      }
      for (const c of comps) {
        const p = dot(w, c);
        for (let i = 0; i < dim; i++) w[i] = (w[i] ?? 0) - p * (c[i] ?? 0);
      }
      v = unit(w);
    }
    comps.push(v);
  }
  return comps;
}

/**
 * `components` null: no centring. 0: subtract the mean. n > 0: also remove
 * the top n principal components.
 */
export function buildSpace(ids: string[], cardVecs: number[][], background: number[][], components: number | null): Space {
  let mu: number[] = [];
  let pcs: number[][] = [];
  if (components !== null) {
    const all = [...cardVecs, ...background];
    const dim = all[0]?.length ?? 0;
    mu = new Array<number>(dim).fill(0);
    for (const v of all) for (let i = 0; i < dim; i++) mu[i] = (mu[i] ?? 0) + (v[i] ?? 0) / all.length;
    if (components > 0) pcs = topComponents(all.map((v) => v.map((x, i) => x - (mu[i] ?? 0))), components);
  }
  const cards = cardVecs.map((v) => transform(v, mu, pcs));
  const bg = background.map((v) => transform(v, mu, pcs));
  const mean: number[] = [];
  const sd: number[] = [];
  for (const c of cards) {
    const s = bg.map((b) => dot(b, c));
    const m = s.reduce((a, b) => a + b, 0) / s.length;
    mean.push(m);
    sd.push(Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / s.length) || 1);
  }
  return { ids, mu, pcs, cards, mean, sd };
}

/** Every Card id, best first, for one raw (untransformed) query vector. */
export function rankCards(space: Space, query: number[]): string[] {
  const q = transform(query, space.mu, space.pcs);
  const z = space.cards.map((c, i) => (dot(q, c) - (space.mean[i] ?? 0)) / (space.sd[i] ?? 1));
  return space.ids.map((id, i) => ({ id, z: z[i] ?? 0 })).sort((a, b) => b.z - a.z).map((r) => r.id);
}
