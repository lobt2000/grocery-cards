import { useEffect, useState } from 'react';
import { secrets } from '../storage/secrets';
import type { TillStore } from '../util/tillSymbol';
import { fetchTillCode } from './useHomeCards';

const readCached = (store: TillStore) =>
  store === 'atb' ? secrets.getAtbCardPayload() : secrets.getSilpoCardPayload();

/**
 * Code for the fullscreen screen. Opened from Home it gets `paramPayload`; from the widget or a
 * launcher shortcut only `?store=`, so it reads the cached code. ATB is re-fetched on open (its
 * code may be time-limited); on failure (offline) the cached code stays on screen.
 */
export function useFullscreenCode(
  store: TillStore,
  paramPayload: string | undefined,
): { payload: string | null; refreshing: boolean } {
  const [payload, setPayload] = useState<string | null>(paramPayload || null);
  const [refreshing, setRefreshing] = useState(store === 'atb');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!paramPayload) {
        const cached = await readCached(store).catch(() => null);
        if (!cancelled && cached) setPayload(cached);
      }
      if (store !== 'atb') return;
      try {
        if (await fetchTillCode('atb', false)) {
          const fresh = await readCached('atb');
          if (!cancelled && fresh) setPayload(fresh);
        }
      } catch {
        // offline etc. — keep the cached code
      } finally {
        if (!cancelled) setRefreshing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store, paramPayload]);

  return { payload, refreshing };
}
