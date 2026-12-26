/** Збір персональних пропозицій обох мереж. */
import { getAtbBearer } from '../../atb/auth';
import { fetchAtbProposals } from '../../atb/proposals';
import { fetchSilpoProposals } from '../../silpo/proposals';
import { secrets } from '../../storage/secrets';
import { collectProductKeys, extractPriceCents } from '../../util/match';
import { parsePackInfo, toPricePerKgCents } from '../../util/units';
import type { Offer, StoreId } from './types';

/** Персональна пропозиція: лише назва й сирий JSON — одиницю визначаємо з назви. */
function fromProposal(store: StoreId, o: { title: string; raw?: unknown }): Offer {
  const priceCents = extractPriceCents(o.raw);
  const pack = parsePackInfo(o.title, { store });
  return {
    store,
    title: o.title,
    productKeys: collectProductKeys(o.raw, { includeId: false }),
    priceCents,
    oldPriceCents: null,
    onSale: false,
    byWeight: pack.byWeight,
    pricePerKgCents: pack.byWeight ? toPricePerKgCents(priceCents, pack) : null,
    oldPricePerKgCents: null,
  };
}

/**
 * Personal offers of both chains (logged in only). They carry titles, not sale prices, so a chain
 * whose offers fail loses no sales: those come from the catalogs (see `probeCatalogs`).
 */
export async function fetchOffers(): Promise<Offer[]> {
  const offers: Offer[] = [];
  if (await secrets.getSilpoAccessToken()) {
    try {
      offers.push(...(await fetchSilpoProposals()).map((o) => fromProposal('silpo', o)));
    } catch {
      // catalog sales are still found
    }
  }
  if (await getAtbBearer()) {
    try {
      offers.push(...(await fetchAtbProposals()).map((o) => fromProposal('atb', o)));
    } catch {
      // catalog sales are still found
    }
  }
  return offers;
}
