import type { NimiLocalAppTextMessage } from '@nimiplatform/sdk/app';
import { getBalances, getSuggestedReimbursements } from './balances';
import { CATEGORIES, getCategoryById } from './categories';
import { getExpenseShares } from './shares';
import { formatDateInputValue, toUtcDateOnly } from './store';
import { SplitMode, type Group } from './types';
import { amountAsMinorUnits, formatCurrency, getCurrencyFromGroup, normalizeString } from './utils';

export interface ParsedExpenseDraft {
  title: string;
  /** Major units as parsed (e.g. 18600 for JPY, 45.50 for USD). */
  amountMajor: number;
  /** Integer minor units ready for Spliit accounting. */
  amountMinor: number;
  currencyCode: string;
  expenseDate: string;
  paidById: string;
  paidByName: string;
  splitMode: SplitMode;
  paidFor: Array<{ participantId: string; participantName: string; shares: number }>;
  /** Exact per-participant minor-unit shares computed by Spliit's Hamilton engine. */
  computedShares: Array<{ participantId: string; participantName: string; amountMinor: number }>;
  categoryId: number;
  categoryLabel: string;
  notes: string;
  explanation?: string;
}

export function buildExpenseParserMessages(group: Group, userPrompt: string): NimiLocalAppTextMessage[] {
  const currency = getCurrencyFromGroup(group);
  const participantList = group.participants.map((p) => `- "${p.name}" (id: ${p.id})`).join('\n');
  const categoryList = CATEGORIES.map((c) => `${c.id}: ${c.grouping}/${c.name}`).join(', ');
  const today = formatDateInputValue(toUtcDateOnly(new Date()));

  const systemPrompt = [
    'You are the Spliit Expense Parser & Fair Split Advisor.',
    'Convert the user description (or scanned receipt text) into ONE structured expense draft for the active group.',
    '',
    `Active Group: "${group.name}"`,
    `Group Currency: ${currency.code || currency.symbol} (symbol: "${currency.symbol}", decimal_digits: ${currency.decimal_digits})`,
    `Today: ${today}`,
    'Group Participants:',
    participantList,
    '',
    `Valid Spliit Category IDs: ${categoryList}`,
    '',
    'Rules:',
    '1. Return a concise 1-2 sentence explanation of how you split the bill, followed by a single ```json ... ``` code block.',
    '2. In the JSON object, include:',
    '   - "title": short descriptive expense title (string)',
    '   - "amount": total amount in major currency units as a positive number (e.g. 18600 for ¥18,600, or 45.50 for $45.50)',
    '   - "paidBy": exact participant name from the list above (string)',
    '   - "splitMode": one of "EVENLY", "BY_AMOUNT", "BY_PERCENTAGE", "BY_SHARES"',
    '   - "paidFor": array of { "name": participant name, "value": number }:',
    '       * For EVENLY: value = 1 for each included participant',
    '       * For BY_AMOUNT: value = exact major-unit amount owed by each participant (must sum to total "amount")',
    '       * For BY_PERCENTAGE: value = percentage (0-100, must sum to 100)',
    '       * For BY_SHARES: value = relative share weight (e.g. 1, 2, 1.5)',
    '   - "categoryId": matching integer category ID from the list above',
    '   - "expenseDate": YYYY-MM-DD (default today if not mentioned)',
    '   - "notes": short breakdown explaining uneven shares or itemized extras (string)',
    '3. Double-check arithmetic when someone excludes an item (e.g. drinks/sake): compute exact BY_AMOUNT per participant so the shares sum exactly to total amount.',
  ].join('\n');

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userPrompt.trim() },
  ];
}

