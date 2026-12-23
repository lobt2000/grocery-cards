/** Схожість двох розібраних назв: IDF-зважений Jaccard по стемах + триграмний Dice. 0..1. */
import type { ProductName } from './productName';

export type Idf = (stem: string) => number;

const UNIFORM: Idf = () => 1;

/** IDF по поточному корпусу кандидатів: рідкісне слово (бренд) важить більше за «молоко». */
export function buildIdf(corpus: string[][]): Idf {
  const df = new Map<string, number>();
  for (const doc of corpus) {
    for (const stem of new Set(doc)) df.set(stem, (df.get(stem) ?? 0) + 1);
  }
  const n = corpus.length;
  return (stem) => Math.log(1 + (n + 1) / (1 + (df.get(stem) ?? 0)));
}

function weightedJaccard(a: string[], b: string[], idf: Idf): number {
  const sa = new Set(a);
  const sb = new Set(b);
  let inter = 0;
  let union = 0;
  for (const s of sa) {
    const w = idf(s);
    union += w;
    if (sb.has(s)) inter += w;
  }
  for (const s of sb) if (!sa.has(s)) union += idf(s);
  return union ? inter / union : 0;
}

const TRIGRAMS = new WeakMap<ProductName, Set<string>>();

function trigrams(p: ProductName): Set<string> {
  let set = TRIGRAMS.get(p);
  if (!set) {
    set = new Set();
    // По словах, щоб порядок слів не впливав
    for (const stem of p.stems) {
      const padded = ` ${stem} `;
      for (let i = 0; i + 3 <= padded.length; i++) set.add(padded.slice(i, i + 3));
    }
    TRIGRAMS.set(p, set);
  }
  return set;
}

function dice(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let hit = 0;
  for (const g of a) if (b.has(g)) hit += 1;
  return (2 * hit) / (a.size + b.size);
}

export function similarity(a: ProductName, b: ProductName, idf: Idf = UNIFORM): number {
  return 0.65 * weightedJaccard(a.stems, b.stems, idf) + 0.35 * dice(trigrams(a), trigrams(b));
}
