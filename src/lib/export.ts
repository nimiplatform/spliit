import { getExpenseShares } from './shares';
import { deserializeGroups, filterRealGroups, isDemoGroup, serializeGroups } from './store';
import type { Group } from './types';
import { formatAmountAsDecimal, getCurrencyFromGroup } from './utils';

function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/**
 * Exports a group's expenses to CSV using Spliit's exact minor-unit share apportionment.
 */
export function buildGroupCsv(group: Group): string {
  const currency = getCurrencyFromGroup(group);
  const participants = group.participants;
  const headers = [
    'Date',
    'Title',
    'Category',
    'Currency',
    'Amount',
    'Paid By',
    'Split Mode',
    'Type',
    ...participants.map((p) => p.name),
    'Notes',
  ];

  const rows: string[][] = [headers];
  const sortedExpenses = [...group.expenses].sort(
    (a, b) => b.expenseDate.getTime() - a.expenseDate.getTime(),
  );

  for (const expense of sortedExpenses) {
    const shares = getExpenseShares({
      id: expense.id,
      amount: expense.amount,
      splitMode: expense.splitMode,
      paidFor: expense.paidFor.map((pf) => ({
        participantId: pf.participantId,
        shares: pf.shares,
      })),
    });

    rows.push([
      expense.expenseDate.toISOString().slice(0, 10),
      expense.title,
      expense.category ? `${expense.category.grouping} / ${expense.category.name}` : 'Uncategorized / General',
      currency.code || currency.symbol,
      formatAmountAsDecimal(expense.amount, currency),
      expense.paidBy.name,
      expense.splitMode,
      expense.isReimbursement ? 'Reimbursement' : 'Expense',
      ...participants.map((p) => {
        const share = shares.get(p.id) ?? 0;
        return formatAmountAsDecimal(share, currency);
      }),
      expense.notes ?? '',
    ]);
  }

  return rows.map((row) => row.map(escapeCsvField).join(',')).join('\r\n') + '\r\n';
}

export function buildGroupJson(group: Group): string {
  const serialized = serializeGroups([group])[0];
  return JSON.stringify(
    {
      format: 'spliit-local-v1',
      isDemo: isDemoGroup(group),
      exportedAt: new Date().toISOString(),
      group: serialized,
    },
    null,
    2,
  );
}

/**
 * Exports workspace groups to JSON. Excludes demo preview groups by default
 * so demo records never leak into real backups.
 */
export function buildWorkspaceJson(
  groups: Group[],
  options: { readonly includeDemo?: boolean } = {},
): string {
  const targetGroups = options.includeDemo ? groups : filterRealGroups(groups);
  return JSON.stringify(
    {
      format: 'spliit-workspace-v1',
      exportedAt: new Date().toISOString(),
      groups: serializeGroups(targetGroups),
    },
    null,
    2,
  );
}

export function parseImportedGroupsJson(rawText: string): Group[] {
  const parsed: unknown = JSON.parse(rawText);
  if (Array.isArray(parsed)) {
    const groups = deserializeGroups(parsed);
    if (groups && groups.length > 0) return groups;
  }
  if (parsed && typeof parsed === 'object') {
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.groups)) {
      const groups = deserializeGroups(record.groups);
      if (groups && groups.length > 0) return groups;
    }
    if (record.group && typeof record.group === 'object') {
      const groups = deserializeGroups([record.group]);
      if (groups && groups.length > 0) return groups;
    }
    const single = deserializeGroups([record]);
    if (single && single.length > 0) return single;
  }
  throw new Error('Could not recognize any valid Spliit groups in the JSON file.');
}

export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