export function buildSettlementSummaryMessages(
  group: Group,
  extraInstructions?: string,
  locale = 'en-US',
): NimiLocalAppTextMessage[] {
  const currency = getCurrencyFromGroup(group);
  const balances = getBalances(group.expenses);
  const reimbursements = getSuggestedReimbursements(balances);
  const nameOf = (id: string) => group.participants.find((p) => p.id === id)?.name ?? id;

  const balanceLines = group.participants.map((p) => {
    const b = balances[p.id] ?? { paid: 0, paidFor: 0, total: 0 };
    return `- ${p.name}: paid ${formatCurrency(currency, b.paid, locale)}, share ${formatCurrency(currency, b.paidFor, locale)}, net ${formatCurrency(currency, b.total, locale)}`;
  });

  const transferLines =
    reimbursements.length > 0
      ? reimbursements.map(
          (r) => `- ${nameOf(r.from)} -> ${nameOf(r.to)}: ${formatCurrency(currency, r.amount, locale)}`,
        )
      : ['- Everyone is already settled up (0 transfers needed).'];

  const systemPrompt = [
    'You are the Spliit Settlement Assistant.',
    'Write a clear, warm, copy-ready group-chat settlement summary message.',
    'CRITICAL: Use ONLY the exact participant names and exact transfer amounts provided below. Never alter, invent, or recalculate any number.',
    'Keep it concise, scannable, and friendly so the organizer can paste it directly into WhatsApp, Slack, WeChat, or iMessage.',
  ].join('\n');

  const userText = [
    `Group: ${group.name} (${group.expenses.filter((e) => !e.isReimbursement).length} expenses)`,
    '',
    'Net Balances:',
    ...balanceLines,
    '',
    'Exact Suggested Transfers:',
    ...transferLines,
    ...(extraInstructions?.trim() ? ['', `Organizer note: ${extraInstructions.trim()}`] : []),
  ].join('\n');

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userText },
  ];
}

function extractJsonBlock(text: string): Record<string, unknown> | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/iu.exec(text);
  const candidates: string[] = [];
  if (fenced?.[1]) {
    candidates.push(fenced[1].trim());
  }
  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(text.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next candidate.
    }
  }
  return null;
}

function matchParticipant(group: Group, rawNameOrId: unknown): Group['participants'][number] | null {
  if (typeof rawNameOrId !== 'string' || !rawNameOrId.trim()) return null;
  const trimmed = rawNameOrId.trim();
  const byId = group.participants.find((p) => p.id === trimmed);
  if (byId) return byId;

  const target = normalizeString(trimmed);
  const exact = group.participants.find((p) => normalizeString(p.name) === target);
  if (exact) return exact;

  const partial = group.participants.find(
    (p) => normalizeString(p.name).includes(target) || target.includes(normalizeString(p.name)),
  );
  return partial ?? null;
}

function normalizeSplitMode(raw: unknown): SplitMode {
  if (typeof raw !== 'string') return SplitMode.EVENLY;
  const upper = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (upper === 'BY_AMOUNT' || upper === 'AMOUNT' || upper === 'EXACT') return SplitMode.BY_AMOUNT;
  if (upper === 'BY_PERCENTAGE' || upper === 'PERCENTAGE' || upper === 'PERCENT') {
    return SplitMode.BY_PERCENTAGE;
  }
  if (upper === 'BY_SHARES' || upper === 'SHARES' || upper === 'WEIGHTED') return SplitMode.BY_SHARES;
  return SplitMode.EVENLY;
}

function parsePositiveNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw !== 0) return raw;
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[^0-9.,-]/g, '').replace(/,/g, '');
    const num = Number(cleaned);
    if (Number.isFinite(num) && num !== 0) return num;
  }
  return null;
}

