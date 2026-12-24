/** Times of saved card codes, in Ukrainian. Pure: used by Home, fullscreen and the widget. */

const pad = (n: number) => String(n).padStart(2, '0');

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** «о 14:32» / «вчора о 21:05» / «20.12 о 09:05»; without «о» when `withAt` is false; null when unknown. */
export function formatClock(ts: number | null, now: Date, withAt = true): string | null {
  if (ts == null || !Number.isFinite(ts)) return null;
  const d = new Date(ts);
  const time = `${withAt ? 'о ' : ''}${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (sameDay(d, now)) return time;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(d, yesterday)) return `вчора ${time}`;
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)} ${time}`;
}

/** Shown when refreshing the code failed and the saved one is on screen. */
export function staleCodeLine(ts: number | null, now: Date): string {
  const clock = formatClock(ts, now);
  return clock ? `Не вдалося оновити · код збережено ${clock}` : 'Не вдалося оновити · показано збережений код';
}
