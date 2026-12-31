import { setSyncState, upsertReceipts, type ReceiptInput } from '../db/database';
import { secrets } from '../storage/secrets';
import { appendDiagnostic } from '../sync/diagnostics';
import { createAttemptTracker } from '../util/http';
import { summarizeShape } from '../util/jsonShape';
import { toCents } from '../util/money';
import { atbFetch, getAtbBearer } from './auth';

/** Keep sync snappy — ~90 recent e-receipts is enough for often-buy. */
const ATB_PAGE_SIZE = 30;
const ATB_MAX_PAGES = 3;
const ATB_HTTP_TIMEOUT_MS = 12_000;

const CHECKS_API_URL = 'https://ereceipt.atbmarket.com/EReceipt_MP/eReceipts/1.0';
const ORDERS_API = 'https://api.zakaz.atbmarket.com/api/v3';
const USER_PROFILE_URL = 'https://clientstorage.atbmarket.com/UserInfo';
const DEFAULT_TESTZONE_TOKEN = 'VF63PZSVqnKypU';

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Live ATB shape: `{ Data: [ { shop, rcpt, details } ] }` (capital D). */
function extractReceiptRows(data: unknown): unknown[] {
  const root = asRecord(data);
  if (!root) return Array.isArray(data) ? data : [];

  for (const key of Object.keys(root)) {
    if (key.toLowerCase() === 'data' && Array.isArray(root[key])) {
      return (root[key] as unknown[]).filter((x) => x && typeof x === 'object');
    }
  }
  for (const key of ['checks', 'receipts', 'eReceipts', 'checkList', 'items', 'result']) {
    const v = root[key];
    if (Array.isArray(v) && v.length) {
      return v.filter((x) => x && typeof x === 'object');
    }
  }
  return [];
}

