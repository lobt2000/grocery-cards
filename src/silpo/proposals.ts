import { fetchWithTimeout } from '../util/fetchTimeout';
import { getValidAccessToken } from './mcpAuth';

const MCP_URL = 'https://mcp.silpo.ua/mcp';

export type ProposalItem = {
  store: 'silpo';
  kind: 'promo' | 'coupon' | 'certificate' | 'promo_code';
  title: string;
  detail?: string;
  raw?: unknown;
};

type JsonRpcResult = {
  result?: {
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: unknown;
    isError?: boolean;
  };
  error?: { message?: string };
};

async function mcpCall(toolName: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const token = await getValidAccessToken();
  if (!token) throw new Error('Silpo not logged in');

  const res = await fetchWithTimeout(
    MCP_URL,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: { name: toolName, arguments: args },
      }),
    },
    15_000,
  );
  if (!res.ok) throw new Error(`MCP ${toolName} HTTP ${res.status}`);
  const json = (await res.json()) as JsonRpcResult;
  if (json.error) throw new Error(json.error.message ?? 'MCP error');
  if (json.result?.isError) {
    throw new Error(json.result.content?.find((c) => c.type === 'text')?.text ?? 'tool error');
  }
  if (json.result?.structuredContent != null) return json.result.structuredContent;
  const text = json.result?.content?.find((c) => c.type === 'text')?.text;
  if (text) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return json.result ?? null;
}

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
  const jobs: Array<{ tool: string; kind: ProposalItem['kind'] }> = [
    { tool: 'silpo_get_my_promos', kind: 'promo' },
    { tool: 'silpo_get_my_coupons', kind: 'coupon' },
    { tool: 'silpo_get_promo_codes', kind: 'promo_code' },
    { tool: 'silpo_get_my_certificates', kind: 'certificate' },
  ];

  for (const job of jobs) {
    try {
      const data = await mcpCall(job.tool);
      for (const row of asRows(data)) {
        out.push({
          store: 'silpo',
          kind: job.kind,
          title: titleOf(row, job.kind),
          detail: String(row.description ?? row.condition ?? row.status ?? row.code ?? '').slice(0, 200) || undefined,
          raw: row,
        });
      }
    } catch {
      // keep going — some tools may be empty/unauthorized
    }
  }
  return out;
}
