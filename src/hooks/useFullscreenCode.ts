import { useEffect, useState } from 'react';
import { atbValidity } from '../atb/tillCode';
import { t } from '../i18n/uk';
import { secrets } from '../storage/secrets';
import type { TillStore } from '../util/tillSymbol';
import { visiblePayload, type HeldCode } from './fullscreenPayload';

/**
 * Saved code for the fullscreen screen (opened from Home, the widget or a launcher shortcut).
 * State is tagged with its store, so a reused route never shows the previous store's code.
 */
export function useFullscreenCode(store: TillStore): {
  payload: string | null;
  loading: boolean;
  warnLine: string | null;
} {
  const [held, setHeld] = useState<HeldCode>(null);
  const [doneFor, setDoneFor] = useState<TillStore | null>(null);

  useEffect(() => {
    let cancelled = false;
    (store === 'atb' ? secrets.getAtbCardPayload() : secrets.getSilpoCardPayload())
      .catch(() => null)
      .then((payload) => {
        if (cancelled) return;
        if (payload) setHeld({ store, payload });
        setDoneFor(store);
      });
    return () => {
      cancelled = true;
    };
  }, [store]);

  const payload = visiblePayload(held, store);
  return {
    payload,
    loading: doneFor !== store,
    warnLine: store === 'atb' && atbValidity(payload, new Date())?.expired ? t.home.atbExpired : null,
  };
}
