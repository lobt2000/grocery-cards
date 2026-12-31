/**
 * Branch + timeslot context required by offline orders and promotions.
 * The MCP caller is injected so this module has no auth/expo imports (no require cycle, testable).
 */
import { isAuthError } from '../util/http';
import { deepFind, pickBestObjectArray } from '../util/jsonShape';

export type SilpoContext = {
  branchId: string;
  deliveryType: string;
  timeslotStart: string;
  timeslotEnd: string;
};

type McpCaller = (tool: string, args?: Record<string, unknown>) => Promise<unknown>;

export const SILPO_CONTEXT_TTL_MS = 30 * 60_000;

/** Reused across calls — resolving context is several MCP round-trips. */
let cached: { value: SilpoContext; at: number } | null = null;
let pending: Promise<SilpoContext> | null = null;
let generation = 0;

export function clearSilpoContextCache(): void {
  generation += 1;
  cached = null;
  pending = null;
}

export function resolveSilpoContext(call: McpCaller): Promise<SilpoContext> {
  if (cached && Date.now() - cached.at < SILPO_CONTEXT_TTL_MS) return Promise.resolve(cached.value);
  if (pending) return pending;

  const started = generation;
  const job = loadContext(call)
    .then((value) => {
      if (started === generation) cached = { value, at: Date.now() };
      return value;
    })
    .finally(() => {
      if (pending === job) pending = null;
    });
  pending = job;
  return job;
}

async function firstAvailableSlot(
  call: McpCaller,
  args: Record<string, unknown>,
): Promise<Record<string, unknown> | undefined> {
  try {
    const slots = await call('silpo_get_time_slots', args);
    return pickBestObjectArray(slots).find(
      (s) => s && typeof s === 'object' && (s as { available?: boolean }).available !== false,
    ) as Record<string, unknown> | undefined;
  } catch (e) {
    if (isAuthError(e)) throw e;
    return undefined; // caller keeps the cart / synthetic slot
  }
}

/**
 * A real cart is optional — any pickup branch + SelfPickup + future slot works
 * (verified by ha-silpo / silpo-agent). Do NOT send shoppingCartId to the orders tool.
 */
async function loadContext(call: McpCaller): Promise<SilpoContext> {
  // 1) Try existing cart context
  try {
    const mine = await call('silpo_get_my_shopping_cart');
    const shoppingCartId = String(deepFind(mine, 'shoppingCartId') ?? '');
    if (shoppingCartId) {
      const cart = await call('silpo_get_shopping_cart_by_id', { shoppingCartId });
      const branchId = deepFind(cart, 'branchId');
      const deliveryType = deepFind(cart, 'deliveryType') ?? 'SelfPickup';
      if (branchId) {
        const timeslot = (deepFind(cart, 'timeslot') ?? deepFind(cart, 'timeSlot')) as
          | Record<string, unknown>
          | undefined;
        const slot = await firstAvailableSlot(call, { branchId, deliveryType, shoppingCartId });
        const timeslotStart =
          slot?.timeslotStart ??
          slot?.start ??
          timeslot?.start ??
          timeslot?.from ??
          deepFind(cart, 'timeslotStart');
        const timeslotEnd =
          slot?.timeslotEnd ??
          slot?.end ??
          timeslot?.end ??
          timeslot?.to ??
          deepFind(cart, 'timeslotEnd');
        if (timeslotStart && timeslotEnd) {
          return {
            branchId: String(branchId),
            deliveryType: String(deliveryType),
            timeslotStart: String(timeslotStart),
            timeslotEnd: String(timeslotEnd),
          };
        }
      }
    }
  } catch (e) {
    if (isAuthError(e)) throw e;
    // no usable cart — fall through
  }

  // 2) Fallback: any pickup branch + SelfPickup + synthetic future slot
  const branches = await call('silpo_list_branches', { hasPickup: true, limit: 5 });
  const list = (
    branches && typeof branches === 'object' && Array.isArray((branches as { branches?: unknown[] }).branches)
      ? (branches as { branches: unknown[] }).branches
      : pickBestObjectArray(branches)
  ) as Record<string, unknown>[];
  const branch = list[0];
  if (!branch) throw new Error('Сільпо не повернуло жодного магазину — чеки зараз недоступні');
  const branchId = String(branch.branchId ?? branch.id ?? '');
  if (!branchId) throw new Error('Сільпо повернуло магазин без номера — чеки зараз недоступні');

  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 1);
  start.setUTCHours(10, 0, 0, 0);
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);

  // Prefer a real slot when available
  const slot = await firstAvailableSlot(call, { branchId, deliveryType: 'SelfPickup' });
  const real = slot?.timeslotStart ?? slot?.start;
  return {
    branchId,
    deliveryType: 'SelfPickup',
    timeslotStart: real ? String(real) : start.toISOString(),
    timeslotEnd: real ? String(slot?.timeslotEnd ?? slot?.end ?? end.toISOString()) : end.toISOString(),
  };
}
