import { getValidAccessToken } from './mcpAuth';
import { secrets } from '../storage/secrets';
import { setSyncState, upsertReceipt, type ReceiptInput } from '../db/database';
import { appendDiagnostic } from '../sync/diagnostics';
import { fetchWithTimeout } from '../util/fetchTimeout';
import { pickBestObjectArray, pickBestOrderArray, summarizeShape } from '../util/jsonShape';
import { toCents } from '../util/money';

const MCP_URL = 'https://mcp.silpo.ua/mcp';

type JsonRpcResult = {
  result?: {
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: unknown;
    isError?: boolean;
  };
  error?: { message?: string; code?: number };
};

type OfflineContext = {
  branchId: string;
  deliveryType: string;
  timeslotStart: string;
  timeslotEnd: string;
};

async function mcpCall(toolName: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const token = await getValidAccessToken();
  if (!token) throw new Error('Silpo not logged in');

  const res = await fetchWithTimeout(
    MCP_URL,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: { name: toolName, arguments: args },
      }),
    },
    15_000,
  );

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`MCP ${toolName} HTTP ${res.status}: ${body.slice(0, 240)}`);
  }

  const json = (await res.json()) as JsonRpcResult;
  if (json.error) throw new Error(json.error.message ?? `MCP error ${json.error.code}`);
  if (json.result?.isError) {
    const text = json.result?.content?.find((c) => c.type === 'text')?.text;
    throw new Error(text ?? `MCP tool ${toolName} returned isError`);
  }

  if (json.result?.structuredContent != null) return json.result.structuredContent;

  const text = json.result?.content?.find((c) => c.type === 'text')?.text;
  if (text) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return json.result ?? null;
}

function deepFind(obj: unknown, key: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const found = deepFind(item, key);
      if (found != null && found !== '') return found;
    }
    return undefined;
  }
  const record = obj as Record<string, unknown>;
  if (record[key] != null && record[key] !== '') return record[key];
  for (const value of Object.values(record)) {
    const found = deepFind(value, key);
    if (found != null && found !== '') return found;
  }
  return undefined;
}

function pickCardPayload(loyalty: unknown): string | null {
  if (!loyalty || typeof loyalty !== 'object') return null;
  const o = loyalty as Record<string, unknown>;
  const candidates = [
    o.cardNumber,
    o.card_number,
    o.barcode,
    o.qr,
    o.qrCode,
    o.rawQr,
    o.raw_qr,
    o.number,
    o.loyaltyCardNumber,
    o.memberId,
    o.personId,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
    if (typeof c === 'number') return String(c);
  }
  for (const key of Object.keys(o)) {
    const v = o[key];
    if (v && typeof v === 'object') {
      const nested = pickCardPayload(v);
      if (nested) return nested;
    }
  }
  return null;
}

