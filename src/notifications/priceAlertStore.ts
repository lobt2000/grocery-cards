import AsyncStorage from '@react-native-async-storage/async-storage';
import { createSerialQueue } from '../util/singleFlight';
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

/** Read-then-write changes run one at a time: a background check must not drop an alert just saved. */
const inTurn = createSerialQueue();

async function save(list: PriceAlert[]): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(list));
}

/** Set (or change) an alert; a new or changed threshold starts armed. */
export async function upsertPriceAlert(a: { key: string; name: string; thresholdCents: number }): Promise<void> {
  await inTurn(async () => {
    const list = (await loadPriceAlerts()).filter((x) => x.key !== a.key);
    await save([...list, { ...a, armed: true }]);
  });
}

export async function removePriceAlert(key: string): Promise<void> {
  await inTurn(async () => save((await loadPriceAlerts()).filter((x) => x.key !== key)));
}

/**
 * Store armed flags after an evaluation. Re-reads first so an alert added or removed in the UI
 * meanwhile is not lost; thresholds changed meanwhile keep their fresh armed state.
 */
export async function saveArmedStates(evaluated: PriceAlert[]): Promise<void> {
  const byKey = new Map(evaluated.map((a) => [a.key, a] as const));
  await inTurn(async () =>
    save(
      (await loadPriceAlerts()).map((a) => {
        const e = byKey.get(a.key);
        return e && e.thresholdCents === a.thresholdCents ? { ...a, armed: e.armed } : a;
      }),
    ),
  );
}

/** Changes the whole list at once (backup restore). */
export async function updatePriceAlerts(change: (list: PriceAlert[]) => PriceAlert[]): Promise<void> {
  await inTurn(async () => save(change(await loadPriceAlerts())));
}
