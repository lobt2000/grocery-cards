// In-memory AsyncStorage so storage modules run under node:test. Import FIRST.
/* eslint-disable @typescript-eslint/no-require-imports */
const Module = require('node:module');

export const asyncStore = new Map<string, string>();
const AsyncStorage = {
  getItem: async (k: string) => asyncStore.get(k) ?? null,
  setItem: async (k: string, v: string) => {
    asyncStore.set(k, v);
  },
  removeItem: async (k: string) => {
    asyncStore.delete(k);
  },
};

const originalLoad = Module._load;
Module._load = function (request: string, ...rest: unknown[]) {
  if (request === '@react-native-async-storage/async-storage') return { __esModule: true, default: AsyncStorage };
  return originalLoad.call(this, request, ...rest);
};
