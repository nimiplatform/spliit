import { getCategoryById } from './categories';
import { getCurrency } from './currency';
import { toUtcDateOnly, type UpsertExpenseInput, type UpsertGroupInput } from './store';
import {
  ActivityType,
  RecurrenceRule,
  SplitMode,
  type Expense,
  type ExpensePaidFor,
  type Group,
  type Participant,
} from './types';

export interface SpliitTrpcOptions {
  readonly serverUrl: string;
  readonly fetchFn?: typeof fetch;
  readonly signal?: AbortSignal;
}

/**
 * Validates and normalizes a self-hosted Spliit instance base URL.
 * Rejects non-HTTP(S) schemes and strips trailing slashes or `/groups/...` paths.
 */
export function normalizeSpliitServerUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Enter a self-hosted Spliit server URL (for example, https://spliit.example.com).');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid Spliit server URL. Include http:// or https://.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Spliit server URL must use http:// or https://.');
  }
  // Strip any /groups/<id> or /api/trpc suffix to obtain the origin + optional base path
  const cleanPath = parsed.pathname
    .replace(/\/api\/trpc(?:\/.*)?$/iu, '')
    .replace(/\/groups\/[^/]+(?:\/.*)?$/iu, '')
    .replace(/\/+$/u, '');
  return `${parsed.origin}${cleanPath}`;
}

/**
 * Parses either `(serverUrl, groupId)` or a pasted full Spliit group URL
 * (`https://host/groups/<groupId>`).
 */
export function parseSpliitGroupTarget(
  serverUrlOrGroupUrl: string,
  explicitGroupId?: string,
): { readonly serverUrl: string; readonly groupId: string } {
  const trimmedUrl = serverUrlOrGroupUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmedUrl);
  } catch {
    throw new Error('Invalid Spliit server or group URL.');
  }
  const serverUrl = normalizeSpliitServerUrl(trimmedUrl);
  const pathMatch = /\/groups\/([A-Za-z0-9_-]+)/u.exec(parsed.pathname);
  const groupId = (explicitGroupId?.trim() || pathMatch?.[1] || '').trim();
  if (!groupId) {
    throw new Error('Provide a Spliit Group ID or paste a full /groups/<id> share URL.');
  }
  return { serverUrl, groupId };
}

function unwrapTrpcEnvelope<T>(payload: unknown): T {
  const envelope = Array.isArray(payload) ? payload[0] : payload;
  if (!envelope || typeof envelope !== 'object') {
    throw new Error('Unexpected empty response from Spliit /api/trpc server.');
  }
  const record = envelope as Record<string, unknown>;
  if (record.error && typeof record.error === 'object') {
    const errObj = record.error as Record<string, unknown>;
    const errJson = (errObj.json ?? errObj) as Record<string, unknown>;
    const msg =
      typeof errJson.message === 'string' && errJson.message.trim()
        ? errJson.message.trim()
        : 'Spliit server rejected the tRPC request.';
    throw new Error(msg);
  }
  const result = record.result as Record<string, unknown> | undefined;
  const data = result?.data as Record<string, unknown> | undefined;
  if (!data) {
    throw new Error('Malformed Spliit /api/trpc response: missing result.data.');
  }
  if ('json' in data) {
    return data.json as T;
  }
  return data as T;
}

async function callTrpcQuery<T>(
  procedure: string,
  input: Record<string, unknown>,
  options: SpliitTrpcOptions,
): Promise<T> {
  const baseUrl = normalizeSpliitServerUrl(options.serverUrl);
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('Fetch API is unavailable in this environment.');
  }
  const encodedInput = encodeURIComponent(JSON.stringify({ json: input }));
  const url = `${baseUrl}/api/trpc/${procedure}?input=${encodedInput}`;
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: options.signal,
    });
  } catch (err) {
    if (options.signal?.aborted) throw err;
    throw new Error(
      `Could not reach Spliit server at ${baseUrl}. Check the URL, network, and CORS headers (${err instanceof Error ? err.message : String(err)}).`,
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error(`Spliit server returned HTTP ${response.status} without JSON payload.`);
  }
  if (!response.ok) {
    unwrapTrpcEnvelope(body);
    throw new Error(`Spliit server returned HTTP ${response.status}.`);
  }
  return unwrapTrpcEnvelope<T>(body);
}

