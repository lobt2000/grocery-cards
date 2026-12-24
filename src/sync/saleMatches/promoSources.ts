/** Джерела дат акцій з кешем у `kv_cache`: деталі товарів Сільпо та індекс груп АТБ. */
import { fetchAtbPromoAction, fetchAtbPromoActionList } from '../../atb/catalog';
import { getDb, withWriteLock } from '../../db/database';
import { dayKey } from '../../db/insightsMath';
import { pruneKv, readKv, readKvMany, writeKv, writeKvMany } from '../../db/kvCache';
import { fetchSilpoProductDetail } from '../../silpo/catalog';
import { mapLimit } from '../../util/mapLimit';
import { createBackoff, singleFlight } from '../../util/singleFlight';
import { buildAtbPromoIndex } from './attachPromos';
import { isTagEnded, silpoDetailTags } from './promos';
import type { PromoTag } from './types';

const HOUR = 60 * 60_000;
const ATB_KEY = 'atb_promo_index';
const ATB_TTL_MS = 6 * HOUR;
/** Without network, an index up to this old is still better than none. */
const ATB_STALE_MS = 7 * 24 * HOUR;
/** After a failed refresh, don't hit the network again for this long. */
const ATB_RETRY_MS = 10 * 60_000;
const SILPO_TTL_MS = 12 * HOUR;
const SILPO_PREFIX = 'silpo_promo:';
const silpoKey = (id: string) => `${SILPO_PREFIX}${id}`;
/** Rows not refreshed for this long belong to items long off the screen. */
const SILPO_KEEP_MS = 14 * 24 * HOUR;
/** A product whose detail failed is not asked again for this long (each pass would retry it). */
const silpoBackoff = createBackoff(10 * 60_000);
let silpoPruned = false;

type AtbIndex = Record<string, PromoTag[]>;

const ageOf = (updatedAt: string, now: Date) => now.getTime() - Date.parse(updatedAt);
const within = (age: number, ttl: number) => age >= 0 && age < ttl;

function isIndex(v: unknown): v is AtbIndex {
  return (
    v != null && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(Array.isArray)
  );
}

async function openDb() {
  try {
    return await getDb();
  } catch {
    return null;
  }
}

let atbMemo: { until: number; index: AtbIndex } | null = null;

/** Код товару АТБ → теги груп акцій. Ніколи не кидає: без мережі — кеш (≤ 7 днів) або {}. */
export function loadAtbPromoIndex(now = new Date()): Promise<AtbIndex> {
  if (atbMemo && now.getTime() < atbMemo.until) return Promise.resolve(atbMemo.index);
  return singleFlight('atb-promo-index', async () => {
    const db = await openDb();
    const cached = db ? await readKv(db, ATB_KEY).catch(() => null) : null;
    const cachedIndex = cached && isIndex(cached.value) ? cached.value : null;
    const age = cached ? ageOf(cached.updatedAt, now) : NaN;
    if (cachedIndex && within(age, ATB_TTL_MS)) {
      atbMemo = { until: now.getTime() + ATB_TTL_MS - age, index: cachedIndex };
      return cachedIndex;
    }
    try {
      const list = await fetchAtbPromoActionList();
      const groups: Awaited<ReturnType<typeof fetchAtbPromoAction>>[] = [];
      await mapLimit(list, 3, async (a) => {
        try {
          groups.push(await fetchAtbPromoAction(a.id));
        } catch {
          // one group failing leaves the others
        }
      });
      if (list.length && !groups.length) throw new Error('ATB promo groups unavailable');
      const index = buildAtbPromoIndex(groups, dayKey(now));
      atbMemo = { until: now.getTime() + ATB_TTL_MS, index };
      if (db) await withWriteLock(() => writeKv(db, ATB_KEY, index, now)).catch(() => {});
      return index;
    } catch {
      const fallback = cachedIndex && within(age, ATB_STALE_MS) ? cachedIndex : {};
      atbMemo = { until: now.getTime() + ATB_RETRY_MS, index: fallback };
      return fallback;
    }
  });
}

/**
 * Теги з деталей товарів Сільпо. Кеш 12 год (або доки не скінчилась акція); решту бере з
 * мережі по 4. Товар, чиї деталі не вдалось узяти, відсутній у мапі. Ніколи не кидає.
 */
export async function loadSilpoPromoDetails(
  productIds: string[],
  now = new Date(),
): Promise<Map<string, PromoTag[]>> {
  const out = new Map<string, PromoTag[]>();
  const ids = [...new Set(productIds.filter(Boolean))];
  if (!ids.length) return out;
  const today = dayKey(now);
  const db = await openDb();
  const cached = db ? await readKvMany(db, ids.map(silpoKey)).catch(() => null) : null;
  const need: string[] = [];
  for (const id of ids) {
    const entry = cached?.get(silpoKey(id));
    const tags = entry && Array.isArray(entry.value) ? (entry.value as PromoTag[]) : null;
    if (tags) out.set(id, tags);
    const fresh =
      tags != null && within(ageOf(entry!.updatedAt, now), SILPO_TTL_MS) && !tags.some((t) => isTagEnded(t, today));
    if (!fresh) need.push(id);
  }
  const fetched: [string, PromoTag[]][] = [];
  const nowMs = now.getTime();
  await mapLimit(
    need.filter((id) => !silpoBackoff.blocked(id, nowMs)),
    4,
    async (id) => {
      try {
        // Overlapping passes (new list, new prices) share one request per product
        const detail = await singleFlight(`silpo-promo:${id}`, () => fetchSilpoProductDetail(id));
        const tags = detail ? silpoDetailTags(detail) : [];
        silpoBackoff.ok(id);
        out.set(id, tags);
        fetched.push([id, tags]);
      } catch {
        // keep the cached (stale) tags, if any
        silpoBackoff.fail(id, nowMs);
      }
    },
  );
  if (db && (fetched.length || !silpoPruned)) {
    const prune = !silpoPruned;
    silpoPruned = true;
    await withWriteLock(async () => {
      if (fetched.length) await writeKvMany(db, fetched, now);
      if (prune) await pruneKv(db, SILPO_PREFIX, new Date(nowMs - SILPO_KEEP_MS));
    }).catch(() => {});
  }
  return out;
}
