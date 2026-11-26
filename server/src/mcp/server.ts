import { McpServer } from '@modelcontextprotocol/server';
import type pg from 'pg';
import { INSTRUCTIONS } from './instructions.js';
import { registerPageTools } from './tools/pages.js';
import { registerProjectTools } from './tools/projects.js';
import { registerProposalTools } from './tools/proposals.js';

/** Factory: createMcpHandler calls this per request, so it must return a fresh instance. */
export function createBrainServer(pool: pg.Pool): McpServer {
  const server = new McpServer({ name: 'foxbitbrain', version: '0.1.0' }, { instructions: INSTRUCTIONS });
  registerProjectTools(server, pool);
  registerPageTools(server, pool);
  registerProposalTools(server, pool);
  return server;
}
