import { useMemo } from 'react';
import {
  getRecurringSpending,
  getSpendingByCategory,
  getSpendingByParticipant,
  getSpendingOverTime,
  getSpendingSummary,
} from '@/lib/totals';
import type { Group } from '@/lib/types';
import { formatCurrency, getCurrencyFromGroup } from '@/lib/utils';

interface StatsTabProps {
  group: Group;
  locale: string;
}

export function StatsTab({ group, locale }: StatsTabProps) {
  const currency = useMemo(() => getCurrencyFromGroup(group), [group]);
  const summary = useMemo(() => getSpendingSummary(group.expenses), [group.expenses]);
  const byCategory = useMemo(() => getSpendingByCategory(group.expenses), [group.expenses]);
  const byParticipant = useMemo(
    () => getSpendingByParticipant(group.participants, group.expenses),
    [group.participants, group.expenses],
  );
  const overTime = useMemo(() => getSpendingOverTime(group.expenses), [group.expenses]);
  const recurring = useMemo(() => getRecurringSpending(group.expenses), [group.expenses]);

  const maxCategory = Math.max(1, ...byCategory.map((c) => Math.abs(c.total)));
  const maxMonth = Math.max(1, ...overTime.map((m) => Math.abs(m.total)));
  const maxParticipant = Math.max(
    1,
    ...byParticipant.flatMap((p) => [Math.abs(p.paid), Math.abs(p.share)]),
  );

  return (
    <div className="space-y-6">
      {/* Summary tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Expenses</div>
          <div className="mt-1 text-lg font-bold tabular-nums">{summary.expenseCount}</div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Total Spending</div>
          <div className="mt-1 text-lg font-bold tabular-nums">
            {formatCurrency(currency, summary.totalSpending, locale)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Average Expense</div>
          <div className="mt-1 text-lg font-bold tabular-nums">
            {formatCurrency(currency, summary.averageExpense, locale)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs text-[var(--text-muted)]">Largest Expense</div>
          <div className="mt-1 truncate text-sm font-bold tabular-nums">
            {summary.largestExpense
              ? formatCurrency(currency, summary.largestExpense.amount, locale)
              : '—'}
          </div>
          {summary.largestExpense && (
            <div className="truncate text-[11px] text-[var(--text-muted)]">
              {summary.largestExpense.title}
            </div>
          )}
        </div>
      </div>

      {/* Spending by Category */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="text-base font-semibold">Spending by Category</h2>
        {byCategory.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--text-muted)]">No categorized spending yet.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {byCategory.map((cat) => {
              const pct =
                summary.totalSpending > 0
                  ? Math.round((cat.total / summary.totalSpending) * 100)
                  : 0;
              return (
                <div key={cat.categoryId} className="space-y-1">
                  <div className="flex items-center justify-between text-sm">
                    <span>
                      <span className="font-medium">{cat.name}</span>{' '}
                      <span className="text-xs text-[var(--text-muted)]">({cat.grouping})</span>
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatCurrency(currency, cat.total, locale)}{' '}
                      <span className="text-xs font-normal text-[var(--text-muted)]">({pct}%)</span>
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                    <div
                      className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
                      style={{ width: `${Math.min(100, (Math.abs(cat.total) / maxCategory) * 100)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Spending by Participant */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h2 className="text-base font-semibold">Paid vs. Share by Member</h2>
        <div className="mt-4 space-y-4">
          {byParticipant.map((p) => (
            <div key={p.participantId} className="space-y-1.5">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium">
                  {p.name}{' '}
                  <span className="text-xs text-[var(--text-muted)]">
                    ({p.paidCount} {p.paidCount === 1 ? 'expense' : 'expenses'} paid)
                  </span>
                </span>
                <span className="text-xs text-[var(--text-muted)] tabular-nums">
                  Paid {formatCurrency(currency, p.paid, locale)} · Share{' '}
                  {formatCurrency(currency, p.share, locale)}
                </span>
              </div>
              <div className="space-y-1">
                <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                  <div
                    className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500"
                    style={{ width: `${Math.min(100, (Math.abs(p.paid) / maxParticipant) * 100)}%` }}
                  />
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                  <div
                    className="h-full rounded-full bg-slate-400 dark:bg-slate-500"
                    style={{ width: `${Math.min(100, (Math.abs(p.share) / maxParticipant) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Monthly Trend */}
      {overTime.length > 0 && (
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-base font-semibold">Monthly Spending</h2>
          <div className="mt-4 space-y-2.5">
            {overTime.map((m) => (
              <div key={m.month} className="flex items-center gap-3 text-sm">
                <span className="w-20 shrink-0 font-mono text-xs text-[var(--text-muted)]">
                  {m.month}
                </span>
                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-muted)]">
                  <div
                    className="h-full rounded-full bg-teal-600 dark:bg-teal-400"
                    style={{ width: `${Math.min(100, (Math.abs(m.total) / maxMonth) * 100)}%` }}
                  />
                </div>
                <span className="w-28 shrink-0 text-right font-medium tabular-nums">
                  {formatCurrency(currency, m.total, locale)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recurring Spending (if any) */}
      {recurring.count > 0 && (
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <h2 className="text-base font-semibold">Recurring Expenses</h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {recurring.count} active recurring items · Estimated{' '}
            {formatCurrency(currency, recurring.estimatedMonthly, locale)}/mo (
            {formatCurrency(currency, recurring.estimatedYearly, locale)}/yr)
          </p>
        </section>
      )}
    </div>
  );
}