function parseAtbDate(raw: unknown): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  // rcpt.dt is "dd.MM.yyyy HH:mm:ss"
  const m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (m) {
    const [, dd, mm, yyyy, hh, mi, ss] = m;
    return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}`;
  }
  return s;
}

function mapAtbEReceipt(row: unknown): ReceiptInput | null {
  const o = asRecord(row);
  if (!o) return null;

  const shop = asRecord(o.shop) ?? {};
  const rcpt = asRecord(o.rcpt) ?? {};
  const details = Array.isArray(o.details) ? o.details : [];

  // Real ATB e-receipt identity (from community adapter)
  if (rcpt.rNum != null || rcpt.rroFiscal != null || details.length) {
    const boughtAt = parseAtbDate(rcpt.dt);
    const externalId = [
      rcpt.rroFiscal ?? shop.id ?? 'atb',
      rcpt.rNum ?? '',
      rcpt.zNum ?? '',
      boughtAt ?? '',
    ].join(':');

    const totalRaw = rcpt.total ?? o.total;
    let totalCents: number | null = null;
    if (typeof totalRaw === 'number') totalCents = toCents(totalRaw);
    else if (typeof totalRaw === 'string' && totalRaw.trim()) {
      const n = Number(totalRaw.replace(',', '.'));
      if (!Number.isNaN(n)) totalCents = toCents(n);
    }

    const items = details
      .map((line) => {
        const L = asRecord(line);
        if (!L) return null;
        const name = String(L.name ?? '').trim();
        if (!name) return null;
        const qty =
          typeof L.qty === 'number'
            ? L.qty
            : typeof L.quantity === 'number'
              ? L.quantity
              : Number(String(L.qty ?? '').replace(',', '.')) || null;
        const price = L.price ?? L.sum;
        let unitPriceCents: number | null = null;
        if (typeof price === 'number') unitPriceCents = toCents(price);
        else if (typeof price === 'string' && price.trim()) {
          const n = Number(price.replace(',', '.'));
          if (!Number.isNaN(n)) unitPriceCents = toCents(n);
        }
        return {
          name,
          qty,
          unitPriceCents,
          productKey: L.bar != null ? String(L.bar) : L.barcode != null ? String(L.barcode) : null,
        };
      })
      .filter(Boolean) as NonNullable<ReceiptInput['items']>;

    return {
      store: 'atb',
      externalId: externalId || `atb:${boughtAt}:${totalCents}`,
      boughtAt,
      totalCents,
      rawJson: JSON.stringify(row),
      items,
    };
  }

  return null;
}

function mapGenericReceipt(row: unknown): ReceiptInput | null {
  const o = asRecord(row);
  if (!o) return null;

  const externalId = String(
    o.checkId ??
      o.chequeId ??
      o.receiptId ??
      o.id ??
      o.fiscalNumber ??
      o.uuid ??
      o.checkNumber ??
      o.number ??
      o.fiscalCode ??
      '',
  );
  if (!externalId || externalId === 'undefined' || externalId === 'null') {
    const when = o.date ?? o.created ?? o.checkDate ?? o.dateTime;
    const sum = o.totalSum ?? o.sum ?? o.amount ?? o.total;
    if (when != null && sum != null) {
      return {
        store: 'atb',
        externalId: `atb:${when}-${sum}`,
        boughtAt: String(when),
        totalCents: typeof sum === 'number' ? toCents(sum) : null,
        rawJson: JSON.stringify(row),
        items: [],
      };
    }
    return null;
  }

  const totalRaw = o.totalSum ?? o.sum ?? o.amount ?? o.total ?? o.checkSum ?? o.paidSum;
  let totalCents: number | null = null;
  if (typeof totalRaw === 'number') totalCents = toCents(totalRaw);
  else if (typeof totalRaw === 'string' && totalRaw.trim()) {
    const n = Number(totalRaw.replace(',', '.'));
    if (!Number.isNaN(n)) totalCents = toCents(n);
  }

  return {
    store: 'atb',
    externalId,
    boughtAt: String(o.date ?? o.created ?? o.checkDate ?? o.boughtAt ?? o.dateTime ?? '') || null,
    totalCents,
    rawJson: JSON.stringify(row),
    items: [],
  };
}

function mapReceipt(row: unknown): ReceiptInput | null {
  return mapAtbEReceipt(row) ?? mapGenericReceipt(row);
}

async function fetchGetReceipts(
  clientId: string,
  limit: number,
  offset: number,
): Promise<unknown> {
  const res = await atbFetch(
    `${CHECKS_API_URL}/getReceipts`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'okhttp/4.9.2',
      },
      body: JSON.stringify({
        clientId,
        checkSortBy: 'date',
        // ATB uses 1-based page index in community clients
        checkOffset: offset < 1 ? 1 : offset,
        checkLimit: limit,
      }),
    },
    ATB_HTTP_TIMEOUT_MS,
  );
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    // keep text
  }
  if (!res.ok) {
    throw new Error(`getReceipts ${res.status}: ${text.slice(0, 220)}`);
  }
  return data;
}

async function fetchCompletedOrders(): Promise<unknown> {
  const res = await atbFetch(
    `${ORDERS_API}/orders/completed`,
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        testzonetoken: DEFAULT_TESTZONE_TOKEN,
      },
    },
    ATB_HTTP_TIMEOUT_MS,
  );
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    // keep
  }
  if (!res.ok) {
    throw new Error(`orders/completed ${res.status}: ${text.slice(0, 180)}`);
  }
  return data;
}

/** Prefer digits-only phone first (matches ATB e-receipt clients). */
async function resolveClientIds(): Promise<string[]> {
  const phone = await secrets.getAtbPhone();
  const ordered: string[] = [];
  const seen = new Set<string>();
  const add = (v: string | null | undefined) => {
    const s = (v ?? '').trim();
    if (!s || seen.has(s)) return;
    seen.add(s);
    ordered.push(s);
  };

  if (phone) {
    add(phone.replace(/\D/g, ''));
    add(phone.replace(/^\+/, ''));
    add(phone);
  }

  try {
    const res = await atbFetch(
      USER_PROFILE_URL,
      { method: 'GET', headers: { Accept: 'application/json' } },
      8_000,
    );
    if (res.ok) {
      const data = (await res.json()) as Record<string, unknown>;
      for (const key of ['phone', 'phoneNumber', 'mobile', 'clientId', 'id']) {
        const v = data[key];
        if (typeof v === 'string') add(v);
        if (typeof v === 'number') add(String(v));
      }
    }
  } catch {
    // optional
  }

  return ordered;
}

export async function syncAtbReceipts(
  limit = ATB_PAGE_SIZE,
): Promise<{ inserted: number; updated: number; fetched: number; note?: string }> {
  if (!(await getAtbBearer())) throw new Error('АТБ: немає входу');

  const clientIds = await resolveClientIds();
  if (!clientIds.length) throw new Error('АТБ: немає номера телефону — увійдіть знову');

  try {
    let inserted = 0;
    let updated = 0;
    let fetched = 0;
    const notes: string[] = [];
    const attempts = createAttemptTracker();

    for (const clientId of clientIds) {
      try {
        let localFetch = 0;
        let localInsert = 0;
        let localUpdate = 0;
        let unmapped = 0;
        for (let page = 1; page <= ATB_MAX_PAGES; page += 1) {
          const data = await fetchGetReceipts(clientId, limit, page);
          const rows = extractReceiptRows(data);
          if (page === 1) {
            const sample = rows[0];
            const sampleKeys = sample && typeof sample === 'object' ? Object.keys(sample as object) : [];
            notes.push(
              `receipts(${clientId.slice(0, 6)}…): shape=${summarizeShape(data)} keys=${sampleKeys.join(',') || 'none'}`,
            );
            await appendDiagnostic({
              store: 'atb',
              at: new Date().toISOString(),
              summary: notes[notes.length - 1],
              sample: JSON.stringify(sample ?? data).slice(0, 500),
            });
          }
          if (!rows.length) break;
          localFetch += rows.length;
          fetched += rows.length; // counted per page: a later page may fail
          const receipts: ReceiptInput[] = [];
          for (const row of rows) {
            const mapped = mapReceipt(row);
            if (mapped) receipts.push(mapped);
            else unmapped += 1;
          }
          for (const isNew of await upsertReceipts(receipts)) {
            if (isNew) {
              inserted += 1;
              localInsert += 1;
            } else {
              updated += 1;
              localUpdate += 1;
            }
          }
          if (rows.length < limit) break;
        }
        attempts.ok();
        notes.push(
          `receipts: rows=${localFetch} +${localInsert} upd=${localUpdate} unmapped=${unmapped}`,
        );
        if (localFetch > 0) break;
      } catch (e) {
        notes.push(attempts.fail(`receipts(${clientId.slice(0, 6)}…)`, e));
      }
    }

    // Online orders only as fallback when e-receipts returned nothing
    if (fetched === 0) {
      try {
        const orders = await fetchCompletedOrders();
        const root = asRecord(orders);
        const rows = Array.isArray(orders)
          ? orders
          : Array.isArray(root?.data)
            ? (root!.data as unknown[])
            : Array.isArray(root?.orders)
              ? (root!.orders as unknown[])
              : extractReceiptRows(orders);
        let localInsert = 0;
        let localUpdate = 0;
        const receipts: ReceiptInput[] = [];
        for (const row of rows) {
          const mapped = mapGenericReceipt(row) ?? mapReceipt(row);
          if (!mapped) continue;
          mapped.externalId = `order:${mapped.externalId}`;
          receipts.push(mapped);
        }
        for (const isNew of await upsertReceipts(receipts)) {
          if (isNew) {
            inserted += 1;
            localInsert += 1;
          } else {
            updated += 1;
            localUpdate += 1;
          }
        }
        fetched += rows.length;
        attempts.ok();
        notes.push(
          `orders: shape=${summarizeShape(orders)} rows=${rows.length} +${localInsert} upd=${localUpdate}`,
        );
      } catch (e) {
        notes.push(attempts.fail('orders', e));
      }
    } else {
      notes.push('orders: skipped (e-receipts ok)');
    }

    attempts.assertAnySucceeded();

    await setSyncState('atb', {
      lastOkAt: new Date().toISOString(),
      lastError: inserted + updated === 0 ? notes.join(' | ') : null,
      cursor: '0',
    });

    return { inserted, updated, fetched, note: notes.join(' · ') };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await setSyncState('atb', { lastError: message });
    await appendDiagnostic({
      store: 'atb',
      at: new Date().toISOString(),
      summary: `sync failed: ${message}`,
    });
    throw e;
  }
}
