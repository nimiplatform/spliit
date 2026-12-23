// @vitest-environment node
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getBalances, getSuggestedReimbursements } from './balances';
import {
  createRemoteSpliitExpense,
  createRemoteSpliitGroup,
  deleteRemoteSpliitExpense,
  fetchRemoteSpliitGroup,
  normalizeSpliitServerUrl,
  parseSpliitGroupTarget,
} from './spliit-trpc-client';
import { isDemoGroup } from './store';
import { SplitMode } from './types';

interface StoredRemoteGroup {
  id: string;
  name: string;
  information: string;
  currency: string;
  currencyCode: string | null;
  createdAt: string;
  participants: Array<{ id: string; name: string; groupId: string }>;
  expenses: Array<{
    id: string;
    groupId: string;
    title: string;
    amount: number;
    expenseDate: string;
    createdAt: string;
    categoryId: number;
    paidById: string;
    paidFor: Array<{ participantId: string; shares: number }>;
    isReimbursement: boolean;
    splitMode: string;
    notes: string;
    recurrenceRule: string;
  }>;
}

describe('Real Self-Hosted Spliit /api/trpc HTTP Connector', () => {
  let server: http.Server;
  let baseUrl = '';
  const db = new Map<string, StoredRemoteGroup>();
  let seq = 1;

  beforeAll(async () => {
    server = http.createServer(async (req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const sendJson = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };

      const readBody = async (): Promise<Record<string, unknown>> => {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      };

      try {
        if (req.method === 'POST' && reqUrl.pathname === '/api/trpc/groups.create') {
          const body = await readBody();
          const input = (body.json ?? body) as {
            groupFormValues: {
              name: string;
              information?: string;
              currency: string;
              currencyCode?: string;
              participants: Array<{ name: string }>;
            };
          };
          const id = `srv_grp_${seq++}`;
          const participants = input.groupFormValues.participants.map((p, idx) => ({
            id: `${id}_p${idx + 1}`,
            name: p.name,
            groupId: id,
          }));
          db.set(id, {
            id,
            name: input.groupFormValues.name,
            information: input.groupFormValues.information ?? '',
            currency: input.groupFormValues.currency,
            currencyCode: input.groupFormValues.currencyCode ?? null,
            createdAt: new Date().toISOString(),
            participants,
            expenses: [],
          });
          sendJson(200, { result: { data: { json: { groupId: id } } } });
          return;
        }

        if (req.method === 'GET' && reqUrl.pathname === '/api/trpc/groups.get') {
          const rawInput = reqUrl.searchParams.get('input') || '{}';
          const parsed = JSON.parse(rawInput) as { json?: { groupId?: string } };
          const groupId = parsed.json?.groupId ?? '';
          const group = db.get(groupId) ?? null;
          sendJson(200, { result: { data: { json: { group } } } });
          return;
        }

        if (req.method === 'GET' && reqUrl.pathname === '/api/trpc/groups.expenses.list') {
          const rawInput = reqUrl.searchParams.get('input') || '{}';
          const parsed = JSON.parse(rawInput) as {
            json?: { groupId?: string; cursor?: number; limit?: number };
          };
          const group = db.get(parsed.json?.groupId ?? '');
          if (!group) {
            sendJson(404, { error: { json: { message: 'Group not found' } } });
            return;
          }
          const cursor = parsed.json?.cursor ?? 0;
          const limit = parsed.json?.limit ?? 100;
          const slice = group.expenses.slice(cursor, cursor + limit);
          sendJson(200, {
            result: {
              data: {
                json: {
                  expenses: slice,
                  hasMore: cursor + limit < group.expenses.length,
                  nextCursor: cursor + limit,
                },
              },
            },
          });
          return;
        }

        if (req.method === 'POST' && reqUrl.pathname === '/api/trpc/groups.expenses.create') {
          const body = await readBody();
          const input = (body.json ?? body) as {
            groupId: string;
            expenseFormValues: {
              title: string;
              amount: number;
              expenseDate: string;
              category: number;
              paidBy: string;
              paidFor: Array<{ participant: string; shares: number }>;
              splitMode: string;
              isReimbursement: boolean;
              notes?: string;
              recurrenceRule?: string;
            };
          };
          const group = db.get(input.groupId);
          if (!group) {
            sendJson(404, { error: { json: { message: 'Group not found' } } });
            return;
          }
          const expenseId = `srv_exp_${seq++}`;
          group.expenses.unshift({
            id: expenseId,
            groupId: group.id,
            title: input.expenseFormValues.title,
            amount: input.expenseFormValues.amount,
            expenseDate: input.expenseFormValues.expenseDate,
            createdAt: new Date().toISOString(),
            categoryId: input.expenseFormValues.category,
            paidById: input.expenseFormValues.paidBy,
            paidFor: input.expenseFormValues.paidFor.map((pf) => ({
              participantId: pf.participant,
              shares: pf.shares,
            })),
            isReimbursement: input.expenseFormValues.isReimbursement,
            splitMode: input.expenseFormValues.splitMode,
            notes: input.expenseFormValues.notes ?? '',
            recurrenceRule: input.expenseFormValues.recurrenceRule ?? 'NONE',
          });
          sendJson(200, { result: { data: { json: { expenseId } } } });
          return;
        }

        if (req.method === 'POST' && reqUrl.pathname === '/api/trpc/groups.expenses.delete') {
          const body = await readBody();
          const input = (body.json ?? body) as { groupId: string; expenseId: string };
          const group = db.get(input.groupId);
          if (!group) {
            sendJson(404, { error: { json: { message: 'Group not found' } } });
            return;
          }
          group.expenses = group.expenses.filter((e) => e.id !== input.expenseId);
          sendJson(200, { result: { data: { json: { ok: true } } } });
          return;
        }

        sendJson(404, { error: { json: { message: 'Unknown tRPC procedure' } } });
      } catch (err) {
        sendJson(500, { error: { json: { message: String(err) } } });
      }
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('normalizes URLs and parses pasted /groups/<id> share URLs cleanly', () => {
    expect(normalizeSpliitServerUrl('https://spliit.example.com/groups/abc123/expenses')).toBe(
      'https://spliit.example.com',
    );
    expect(parseSpliitGroupTarget('https://spliit.example.com/groups/grp_shared_99')).toEqual({
      serverUrl: 'https://spliit.example.com',
      groupId: 'grp_shared_99',
    });
    expect(() => normalizeSpliitServerUrl('ftp://bad.host')).toThrow(/http/iu);
  });

  it('completes a real two-member shared group create -> expense -> sync -> balance -> delete round-trip over HTTP /api/trpc', async () => {
    // Member A creates shared group on self-hosted Spliit server
    const groupA = await createRemoteSpliitGroup({
      serverUrl: baseUrl,
      input: {
        name: 'Kyoto Shared Trip',
        currencyCode: 'USD',
        currency: '$',
        participants: [{ name: 'Alice' }, { name: 'Bob' }],
      },
    });

    expect(isDemoGroup(groupA)).toBe(false);
    expect(groupA.origin).toBe('remote');
    expect(groupA.remoteSource?.serverUrl).toBe(baseUrl);
    const remoteGroupId = groupA.remoteSource!.remoteGroupId;
    const alice = groupA.participants.find((p) => p.name === 'Alice')!;
    const bob = groupA.participants.find((p) => p.name === 'Bob')!;

    // Member A records $100.00 (10000 cents) dinner split evenly
    const exp1 = await createRemoteSpliitExpense({
      serverUrl: baseUrl,
      groupId: remoteGroupId,
      participantId: alice.id,
      input: {
        title: 'Gion Dinner',
        amount: 10000,
        expenseDate: '2026-12-22',
        categoryId: 8,
        paidById: alice.id,
        splitMode: SplitMode.EVENLY,
        paidFor: [
          { participantId: alice.id, shares: 100 },
          { participantId: bob.id, shares: 100 },
        ],
      },
    });
    expect(exp1.expenseId).toMatch(/^srv_exp_/u);

    // Member B opens shared URL, fetches group, and adds $40.00 (4000 cents) train tickets
    const shareTarget = parseSpliitGroupTarget(`${baseUrl}/groups/${remoteGroupId}`);
    const fetchedForB = await fetchRemoteSpliitGroup(shareTarget);
    expect(fetchedForB.expenses).toHaveLength(1);
    expect(fetchedForB.expenses[0]!.title).toBe('Gion Dinner');

    const exp2 = await createRemoteSpliitExpense({
      serverUrl: baseUrl,
      groupId: remoteGroupId,
      participantId: bob.id,
      input: {
        title: 'Shinkansen Tickets',
        amount: 4000,
        expenseDate: '2026-12-22',
        categoryId: 29,
        paidById: bob.id,
        splitMode: SplitMode.EVENLY,
        paidFor: [
          { participantId: alice.id, shares: 100 },
          { participantId: bob.id, shares: 100 },
        ],
      },
    });

    // Re-sync and reconcile exact balances:
    // Alice paid 10000, share 7000 => +3000 ($30.00)
    // Bob paid 4000, share 7000 => -3000 (-$30.00)
    const synced = await fetchRemoteSpliitGroup({ serverUrl: baseUrl, groupId: remoteGroupId });
    expect(synced.expenses).toHaveLength(2);
    const balances = getBalances(synced.expenses);
    expect(balances[alice.id]!.total).toBe(3000);
    expect(balances[bob.id]!.total).toBe(-3000);

    const transfers = getSuggestedReimbursements(balances);
    expect(transfers).toEqual([{ from: bob.id, to: alice.id, amount: 3000 }]);

    // Delete expense on remote server and verify deletion persists
    await deleteRemoteSpliitExpense({
      serverUrl: baseUrl,
      groupId: remoteGroupId,
      expenseId: exp2.expenseId,
    });
    const afterDelete = await fetchRemoteSpliitGroup({
      serverUrl: baseUrl,
      groupId: remoteGroupId,
    });
    expect(afterDelete.expenses).toHaveLength(1);
  });

  it('fails honestly when remote group does not exist without fabricating mock data', async () => {
    await expect(
      fetchRemoteSpliitGroup({ serverUrl: baseUrl, groupId: 'nonexistent_grp' }),
    ).rejects.toThrow(/not found/iu);
  });
});
