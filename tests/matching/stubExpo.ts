// normalizeItemName lives in src/db/frequency.ts, which pulls in expo-sqlite and react-native.
// Stub the native modules so pure matching code can run under node:test.
// Import this FIRST in every matching test.
/* eslint-disable @typescript-eslint/no-require-imports */
const Module = require('node:module');
const originalLoad = Module._load;
Module._load = function (request: string, ...rest: unknown[]) {
  if (request === 'expo-sqlite') return {};
  if (request === 'react-native') return { Platform: { OS: 'test' } };
  return originalLoad.call(this, request, ...rest);
};
export {};
