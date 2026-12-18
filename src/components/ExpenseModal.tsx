import { useMemo, useState } from 'react';
import { Calculator, X } from 'lucide-react';
import { getCategoriesByGrouping } from '@/lib/categories';
import { defaultCurrencyList } from '@/lib/currency';
import { convertToGroupCurrency } from '@/lib/currency-conversion';
import { getExpenseShares } from '@/lib/shares';
import { formatDateInputValue, type UpsertExpenseInput } from '@/lib/store';
import { RecurrenceRule, SplitMode, type Expense, type Group } from '@/lib/types';
import {
  amountAsDecimal,
  amountAsMinorUnits,
  formatCurrency,
  getCurrencyFromGroup,
} from '@/lib/utils';

interface ExpenseModalProps {
  group: Group;
  locale: string;
  initialExpense?: Expense | null;
  onClose: () => void;
  onSave: (input: UpsertExpenseInput) => void;
}

export function ExpenseModal({
  group,
  locale,
  initialExpense,
  onClose,
  onSave,
}: ExpenseModalProps) {
  const currency = useMemo(() => getCurrencyFromGroup(group), [group]);
  const categoryGroups = useMemo(() => getCategoriesByGrouping(), []);
  const currencies = useMemo(() => defaultCurrencyList('en-US'), []);

  const [title, setTitle] = useState(initialExpense?.title ?? '');
  const [amountInput, setAmountInput] = useState(
    initialExpense ? String(amountAsDecimal(initialExpense.amount, currency)) : '',
  );
  const [expenseDate, setExpenseDate] = useState(
    formatDateInputValue(initialExpense?.expenseDate ?? new Date()),
  );
  const [categoryId, setCategoryId] = useState(initialExpense?.categoryId ?? 8);
  const [paidById, setPaidById] = useState(
    initialExpense?.paidById ?? group.activeParticipantId ?? group.participants[0]?.id ?? '',
  );
  const [splitMode, setSplitMode] = useState<SplitMode>(
    initialExpense?.splitMode ?? SplitMode.EVENLY,
  );
  const [isReimbursement, setIsReimbursement] = useState(
    initialExpense?.isReimbursement ?? false,
  );
  const [recurrenceRule, setRecurrenceRule] = useState<RecurrenceRule>(
    initialExpense?.recurrenceRule ?? RecurrenceRule.NONE,
  );
  const [notes, setNotes] = useState(initialExpense?.notes ?? '');

  // Optional foreign currency conversion
  const [showFx, setShowFx] = useState(Boolean(initialExpense?.originalCurrency));
  const [fxCurrency, setFxCurrency] = useState(initialExpense?.originalCurrency ?? 'USD');
  const [fxAmount, setFxAmount] = useState(
    initialExpense?.originalAmount != null ? String(initialExpense.originalAmount / 100) : '',
  );
  const [fxRate, setFxRate] = useState(
    initialExpense?.conversionRate != null ? String(initialExpense.conversionRate) : '',
  );

  // Per-participant inclusion & custom values
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    if (initialExpense) {
      return new Set(initialExpense.paidFor.map((pf) => pf.participantId));
    }
    return new Set(group.participants.map((p) => p.id));
  });

  const [customValues, setCustomValues] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const p of group.participants) {
      const existing = initialExpense?.paidFor.find((pf) => pf.participantId === p.id);
      if (existing) {
        if (initialExpense?.splitMode === SplitMode.BY_AMOUNT) {
          map[p.id] = String(amountAsDecimal(existing.shares, currency));
        } else if (initialExpense?.splitMode === SplitMode.BY_PERCENTAGE) {
          map[p.id] = String(existing.shares / 100);
        } else {
          map[p.id] = String(existing.shares);
        }
      } else {
        map[p.id] = '1';
      }
    }
    return map;
  });

  const [error, setError] = useState<string | null>(null);

  const amountMajor = Number(amountInput);
  const amountMinor =
    Number.isFinite(amountMajor) && amountMajor !== 0
      ? amountAsMinorUnits(amountMajor, currency)
      : 0;

  const builtPaidFor = useMemo(() => {
    const included = group.participants.filter((p) => selectedIds.has(p.id));
    return included.map((p) => {
      const raw = Number(String(customValues[p.id] ?? '1').replace(/,/g, '.'));
      if (splitMode === SplitMode.EVENLY) {
        return { participantId: p.id, shares: 100 };
      }
      if (splitMode === SplitMode.BY_AMOUNT) {
        return {
          participantId: p.id,
          shares: Number.isFinite(raw) && raw > 0 ? amountAsMinorUnits(raw, currency) : 0,
        };
      }
      if (splitMode === SplitMode.BY_PERCENTAGE) {
        return {
          participantId: p.id,
          shares: Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) : 0,
        };
      }
      return {
        participantId: p.id,
        shares: Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) : 0,
      };
    });
  }, [group.participants, selectedIds, customValues, splitMode, currency]);

  const previewShares = useMemo(() => {
    if (amountMinor === 0 || builtPaidFor.length === 0) return new Map<string, number>();
    return getExpenseShares({
      id: initialExpense?.id ?? null,
      amount: amountMinor,
      splitMode,
      paidFor: builtPaidFor,
    });
  }, [amountMinor, builtPaidFor, splitMode, initialExpense?.id]);

  const applyFxConversion = () => {
    const orig = Number(fxAmount);
    const rate = Number(fxRate);
    const converted = convertToGroupCurrency(orig, rate, currency);
    if (converted !== null) {
      setAmountInput(converted);
    }
  };

  const toggleParticipant = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size > 1) next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSplitModeChange = (nextMode: SplitMode) => {
    setSplitMode(nextMode);
    const included = group.participants.filter((p) => selectedIds.has(p.id));
    if (included.length === 0) return;
    if (nextMode === SplitMode.BY_PERCENTAGE) {
      const equalPct = (100 / included.length).toFixed(2);
      setCustomValues((prev) => {
        const next = { ...prev };
        for (const p of included) next[p.id] = equalPct;
        return next;
      });
    } else if (nextMode === SplitMode.BY_AMOUNT && amountMinor > 0) {
      const equalShares = getExpenseShares({
        id: null,
        amount: amountMinor,
        splitMode: SplitMode.EVENLY,
        paidFor: included.map((p) => ({ participantId: p.id, shares: 1 })),
      });
      setCustomValues((prev) => {
        const next = { ...prev };
        for (const p of included) {
          next[p.id] = String(amountAsDecimal(equalShares.get(p.id) ?? 0, currency));
        }
        return next;
      });
    } else if (nextMode === SplitMode.BY_SHARES) {
      setCustomValues((prev) => {
        const next = { ...prev };
        for (const p of included) next[p.id] = '1';
        return next;
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (title.trim().length < 2) {
      setError('Enter a descriptive expense title (at least 2 characters).');
      return;
    }
    if (!Number.isFinite(amountMajor) || amountMinor === 0) {
      setError('Enter a non-zero expense amount.');
      return;
    }
    const validPaidFor = builtPaidFor.filter((pf) => pf.shares > 0);
    if (validPaidFor.length === 0) {
      setError('Select at least one participant with a positive share.');
      return;
    }

    onSave({
      id: initialExpense?.id,
      title: title.trim(),
      amount: amountMinor,
      expenseDate,
      categoryId,
      paidById,
      splitMode,
      paidFor: validPaidFor,
      isReimbursement,
      recurrenceRule,
      notes: notes.trim() || null,
      originalCurrency: showFx && fxCurrency ? fxCurrency : null,
      originalAmount:
        showFx && Number.isFinite(Number(fxAmount)) && Number(fxAmount) > 0
          ? Math.round(Number(fxAmount) * 100)
          : null,
      conversionRate:
        showFx && Number.isFinite(Number(fxRate)) && Number(fxRate) > 0 ? Number(fxRate) : null,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={initialExpense ? 'Edit Expense' : 'Add Expense'}
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <h2 className="text-base font-semibold">
            {initialExpense ? 'Edit Expense' : 'Add Expense'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm sm:col-span-2">
              <span className="font-medium">Title</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Izakaya Dinner, Train Tickets..."
                required
                data-testid="expense-title-input"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </label>

            <label className="block space-y-1 text-sm">
              <span className="font-medium">Amount ({currency.code || currency.symbol})</span>
              <input
                type="number"
                step={currency.decimal_digits === 0 ? '1' : '0.01'}
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder={currency.decimal_digits === 0 ? '5000' : '45.00'}
                required
                data-testid="expense-amount-input"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </label>

            <label className="block space-y-1 text-sm">
              <span className="font-medium">Date</span>
              <input
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                required
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </label>

            <label className="block space-y-1 text-sm">
              <span className="font-medium">Paid By</span>
              <select
                value={paidById}
                onChange={(e) => setPaidById(e.target.value)}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                {group.participants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1 text-sm">
              <span className="font-medium">Category</span>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
              >
                {categoryGroups.map((cg) => (
                  <optgroup key={cg.grouping} label={cg.grouping}>
                    {cg.items.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          </div>

          {/* Foreign currency converter */}
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3">
            <button
              type="button"
              onClick={() => setShowFx((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              <span className="inline-flex items-center gap-1.5">
                <Calculator className="h-3.5 w-3.5" />
                Convert from another currency
              </span>
              <span>{showFx ? 'Hide' : 'Show'}</span>
            </button>
            {showFx && (
              <div className="mt-3 grid grid-cols-3 gap-2">
                <select
                  value={fxCurrency}
                  onChange={(e) => setFxCurrency(e.target.value)}
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs"
                >
                  {currencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={fxAmount}
                  onChange={(e) => setFxAmount(e.target.value)}
                  placeholder="Orig. amount"
                  className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs"
                />
                <div className="flex gap-1">
                  <input
                    type="number"
                    step="any"
                    value={fxRate}
                    onChange={(e) => setFxRate(e.target.value)}
                    placeholder="Rate"
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={applyFxConversion}
                    className="shrink-0 rounded-md bg-emerald-700 px-2 py-1 text-xs font-medium text-white"
                  >
                    Apply
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Split Mode & Participant Shares */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">Paid For</span>
              <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 text-xs">
                {(
                  [
                    [SplitMode.EVENLY, 'Evenly'],
                    [SplitMode.BY_SHARES, 'Shares'],
                    [SplitMode.BY_PERCENTAGE, '%'],
                    [SplitMode.BY_AMOUNT, 'Amount'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleSplitModeChange(mode)}
                    className={`rounded-md px-2.5 py-1 font-medium transition ${
                      splitMode === mode
                        ? 'bg-emerald-700 text-white dark:bg-emerald-600'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
              {group.participants.map((p) => {
                const checked = selectedIds.has(p.id);
                const computedMinor = previewShares.get(p.id) ?? 0;
                return (
                  <div key={p.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleParticipant(p.id)}
                        className="h-4 w-4 accent-emerald-600"
                      />
                      <span>{p.name}</span>
                    </label>
                    <div className="flex items-center gap-2">
                      {checked && splitMode !== SplitMode.EVENLY && (
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={customValues[p.id] ?? ''}
                          onChange={(e) =>
                            setCustomValues((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          className="w-24 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-right text-xs tabular-nums"
                        />
                      )}
                      <span className="w-24 text-right text-xs font-medium text-[var(--text-muted)] tabular-nums">
                        {checked && amountMinor !== 0
                          ? formatCurrency(currency, computedMinor, locale)
                          : '—'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Options row */}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
              <input
                type="checkbox"
                checked={isReimbursement}
                onChange={(e) => setIsReimbursement(e.target.checked)}
                className="h-4 w-4 accent-emerald-600"
              />
              <span>Mark as reimbursement transfer</span>
            </label>

            <label className="flex items-center justify-end gap-2 text-xs text-[var(--text-muted)]">
              <span>Repeat</span>
              <select
                value={recurrenceRule}
                onChange={(e) => setRecurrenceRule(e.target.value as RecurrenceRule)}
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)]"
              >
                <option value={RecurrenceRule.NONE}>None</option>
                <option value={RecurrenceRule.DAILY}>Daily</option>
                <option value={RecurrenceRule.WEEKLY}>Weekly</option>
                <option value={RecurrenceRule.MONTHLY}>Monthly</option>
                <option value={RecurrenceRule.YEARLY}>Yearly</option>
              </select>
            </label>
          </div>

          <label className="block space-y-1 text-sm">
            <span className="font-medium">Notes (optional)</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Itemized extras or split explanation..."
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </label>

          {error && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}

          <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium hover:bg-[var(--surface-muted)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="expense-save-btn"
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              {initialExpense ? 'Save Expense' : 'Add Expense'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
