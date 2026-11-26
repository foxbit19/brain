import type { McpServer } from '@modelcontextprotocol/server';
import type pg from 'pg';
import * as z from 'zod/v4';
import { listProposals, resolveProposal } from '../../repo/proposals.js';
import { run } from '../format.js';
import { agentArg, READ, WRITE } from './schemas.js';

export function registerProposalTools(server: McpServer, pool: pg.Pool): void {
  server.registerTool(
    'list_proposals',
    {
      title: 'List profile proposals',
      description:
        'Proposed changes to the user profile, with the current values of the fields they change, so you can show the user a before/after.',
      inputSchema: z.object({
        status: z.enum(['pending', 'approved', 'rejected', 'conflict']).optional().describe('Default pending.'),
      }),
      annotations: READ,
    },
    ({ status }) => run(() => listProposals(pool, { status })),
  );

  server.registerTool(
    'resolve_proposal',
    {
      title: 'Approve or reject a profile proposal',
      description:
        'Only when the user explicitly asks. Approve (applies the change, page becomes verified) or reject a proposal. If the page changed since the proposal was made, it becomes a conflict and nothing is applied.',
      inputSchema: z.object({
        id: z.string().describe('Proposal id from list_proposals.'),
        decision: z.enum(['approve', 'reject']),
        agent: agentArg,
      }),
      annotations: WRITE,
    },
    ({ id, decision, agent }) => run(() => resolveProposal(pool, id, decision, agent)),
  );
}
