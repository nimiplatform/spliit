import { useMemo, useState } from 'react';
import dayjs from 'dayjs';
import {
  ArrowLeftRight,
  Calendar,
  Pencil,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { getBalances } from '@/lib/balances';
import { EXPENSE_GROUPS, getGroupedExpensesByDate, getWeekStartsOn } from '@/lib/date-groups';
import {
  calculateShare,
  getTotalActiveUserPaidFor,
  getTotalActiveUserShare,
  getTotalGroupSpending,
} from '@/lib/totals';
import { SplitMode, type Expense, type Group } from '@/lib/types';
import { cn, formatCurrency, formatDateOnly, getCurrencyFromGroup } from '@/lib/utils';

const DATE_GROUP_ORDER = [
  EXPENSE_GROUPS.UPCOMING,
  EXPENSE_GROUPS.THIS_WEEK,
  EXPENSE_GROUPS.EARLIER_THIS_MONTH,
  EXPENSE_GROUPS.LAST_MONTH,
  EXPENSE_GROUPS.EARLIER_THIS_YEAR,
  EXPENSE_GROUPS.LAST_YEAR,
  EXPENSE_GROUPS.OLDER,
] as const;

const DATE_GROUP_LABELS: Record<string, string> = {
  [EXPENSE_GROUPS.UPCOMING]: 'Upcoming',
  [EXPENSE_GROUPS.THIS_WEEK]: 'This Week',
  [EXPENSE_GROUPS.EARLIER_THIS_MONTH]: 'Earlier This Month',
  [EXPENSE_GROUPS.LAST_MONTH]: 'Last Month',
  [EXPENSE_GROUPS.EARLIER_THIS_YEAR]: 'Earlier This Year',
  [EXPENSE_GROUPS.LAST_YEAR]: 'Last Year',
  [EXPENSE_GROUPS.OLDER]: 'Older',
};

const SPLIT_MODE_LABELS: Record<SplitMode, string> = {
  [SplitMode.EVENLY]: 'Evenly',
  [SplitMode.BY_SHARES]: 'By shares',
  [SplitMode.BY_PERCENTAGE]: 'By %',
  [SplitMode.BY_AMOUNT]: 'By amount',
};

interface ExpensesTabProps {
  group: Group;
  locale: string;
  onAddExpense: () => void;
  onEditExpense: (expense: Expense) => void;
  onDeleteExpense: (expenseId: string) => void;
  onOpenAiParser: () => void;
}

export function ExpensesTab({
  group,
  locale,
  onAddExpense,
  onEditExpense,
  onDeleteExpense,
  onOpenAiParser,
}: ExpensesTabProps) {
  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | 'all'>('all');

  const currency = useMemo(() => getCurrencyFromGroup(group), [group]);
  const activeParticipant =
    group.participants.find((p) => p.id === group.activeParticipantId) ?? group.participants[0] ?? null;
  const activeUserId = activeParticipant?.id ?? null;

  const totalSpend = useMemo(() => getTotalGroupSpending(group.expenses), [group.expenses]);
  const userPaid = useMemo(
    () => getTotalActiveUserPaidFor(activeUserId, group.expenses),
    [activeUserId, group.expenses],
  );
  const userShare = useMemo(
    () => getTotalActiveUserShare(activeUserId, group.expenses),
    [activeUserId, group.expenses],
  );
  const balances = useMemo(() => getBalances(group.expenses), [group.expenses]);
  const userNet = activeUserId ? (balances[activeUserId]?.total ?? 0) : 0;

  const presentCategories = useMemo(() => {
    const map = new Map<number, string>();
    for (const exp of group.expenses) {
      if (exp.category) {
        map.set(exp.category.id, exp.category.name);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [group.expenses]);

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...group.expenses]
      .filter((exp) => {
        if (selectedCategoryId !== 'all' && exp.categoryId !== selectedCategoryId) {
          return false;
        }
        if (!q) return true;
        return (
          exp.title.toLowerCase().includes(q) ||
          exp.paidBy.name.toLowerCase().includes(q) ||
          (exp.notes ?? '').toLowerCase().includes(q) ||
          (exp.category?.name ?? '').toLowerCase().includes(q)
        );
      })
      .sort(
        (a, b) =>
          b.expenseDate.getTime() - a.expenseDate.getTime() ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      );
  }, [group.expenses, search, selectedCategoryId]);

  const groupedByDate = useMemo(() => {
    const weekStartsOn = getWeekStartsOn(locale);
    return getGroupedExpensesByDate(filteredExpenses, dayjs(), weekStartsOn);
  }, [filteredExpenses, locale]);

  return (
    <div className="space-y-5">
      {/* KPI summary cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--text-muted)]">Group Total</div>
          <div className="mt-1 text-lg font-bold tracking-tight" data-testid="group-total-spend">
            {formatCurrency(currency, totalSpend, locale)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--text-muted)]">
            {activeParticipant ? `${activeParticipant.name} Paid` : 'Paid'}
          </div>
          <div className="mt-1 text-lg font-bold tracking-tight">
            {formatCurrency(currency, userPaid, locale)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--text-muted)]">
            {activeParticipant ? `${activeParticipant.name} Share` : 'Share'}
          </div>
          <div className="mt-1 text-lg font-bold tracking-tight">
            {formatCurrency(currency, userShare, locale)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--text-muted)]">Net Balance</div>
          <div
            className={cn(
              'mt-1 text-lg font-bold tracking-tight',
              userNet > 0 && 'text-emerald-600 dark:text-emerald-400',
              userNet < 0 && 'text-rose-600 dark:text-rose-400',
            )}
          >
            {userNet > 0 ? '+' : ''}
            {formatCurrency(currency, userNet, locale)}
          </div>
        </div>
      </div>

      {/* Search & filter bar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search expenses, payers, or notes..."
            aria-label="Search expenses"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] py-2 pl-9 pr-8 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {presentCategories.length > 0 && (
            <select
              value={selectedCategoryId}
              onChange={(e) =>
                setSelectedCategoryId(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              aria-label="Filter by category"
              className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
            >
              <option value="all">All categories</option>
              {presentCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={onOpenAiParser}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
          >
            <Sparkles className="h-4 w-4" />
            <span>Parse with AI</span>
          </button>
          <button
            type="button"
            onClick={onAddExpense}
            data-testid="add-expense-btn"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            <Plus className="h-4 w-4" />
            <span>Add Expense</span>
          </button>
        </div>
      </div>

      {/* Expense list */}
      {filteredExpenses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
          <p className="text-sm font-medium">No matching expenses yet</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Add an expense manually or describe it in plain language with AI Split Assistant.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {DATE_GROUP_ORDER.filter((key) => (groupedByDate[key]?.length ?? 0) > 0).map((groupKey) => (
            <section key={groupKey} className="space-y-2">
              <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {DATE_GROUP_LABELS[groupKey] ?? groupKey}
              </h3>
              <div className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                {groupedByDate[groupKey].map((expense) => {
                  const activeShare = calculateShare(activeUserId, expense);
                  const isPayer = expense.paidById === activeUserId;
                  return (
                    <div
                      key={expense.id}
                      data-testid="expense-row"
                      className="flex flex-col gap-2 px-4 py-3.5 transition hover:bg-[var(--surface-muted)]/60 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {expense.isReimbursement ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-800 dark:bg-sky-900/40 dark:text-sky-300">
                              <ArrowLeftRight className="h-3 w-3" />
                              Reimbursement
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                              <Tag className="h-3 w-3" />
                              {expense.category?.name ?? 'General'}
                            </span>
                          )}
                          <span className="truncate font-medium text-[var(--text)]">
                            {expense.title}
                          </span>
                          {expense.recurrenceRule && expense.recurrenceRule !== 'NONE' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                              <Repeat className="h-3 w-3" />
                              {expense.recurrenceRule.toLowerCase()}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-muted)]">
                          <span>
                            Paid by <strong className="font-medium text-[var(--text)]">{expense.paidBy.name}</strong>
                          </span>
                          <span>
                            for{' '}
                            {expense.paidFor.length === group.participants.length
                              ? `everyone (${expense.paidFor.length})`
                              : expense.paidFor.map((pf) => pf.participant.name).join(', ')}
                          </span>
                          {!expense.isReimbursement && (
                            <span className="rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11px]">
                              {SPLIT_MODE_LABELS[expense.splitMode]}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            {formatDateOnly(expense.expenseDate, locale, { dateStyle: 'medium' })}
                          </span>
                        </div>
                        {expense.notes && (
                          <p className="line-clamp-1 text-xs text-[var(--text-muted)]">
                            {expense.notes}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-4 sm:justify-end">
                        <div className="text-right">
                          <div className="font-semibold tabular-nums">
                            {formatCurrency(currency, expense.amount, locale)}
                          </div>
                          {!expense.isReimbursement && activeParticipant && (
                            <div className="text-xs text-[var(--text-muted)] tabular-nums">
                              {activeShare > 0
                                ? `${activeParticipant.name}'s share: ${formatCurrency(currency, activeShare, locale)}`
                                : isPayer
                                  ? 'Paid for others'
                                  : 'Not involved'}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditExpense(expense)}
                            aria-label={`Edit ${expense.title}`}
                            className="rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteExpense(expense.id)}
                            aria-label={`Delete ${expense.title}`}
                            className="rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
