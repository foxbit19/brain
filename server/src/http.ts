import http from 'node:http';
import {
  hostHeaderValidation,
  localhostOriginValidation,
  toNodeHandler,
} from '@modelcontextprotocol/node';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type pg from 'pg';
import { createBrainServer } from './mcp/server.js';

export interface RunningServer {
  server: http.Server;
  close(): Promise<void>;
}

export async function startHttpServer(
  pool: pg.Pool,
  opts: { port: number; host?: string },
): Promise<RunningServer> {
  const handler = createMcpHandler(() => createBrainServer(pool));
  const mcp = toNodeHandler(handler);
  const validateHost = hostHeaderValidation(['localhost', '127.0.0.1', '[::1]']);
  const validateOrigin = localhostOriginValidation();

  const server = http.createServer((req, res) => {
    if (!validateHost(req, res) || !validateOrigin(req, res)) return;
    const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (pathname === '/mcp') {
      void mcp(req, res);
      return;
    }
    if (pathname === '/health' && req.method === 'GET') {
      pool.query('select 1').then(
        () => res.writeHead(200, { 'content-type': 'text/plain' }).end('ok'),
        () => res.writeHead(503, { 'content-type': 'text/plain' }).end('database unavailable'),
      );
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
  });

  await new Promise<void>((resolve) => server.listen(opts.port, opts.host ?? '0.0.0.0', resolve));
  return {
    server,
    async close() {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeIdleConnections();
      await closed;
      await handler.close();
    },
  };
}
