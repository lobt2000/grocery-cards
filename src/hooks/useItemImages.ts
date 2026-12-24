/**
 * Картинки товарів для списку: спершу з БД, решту шукає пачками по 8, лише поки екран
 * у фокусі. `ensure` викликають для видимих рядків.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { getDb } from '../db/database';
import { loadItemImages, needsImageLookup, type ImageEntry } from '../db/itemImages';
import { lookupItemImages, recordItemImages, type ItemImageRow } from '../sync/itemImages';
import type { MatchItem } from '../sync/saleMatches/types';

const BATCH = 8;

export function useItemImages(): {
  images: ReadonlyMap<string, string | null>;
  ensure: (items: MatchItem[]) => void;
} {
  const [images, setImages] = useState<ReadonlyMap<string, string | null>>(() => new Map());
  /** Names already read from the DB (and queued if needed) this session. */
  const known = useRef(new Set<string>());
  /** Names whose network lookup failed; offered again when the screen regains focus. */
  const failed = useRef(new Set<string>());
  const queue = useRef<MatchItem[]>([]);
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

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      while (focused.current && queue.current.length) {
        const batch = queue.current.splice(0, BATCH);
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
  }, [merge]);

  const ensure = useCallback(
    (items: MatchItem[]) => {
      const fresh = items.filter((i) => !known.current.has(i.norm_name));
      if (!fresh.length) return;
      for (const i of fresh) known.current.add(i.norm_name);
      void (async () => {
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
        queue.current.push(...fresh.filter((i) => needsImageLookup(saved.get(i.norm_name), now)));
        void pump();
      })();
    },
    [merge, pump],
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

  return { images, ensure };
}
