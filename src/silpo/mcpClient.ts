import { CARD_SOURCE_API, CARD_SOURCE_MANUAL, secrets } from '../storage/secrets';
import { pickCardPayload } from './cardPicker';
import { getSyncState, setSyncState, upsertReceipts, type ReceiptInput } from '../db/database';
import { appendDiagnostic } from '../sync/diagnostics';
import { AuthError, createAttemptTracker, isAuthError } from '../util/http';
import { pickBestObjectArray, pickBestOrderArray, summarizeShape } from '../util/jsonShape';
import { toCents } from '../util/money';
import { clearSilpoContextCache, resolveSilpoContext } from './context';
import { isCancelledOrder, orderStatuses } from './orderStatus';
import { mcpCall } from './rpc';

export { pickCardPayload } from './cardPicker';

/** Shape of the loyalty response with values masked — safe to keep in diagnostics. */
function redactShape(obj: unknown, depth = 0): unknown {
  if (depth > 4) return '…';
  if (Array.isArray(obj)) return obj.slice(0, 2).map((x) => redactShape(x, depth + 1));
  if (obj && typeof obj === 'object') {
    return Object.fromEntries(
      Object.entries(obj as Record<string, unknown>).map(([k, v]) => [k, redactShape(v, depth + 1)]),
    );
  }
  if (typeof obj === 'string') return `str(${obj.length})`;
  return typeof obj;
}

export async function fetchAndStoreSilpoLoyaltyCard(opts?: {
  /** Background refresh: keep a code the user entered by hand (even one saved mid-fetch). */
  keepManual?: boolean;
}): Promise<string> {
  const data = await mcpCall('silpo_get_loyalty_info');
  // Logged out while the request was running: saving now would bring the removed card back.
  if (!(await secrets.getSilpoAccessToken())) throw new AuthError('Сільпо: немає входу');
  const picked = pickCardPayload(data);
  await appendDiagnostic({
    store: 'silpo',
    at: new Date().toISOString(),
    summary: picked
      ? `loyalty: field=${picked.field} len=${picked.value.length}`
      : 'loyalty: no card field found',
    sample: JSON.stringify(redactShape(data)).slice(0, 500),
  });
  if (!picked) {
    // Keep a previously working (e.g. manually entered) code rather than wiping it.
    throw new Error(
      `Сільпо не повернуло номер картки (поля: ${
        data && typeof data === 'object' ? Object.keys(data as object).join(', ') : typeof data
      })`,
    );
  }
  if (opts?.keepManual && (await secrets.getSilpoCardSource()) === CARD_SOURCE_MANUAL) {
    return (await secrets.getSilpoCardPayload()) ?? picked.value;
  }
  await secrets.setSilpoCardPayload(picked.value);
  await secrets.setSilpoCardSource(CARD_SOURCE_API);
  return picked.value;
}

/** Prefer top-level `orders` (MCP offline/online shape) over nested product lines. */
function extractOrders(data: unknown): unknown[] {
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const orders = (data as Record<string, unknown>).orders;
    if (Array.isArray(orders)) {
      return orders.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
    }
  }
  return pickBestOrderArray(data);
}

function mapOrderLike(order: unknown, store: 'silpo' = 'silpo'): ReceiptInput | null {
  if (!order || typeof order !== 'object') return null;
  const o = order as Record<string, unknown>;

  const loyaltyFactId = o.loyaltyFactId ?? o.LoyaltyFactId;
  const filId = o.filId ?? o.filialId ?? o.branchId;
  const chequeId = o.chequeId ?? o.checkId;
  const created = o.createdAt ?? o.created ?? o.boughtAt ?? o.date ?? o.orderDate;
  const sumReg = typeof o.sumReg === 'number' ? o.sumReg : null;

  // HA/silpo findings: offline receipts often have no single id — use (createdAt, filId, sumReg).
  const composite =
    loyaltyFactId != null
      ? `lf:${loyaltyFactId}`
      : filId != null && created != null
        ? `off:${filId}-${created}-${sumReg ?? chequeId ?? ''}`
        : filId != null && chequeId != null
          ? `ch:${filId}-${chequeId}`
          : null;

  const externalId = String(
    composite ??
      o.id ??
      o.orderId ??
      o.orderNumber ??
      o.number ??
      o.externalId ??
      chequeId ??
      '',
  );
  if (!externalId || externalId === 'undefined') return null;

  let totalCents: number | null = null;
  const totalRaw = o.sumReg ?? o.total ?? o.sum ?? o.amount ?? o.totalAmount;
  if (typeof totalRaw === 'number') totalCents = toCents(totalRaw);

  const lines = pickBestObjectArray(o.products ?? o.chequeLines ?? o.items ?? o.lines ?? o.positions);
  const items = lines
    .map((line) => {
      if (!line || typeof line !== 'object') return null;
      const L = line as Record<string, unknown>;
      const name = String(L.name ?? L.title ?? L.lagerName ?? L.productName ?? '').trim();
      if (!name) return null;
      const qty =
        typeof L.quantity === 'number' ? L.quantity : typeof L.qty === 'number' ? L.qty : null;
      const price = L.price ?? L.priceOut ?? L.unitPrice;
      const unitPriceCents = typeof price === 'number' ? toCents(price) : null;
      return {
        name,
        qty,
        unitPriceCents,
        productKey: L.lagerId != null ? String(L.lagerId) : L.productId != null ? String(L.productId) : null,
      };
    })
    .filter(Boolean) as NonNullable<ReceiptInput['items']>;

  return {
    store,
    externalId,
    boughtAt: created != null ? String(created) : null,
    totalCents,
    rawJson: JSON.stringify(order),
    items,
  };
}

