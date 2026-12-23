import { describe, expect, it, vi } from 'vitest';
import {
  EZBOOKKEEPING_LEDGER_INTEGRATION_ID,
  EZBOOKKEEPING_RECORD_OPERATION,
  sendSettlementToEzBookkeeping,
} from './nimi-ledger-integration';
import { createNewGroup, createStarterGroups, DEMO_GROUP_ID } from './store';

describe('Spliit -> ezBookkeeping Nimi integration.consume & fail-closed demo isolation', () => {
  it('BLOCKS demo preview groups fail-closed BEFORE calling requireNimiRuntime or ezBookkeeping', async () => {
    const [demoGroup] = createStarterGroups();
    const requireRuntimeFn = vi.fn();

    // 1. Explicit starter demo group (isDemo: true, origin: 'demo')
    const blockedStarter = await sendSettlementToEzBookkeeping({
      group: demoGroup!,
      amountMajor: 48.5,
      currencyCode: 'JPY',
      comment: 'Tokyo Weekend Trip: Bob → Alice',
      requireRuntimeFn,
    });
    expect(blockedStarter.status).toBe('blocked-demo');
    expect(requireRuntimeFn).not.toHaveBeenCalled();

    // 2. Legacy unflagged demo group ID (grp_tokyo_weekend without isDemo field)
    const blockedLegacyId = await sendSettlementToEzBookkeeping({
      group: { id: DEMO_GROUP_ID },
      amountMajor: 100,
      currencyCode: 'JPY',
      comment: 'Legacy demo settlement',
      requireRuntimeFn,
    });
    expect(blockedLegacyId.status).toBe('blocked-demo');
    expect(requireRuntimeFn).not.toHaveBeenCalled();

    // 3. Any custom group with isDemo: true
    const blockedCustomDemo = await sendSettlementToEzBookkeeping({
      group: { id: 'grp_sandbox', isDemo: true, origin: 'local' },
      amountMajor: 25,
      currencyCode: 'USD',
      comment: 'Sandbox settlement',
      requireRuntimeFn,
    });
    expect(blockedCustomDemo.status).toBe('blocked-demo');
    expect(requireRuntimeFn).not.toHaveBeenCalled();
  });

  it('discovers ezBookkeeping in catalog, invokes ledger.record_transaction for REAL groups, and returns recorded entry', async () => {
    const realGroup = createNewGroup({
      name: 'Lisbon Team Offsite',
      currencyCode: 'USD',
      participants: [{ name: 'Alice' }, { name: 'Bob' }],
    });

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
        comment: '[Spliit] Lisbon Team Offsite: Bob → Alice',
      }),
      errorCode: '',
    }));

    const outcome = await sendSettlementToEzBookkeeping({
      group: realGroup,
      amountMajor: 48.5,
      currencyCode: 'USD',
      comment: 'Lisbon Team Offsite: Bob → Alice',
      requireRuntimeFn: async () =>
        ({
          ok: true,
          scope: {
            viewKey: 'view-real-1',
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
    const realGroup = createNewGroup({
      name: 'Apartment 4B',
      currencyCode: 'USD',
      participants: [{ name: 'Alex' }, { name: 'Sam' }],
    });

    const outcome = await sendSettlementToEzBookkeeping({
      group: realGroup,
      amountMajor: 20,
      currencyCode: 'USD',
      comment: 'Lunch split',
      requireRuntimeFn: async () =>
        ({
          ok: true,
          scope: {
            viewKey: 'view-real-1',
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
