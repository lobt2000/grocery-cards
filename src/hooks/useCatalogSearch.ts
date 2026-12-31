import { useCallback, useEffect, useRef, useState } from 'react';
import { MIN_QUERY, searchStore, type CatalogItem } from '../shopping/catalogSearch';
import type { Store } from '../shopping/picked';

/** ATB blocks bursts of searches (see atb/catalog.ts), so wait for a pause in typing. */
const DEBOUNCE_MS = 500;

export type StoreResults = { status: 'loading' | 'ready' | 'error'; items: CatalogItem[] };
type Held = { query: string; results: Partial<Record<Store, StoreResults>> };

const LOADING: StoreResults = { status: 'loading', items: [] };

/** Live search in both shops; each shop shows up as soon as it answers. */
export function useCatalogSearch(text: string) {
  const query = text.trim().replace(/\s+/g, ' ');
  const active = query.length >= MIN_QUERY;
  const [held, setHeld] = useState<Held>({ query: '', results: {} });
  /** What is typed now, for answers that arrive late. */
  const latest = useRef(query);
  useEffect(() => {
    latest.current = query;
  }, [query]);

  const fetchStore = useCallback(async (store: Store, q: string, stopped: () => boolean) => {
    const result = await searchStore(store, q).then(
      (items): StoreResults => ({ status: 'ready', items }),
      (): StoreResults => ({ status: 'error', items: [] }),
    );
    if (stopped()) return;
    setHeld((h) => ({ query: q, results: { ...(h.query === q ? h.results : {}), [store]: result } }));
  }, []);

  useEffect(() => {
    if (!active) return;
    let stop = false;
    const timer = setTimeout(() => {
      void fetchStore('silpo', query, () => stop);
      void fetchStore('atb', query, () => stop);
    }, DEBOUNCE_MS);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [active, query, fetchStore]);

  const retry = useCallback(
    (store: Store) => {
      setHeld((h) => ({ ...h, results: { ...h.results, [store]: LOADING } }));
      void fetchStore(store, query, () => latest.current !== query);
    },
    [fetchStore, query],
  );

  const of = (store: Store) => (held.query === query ? held.results[store] : undefined) ?? LOADING;
  return { active, silpo: of('silpo'), atb: of('atb'), retry };
}
