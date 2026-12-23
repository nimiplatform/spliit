import {
  isNimiConnectionRequiredResult,
  requireNimiRuntime,
  type NimiRequireRuntimeOptions,
  type NimiRequireRuntimeResult,
} from '@nimiplatform/app-shell';
import { isDemoGroup } from './store';
import type { Group } from './types';

export const EZBOOKKEEPING_LEDGER_INTEGRATION_ID =
  'io.github.nimiplatform.ezbookkeeping.ledger.v1';
export const EZBOOKKEEPING_RECORD_OPERATION = 'ledger.record_transaction';

export interface SendSettlementToLedgerInput {
  /** Authoritative group metadata — demo groups are fail-closed blocked here! */
  readonly group: Pick<Group, 'id' | 'isDemo' | 'origin'>;
  readonly amountMajor: number;
  readonly currencyCode: string;
  readonly comment: string;
  readonly type?: 'expense' | 'income';
  readonly date?: string;
  readonly signal?: AbortSignal;
  readonly requireRuntimeFn?: (
    options?: NimiRequireRuntimeOptions,
  ) => Promise<NimiRequireRuntimeResult>;
}

export interface RecordedLedgerEntry {
  readonly ok: true;
  readonly recordedAt: string;
  readonly type: 'expense' | 'income';
  readonly amount: number;
  readonly currency: string;
  readonly accountId: string;
  readonly accountName: string;
  readonly categoryName: string;
  readonly comment: string;
}

export type SendSettlementToLedgerOutcome =
  | { readonly status: 'completed'; readonly entry: RecordedLedgerEntry }
  | { readonly status: 'blocked-demo'; readonly message: string }
  | { readonly status: 'connection-required' }
  | { readonly status: 'provider-unavailable'; readonly message: string }
  | { readonly status: 'permission-required'; readonly message: string }
  | { readonly status: 'failed'; readonly message: string };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function sendSettlementToEzBookkeeping(
  input: SendSettlementToLedgerInput,
): Promise<SendSettlementToLedgerOutcome> {
  // CRITICAL FAIL-CLOSED GUARD: Demo preview groups/records MUST NEVER reach
  // ezBookkeeping or any real ledger integration!
  if (isDemoGroup(input.group)) {
    return {
      status: 'blocked-demo',
      message:
        'Demo preview records are isolated and cannot be sent to ezBookkeeping. Create or connect a real group first.',
    };
  }

  const requireFn = input.requireRuntimeFn ?? requireNimiRuntime;
  const guard = await requireFn({
    feature: 'Record in ezBookkeeping',
    signal: input.signal,
  });

  if (isNimiConnectionRequiredResult(guard) || !guard.ok) {
    return { status: 'connection-required' };
  }

  const { scope } = guard;
  if (input.signal?.aborted || scope.signal.aborted) {
    return { status: 'failed', message: 'Request cancelled.' };
  }

  try {
    const targets = await scope.client.integration.listCatalog();
    const candidates = targets.filter(
      (t) =>
        t.integrationId === EZBOOKKEEPING_LEDGER_INTEGRATION_ID ||
        t.operations.some((op) => op.name === EZBOOKKEEPING_RECORD_OPERATION),
    );
    const liveTarget =
      candidates.find(
        (t) => t.available && t.permittedOperations.includes(EZBOOKKEEPING_RECORD_OPERATION),
      ) ??
      candidates.find((t) => t.available) ??
      candidates[0];

    if (!liveTarget || !liveTarget.available) {
      return {
        status: 'provider-unavailable',
        message: 'Open ezBookkeeping in Nimi to receive this settlement entry.',
      };
    }

    if (!liveTarget.permittedOperations.includes(EZBOOKKEEPING_RECORD_OPERATION)) {
      return {
        status: 'permission-required',
        message:
          'Allow Spliit to use "ezBookkeeping · Personal Ledger" under Nimi Home → Integrations.',
      };
    }

    const payload = {
      type: input.type ?? 'expense',
      amount: Number(input.amountMajor.toFixed(2)),
      currency: input.currencyCode.trim().toUpperCase() || 'USD',
      comment: input.comment.trim().slice(0, 256),
      ...(input.date ? { date: input.date } : {}),
      sourceApp: 'Spliit',
    };

    let call = await scope.client.integration.invoke({
      targetRef: liveTarget.targetRef,
      operation: EZBOOKKEEPING_RECORD_OPERATION,
      inputJson: JSON.stringify(payload),
    });

    const deadline = Date.now() + 20_000;
    while (call.status === 'accepted' && Date.now() < deadline) {
      if (input.signal?.aborted || scope.signal.aborted) {
        return { status: 'failed', message: 'Request cancelled.' };
      }
      await sleep(250);
      call = await scope.client.integration.getCall({ callId: call.callId });
    }

    if (call.status !== 'completed') {
      return {
        status: 'failed',
        message: call.errorCode
          ? `ezBookkeeping rejected the entry (${call.errorCode}).`
          : `Integration call ended with status "${call.status}".`,
      };
    }

    const parsed = JSON.parse(call.resultJson || '{}') as RecordedLedgerEntry;
    return { status: 'completed', entry: parsed };
  } catch (error) {
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
