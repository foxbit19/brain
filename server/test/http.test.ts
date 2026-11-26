import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type pg from 'pg';
import { startHttpServer } from '../src/http.js';
import { getTestPool } from './helpers/db.js';

let pool: pg.Pool;
beforeAll(async () => { pool = await getTestPool(); });

function rawGet(port: number, path: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path, headers }, (r) => { r.resume(); resolve(r.statusCode!); }).on('error', reject);
  });
}

test('health ok, foreign Host and Origin rejected, unknown path 404', async () => {
  const { server, close } = await startHttpServer(pool, { port: 0, host: '127.0.0.1' });
  const port = (server.address() as AddressInfo).port;
  try {
    expect((await fetch(`http://127.0.0.1:${port}/health`)).status).toBe(200);
    expect((await fetch(`http://localhost:${port}/nope`)).status).toBe(404);
    expect(await rawGet(port, '/mcp', { Host: 'evil.example' })).toBe(403);
    expect(await rawGet(port, '/health', { Host: 'evil.example' })).toBe(403);
    expect(await rawGet(port, '/mcp', { Host: `127.0.0.1:${port}`, Origin: 'https://evil.example' })).toBe(403);
  } finally {
    await close();
  }
});

test('MCP endpoint answers a real HTTP client', async () => {
  const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client');
  const { server, close } = await startHttpServer(pool, { port: 0, host: '127.0.0.1' });
  const port = (server.address() as AddressInfo).port;
  const client = new Client({ name: 't', version: '1' }, { versionNegotiation: { mode: 'auto' } });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
    expect((await client.listTools()).tools).toHaveLength(13);
  } finally {
    await client.close();
    await close();
  }
});