async function callTrpcMutation<T>(
  procedure: string,
  input: Record<string, unknown>,
  metaValues: Record<string, string[]> | undefined,
  options: SpliitTrpcOptions,
): Promise<T> {
  const baseUrl = normalizeSpliitServerUrl(options.serverUrl);
  const fetchFn = options.fetchFn ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('Fetch API is unavailable in this environment.');
  }
  const url = `${baseUrl}/api/trpc/${procedure}`;
  const wireBody = metaValues
    ? { json: input, meta: { values: metaValues } }
    : { json: input };

  let response: Response;
  try {
    response = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(wireBody),
      signal: options.signal,
    });
  } catch (err) {
    if (options.signal?.aborted) throw err;
    throw new Error(
      `Could not reach Spliit server at ${baseUrl}. Check the URL, network, and CORS headers (${err instanceof Error ? err.message : String(err)}).`,
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error(`Spliit server returned HTTP ${response.status} without JSON payload.`);
  }
  if (!response.ok) {
    unwrapTrpcEnvelope(body);
    throw new Error(`Spliit server returned HTTP ${response.status}.`);
  }
  return unwrapTrpcEnvelope<T>(body);
}

interface RemoteGroupWire {
  id: string;
  name: string;
  information?: string | null;
  currency?: string | null;
  currencyCode?: string | null;
  createdAt?: string | Date;
  participants: Array<{ id: string; name: string; groupId?: string }>;
}

interface RemoteExpenseWire {
  id: string;
  groupId?: string;
  title: string;
  amount: number;
  expenseDate: string | Date;
  createdAt?: string | Date;
  category?: { id: number; grouping?: string; name?: string } | null;
  categoryId?: number;
  paidBy?: { id: string; name?: string } | null;
  paidById?: string;
  paidFor: Array<{
    participant?: { id: string; name?: string } | null;
    participantId?: string;
    shares: number;
  }>;
  isReimbursement?: boolean;
  splitMode?: string;
  notes?: string | null;
  recurrenceRule?: string | null;
  originalAmount?: number | null;
  originalCurrency?: string | null;
  conversionRate?: number | string | null;
}

export interface RemoteSpliitBalancesResponse {
  readonly balances: Record<string, { readonly paid: number; readonly paidFor: number; readonly total: number }>;
  readonly reimbursements: Array<{ readonly from: string; readonly to: string; readonly amount: number }>;
}

function normalizeSplitMode(raw: unknown): SplitMode {
  if (
    raw === SplitMode.EVENLY ||
    raw === SplitMode.BY_SHARES ||
    raw === SplitMode.BY_PERCENTAGE ||
    raw === SplitMode.BY_AMOUNT
  ) {
    return raw;
  }
  return SplitMode.EVENLY;
}

function normalizeRecurrence(raw: unknown): RecurrenceRule {
  if (
    raw === RecurrenceRule.NONE ||
    raw === RecurrenceRule.DAILY ||
    raw === RecurrenceRule.WEEKLY ||
    raw === RecurrenceRule.MONTHLY ||
    raw === RecurrenceRule.YEARLY
  ) {
    return raw;
  }
  return RecurrenceRule.NONE;
}

/**
 * Fetches a real shared group and all its expenses from a self-hosted Spliit
 * instance via upstream `/api/trpc/groups.get` and `/api/trpc/groups.expenses.list`.
 */
