import { describe, expect, it, vi } from 'vitest';
import {
  EZBOOKKEEPING_LEDGER_INTEGRATION_ID,
  EZBOOKKEEPING_RECORD_OPERATION,
  sendSettlementToEzBookkeeping,
} from './nimi-ledger-integration';

describe('Spliit -> ezBookkeeping Nimi integration.consume', () => {
  it('discovers ezBookkeeping in catalog, invokes ledger.record_transaction, and returns recorded entry', async () => {
    const invoke = vi.fn(async () => ({
      callId: 'call-99',
      status: 'accepted',
      resultJson: '',
      errorCode: '',
    }));
    const getCall = vi.fn(async () => ({
      callId: 'call-99',
      status: 'completed',
      resultJson: JSON.stringify({
        ok: true,
        recordedAt: '2026-12-18T12:00:00.000Z',
        type: 'expense',
        amount: 48.5,
        currency: 'USD',
        accountId: 'acc-1',
        accountName: 'Personal Wallet',
        categoryName: 'Food & Drink / Dining',
        comment: '[Spliit] Tokyo Trip: Bob → Alice',
      }),
      errorCode: '',
    }));

    const outcome = await sendSettlementToEzBookkeeping({
      amountMajor: 48.5,
      currencyCode: 'USD',
      comment: 'Tokyo Trip: Bob → Alice',
      requireRuntimeFn: async () =>
        ({
          ok: true,
          scope: {
            signal: new AbortController().signal,
            client: {
              integration: {
                listCatalog: async () => [
                  {
                    targetRef: 'target-ezb-1',
                    integrationId: EZBOOKKEEPING_LEDGER_INTEGRATION_ID,
                    displayName: 'ezBookkeeping · Personal Ledger',
                    available: true,
                    operations: [{ name: EZBOOKKEEPING_RECORD_OPERATION }],
                    permittedOperations: [EZBOOKKEEPING_RECORD_OPERATION],
                  },
                ],
                invoke,
                getCall,
              },
            },
          },
        }) as never,
    });

    expect(outcome.status).toBe('completed');
    if (outcome.status === 'completed') {
      expect(outcome.entry.accountName).toBe('Personal Wallet');
      expect(outcome.entry.amount).toBe(48.5);
    }
    expect(invoke).toHaveBeenCalledWith(
      expect.objectContaining({
        targetRef: 'target-ezb-1',
        operation: EZBOOKKEEPING_RECORD_OPERATION,
      }),
    );
  });

  it('reports permission-required when ezBookkeeping is online without standing permission', async () => {
    const outcome = await sendSettlementToEzBookkeeping({
      amountMajor: 20,
      currencyCode: 'USD',
      comment: 'Lunch split',
      requireRuntimeFn: async () =>
        ({
          ok: true,
          scope: {
            signal: new AbortController().signal,
            client: {
              integration: {
                listCatalog: async () => [
                  {
                    targetRef: 'target-ezb-1',
                    integrationId: EZBOOKKEEPING_LEDGER_INTEGRATION_ID,
                    displayName: 'ezBookkeeping · Personal Ledger',
                    available: true,
                    operations: [{ name: EZBOOKKEEPING_RECORD_OPERATION }],
                    permittedOperations: [],
                  },
                ],
              },
            },
          },
        }) as never,
    });

    expect(outcome.status).toBe('permission-required');
  });
});
