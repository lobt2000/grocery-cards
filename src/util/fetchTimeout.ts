const timedOut = (ms: number) => new Error(`Сервер не відповів за ${Math.round(ms / 1000)} с — спробуйте ще раз`);

/**
 * fetch() with a deadline (default 12s) for the whole exchange. fetch resolves as soon as the headers
 * arrive and React Native sets no read timeout, so a connection lost mid-body would otherwise leave
 * `text()` / `json()` pending forever, and with it every caller sharing that request.
 */
export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs = 12_000,
): Promise<Response> {
  const controller = new AbortController();
  let expire: (e: Error) => void = () => {};
  const deadline = new Promise<never>((_, reject) => {
    expire = reject;
  });
  deadline.catch(() => {}); // nobody may be waiting when it passes
  const timer = setTimeout(() => {
    expire(timedOut(timeoutMs));
    controller.abort();
  }, timeoutMs);
  (timer as { unref?: () => void }).unref?.(); // Node: an unread body must not keep the process alive

  const network = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await Promise.race([work, deadline]);
    } catch (e) {
      clearTimeout(timer);
      if (controller.signal.aborted) throw timedOut(timeoutMs);
      throw new Error('Немає звʼязку із сервером — перевірте інтернет', { cause: e });
    }
  };

  const res = await network(fetch(input, { ...init, signal: controller.signal }));
  const readText = res.text.bind(res);
  const text = async () => {
    const body = await network(readText());
    clearTimeout(timer);
    return body;
  };
  return Object.assign(res, { text, json: async () => JSON.parse(await text()) as unknown });
}
