import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { readFileSync } from 'node:fs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'src/util/tillSymbol.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});

const require = createRequire(import.meta.url);
const modulePath = join(root, 'src/util/tillSymbol.ts.cjs.tmp');
import { writeFileSync, unlinkSync } from 'node:fs';
writeFileSync(modulePath, outputText);
try {
  const { tillSymbolFormat } = require(modulePath);
  assert.equal(tillSymbolFormat('atb'), 'datamatrix');
  assert.equal(tillSymbolFormat('silpo'), 'qr');
  console.log('tillSymbol.test: ok');
} finally {
  unlinkSync(modulePath);
}