export async function fetchAndStoreSilpoLoyaltyCard(): Promise<string> {
  const data = await mcpCall('silpo_get_loyalty_info');
  const payload = pickCardPayload(data);
  if (!payload) {
    await secrets.setSilpoCardPayload(null);
    throw new Error(
      `Loyalty info returned but no card/QR field found. Raw keys: ${
        data && typeof data === 'object' ? Object.keys(data as object).join(', ') : typeof data
      }`,
    );
  }
  await secrets.setSilpoCardPayload(payload);
  return payload;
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
  let inserted = 0;
  let unmapped = 0;
  let dup = 0;
  for (const order of orders) {
    const mapped = mapOrderLike(order);
    if (!mapped) {
      unmapped += 1;
      continue;
    }
    if (await upsertReceipt(mapped)) inserted += 1;
    else dup += 1;
  }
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

/** Reuse across syncs in this session — resolving context is several MCP round-trips. */
let cachedOfflineContext: OfflineContext | null = null;

/**
 * MCP `silpo_get_my_offline_orders`: limit max = 10 (див. silpo-skills / hakaton-silpo).
 * Раніше limit=20 + offset+=20 пропускали кожні 10 чеків — свіжі могли ніколи не дійти.
 */
const SILPO_OFFLINE_PAGE = 10;
/** ~6 місяців історії; 50×10 = 500 чеків. */
const SILPO_OFFLINE_MAX_PAGES = 50;

/**
 * Offline orders need branchId + deliveryType + timeslot window.
 * A real cart is optional — any pickup branch + SelfPickup + future slot works
 * (verified by ha-silpo / silpo-agent). Do NOT send shoppingCartId to the tool.
 */
async function resolveOfflineContext(): Promise<OfflineContext> {
  if (cachedOfflineContext) return cachedOfflineContext;

  // 1) Try existing cart context
  try {
    const mine = (await mcpCall('silpo_get_my_shopping_cart')) as Record<string, unknown> | null;
    const shoppingCartId = String(mine?.shoppingCartId ?? deepFind(mine, 'shoppingCartId') ?? '');
    if (shoppingCartId && shoppingCartId !== 'undefined') {
      const cartResp = await mcpCall('silpo_get_shopping_cart_by_id', { shoppingCartId });
      const branchId = deepFind(cartResp, 'branchId');
      const deliveryType = deepFind(cartResp, 'deliveryType');
      const timeslot = (deepFind(cartResp, 'timeslot') ?? deepFind(cartResp, 'timeSlot')) as
        | Record<string, unknown>
        | undefined;
      let timeslotStart = timeslot?.start ?? timeslot?.from ?? deepFind(cartResp, 'timeslotStart');
      let timeslotEnd = timeslot?.end ?? timeslot?.to ?? deepFind(cartResp, 'timeslotEnd');

      if (branchId && deliveryType) {
        try {
          const slots = await mcpCall('silpo_get_time_slots', {
            branchId,
            deliveryType,
            ...(shoppingCartId ? { shoppingCartId } : {}),
          });
          const list = pickBestObjectArray(slots);
          const available = list.find(
            (s) => s && typeof s === 'object' && (s as { available?: boolean }).available !== false,
          ) as Record<string, unknown> | undefined;
          if (available) {
            timeslotStart = available.timeslotStart ?? available.start ?? timeslotStart;
            timeslotEnd = available.timeslotEnd ?? available.end ?? timeslotEnd;
          }
        } catch {
          // keep cart slot / fall through to synthetic
        }
      }

      if (branchId && deliveryType && timeslotStart && timeslotEnd) {
        cachedOfflineContext = {
          branchId: String(branchId),
          deliveryType: String(deliveryType),
          timeslotStart: String(timeslotStart),
          timeslotEnd: String(timeslotEnd),
        };
        return cachedOfflineContext;
      }
    }
  } catch {
    // fall through
  }

  // 2) Fallback: any pickup branch + SelfPickup + synthetic future slot
  const branches = await mcpCall('silpo_list_branches', { hasPickup: true, limit: 5 });
  const list =
    branches && typeof branches === 'object' && Array.isArray((branches as { branches?: unknown[] }).branches)
      ? ((branches as { branches: unknown[] }).branches as Record<string, unknown>[])
      : (pickBestObjectArray(branches) as Record<string, unknown>[]);
  const branch = list[0];
  if (!branch) throw new Error('No Silpo pickup branches — cannot build offline-order context');

  const branchId = String(branch.branchId ?? branch.id ?? '');
  if (!branchId) throw new Error('Pickup branch missing id');

  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 1);
  start.setUTCHours(10, 0, 0, 0);
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

  // Prefer a real slot when available
  let timeslotStart = start.toISOString();
  let timeslotEnd = end.toISOString();
  try {
    const slots = await mcpCall('silpo_get_time_slots', {
      branchId,
      deliveryType: 'SelfPickup',
    });
    const slotList = pickBestObjectArray(slots);
    const available = slotList.find(
      (s) => s && typeof s === 'object' && (s as { available?: boolean }).available !== false,
    ) as Record<string, unknown> | undefined;
    if (available?.start || available?.timeslotStart) {
      timeslotStart = String(available.timeslotStart ?? available.start);
      timeslotEnd = String(available.timeslotEnd ?? available.end ?? timeslotEnd);
    }
  } catch {
    // synthetic OK
  }

  cachedOfflineContext = {
    branchId,
    deliveryType: 'SelfPickup',
    timeslotStart,
    timeslotEnd,
  };
  return cachedOfflineContext;
}

