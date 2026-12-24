/**
 * Картинки товарів для списку: спершу з БД, решту шукає пачками по 8, лише поки екран
 * у фокусі. `ensure` викликають для видимих рядків; `fill` — увесь список «Мої» у фон.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { getDb } from '../db/database';
import { loadItemImages, needsImageLookup, type ImageEntry } from '../db/itemImages';
import {
  lookupItemImages,
  prioritizeQueue,
  recordItemImages,
  takeBacklog,
  type ItemImageRow,
} from '../sync/itemImages';
import type { MatchItem } from '../sync/saleMatches/types';

const BATCH = 8;
/** Скільки назв фону читати з БД за раз: більшість уже має картинку. */
const BACKLOG_STEP = 40;

export function useItemImages(): {
  images: ReadonlyMap<string, string | null>;
  /** Для списків, що не прокручуються далеко («Часто», «Акції»). */
  ensure: (items: MatchItem[]) => void;
  /** Видимі рядки «Мої»: ідуть першими; прокручені повз — випадають із черги. */
  ensureVisible: (items: MatchItem[]) => void;
  /** Весь список «Мої»: шукається, лише коли черга порожня; `[]` зупиняє. */
  fill: (items: MatchItem[]) => void;
} {
  const [images, setImages] = useState<ReadonlyMap<string, string | null>>(() => new Map());
  /** Names already read from the DB (and queued if needed) this session. */
  const known = useRef(new Set<string>());
  /** Names whose network lookup failed; offered again when the screen regains focus. */
  const failed = useRef(new Set<string>());
  const queue = useRef<MatchItem[]>([]);
  /** «Мої» у фоні: найнижчий пріоритет, береться, коли черга порожня. */
  const backlog = useRef<MatchItem[]>([]);
  /** Queued from scrolling; dropped from the queue once off screen. */
  const fromView = useRef(new Set<string>());
  const visibleNow = useRef<ReadonlySet<string>>(new Set());
  const focused = useRef(false);
  const running = useRef(false);

  const merge = useCallback((rows: ItemImageRow[]) => {
    if (!rows.length) return;
    setImages((prev) => {
      let next: Map<string, string | null> | null = null;
      for (const { normName, url } of rows) {
        const had = prev.get(normName);
        if (prev.has(normName) && (had === url || (url == null && had))) continue;
        next ??= new Map(prev);
        next.set(normName, url);
      }
      return next ?? prev;
    });
  }, []);

  /** Reads saved pictures for new items and queues the ones still to look up. */
  const readAndQueue = useCallback(
    async (fresh: MatchItem[], visibleOnly: boolean) => {
      let saved = new Map<string, ImageEntry>();
      try {
        saved = await loadItemImages(await getDb(), fresh.map((i) => i.norm_name));
      } catch {
        // treat as unknown: look them up
      }
      merge(
        fresh.flatMap((i) => {
          const e = saved.get(i.norm_name);
          return e ? [{ normName: i.norm_name, url: e.url }] : [];
        }),
      );
      const now = new Date();
      const need: MatchItem[] = [];
      for (const i of fresh) {
        if (!needsImageLookup(saved.get(i.norm_name), now)) {
          fromView.current.delete(i.norm_name);
        } else if (visibleOnly && !visibleNow.current.has(i.norm_name)) {
          // scrolled past while reading the DB: forget it, it comes back when visible again
          fromView.current.delete(i.norm_name);
          known.current.delete(i.norm_name);
        } else {
          need.push(i);
        }
      }
      if (visibleOnly) queue.current.unshift(...need);
      else queue.current.push(...need);
    },
    [merge],
  );

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      while (focused.current) {
        if (!queue.current.length) {
          // Nothing visible waits: next part of the «Мої» backlog
          const next = takeBacklog(backlog.current, known.current, BACKLOG_STEP);
          backlog.current = next.rest;
          if (!next.take.length) break;
          for (const item of next.take) known.current.add(item.norm_name);
          await readAndQueue(next.take, false);
          continue;
        }
        const batch = queue.current.splice(0, BATCH);
        for (const item of batch) fromView.current.delete(item.norm_name);
        const rows = await lookupItemImages(batch);
        await recordItemImages(rows);
        merge(rows);
        const got = new Set(rows.map((r) => r.normName));
        for (const item of batch) if (!got.has(item.norm_name)) failed.current.add(item.norm_name);
      }
    } catch {
      // the rest stays queued for the next focus
    } finally {
      running.current = false;
    }
  }, [merge, readAndQueue]);

  /** Queues new items (visible ones first) and starts the lookups. */
  const load = useCallback(
    (items: MatchItem[], visibleOnly: boolean) => {
      const fresh = items.filter((i) => !known.current.has(i.norm_name));
      if (!fresh.length) return;
      for (const i of fresh) {
        known.current.add(i.norm_name);
        if (visibleOnly) fromView.current.add(i.norm_name);
      }
      void readAndQueue(fresh, visibleOnly).then(pump);
    },
    [readAndQueue, pump],
  );

  const ensure = useCallback((items: MatchItem[]) => load(items, false), [load]);

  const ensureVisible = useCallback(
    (items: MatchItem[]) => {
      const visible = new Set(items.map((i) => i.norm_name));
      visibleNow.current = visible;
      const next = prioritizeQueue(queue.current, visible, fromView.current);
      queue.current = next.queue;
      for (const name of next.dropped) {
        fromView.current.delete(name);
        known.current.delete(name);
      }
      load(items, true);
    },
    [load],
  );

  const fill = useCallback(
    (items: MatchItem[]) => {
      backlog.current = items;
      if (items.length) void pump();
    },
    [pump],
  );

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      for (const name of failed.current) known.current.delete(name);
      failed.current.clear();
      void pump();
      return () => {
        focused.current = false;
      };
    }, [pump]),
  );

  return { images, ensure, ensureVisible, fill };
}
