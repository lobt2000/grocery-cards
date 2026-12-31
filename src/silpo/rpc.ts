/** The single MCP `tools/call` JSON-RPC client for Silpo. */
import { fetchWithAuth } from '../util/http';
import { silpoSession } from './mcpAuth';

const MCP_URL = 'https://mcp.silpo.ua/mcp';

type JsonRpcResult = {
  result?: {
    content?: { type: string; text?: string }[];
    structuredContent?: unknown;
    isError?: boolean;
  };
  error?: { message?: string; code?: number };
};

export async function mcpCall(
  tool: string,
  args: Record<string, unknown> = {},
  opts?: { timeoutMs?: number },
): Promise<unknown> {
  const res = await fetchWithAuth(
    silpoSession,
    MCP_URL,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: { name: tool, arguments: args },
      }),
    },
    { service: 'Сільпо', timeoutMs: opts?.timeoutMs ?? 15_000 },
  );

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`MCP ${tool} HTTP ${res.status}: ${body.slice(0, 240)}`);
  }

  const json = (await res.json()) as JsonRpcResult;
  if (json.error) throw new Error(json.error.message ?? `MCP error ${json.error.code}`);
  const text = json.result?.content?.find((c) => c.type === 'text')?.text;
  if (json.result?.isError) throw new Error(text ?? `MCP tool ${tool} returned isError`);
  if (json.result?.structuredContent != null) return json.result.structuredContent;
  if (text) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return json.result ?? null;
}
