import { secrets } from '../storage/secrets';

const KEY = 'sync_diagnostics_json';

export type SyncDiagnostic = {
  store: 'silpo' | 'atb';
  at: string;
  summary: string;
  sample?: string;
};

export async function appendDiagnostic(entry: SyncDiagnostic): Promise<void> {
  const raw = await secrets.getRaw(KEY);
  let list: SyncDiagnostic[] = [];
  if (raw) {
    try {
      list = JSON.parse(raw) as SyncDiagnostic[];
    } catch {
      list = [];
    }
  }
  list = [entry, ...list].slice(0, 12);
  await secrets.setRaw(KEY, JSON.stringify(list));
}

export async function getDiagnostics(): Promise<SyncDiagnostic[]> {
  const raw = await secrets.getRaw(KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as SyncDiagnostic[];
  } catch {
    return [];
  }
}
