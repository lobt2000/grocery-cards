import { CARD_SOURCE_API, secrets } from '../storage/secrets';
import { pickCardPayload } from './cardPicker';
import { setSyncState, upsertReceipts, type ReceiptInput } from '../db/database';
import { appendDiagnostic } from '../sync/diagnostics';
import { createAttemptTracker, isAuthError } from '../util/http';
import { pickBestObjectArray, pickBestOrderArray, summarizeShape } from '../util/jsonShape';
import { toCents } from '../util/money';
import { clearSilpoContextCache, resolveSilpoContext } from './context';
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

export async function fetchAndStoreSilpoLoyaltyCard(): Promise<string> {
  const data = await mcpCall('silpo_get_loyalty_info');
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
      `Loyalty info returned but no card/QR field found. Raw keys: ${
        data && typeof data === 'object' ? Object.keys(data as object).join(', ') : typeof data
      }`,
    );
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
  opts?: { quiet?: boolean },
): Promise<{ inserted: number; candidates: number; unmapped: number; dup: number }> {
  const orders = extractOrders(data);
  const receipts: ReceiptInput[] = [];
  let unmapped = 0;
  for (const order of orders) {
    const mapped = mapOrderLike(order);
    if (!mapped) {
      unmapped += 1;
      continue;
    }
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

const SILPO_OFFLINE_PAGE = 20;
const SILPO_OFFLINE_MAX_PAGES = 3;

export async function syncSilpoOfflineOrders(): Promise<{ inserted: number; note?: string }> {
  try {
    let inserted = 0;
    let unmapped = 0;
    let dup = 0;
    const notes: string[] = [];
    const attempts = createAttemptTracker();

    try {
      const online = await mcpCall('silpo_get_my_online_orders', { limit: 20, offset: 0 });
      const r = await ingestOrders(online, 'online_orders');
      attempts.ok();
      inserted += r.inserted;
      unmapped += r.unmapped;
      dup += r.dup;
      notes.push(`online +${r.inserted}/${r.candidates} unmapped=${r.unmapped} dup=${r.dup}`);
    } catch (e) {
      if (isAuthError(e)) throw e;
      notes.push(attempts.fail('online', e));
    }

    try {
      const ctx = await resolveSilpoContext(mcpCall);
      notes.push(`ctx ${ctx.deliveryType}@${ctx.branchId.slice(0, 8)}`);

      for (let page = 0; page < SILPO_OFFLINE_MAX_PAGES; page += 1) {
        const offset = page * SILPO_OFFLINE_PAGE;
        const offline = await mcpCall('silpo_get_my_offline_orders', {
          ...ctx,
          limit: SILPO_OFFLINE_PAGE,
          offset,
        });
        const r = await ingestOrders(offline, `offline_offset_${offset}`, { quiet: page > 0 });
        attempts.ok();
        inserted += r.inserted;
        unmapped += r.unmapped;
        dup += r.dup;
        notes.push(`off@${offset} +${r.inserted}/${r.candidates}`);
        if (r.candidates === 0) break;
        // Already-synced page — stop paging (incremental sync)
        if (r.inserted === 0 && r.dup > 0 && r.unmapped === 0) break;
        const metaTotal =
          offline && typeof offline === 'object'
            ? Number((offline as { meta?: { total?: number } }).meta?.total)
            : NaN;
        if (Number.isFinite(metaTotal) && offset + SILPO_OFFLINE_PAGE >= metaTotal) break;
      }
    } catch (e) {
      clearSilpoContextCache();
      if (isAuthError(e)) throw e;
      notes.push(attempts.fail('offline', e));
    }

    attempts.assertAnySucceeded();

    await setSyncState('silpo', {
      lastOkAt: new Date().toISOString(),
      lastError:
        inserted === 0 && unmapped > 0
          ? notes.join(' | ')
          : `ok; inserted=${inserted} unmapped=${unmapped} dup=${dup}`,
      cursor: '0',
    });

    return { inserted, note: notes.join(' · ') };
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
