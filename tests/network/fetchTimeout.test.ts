/// <reference types="node" />
import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { fetchWithTimeout } from '../../src/util/fetchTimeout';

async function withServer(handler: RequestListener, run: (url: string) => Promise<void>) {
  const server = createServer(handler);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test('a body that stalls after the headers times out instead of hanging', async () => {
  await withServer(
    (_req, res) => {
      res.writeHead(200);
      res.write('{"part":');
    },
    async (url) => {
      const res = await fetchWithTimeout(url, undefined, 200);
      await assert.rejects(res.json(), /не відповів/);
    },
  );
});

test('no headers in time: the same message', async () => {
  await withServer(
    () => {},
    async (url) => assert.rejects(fetchWithTimeout(url, undefined, 100), /не відповів/),
  );
});

test('text, json, status and url still work; bad JSON is not called a network error', async () => {
  await withServer(
    (req, res) => res.writeHead(201).end(req.url === '/bad' ? '<html>' : '{"a":1}'),
    async (url) => {
      const res = await fetchWithTimeout(url, undefined);
      assert.equal(res.status, 201);
      assert.equal(res.url, url);
      assert.deepEqual(await res.json(), { a: 1 });
      assert.equal(await (await fetchWithTimeout(url, undefined)).text(), '{"a":1}');
      await assert.rejects((await fetchWithTimeout(`${url}bad`, undefined)).json(), SyntaxError);
    },
  );
});

test('an unreachable server is reported as no connection', async () => {
  await assert.rejects(fetchWithTimeout('http://127.0.0.1:1/', undefined), /інтернет/);
});