export async function fetchRemoteSpliitGroup(
  options: SpliitTrpcOptions & { readonly groupId: string },
): Promise<Group> {
  const serverUrl = normalizeSpliitServerUrl(options.serverUrl);
  const groupId = options.groupId.trim();
  if (!groupId) {
    throw new Error('Group ID is required.');
  }

  const groupRes = await callTrpcQuery<{ group: RemoteGroupWire | null }>(
    'groups.get',
    { groupId },
    { ...options, serverUrl },
  );

  if (!groupRes.group) {
    throw new Error(`Group "${groupId}" was not found on ${serverUrl}.`);
  }

  const wireGroup = groupRes.group;
  const participants: Participant[] = (wireGroup.participants ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    groupId: wireGroup.id,
  }));
  if (participants.length === 0) {
    throw new Error(`Remote group "${wireGroup.name}" has no participants.`);
  }
  const pMap = new Map(participants.map((p) => [p.id, p]));

  // Paginate all expenses from groups.expenses.list
  const wireExpenses: RemoteExpenseWire[] = [];
  let cursor = 0;
  for (let page = 0; page < 20; page += 1) {
    const listRes = await callTrpcQuery<{
      expenses: RemoteExpenseWire[];
      hasMore?: boolean;
      nextCursor?: number;
    }>(
      'groups.expenses.list',
      { groupId: wireGroup.id, cursor, limit: 100 },
      { ...options, serverUrl },
    );
    if (Array.isArray(listRes.expenses)) {
      wireExpenses.push(...listRes.expenses);
    }
    if (!listRes.hasMore || typeof listRes.nextCursor !== 'number') {
      break;
    }
    cursor = listRes.nextCursor;
  }

  const expenses: Expense[] = wireExpenses.map((e) => {
    const resolvedPaidById = e.paidBy?.id ?? e.paidById ?? '';
    const paidBy = pMap.get(resolvedPaidById) ?? participants[0]!;
    const paidFor: ExpensePaidFor[] = (e.paidFor ?? [])
      .map((pf) => {
        const pid = pf.participant?.id ?? pf.participantId ?? '';
        const participant = pMap.get(pid);
        if (!participant) return null;
        return {
          participantId: participant.id,
          participant,
          shares: Math.round(Number(pf.shares) || 1),
        };
      })
      .filter((pf): pf is ExpensePaidFor => pf !== null);
    const categoryId =
      typeof e.category?.id === 'number'
        ? e.category.id
        : typeof e.categoryId === 'number'
          ? e.categoryId
          : 0;
    const convRate =
      e.conversionRate !== null && e.conversionRate !== undefined
        ? Number(e.conversionRate)
        : null;
    return {
      id: e.id,
      groupId: wireGroup.id,
      expenseDate: toUtcDateOnly(e.expenseDate),
      title: e.title,
      categoryId,
      category: getCategoryById(categoryId),
      amount: Math.round(Number(e.amount) || 0),
      originalAmount: typeof e.originalAmount === 'number' ? Math.round(e.originalAmount) : null,
      originalCurrency: typeof e.originalCurrency === 'string' ? e.originalCurrency : null,
      conversionRate: convRate !== null && Number.isFinite(convRate) ? convRate : null,
      paidById: paidBy.id,
      paidBy,
      paidFor: paidFor.length > 0 ? paidFor : [{ participantId: paidBy.id, participant: paidBy, shares: 1 }],
      isReimbursement: Boolean(e.isReimbursement),
      splitMode: normalizeSplitMode(e.splitMode),
      createdAt: new Date(e.createdAt ?? Date.now()),
      notes: typeof e.notes === 'string' ? e.notes : null,
      recurrenceRule: normalizeRecurrence(e.recurrenceRule),
    };
  });

  const currencyCode = wireGroup.currencyCode?.trim().toUpperCase() || null;
  const currency =
    wireGroup.currency?.trim() || (currencyCode ? getCurrency(currencyCode).symbol : '$');

  return {
    id: `remote_${wireGroup.id}`,
    name: wireGroup.name,
    information: wireGroup.information ?? null,
    currency,
    currencyCode,
    participants,
    expenses,
    activities: [
      {
        id: `act_sync_${Date.now()}`,
        groupId: `remote_${wireGroup.id}`,
        time: new Date(),
        activityType: ActivityType.UPDATE_GROUP,
        data: `Synced ${expenses.length} expense(s) from ${serverUrl}/groups/${wireGroup.id}`,
      },
    ],
    createdAt: new Date(wireGroup.createdAt ?? Date.now()),
    activeParticipantId: participants[0]?.id ?? null,
    isFavorite: false,
    isDemo: false,
    origin: 'remote',
    remoteSource: {
      serverUrl,
      remoteGroupId: wireGroup.id,
      lastSyncedAt: new Date().toISOString(),
    },
  };
}

