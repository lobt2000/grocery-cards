/**
 * Одна картинка на куплений товар (`item_images`). `image_url` null — шукали, не знайшли;
 * такий запис перепитується через 7 днів. Знайдена картинка ніколи не стирається промахом.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

export type ImageEntry = { url: string | null; checkedAt: string };

const MISS_RETRY_MS = 7 * 24 * 60 * 60_000;
const CHUNK = 500;

export async function loadItemImages(
  db: SQLiteDatabase,
  normNames: string[],
): Promise<Map<string, ImageEntry>> {
  const out = new Map<string, ImageEntry>();
  for (let i = 0; i < normNames.length; i += CHUNK) {
    const chunk = normNames.slice(i, i + CHUNK);
    const rows = await db.getAllAsync<{ norm_name: string; image_url: string | null; checked_at: string }>(
      `SELECT norm_name, image_url, checked_at FROM item_images
       WHERE norm_name IN (${chunk.map(() => '?').join(',')})`,
      ...chunk,
    );
    for (const row of rows) out.set(row.norm_name, { url: row.image_url, checkedAt: row.checked_at });
  }
  return out;
}

export async function saveItemImages(
  db: SQLiteDatabase,
  rows: { normName: string; url: string | null }[],
  now: Date,
): Promise<void> {
  const at = now.toISOString();
  // 3 parameters a row: one statement per 300 rows, not one per row
  for (let i = 0; i < rows.length; i += 300) {
    const chunk = rows.slice(i, i + 300);
    await db.runAsync(
      `INSERT INTO item_images (norm_name, image_url, checked_at) VALUES ${chunk.map(() => '(?, ?, ?)').join(',')}
       ON CONFLICT(norm_name) DO UPDATE SET
         image_url = COALESCE(excluded.image_url, item_images.image_url),
         checked_at = excluded.checked_at`,
      ...chunk.flatMap((row) => [row.normName, row.url, at]),
    );
  }
}

/** Ще не шукали, або промах старший за 7 днів (чи з дивною датою). */
export function needsImageLookup(entry: ImageEntry | undefined, now: Date): boolean {
  if (!entry) return true;
  if (entry.url) return false;
  const age = now.getTime() - Date.parse(entry.checkedAt);
  return !(age >= 0 && age < MISS_RETRY_MS);
}
