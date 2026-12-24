/** Збір акцій і персональних пропозицій обох мереж. */
import { getAtbBearer } from '../../atb/auth';
import { fetchAtbProposals } from '../../atb/proposals';
import { fetchSilpoPromotionProducts } from '../../silpo/catalog';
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
 * `failedStores`: logged-in stores where every offer source threw — their sales are unknown,
 * not ended (the notification diff must not treat them as "sale over").
 */
export async function fetchOffers(): Promise<{ offers: Offer[]; failedStores: StoreId[] }> {
  const offers: Offer[] = [];
  const failedStores: StoreId[] = [];

  if (await secrets.getSilpoAccessToken()) {
    let silpoOk = 0;
    try {
      const promos = await fetchSilpoProposals();
      offers.push(...promos.map((o) => fromProposal('silpo', o)));
      silpoOk += 1;
    } catch {
      // counted below
    }

    try {
      const products = await fetchSilpoPromotionProducts(100);
      for (const p of products) {
        offers.push({
          store: 'silpo',
          title: p.name,
          productKeys: p.productKeys,
          priceCents: p.priceCents,
          oldPriceCents: p.oldPriceCents,
          onSale: p.onSale,
          byWeight: p.byWeight,
          pricePerKgCents: p.pricePerKgCents,
          oldPricePerKgCents: p.oldPricePerKgCents,
          productId: p.productId,
          promos: p.promos,
        });
      }
      silpoOk += 1;
    } catch {
      // counted below
    }
    if (silpoOk === 0) failedStores.push('silpo');
  }

  if (await getAtbBearer()) {
    try {
      const atb = await fetchAtbProposals();
      offers.push(...atb.map((o) => fromProposal('atb', o)));
    } catch {
      failedStores.push('atb');
    }
  }

  return { offers, failedStores };
}