/**
 * Creates a real shared group on a self-hosted Spliit server via
 * `/api/trpc/groups.create` and fetches back its authoritative server state.
 */
export async function createRemoteSpliitGroup(
  options: SpliitTrpcOptions & { readonly input: UpsertGroupInput },
): Promise<Group> {
  const serverUrl = normalizeSpliitServerUrl(options.serverUrl);
  const currencyCode = options.input.currencyCode?.trim().toUpperCase() || null;
  const currency =
    options.input.currency?.trim() || (currencyCode ? getCurrency(currencyCode).symbol : '$');
  const participants = options.input.participants
    .map((p) => ({ name: p.name.trim() }))
    .filter((p) => p.name.length > 0);
  if (participants.length === 0) {
    throw new Error('Add at least one participant.');
  }

  const created = await callTrpcMutation<{ groupId: string }>(
    'groups.create',
    {
      groupFormValues: {
        name: options.input.name.trim(),
        information: options.input.information?.trim() || '',
        currency,
        ...(currencyCode ? { currencyCode } : {}),
        participants,
      },
    },
    undefined,
    { ...options, serverUrl },
  );

  if (!created.groupId) {
    throw new Error('Spliit server did not return a groupId.');
  }
  return fetchRemoteSpliitGroup({
    ...options,
    serverUrl,
    groupId: created.groupId,
  });
}

/**
 * Updates a real shared group (name, information, currency, participants) on a
 * self-hosted Spliit server via `/api/trpc/groups.update` and fetches back its
 * authoritative server state.
 */
export async function updateRemoteSpliitGroup(
  options: SpliitTrpcOptions & {
    readonly groupId: string;
    readonly input: UpsertGroupInput;
    readonly participantId?: string;
  },
): Promise<Group> {
  const serverUrl = normalizeSpliitServerUrl(options.serverUrl);
  const currencyCode = options.input.currencyCode?.trim().toUpperCase() || null;
  const currency =
    options.input.currency?.trim() || (currencyCode ? getCurrency(currencyCode).symbol : '$');
  const participants = options.input.participants
    .map((p) => ({
      ...(p.id && p.id.trim() ? { id: p.id.trim() } : {}),
      name: p.name.trim(),
    }))
    .filter((p) => p.name.length > 0);
  if (participants.length === 0) {
    throw new Error('Add at least one participant.');
  }

  await callTrpcMutation<unknown>(
    'groups.update',
    {
      groupId: options.groupId,
      ...(options.participantId ? { participantId: options.participantId } : {}),
      groupFormValues: {
        name: options.input.name.trim(),
        information: options.input.information?.trim() || '',
        currency,
        ...(currencyCode ? { currencyCode } : {}),
        participants,
      },
    },
    undefined,
    { ...options, serverUrl },
  );

  return fetchRemoteSpliitGroup({
    ...options,
    serverUrl,
    groupId: options.groupId,
  });
}

