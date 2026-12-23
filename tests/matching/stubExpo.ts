// normalizeItemName lives in src/db/frequency.ts, which pulls in expo-sqlite and react-native.
// Stub the native modules so pure matching code can run under node:test.
// Import this FIRST in every matching test.
/* eslint-disable @typescript-eslint/no-require-imports */
const Module = require('node:module');
const originalLoad = Module._load;
Module._load = function (request: string, ...rest: unknown[]) {
  // The Silpo catalog's logged-in half (MCP + OAuth) is not under test.
  const parent = (rest[0] as { filename?: string } | undefined)?.filename ?? '';
  if (/silpo[\\/]catalog\.ts$/.test(parent) && /^\.\/(rpc|context)$/.test(request)) return {};
  if (request === 'expo' || request.startsWith('expo-')) return {};
  if (request === 'react-native') return { Platform: { OS: 'test' } };
  return originalLoad.call(this, request, ...rest);
};
export {};
