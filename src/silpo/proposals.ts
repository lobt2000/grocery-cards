import { isAuthError } from '../util/http';
import { mcpCall } from './rpc';

export type ProposalItem = {
  store: 'silpo';
  kind: 'promo' | 'coupon' | 'certificate' | 'promo_code';
  title: string;
  detail?: string;
  raw?: unknown;
};

function asRows(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data.filter((x) => x && typeof x === 'object') as Record<string, unknown>[];
  if (data && typeof data === 'object') {
    for (const key of ['items', 'promos', 'coupons', 'certificates', 'promoCodes', 'data', 'result']) {
      const v = (data as Record<string, unknown>)[key];
      if (Array.isArray(v)) return v.filter((x) => x && typeof x === 'object') as Record<string, unknown>[];
    }
  }
  return [];
}

function titleOf(row: Record<string, unknown>, fallback: string): string {
  return String(
    row.title ?? row.name ?? row.description ?? row.promoName ?? row.couponName ?? fallback,
  ).trim();
}

export async function fetchSilpoProposals(): Promise<ProposalItem[]> {
  const out: ProposalItem[] = [];
  const jobs: { tool: string; kind: ProposalItem['kind'] }[] = [
    { tool: 'silpo_get_my_promos', kind: 'promo' },
    { tool: 'silpo_get_my_coupons', kind: 'coupon' },
    { tool: 'silpo_get_promo_codes', kind: 'promo_code' },
    { tool: 'silpo_get_my_certificates', kind: 'certificate' },
  ];

  let succeeded = 0;
  let authError: unknown = null;
  for (const job of jobs) {
    try {
      const data = await mcpCall(job.tool);
      succeeded += 1;
      for (const row of asRows(data)) {
        out.push({
          store: 'silpo',
          kind: job.kind,
          title: titleOf(row, job.kind),
          detail: String(row.description ?? row.condition ?? row.status ?? row.code ?? '').slice(0, 200) || undefined,
          raw: row,
        });
      }
    } catch (e) {
      // keep going — some tools may be empty/unauthorized
      if (isAuthError(e)) authError = e;
    }
  }
  if (!succeeded && authError) throw authError;
  return out;
}