function buildRemoteExpenseFormValues(input: UpsertExpenseInput): Record<string, unknown> {
  const expenseDate = toUtcDateOnly(input.expenseDate);
  return {
    expenseDate: expenseDate.toISOString(),
    title: input.title.trim(),
    category: input.categoryId,
    amount: Math.round(input.amount),
    paidBy: input.paidById,
    paidFor: input.paidFor.map((pf) => ({
      participant: pf.participantId,
      shares: Math.round(pf.shares),
    })),
    splitMode: input.splitMode,
    isReimbursement: Boolean(input.isReimbursement),
    saveDefaultSplittingOptions: false,
    documents: [],
    notes: input.notes?.trim() || '',
    recurrenceRule: input.recurrenceRule ?? RecurrenceRule.NONE,
    ...(input.originalAmount != null ? { originalAmount: input.originalAmount } : {}),
    ...(input.originalCurrency ? { originalCurrency: input.originalCurrency } : {}),
    ...(input.conversionRate != null ? { conversionRate: String(input.conversionRate) } : {}),
  };
}

/**
 * Creates a real expense on a self-hosted Spliit server via
 * `/api/trpc/groups.expenses.create`.
 */
export async function createRemoteSpliitExpense(
  options: SpliitTrpcOptions & {
    readonly groupId: string;
    readonly input: UpsertExpenseInput;
    readonly participantId?: string;
  },
): Promise<{ readonly expenseId: string }> {
  const serverUrl = normalizeSpliitServerUrl(options.serverUrl);
  const result = await callTrpcMutation<{ expenseId: string }>(
    'groups.expenses.create',
    {
      groupId: options.groupId,
      ...(options.participantId ? { participantId: options.participantId } : {}),
      expenseFormValues: buildRemoteExpenseFormValues(options.input),
    },
    {
      'expenseFormValues.expenseDate': ['Date'],
    },
    { ...options, serverUrl },
  );
  if (!result.expenseId) {
    throw new Error('Spliit server did not return an expenseId.');
  }
  return { expenseId: result.expenseId };
}

/**
 * Updates an existing expense on a self-hosted Spliit server via
 * `/api/trpc/groups.expenses.update`.
 */
export async function updateRemoteSpliitExpense(
  options: SpliitTrpcOptions & {
    readonly groupId: string;
    readonly expenseId: string;
    readonly input: UpsertExpenseInput;
    readonly participantId?: string;
  },
): Promise<{ readonly expenseId: string }> {
  const serverUrl = normalizeSpliitServerUrl(options.serverUrl);
  const result = await callTrpcMutation<{ expenseId: string }>(
    'groups.expenses.update',
    {
      groupId: options.groupId,
      expenseId: options.expenseId,
      ...(options.participantId ? { participantId: options.participantId } : {}),
      expenseFormValues: buildRemoteExpenseFormValues(options.input),
    },
    {
      'expenseFormValues.expenseDate': ['Date'],
    },
    { ...options, serverUrl },
  );
  if (!result.expenseId) {
    throw new Error('Spliit server did not return an expenseId.');
  }
  return { expenseId: result.expenseId };
}

/**
 * Fetches authoritative server-computed balances and suggested reimbursements
 * from `/api/trpc/groups.balances.list`.
 */
export async function fetchRemoteSpliitBalances(
  options: SpliitTrpcOptions & { readonly groupId: string },
): Promise<RemoteSpliitBalancesResponse> {
  const serverUrl = normalizeSpliitServerUrl(options.serverUrl);
  const groupId = options.groupId.trim();
  if (!groupId) {
    throw new Error('Group ID is required.');
  }
  return callTrpcQuery<RemoteSpliitBalancesResponse>(
    'groups.balances.list',
    { groupId },
    { ...options, serverUrl },
  );
}

/**
 * Deletes an expense on a self-hosted Spliit server via
 * `/api/trpc/groups.expenses.delete`.
 */
export async function deleteRemoteSpliitExpense(
  options: SpliitTrpcOptions & {
    readonly groupId: string;
    readonly expenseId: string;
    readonly participantId?: string;
  },
): Promise<void> {
  const serverUrl = normalizeSpliitServerUrl(options.serverUrl);
  await callTrpcMutation<unknown>(
    'groups.expenses.delete',
    {
      groupId: options.groupId,
      expenseId: options.expenseId,
      ...(options.participantId ? { participantId: options.participantId } : {}),
    },
    undefined,
    { ...options, serverUrl },
  );
}