async function ingestOrders(
  data: unknown,
  label: string,
  opts?: {
    quiet?: boolean;
    /** Online orders: one without a single product (as cancelled ones come) is not a purchase. */
    needItems?: boolean;
    /** Counts each order status seen, for diagnostics. */
    statuses?: Map<string, number>;
  },
): Promise<{ inserted: number; candidates: number; unmapped: number; dup: number }> {
  const orders = extractOrders(data);
  const receipts: ReceiptInput[] = [];
  let unmapped = 0;
  for (const order of orders) {
    const status = orderStatuses(order).join('/').slice(0, 60) || '—';
    opts?.statuses?.set(status, (opts.statuses.get(status) ?? 0) + 1);
    if (isCancelledOrder(order)) continue;
    const mapped = mapOrderLike(order);
    if (!mapped) {
      unmapped += 1;
      continue;
    }
    if (opts?.needItems && !mapped.items?.length) continue;
    receipts.push(mapped);
  }
  const inserted = (await upsertReceipts(receipts)).filter(Boolean).length;
  const dup = receipts.length - inserted;
  if (!opts?.quiet) {
    await appendDiagnostic({
      store: 'silpo',
      at: new Date().toISOString(),
      summary: `${label}: shape=${summarizeShape(data)} candidates=${orders.length} inserted=${inserted} unmapped=${unmapped} dup=${dup}`,
      sample: JSON.stringify(orders[0] ?? data).slice(0, 500),
    });
  }
  return { inserted, candidates: orders.length, unmapped, dup };
}

/**
 * MCP `silpo_get_my_offline_orders` returns at most 10 per call. Paging by 20 (as before) skipped
 * every other 10 receipts, so older installs have gaps → one full backfill, then incremental.
 */
const SILPO_OFFLINE_PAGE = 10;
/** ~500 receipts ≈ 6+ months of history. */
const SILPO_OFFLINE_MAX_PAGES = 50;
/** Online orders: far fewer than receipts, so a short walk covers them. */
const SILPO_ONLINE_MAX_PAGES = 20;
/** Incremental: stop after this many consecutive pages with only known receipts. */
const SILPO_KNOWN_PAGES_STOP = 2;
/** `sync_state.cursor` value once the full history has been walked with the correct page size. */
const SILPO_BACKFILL_DONE = 'backfill:v2';

function newestBoughtAt(orders: unknown[]): string | null {
  let best: string | null = null;
  for (const order of orders) {
    if (!order || typeof order !== 'object') continue;
    const o = order as Record<string, unknown>;
    const created = o.createdAt ?? o.created ?? o.boughtAt ?? o.date ?? o.orderDate;
    if (created != null && (best == null || String(created) > best)) best = String(created);
  }
  return best;
}

