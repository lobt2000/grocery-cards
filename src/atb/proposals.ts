import { fetchWithTimeout } from '../util/fetchTimeout';
import { getAtbBearer } from './auth';

const ORDERS_API = 'https://api.zakaz.atbmarket.com/api/v3';
const DEFAULT_TESTZONE_TOKEN = 'VF63PZSVqnKypU';

export type AtbProposalItem = {
  store: 'atb';
  kind: 'promo';
  title: string;
  detail?: string;
  raw?: unknown;
};

export async function fetchAtbProposals(shopId?: number): Promise<AtbProposalItem[]> {
  const bearer = await getAtbBearer();
  if (!bearer) throw new Error('ATB not logged in');

  // Catalog promos endpoint (shop-scoped). Without shopId try bare call.
  const url = new URL(`${ORDERS_API}/promo/actions`);
  if (shopId != null) url.searchParams.set('shopId', String(shopId));

  const res = await fetchWithTimeout(
    url.toString(),
    {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${bearer}`,
        testzonetoken: DEFAULT_TESTZONE_TOKEN,
        ...(shopId != null ? { 'Shop-ID': String(shopId) } : {}),
      },
    },
    12_000,
  );
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    // keep
  }
  if (!res.ok) {
    throw new Error(`ATB promos ${res.status}: ${text.slice(0, 180)}`);
  }

  const rows = Array.isArray(data)
    ? data
    : data && typeof data === 'object'
      ? ((data as Record<string, unknown>).actions as unknown[]) ||
        ((data as Record<string, unknown>).items as unknown[]) ||
        ((data as Record<string, unknown>).data as unknown[]) ||
        []
      : [];

  return (rows as unknown[])
    .filter((x) => x && typeof x === 'object')
    .map((row) => {
      const o = row as Record<string, unknown>;
      return {
        store: 'atb' as const,
        kind: 'promo' as const,
        title: String(o.title ?? o.name ?? o.actionName ?? 'ATB promo'),
        detail: String(o.description ?? o.period ?? o.dateEnd ?? '').slice(0, 200) || undefined,
        raw: row,
      };
    });
}