export function parseExpenseDraftFromAiOutput(rawOutput: string, group: Group): ParsedExpenseDraft | null {
  const json = extractJsonBlock(rawOutput);
  if (!json) return null;

  const currency = getCurrencyFromGroup(group);
  const title =
    typeof json.title === 'string' && json.title.trim().length > 0 ? json.title.trim().slice(0, 200) : null;
  const amountMajor = parsePositiveNumber(json.amount);
  if (!title || amountMajor === null || amountMajor <= 0) return null;

  const amountMinor = amountAsMinorUnits(amountMajor, currency);
  if (!Number.isFinite(amountMinor) || amountMinor <= 0) return null;

  const paidBy =
    matchParticipant(group, json.paidBy ?? json.paidById ?? json.payer) ?? group.participants[0];
  if (!paidBy) return null;

  const splitMode = normalizeSplitMode(json.splitMode ?? json.split_mode);
  const rawPaidFor = Array.isArray(json.paidFor ?? json.paid_for ?? json.splits)
    ? ((json.paidFor ?? json.paid_for ?? json.splits) as unknown[])
    : [];

  const matchedEntries = new Map<string, { participantId: string; participantName: string; rawValue: number }>();
  for (const item of rawPaidFor) {
    if (typeof item === 'string') {
      const p = matchParticipant(group, item);
      if (p) {
        matchedEntries.set(p.id, { participantId: p.id, participantName: p.name, rawValue: 1 });
      }
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const p = matchParticipant(group, rec.participantId ?? rec.participant ?? rec.name ?? rec.id);
    if (!p) continue;
    const rawVal =
      parsePositiveNumber(rec.value ?? rec.amount ?? rec.shares ?? rec.percentage ?? rec.weight) ?? 1;
    if (rawVal > 0) {
      matchedEntries.set(p.id, { participantId: p.id, participantName: p.name, rawValue: rawVal });
    }
  }

  if (matchedEntries.size === 0) {
    for (const p of group.participants) {
      matchedEntries.set(p.id, { participantId: p.id, participantName: p.name, rawValue: 1 });
    }
  }

  const paidFor = Array.from(matchedEntries.values()).map((entry) => {
    let shares: number;
    if (splitMode === SplitMode.BY_AMOUNT) {
      shares = Math.max(1, amountAsMinorUnits(entry.rawValue, currency));
    } else if (splitMode === SplitMode.BY_PERCENTAGE) {
      shares = Math.max(1, Math.round(entry.rawValue * 100));
    } else if (splitMode === SplitMode.BY_SHARES) {
      shares = Math.max(1, Math.round(entry.rawValue * 100));
    } else {
      shares = 100;
    }
    return {
      participantId: entry.participantId,
      participantName: entry.participantName,
      shares,
    };
  });

  const shareMap = getExpenseShares({
    id: null,
    amount: amountMinor,
    splitMode,
    paidFor: paidFor.map((pf) => ({ participantId: pf.participantId, shares: pf.shares })),
  });

  const computedShares = paidFor.map((pf) => ({
    participantId: pf.participantId,
    participantName: pf.participantName,
    amountMinor: shareMap.get(pf.participantId) ?? 0,
  }));

  const categoryIdNum =
    typeof json.categoryId === 'number'
      ? json.categoryId
      : typeof json.category_id === 'number'
        ? json.category_id
        : 0;
  const category = getCategoryById(categoryIdNum);
  const expenseDate = formatDateInputValue(
    toUtcDateOnly(
      typeof json.expenseDate === 'string'
        ? json.expenseDate
        : typeof json.date === 'string'
          ? json.date
          : new Date(),
    ),
  );
  const notes = typeof json.notes === 'string' ? json.notes.trim().slice(0, 5000) : '';
  const explanation = rawOutput.replace(/```(?:json)?[\s\S]*?```/giu, '').trim() || undefined;

  return {
    title,
    amountMajor,
    amountMinor,
    currencyCode: currency.code || currency.symbol,
    expenseDate,
    paidById: paidBy.id,
    paidByName: paidBy.name,
    splitMode,
    paidFor,
    computedShares,
    categoryId: category.id,
    categoryLabel: `${category.grouping} · ${category.name}`,
    notes,
    explanation,
  };
}
