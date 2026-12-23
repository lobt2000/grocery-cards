import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PriceAlert } from './priceAlerts';

const KEY = 'priceAlerts.v1';

/** Never throws: unreadable storage means "no alerts". */
export async function loadPriceAlerts(): Promise<PriceAlert[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as PriceAlert[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function save(list: PriceAlert[]): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(list));
}

/** Set (or change) an alert; a new or changed threshold starts armed. */
export async function upsertPriceAlert(a: { key: string; name: string; thresholdCents: number }): Promise<void> {
  const list = (await loadPriceAlerts()).filter((x) => x.key !== a.key);
  await save([...list, { ...a, armed: true }]);
}

export async function removePriceAlert(key: string): Promise<void> {
  await save((await loadPriceAlerts()).filter((x) => x.key !== key));
}

/**
 * Store armed flags after an evaluation. Re-reads first so an alert added or removed in the UI
 * meanwhile is not lost; thresholds changed meanwhile keep their fresh armed state.
 */
export async function saveArmedStates(evaluated: PriceAlert[]): Promise<void> {
  const byKey = new Map(evaluated.map((a) => [a.key, a] as const));
  const current = await loadPriceAlerts();
  await save(
    current.map((a) => {
      const e = byKey.get(a.key);
      return e && e.thresholdCents === a.thresholdCents ? { ...a, armed: e.armed } : a;
    }),
  );
}

/** Replace all alerts (backup restore). */
export async function replacePriceAlerts(list: PriceAlert[]): Promise<void> {
  await save(list);
}
