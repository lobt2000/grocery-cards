import { useEffect, useState } from 'react';
import { secrets } from '../storage/secrets';
import type { TillStore } from '../util/tillSymbol';
import { visiblePayload, type HeldCode } from './fullscreenPayload';
import { fetchTillCode } from './useHomeCards';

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
): { payload: string | null; refreshing: boolean } {
  const [held, setHeld] = useState<HeldCode>(null);
  const [doneFor, setDoneFor] = useState<TillStore | null>(null);

  useEffect(() => {
    let cancelled = false;
    const hold = (payload: string | null | undefined) => {
      if (!cancelled && payload) setHeld({ store, payload });
    };
    (async () => {
      try {
        if (!paramPayload) hold(await readCached(store).catch(() => null));
        if (store === 'atb' && (await fetchTillCode('atb', false))) hold(await readCached('atb'));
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
  };
}