export async function syncSilpoOfflineOrders(): Promise<{
  inserted: number;
  note?: string;
  /** In-store receipts could not be loaded this time (online orders were). */
  offlineFailed: boolean;
}> {
  try {
    let inserted = 0;
    let unmapped = 0;
    let dup = 0;
    const notes: string[] = [];
    const attempts = createAttemptTracker();

    try {
      let known = 0;
      const statuses = new Map<string, number>();
      for (let page = 0; page < SILPO_ONLINE_MAX_PAGES; page += 1) {
        const offset = page * SILPO_OFFLINE_PAGE;
        const online = await mcpCall('silpo_get_my_online_orders', { limit: SILPO_OFFLINE_PAGE, offset });
        const r = await ingestOrders(online, 'online_orders', {
          quiet: page > 0,
          needItems: true,
          statuses,
        });
        attempts.ok();
        inserted += r.inserted;
        unmapped += r.unmapped;
        dup += r.dup;
        notes.push(`online@${offset} +${r.inserted}/${r.candidates} unmapped=${r.unmapped} dup=${r.dup}`);
        if (r.candidates < SILPO_OFFLINE_PAGE) break;
        // Two pages of known orders in a row: nothing older is new (or the API ignores `offset`).
        known = r.inserted === 0 ? known + 1 : 0;
        if (known >= SILPO_KNOWN_PAGES_STOP) break;
      }
      await appendDiagnostic({
        store: 'silpo',
        at: new Date().toISOString(),
        summary: `online statuses: ${[...statuses].map(([s, n]) => `${s} ×${n}`).join(', ')}`,
      });
    } catch (e) {
      if (isAuthError(e)) throw e;
      notes.push(attempts.fail('online', e));
    }

    let newest: string | null = null;
    let backfilled = false;
    let offlineFailed = false;
    const backfill = (await getSyncState('silpo'))?.cursor !== SILPO_BACKFILL_DONE;
    try {
      let ctx = await resolveSilpoContext(mcpCall);
      const fetchPage = async (offset: number) => {
        const args = { limit: SILPO_OFFLINE_PAGE, offset };
        try {
          return await mcpCall('silpo_get_my_offline_orders', { ...ctx, ...args });
        } catch (e) {
          if (isAuthError(e) || offset > 0) throw e;
          // A cached cart timeslot may have expired: resolve a fresh context once and retry.
          clearSilpoContextCache();
          ctx = await resolveSilpoContext(mcpCall);
          return mcpCall('silpo_get_my_offline_orders', { ...ctx, ...args });
        }
      };
      notes.push(`ctx ${ctx.deliveryType}@${ctx.branchId.slice(0, 8)}${backfill ? ' backfill' : ''}`);

      let knownPages = 0;
      for (let page = 0; page < SILPO_OFFLINE_MAX_PAGES; page += 1) {
        const offset = page * SILPO_OFFLINE_PAGE;
        const offline = await fetchPage(offset);
        const r = await ingestOrders(offline, `offline_offset_${offset}`, {
          quiet: page > 0 && page % 5 !== 0,
        });
        attempts.ok();
        inserted += r.inserted;
        unmapped += r.unmapped;
        dup += r.dup;
        const seen = newestBoughtAt(extractOrders(offline));
        if (seen && (newest == null || seen > newest)) newest = seen;
        notes.push(`off@${offset} +${r.inserted}/${r.candidates}`);
        // End of history: empty or short page.
        if (r.candidates < SILPO_OFFLINE_PAGE) {
          backfilled = true;
          break;
        }
        const metaTotal =
          offline && typeof offline === 'object'
            ? Number((offline as { meta?: { total?: number } }).meta?.total)
            : NaN;
        if (Number.isFinite(metaTotal) && offset + SILPO_OFFLINE_PAGE >= metaTotal) {
          backfilled = true;
          break;
        }
        // Incremental sync: consecutive pages of already-synced receipts → done.
        knownPages = r.inserted === 0 && r.unmapped === 0 && r.dup > 0 ? knownPages + 1 : 0;
        if (!backfill && knownPages >= SILPO_KNOWN_PAGES_STOP) break;
        if (page === SILPO_OFFLINE_MAX_PAGES - 1) backfilled = true; // walked the cap
      }
    } catch (e) {
      offlineFailed = true;
      clearSilpoContextCache();
      if (isAuthError(e)) throw e;
      notes.push(attempts.fail('offline', e));
    }
    if (newest) notes.push(`newest ${newest.slice(0, 10)}`);

    attempts.assertAnySucceeded();

    await setSyncState('silpo', {
      // Without the in-store receipts this was not a successful sync: keep the last good time.
      ...(offlineFailed ? {} : { lastOkAt: new Date().toISOString() }),
      lastError:
        offlineFailed || (inserted === 0 && unmapped > 0)
          ? notes.join(' | ')
          : `ok; inserted=${inserted} unmapped=${unmapped} dup=${dup}${newest ? `; newest=${newest.slice(0, 10)}` : ''}`,
      // Unfinished walk (interrupted backfill, or a failed page mid-incremental): the next sync
      // walks the full history again, so no receipts are left behind a gap.
      cursor: (backfill && !backfilled) || offlineFailed ? '0' : SILPO_BACKFILL_DONE,
    });

    return { inserted, note: notes.join(' · '), offlineFailed };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await setSyncState('silpo', { lastError: message });
    await appendDiagnostic({
      store: 'silpo',
      at: new Date().toISOString(),
      summary: `sync failed: ${message}`,
    });
    throw e;
  }
}
