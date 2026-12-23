import { useMemo, useState } from 'react';
import { ArrowRight, BookOpenCheck, CheckCircle2, ShieldAlert, Sparkles } from 'lucide-react';
import { getBalances, getSuggestedReimbursements, type Reimbursement } from '@/lib/balances';
import { sendSettlementToEzBookkeeping } from '@/lib/nimi-ledger-integration';
import { isDemoGroup } from '@/lib/store';
import type { Group } from '@/lib/types';
import { amountAsDecimal, cn, formatCurrency, getCurrencyFromGroup } from '@/lib/utils';

interface BalancesTabProps {
  group: Group;
  locale: string;
  onMarkReimbursementPaid: (reimbursement: Reimbursement) => void;
  onOpenSettlementAi: () => void;
  onCreateRealGroup?: () => void;
}

export function BalancesTab({
  group,
  locale,
  onMarkReimbursementPaid,
  onOpenSettlementAi,
  onCreateRealGroup,
}: BalancesTabProps) {
  const demo = isDemoGroup(group);
  const currency = useMemo(() => getCurrencyFromGroup(group), [group]);
  const balances = useMemo(() => getBalances(group.expenses), [group.expenses]);
  const reimbursements = useMemo(() => getSuggestedReimbursements(balances), [balances]);

  const maxBalance = useMemo(() => {
    const abs = Object.values(balances).map((b) => Math.abs(b.total));
    return Math.max(1, ...abs);
  }, [balances]);

  const [ledgerBusyKey, setLedgerBusyKey] = useState<string | null>(null);
  const [ledgerFeedback, setLedgerFeedback] = useState<
    Record<string, { tone: 'ok' | 'info' | 'error'; text: string }>
  >({});

  const participantName = (id: string) =>
    group.participants.find((p) => p.id === id)?.name ?? id;

  const handleRecordInEzBookkeeping = async (reimbursement: Reimbursement, rowKey: string) => {
    // Defense-in-depth: UI disables button for demo groups AND integration fails closed too.
    if (isDemoGroup(group)) {
      setLedgerFeedback((prev) => ({
        ...prev,
        [rowKey]: {
          tone: 'error',
          text: 'Demo preview records are isolated and cannot be sent to ezBookkeeping. Create or connect a real group first.',
        },
      }));
      return;
    }

    const fromName = participantName(reimbursement.from);
    const toName = participantName(reimbursement.to);
    const amountMajor = amountAsDecimal(reimbursement.amount, currency);
    const currencyCode = currency.code || group.currencyCode || 'USD';
    setLedgerBusyKey(rowKey);
    setLedgerFeedback((prev) => {
      const next = { ...prev };
      delete next[rowKey];
      return next;
    });
    const outcome = await sendSettlementToEzBookkeeping({
      group,
      amountMajor,
      currencyCode,
      type: 'expense',
      comment: `${group.name}: ${fromName} → ${toName}`,
    });
    setLedgerBusyKey(null);
    if (outcome.status === 'connection-required') {
      return;
    }
    if (outcome.status === 'completed') {
      setLedgerFeedback((prev) => ({
        ...prev,
        [rowKey]: {
          tone: 'ok',
          text: `Recorded in ezBookkeeping (${outcome.entry.accountName})`,
        },
      }));
    } else {
      setLedgerFeedback((prev) => ({
        ...prev,
        [rowKey]: {
          tone: outcome.status === 'failed' || outcome.status === 'blocked-demo' ? 'error' : 'info',
          text: outcome.message,
        },
      }));
    }
  };

  return (
    <div className="space-y-6">
      {demo && (
        <div
          data-testid="demo-ledger-blocked-banner"
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/60 bg-amber-50/80 px-4 py-3 text-xs text-amber-950 dark:border-amber-600/50 dark:bg-amber-950/35 dark:text-amber-200"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <strong className="font-semibold">Demo Preview — External Ledger Sync Blocked</strong>
              <p className="mt-0.5 opacity-90">
                Sample records in this demo group are strictly isolated and cannot be posted to
                ezBookkeeping or external ledgers. Create a real group or connect a self-hosted
                Spliit server to record live settlements.
              </p>
            </div>
          </div>
          {onCreateRealGroup && (
            <button
              type="button"
              onClick={onCreateRealGroup}
              className="shrink-0 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-500"
            >
              Create Real Group
            </button>
          )}
        </div>
      )}

      {/* Bidirectional Spliit Balance Bars */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="mb-4">
          <h2 className="text-base font-semibold">Balances</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Each member&apos;s net position across all recorded expenses and reimbursements.
          </p>
        </div>
        <div className="space-y-1 text-sm">
          {group.participants.map((participant) => {
            const entry = balances[participant.id] ?? { paid: 0, paidFor: 0, total: 0 };
            const total = entry.total;
            const isCredit = total >= 0;
            const barWidth = `${Math.min(100, (Math.abs(total) / maxBalance) * 100)}%`;

            return (
              <div
                key={participant.id}
                data-testid="balance-row"
                data-participant={participant.name}
                className={cn('flex items-center py-1', !isCredit && 'flex-row-reverse')}
              >
                <div className={cn('w-1/2 px-3 py-1.5 font-medium', isCredit && 'text-right')}>
                  <div>{participant.name}</div>
                  <div className="text-[11px] font-normal text-[var(--text-muted)] tabular-nums">
                    paid {formatCurrency(currency, entry.paid, locale)} · share{' '}
                    {formatCurrency(currency, entry.paidFor, locale)}
                  </div>
                </div>
                <div className={cn('relative h-9 w-1/2', !isCredit && 'text-right')}>
                  <div className="relative z-20 flex h-full items-center px-2.5 font-semibold tabular-nums">
                    <span className={cn(!isCredit && 'ml-auto')}>
                      {total > 0 ? '+' : ''}
                      {formatCurrency(currency, total, locale)}
                    </span>
                  </div>
                  {total !== 0 && (
                    <div
                      className={cn(
                        'absolute top-1 z-10 h-7 border transition-all',
                        isCredit
                          ? 'left-0 rounded-r-lg border-emerald-300 bg-emerald-200/80 dark:border-emerald-700 dark:bg-emerald-900/70'
                          : 'right-0 rounded-l-lg border-rose-300 bg-rose-200/80 dark:border-rose-700 dark:bg-rose-900/70',
                      )}
                      style={{ width: barWidth }}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Suggested Reimbursements */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold">Suggested Reimbursements</h2>
            <p className="text-xs text-[var(--text-muted)]">
              Minimum transfers to bring every member&apos;s balance to exactly zero.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSettlementAi}
            className="inline-flex items-center gap-1.5 self-start rounded-lg border border-emerald-600/30 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Draft Settlement Message</span>
          </button>
        </div>

        {reimbursements.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg bg-emerald-50/70 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>Everyone is completely settled up. No transfers needed!</span>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {reimbursements.map((reimbursement, idx) => {
              const fromName = participantName(reimbursement.from);
              const toName = participantName(reimbursement.to);
              const rowKey = `${reimbursement.from}-${reimbursement.to}-${idx}`;
              const feedback = ledgerFeedback[rowKey];
              const isBusy = ledgerBusyKey === rowKey;
              return (
                <div
                  key={rowKey}
                  data-testid="reimbursement-row"
                  data-from={fromName}
                  data-to={toName}
                  className="flex flex-col gap-2 py-3.5"
                >
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <strong className="font-semibold">{fromName}</strong>
                      <span className="inline-flex items-center gap-1 text-xs text-[var(--text-muted)]">
                        owes <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                      <strong className="font-semibold">{toName}</strong>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                      <span className="text-sm font-bold tabular-nums">
                        {formatCurrency(currency, reimbursement.amount, locale)}
                      </span>
                      <button
                        type="button"
                        data-testid="spliit-send-ezbookkeeping-btn"
                        data-demo-blocked={demo ? 'true' : 'false'}
                        disabled={isBusy || demo}
                        title={
                          demo
                            ? 'Blocked for Demo Preview groups. Create or connect a real group first.'
                            : 'Record settlement in ezBookkeeping'
                        }
                        onClick={() => void handleRecordInEzBookkeeping(reimbursement, rowKey)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium transition hover:border-emerald-600 hover:bg-emerald-50 hover:text-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-300"
                      >
                        <BookOpenCheck className="h-3.5 w-3.5" />
                        <span>
                          {demo
                            ? 'Demo Blocked (Real Groups Only)'
                            : isBusy
                              ? 'Recording…'
                              : 'Record in ezBookkeeping'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onMarkReimbursementPaid(reimbursement)}
                        className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium transition hover:border-emerald-600 hover:bg-emerald-50 hover:text-emerald-800 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-300"
                      >
                        Mark as paid
                      </button>
                    </div>
                  </div>
                  {feedback && (
                    <div
                      data-testid="spliit-ledger-feedback"
                      className={cn(
                        'text-xs',
                        feedback.tone === 'ok'
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : feedback.tone === 'error'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-[var(--text-muted)]',
                      )}
                    >
                      {feedback.text}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
