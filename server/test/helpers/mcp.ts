import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type pg from 'pg';
import { createBrainServer } from '../../src/mcp/server.js';

export async function connectTestClient(
  pool: pg.Pool,
  mode: 'auto' | 'legacy' = 'auto',
): Promise<{ client: Client; close(): Promise<void> }> {
  const handler = createMcpHandler(() => createBrainServer(pool));
  const transport = new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  });
  const client = new Client({ name: 'test-harness', version: '1.0.0' }, { versionNegotiation: { mode } });
  await client.connect(transport);
  return {
    client,
    async close() {
      await client.close();
      await handler.close();
    },
  };
}
