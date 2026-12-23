import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'src/util/oftenBuyScore.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
const modulePath = join(root, 'src/util/oftenBuyScore.ts.cjs.tmp');
writeFileSync(modulePath, outputText);
try {
  const { oftenBuyScore, compareOftenBuy } = createRequire(import.meta.url)(modulePath);
  const now = Date.parse('2026-12-17T12:00:00Z');
  const recent = {
    receipt_count: 2,
    buy_count: 2,
    last_bought_at: '2026-12-10T12:00:00Z',
  };
  const stale = {
    receipt_count: 5,
    buy_count: 5,
    last_bought_at: '2024-01-01T12:00:00Z',
  };
  // Stale still can win on volume, but recent gets a clear boost vs equal counts
  const equalRecent = { receipt_count: 3, buy_count: 3, last_bought_at: '2026-12-01T12:00:00Z' };
  const equalStale = { receipt_count: 3, buy_count: 3, last_bought_at: '2025-01-01T12:00:00Z' };
  assert.ok(oftenBuyScore(equalRecent, now) > oftenBuyScore(equalStale, now));

  const pinned = { ...stale, pinned_at: '2026-12-17T10:00:00Z' };
  assert.ok(compareOftenBuy(pinned, recent, now) < 0);

  console.log('oftenBuyScore.test: ok');
} finally {
  unlinkSync(modulePath);
}