function newestBoughtAt(data: unknown): string | null {
  const orders = extractOrders(data);
  let best = '';
  for (const order of orders) {
    if (!order || typeof order !== 'object') continue;
    const o = order as Record<string, unknown>;
    const created = o.createdAt ?? o.created ?? o.boughtAt ?? o.date ?? o.orderDate;
    if (created == null) continue;
    const s = String(created);
    if (!best || s > best) best = s;
  }
  return best || null;
}

function takeNewer(current: string | null, candidate: string | null): string | null {
  if (candidate == null) return current;
  if (current == null) return candidate;
  return candidate > current ? candidate : current;
}

export async function syncSilpoOfflineOrders(): Promise<{ inserted: number; note?: string }> {
  try {
    let inserted = 0;
    let unmapped = 0;
    let dup = 0;
    const notes: string[] = [];
    let newestSeen: string | null = null;
    // Слот у кошику часто прострочений — завжди резолвимо свіжий контекст.
    cachedOfflineContext = null;

    try {
      const online = await mcpCall('silpo_get_my_online_orders', {
        limit: SILPO_OFFLINE_PAGE,
        offset: 0,
      });
      const r = await ingestOrders(online, 'online_orders');
      inserted += r.inserted;
      unmapped += r.unmapped;
      dup += r.dup;
      newestSeen = takeNewer(newestSeen, newestBoughtAt(online));
      notes.push(`online +${r.inserted}/${r.candidates} unmapped=${r.unmapped} dup=${r.dup}`);
    } catch (e) {
      notes.push(`online:${e instanceof Error ? e.message : String(e)}`);
    }

    try {
      const ctx = await resolveOfflineContext();
      notes.push(`ctx ${ctx.deliveryType}@${ctx.branchId.slice(0, 8)}`);

      for (let page = 0; page < SILPO_OFFLINE_MAX_PAGES; page += 1) {
        const offset = page * SILPO_OFFLINE_PAGE;
        const offline = await mcpCall('silpo_get_my_offline_orders', {
          ...ctx,
          limit: SILPO_OFFLINE_PAGE,
          offset,
        });
        const r = await ingestOrders(offline, `offline_offset_${offset}`, {
          quiet: page > 0 && page % 5 !== 0,
        });
        inserted += r.inserted;
        unmapped += r.unmapped;
        dup += r.dup;
        newestSeen = takeNewer(newestSeen, newestBoughtAt(offline));
        notes.push(`off@${offset} +${r.inserted}/${r.candidates} dup=${r.dup}`);
        // Кінець історії: порожня сторінка або менше за limit.
        if (r.candidates === 0 || r.candidates < SILPO_OFFLINE_PAGE) break;
        const metaTotal =
          offline && typeof offline === 'object'
            ? Number((offline as { meta?: { total?: number } }).meta?.total)
            : NaN;
        if (Number.isFinite(metaTotal) && offset + SILPO_OFFLINE_PAGE >= metaTotal) break;
      }
    } catch (e) {
      cachedOfflineContext = null;
      notes.push(`offline:${e instanceof Error ? e.message : String(e)}`);
    }

    if (newestSeen) notes.push(`newest ${newestSeen.slice(0, 10)}`);

    await setSyncState('silpo', {
      lastOkAt: new Date().toISOString(),
      lastError:
        inserted === 0 && unmapped > 0
          ? notes.join(' | ')
          : `ok; inserted=${inserted} unmapped=${unmapped} dup=${dup}${newestSeen ? `; newest=${newestSeen.slice(0, 10)}` : ''}`,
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
