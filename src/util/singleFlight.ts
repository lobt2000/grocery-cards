const inFlight = new Map<string, Promise<unknown>>();

/** Callers using the same key while `fn` is running share its promise. */
export function singleFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const running = inFlight.get(key);
  if (running) return running as Promise<T>;
  const started = (async () => fn())().finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, started);
  return started;
}

/** A queue that runs tasks one at a time; a failed task does not block the next. Not re-entrant. */
export function createSerialQueue() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    const run = tail.then(fn);
    tail = run.catch(() => {});
    return run;
  };
}

/**
 * At most one `fn` run at a time; calls made while it runs collapse into ONE trailing run, so the
 * last run always starts after the last call (reads the latest state). Rejections reach the caller
 * of that run; they never block later runs.
 */
export function createCoalescer(fn: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let trailing: Promise<void> | null = null;
  const start = (): Promise<void> => {
    const p = (async () => fn())().finally(() => {
      if (running === p) running = null;
    });
    running = p;
    return p;
  };
  return () => {
    if (!running) return start();
    if (!trailing) {
      trailing = running
        .catch(() => {})
        .then(() => {
          trailing = null;
          return start();
        });
    }
    return trailing;
  };
}

/** Keys that failed recently: `blocked` until `ms` after the last `fail`; `ok` clears it. */
export function createBackoff(ms: number) {
  const until = new Map<string, number>();
  return {
    blocked: (key: string, now: number) => (until.get(key) ?? 0) > now,
    fail: (key: string, now: number) => {
      until.set(key, now + ms);
    },
    ok: (key: string) => {
      until.delete(key);
    },
  };
}
