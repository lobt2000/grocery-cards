import { useEffect, useState } from 'react';
import { getAtbBearer } from '../atb/auth';
import { secrets } from '../storage/secrets';
import type { TillStore } from '../util/tillSymbol';
import { visiblePayload, type HeldCode } from './fullscreenPayload';
import { fetchTillCode } from './useHomeCards';
import { staleCodeLine } from '../util/savedAt';

const readCached = (store: TillStore) =>
  store === 'atb' ? secrets.getAtbCardPayload() : secrets.getSilpoCardPayload();

/**
 * Code for the fullscreen screen. Opened from Home it gets `paramPayload`; from the widget or a
 * launcher shortcut only `?store=`, so it reads the cached code. ATB is re-fetched on open (its
 * code may be time-limited); on failure (offline) the cached code stays on screen.
 * State is tagged with its store, so a reused route never shows the previous store's code.
 */
export function useFullscreenCode(
  store: TillStore,
  paramPayload: string | undefined,
): { payload: string | null; refreshing: boolean; staleLine: string | null } {
  const [held, setHeld] = useState<HeldCode>(null);
  const [doneFor, setDoneFor] = useState<TillStore | null>(null);
  /** ATB refresh failed: the saved code is on screen; value = its save time (or null). */
  const [stale, setStale] = useState<{ store: TillStore; at: number | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const hold = (payload: string | null | undefined) => {
      if (!cancelled && payload) setHeld({ store, payload });
    };
    (async () => {
      try {
        if (!paramPayload) hold(await readCached(store).catch(() => null));
        if (store === 'atb') {
          const fresh = await fetchTillCode('atb', false).catch(() => false);
          if (fresh) hold(await readCached('atb'));
          // Not logged in (pasted code): nothing to refresh, so nothing is "stale".
          else if (!cancelled && (await getAtbBearer().catch(() => null))) {
            setStale({ store, at: await secrets.getAtbCardUpdatedAt() });
          }
        }
      } catch {
        // offline etc. — keep the cached code
      } finally {
        if (!cancelled) setDoneFor(store);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store, paramPayload]);

  return {
    payload: visiblePayload(held, store, paramPayload),
    refreshing: doneFor !== store,
    staleLine: stale && stale.store === store ? staleCodeLine(stale.at, new Date()) : null,
  };
}
