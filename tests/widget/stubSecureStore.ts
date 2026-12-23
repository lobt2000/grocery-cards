// In-memory expo-secure-store + Android Platform, so src/storage/secrets.ts runs under node:test.
// Import this FIRST.
/* eslint-disable @typescript-eslint/no-require-imports */
const Module = require('node:module');

export const memoryStore = new Map<string, string>();

const secureStore = {
  AFTER_FIRST_UNLOCK: 0,
  getItemAsync: async (k: string) => memoryStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => {
    memoryStore.set(k, v);
  },
  deleteItemAsync: async (k: string) => {
    memoryStore.delete(k);
  },
};

const originalLoad = Module._load;
Module._load = function (request: string, ...rest: unknown[]) {
  if (request === 'expo-secure-store') return secureStore;
  if (request === 'react-native') return { Platform: { OS: 'android' } };
  return originalLoad.call(this, request, ...rest);
};
