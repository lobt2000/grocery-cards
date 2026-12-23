import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Busy flag + status message around an async action. A thrown error becomes the message,
 * and nothing is written once the component has unmounted.
 */
export function useAsyncAction() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsgState] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const setMsg = useCallback((next: string | null) => {
    if (mounted.current) setMsgState(next);
  }, []);

  /** Resolves to false when `fn` threw. */
  const run = useCallback(
    async (fn: () => Promise<void>): Promise<boolean> => {
      setBusy(true);
      setMsg(null);
      try {
        await fn();
        return true;
      } catch (e) {
        setMsg(e instanceof Error ? e.message : String(e));
        return false;
      } finally {
        if (mounted.current) setBusy(false);
      }
    },
    [setMsg],
  );

  return { busy, msg, setMsg, run };
}
