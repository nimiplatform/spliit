import { getCategoryById } from './categories';
import { getCurrency } from './currency';
import {
  ActivityType,
  RecurrenceRule,
  SplitMode,
  type Activity,
  type Expense,
  type ExpensePaidFor,
  type Group,
  type GroupOrigin,
  type Participant,
  type RemoteGroupSource,
} from './types';

export const LEGACY_STORAGE_KEY_GROUPS = 'nimi-spliit:v1:groups';
export const LEGACY_STORAGE_KEY_ACTIVE_GROUP = 'nimi-spliit:v1:active-group-id';
export const DEMO_GROUP_ID = 'grp_tokyo_weekend';

/**
 * Returns storage keys strictly isolated per Nimi account view (`snapshot.view.viewKey`)
 * versus unauthenticated guest preview (`viewKey === null`).
 */
export function storageKeysForView(viewKey: string | null): {
  readonly groupsKey: string;
  readonly activeGroupKey: string;
} {
  const scopeSegment =
    viewKey && viewKey.trim()
      ? `view:${encodeURIComponent(viewKey.trim())}`
      : 'guest';
  return {
    groupsKey: `nimi-spliit:v2:${scopeSegment}:groups`,
    activeGroupKey: `nimi-spliit:v2:${scopeSegment}:active-group-id`,
  };
}

/**
 * Fail-closed demo-group predicate.
 * Any missing group, explicit `isDemo === true`, `origin === 'demo'`, or the
 * built-in starter group ID (`grp_tokyo_weekend`) is strictly treated as demo.
 */
export function isDemoGroup(
  group: Pick<Group, 'id' | 'isDemo' | 'origin'> | null | undefined,
): boolean {
  if (!group) return true;
  return (
    group.isDemo === true ||
    group.origin === 'demo' ||
    group.id === DEMO_GROUP_ID
  );
}

/**
 * Filters out all demo/sample groups, returning only real business groups
 * (`origin === 'local' | 'remote'` and `isDemo !== true`).
 */
export function filterRealGroups(groups: readonly Group[]): Group[] {
  return groups.filter((group) => !isDemoGroup(group));
}

export function makeId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

export function toUtcDateOnly(dateInput: string | Date): Date {
  if (dateInput instanceof Date) {
    return new Date(Date.UTC(dateInput.getUTCFullYear(), dateInput.getUTCMonth(), dateInput.getUTCDate()));
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateInput.trim());
  if (match) {
    return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  }
  const parsed = new Date(dateInput);
  if (Number.isNaN(parsed.getTime())) {
    const now = new Date();
    return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  }
  return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
}

export function formatDateInputValue(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createStarterGroups(): Group[] {
  const groupId = DEMO_GROUP_ID;
  const alice: Participant = { id: 'p_alice', name: 'Alice', groupId };
  const bob: Participant = { id: 'p_bob', name: 'Bob', groupId };
  const carol: Participant = { id: 'p_carol', name: 'Carol', groupId };
  const participants = [alice, bob, carol];

  const today = new Date();
  const dayOffset = (daysAgo: number) =>
    new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo));

  const expenses: Expense[] = [
    {
      id: 'exp_izakaya',
      groupId,
      expenseDate: dayOffset(0),
      title: 'Shinjuku Izakaya Dinner',
      categoryId: 8,
      category: getCategoryById(8),
      amount: 18600,
      paidById: alice.id,
      paidBy: alice,
      paidFor: [
        { participant: alice, participantId: alice.id, shares: 6900 },
        { participant: bob, participantId: bob.id, shares: 4800 },
        { participant: carol, participantId: carol.id, shares: 6900 },
      ],
      isReimbursement: false,
      splitMode: SplitMode.BY_AMOUNT,
      createdAt: dayOffset(0),
      notes: 'Food ¥14,400 split evenly (¥4,800 each); ¥4,200 sake split between Alice & Carol.',
      recurrenceRule: RecurrenceRule.NONE,
    },
    {
      id: 'exp_hotel',
      groupId,
      expenseDate: dayOffset(1),
      title: 'Shibuya Boutique Hotel (2 nights)',
      categoryId: 32,
      category: getCategoryById(32),
      amount: 42000,
      paidById: bob.id,
      paidBy: bob,
      paidFor: participants.map((p) => ({ participant: p, participantId: p.id, shares: 100 })),
      isReimbursement: false,
      splitMode: SplitMode.EVENLY,
      createdAt: dayOffset(1),
      notes: 'Two twin rooms including breakfast.',
      recurrenceRule: RecurrenceRule.NONE,
    },
    {
      id: 'exp_transit',
      groupId,
      expenseDate: dayOffset(2),
      title: 'Narita Express & Suica Top-Up',
      categoryId: 29,
      category: getCategoryById(29),
      amount: 9600,
      paidById: carol.id,
      paidBy: carol,
      paidFor: participants.map((p) => ({ participant: p, participantId: p.id, shares: 100 })),
      isReimbursement: false,
      splitMode: SplitMode.EVENLY,
      createdAt: dayOffset(2),
      notes: 'Round-trip airport rail tickets.',
      recurrenceRule: RecurrenceRule.NONE,
    },
    {
      id: 'exp_coffee',
      groupId,
      expenseDate: dayOffset(0),
      title: 'Omotesando Coffee & Matcha',
      categoryId: 7,
      category: getCategoryById(7),
      amount: 3300,
      paidById: alice.id,
      paidBy: alice,
      paidFor: [
        { participant: alice, participantId: alice.id, shares: 2 },
        { participant: bob, participantId: bob.id, shares: 1 },
        { participant: carol, participantId: carol.id, shares: 1 },
      ],
      isReimbursement: false,
      splitMode: SplitMode.BY_SHARES,
      createdAt: dayOffset(0),
      notes: 'Alice grabbed an extra pastry box (2 shares).',
      recurrenceRule: RecurrenceRule.NONE,
    },
  ];

  const activities: Activity[] = expenses.map((exp, idx) => ({
    id: `act_seed_${idx}`,
    groupId,
    time: exp.createdAt,
    activityType: ActivityType.CREATE_EXPENSE,
    participantId: exp.paidById,
    expenseId: exp.id,
    data: exp.title,
  }));

  return [
    {
      id: groupId,
      name: 'Tokyo Weekend Trip',
      information:
        'Sample demo preview group. Isolated from real ledgers, ezBookkeeping, and Nimi PC backups.',
      currency: '¥',
      currencyCode: 'JPY',
      participants,
      expenses,
      activities,
      createdAt: dayOffset(2),
      activeParticipantId: alice.id,
      isFavorite: true,
      isDemo: true,
      origin: 'demo',
      remoteSource: null,
    },
  ];
}

export interface SerializedGroup {
  id: string;
  name: string;
  information?: string | null;
  currency: string;
  currencyCode?: string | null;
  participants: Participant[];
  expenses: Array<
    Omit<Expense, 'expenseDate' | 'createdAt' | 'category' | 'paidBy' | 'paidFor'> & {
      expenseDate: string;
      createdAt: string;
      paidFor: Array<{ participantId: string; shares: number }>;
    }
  >;
  activities: Array<Omit<Activity, 'time'> & { time: string }>;
  createdAt: string;
  activeParticipantId?: string | null;
  isFavorite?: boolean;
  isDemo: boolean;
  origin: GroupOrigin;
  remoteSource?: RemoteGroupSource | null;
}

export function serializeGroups(groups: readonly Group[]): SerializedGroup[] {
  return groups.map((group) => {
    const demo = isDemoGroup(group);
    const origin: GroupOrigin = demo
      ? 'demo'
      : group.origin === 'remote' && group.remoteSource
        ? 'remote'
        : 'local';
    return {
      id: group.id,
      name: group.name,
      information: group.information ?? null,
      currency: group.currency,
      currencyCode: group.currencyCode ?? null,
      participants: group.participants.map((p) => ({
        id: p.id,
        name: p.name,
        groupId: group.id,
      })),
      expenses: group.expenses.map((exp) => ({
        id: exp.id,
        groupId: group.id,
        expenseDate: exp.expenseDate.toISOString(),
        title: exp.title,
        categoryId: exp.categoryId,
        amount: exp.amount,
        originalAmount: exp.originalAmount ?? null,
        originalCurrency: exp.originalCurrency ?? null,
        conversionRate: exp.conversionRate ?? null,
        paidById: exp.paidById,
        paidFor: exp.paidFor.map((pf) => ({
          participantId: pf.participantId,
          shares: pf.shares,
        })),
        isReimbursement: exp.isReimbursement,
        splitMode: exp.splitMode,
        createdAt: exp.createdAt.toISOString(),
        notes: exp.notes ?? null,
        recurrenceRule: exp.recurrenceRule ?? RecurrenceRule.NONE,
      })),
      activities: group.activities.map((act) => ({
        ...act,
        time: act.time.toISOString(),
      })),
      createdAt: group.createdAt.toISOString(),
      activeParticipantId: group.activeParticipantId ?? null,
      isFavorite: Boolean(group.isFavorite),
      isDemo: demo,
      origin,
      remoteSource: origin === 'remote' && group.remoteSource ? { ...group.remoteSource } : null,
    };
  });
}

function isValidSplitMode(value: unknown): value is SplitMode {
  return (
    value === SplitMode.EVENLY ||
    value === SplitMode.BY_SHARES ||
    value === SplitMode.BY_PERCENTAGE ||
    value === SplitMode.BY_AMOUNT
  );
}

function isValidRecurrence(value: unknown): value is RecurrenceRule {
  return (
    value === RecurrenceRule.NONE ||
    value === RecurrenceRule.DAILY ||
    value === RecurrenceRule.WEEKLY ||
    value === RecurrenceRule.MONTHLY ||
    value === RecurrenceRule.YEARLY
  );
}

function sanitizeRemoteSource(raw: unknown): RemoteGroupSource | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.serverUrl !== 'string' || typeof r.remoteGroupId !== 'string') return null;
  const serverUrl = r.serverUrl.trim();
  const remoteGroupId = r.remoteGroupId.trim();
  if (!serverUrl || !remoteGroupId) return null;
  return {
    serverUrl,
    remoteGroupId,
    ...(typeof r.lastSyncedAt === 'string' ? { lastSyncedAt: r.lastSyncedAt } : {}),
  };
}

export function deserializeGroups(raw: unknown): Group[] | null {
  if (!Array.isArray(raw)) return null;
  const groups: Group[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== 'string' || typeof record.name !== 'string') continue;

    const participantsRaw = Array.isArray(record.participants) ? record.participants : [];
    const participants: Participant[] = participantsRaw
      .filter((p): p is Record<string, unknown> => Boolean(p) && typeof p === 'object')
      .map((p) => ({
        id: typeof p.id === 'string' && p.id.trim() ? p.id : makeId('p'),
        name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : 'Member',
        groupId: record.id as string,
      }));

    if (participants.length === 0) continue;
    const participantMap = new Map(participants.map((p) => [p.id, p]));

    const expensesRaw = Array.isArray(record.expenses) ? record.expenses : [];
    const expenses: Expense[] = [];
    for (const e of expensesRaw) {
      if (!e || typeof e !== 'object') continue;
      const er = e as Record<string, unknown>;
      if (typeof er.title !== 'string' || typeof er.amount !== 'number' || !Number.isFinite(er.amount)) {
        continue;
      }
      const paidById =
        typeof er.paidById === 'string' && participantMap.has(er.paidById)
          ? er.paidById
          : participants[0].id;
      const paidBy = participantMap.get(paidById)!;
      const paidForRaw = Array.isArray(er.paidFor) ? er.paidFor : [];
      const paidFor: ExpensePaidFor[] = [];
      for (const pf of paidForRaw) {
        if (!pf || typeof pf !== 'object') continue;
        const pfr = pf as Record<string, unknown>;
        const pid =
          typeof pfr.participantId === 'string'
            ? pfr.participantId
            : typeof (pfr.participant as Record<string, unknown> | undefined)?.id === 'string'
              ? String((pfr.participant as Record<string, unknown>).id)
              : null;
        if (!pid || !participantMap.has(pid)) continue;
        const shares = typeof pfr.shares === 'number' && Number.isFinite(pfr.shares) ? pfr.shares : 1;
        paidFor.push({
          participantId: pid,
          participant: participantMap.get(pid)!,
          shares,
        });
      }
      if (paidFor.length === 0) {
        paidFor.push({ participantId: paidBy.id, participant: paidBy, shares: 1 });
      }
      const categoryId = typeof er.categoryId === 'number' ? er.categoryId : 0;
      expenses.push({
        id: typeof er.id === 'string' && er.id.trim() ? er.id : makeId('exp'),
        groupId: record.id as string,
        expenseDate: toUtcDateOnly(typeof er.expenseDate === 'string' ? er.expenseDate : new Date()),
        title: er.title,
        categoryId,
        category: getCategoryById(categoryId),
        amount: Math.round(er.amount),
        originalAmount: typeof er.originalAmount === 'number' ? Math.round(er.originalAmount) : null,
        originalCurrency: typeof er.originalCurrency === 'string' ? er.originalCurrency : null,
        conversionRate: typeof er.conversionRate === 'number' ? er.conversionRate : null,
        paidById: paidBy.id,
        paidBy,
        paidFor,
        isReimbursement: Boolean(er.isReimbursement),
        splitMode: isValidSplitMode(er.splitMode) ? er.splitMode : SplitMode.EVENLY,
        createdAt: new Date(typeof er.createdAt === 'string' ? er.createdAt : Date.now()),
        notes: typeof er.notes === 'string' ? er.notes : null,
        recurrenceRule: isValidRecurrence(er.recurrenceRule) ? er.recurrenceRule : RecurrenceRule.NONE,
      });
    }

    const activitiesRaw = Array.isArray(record.activities) ? record.activities : [];
    const activities: Activity[] = activitiesRaw
      .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === 'object')
      .map((a) => ({
        id: typeof a.id === 'string' ? a.id : makeId('act'),
        groupId: record.id as string,
        time: new Date(typeof a.time === 'string' ? a.time : Date.now()),
        activityType:
          a.activityType === ActivityType.CREATE_EXPENSE ||
          a.activityType === ActivityType.UPDATE_EXPENSE ||
          a.activityType === ActivityType.DELETE_EXPENSE ||
          a.activityType === ActivityType.UPDATE_GROUP
            ? a.activityType
            : ActivityType.UPDATE_GROUP,
        participantId: typeof a.participantId === 'string' ? a.participantId : null,
        expenseId: typeof a.expenseId === 'string' ? a.expenseId : null,
        data: typeof a.data === 'string' ? a.data : null,
      }));

    const currencyCode =
      typeof record.currencyCode === 'string' && record.currencyCode.trim()
        ? record.currencyCode.trim().toUpperCase()
        : null;
    const currencySymbol =
      typeof record.currency === 'string' && record.currency.trim()
        ? record.currency.trim()
        : currencyCode
          ? getCurrency(currencyCode).symbol || currencyCode
          : '$';

    const activeParticipantId =
      typeof record.activeParticipantId === 'string' && participantMap.has(record.activeParticipantId)
        ? record.activeParticipantId
        : participants[0].id;

    // Fail-closed demo classification (migrates legacy unflagged grp_tokyo_weekend safely)
    const isDemo =
      record.id === DEMO_GROUP_ID ||
      record.isDemo === true ||
      record.origin === 'demo';
    const remoteSource = !isDemo ? sanitizeRemoteSource(record.remoteSource) : null;
    const origin: GroupOrigin = isDemo
      ? 'demo'
      : remoteSource
        ? 'remote'
        : 'local';

    groups.push({
      id: record.id as string,
      name: record.name as string,
      information: typeof record.information === 'string' ? record.information : null,
      currency: currencySymbol,
      currencyCode,
      participants,
      expenses,
      activities,
      createdAt: new Date(typeof record.createdAt === 'string' ? record.createdAt : Date.now()),
      activeParticipantId,
      isFavorite: Boolean(record.isFavorite),
      isDemo,
      origin,
      remoteSource,
    });
  }

  return groups;
}

export function loadLocalGroups(viewKey: string | null = null): Group[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createStarterGroups();
  }
  const { groupsKey } = storageKeysForView(viewKey);
  try {
    let raw = window.localStorage.getItem(groupsKey);
    // One-time safe migration from legacy un-namespaced v1 key ONLY into guest scope
    if (!raw && viewKey === null) {
      raw = window.localStorage.getItem(LEGACY_STORAGE_KEY_GROUPS);
    }
    if (!raw) {
      return createStarterGroups();
    }
    const parsed = JSON.parse(raw);
    const groups = deserializeGroups(parsed);
    if (!groups || groups.length === 0) {
      return createStarterGroups();
    }
    return groups;
  } catch {
    return createStarterGroups();
  }
}

export function saveLocalGroups(groups: Group[], viewKey: string | null = null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const { groupsKey } = storageKeysForView(viewKey);
  try {
    window.localStorage.setItem(groupsKey, JSON.stringify(serializeGroups(groups)));
  } catch {
    // Ignore storage quota or private-mode errors gracefully.
  }
}

export function loadActiveGroupId(groups: Group[], viewKey: string | null = null): string {
  if (typeof window !== 'undefined' && window.localStorage) {
    const { activeGroupKey } = storageKeysForView(viewKey);
    try {
      const saved =
        window.localStorage.getItem(activeGroupKey) ??
        (viewKey === null ? window.localStorage.getItem(LEGACY_STORAGE_KEY_ACTIVE_GROUP) : null);
      if (saved && groups.some((g) => g.id === saved)) {
        return saved;
      }
    } catch {
      // Ignore storage access errors.
    }
  }
  return groups[0]?.id ?? '';
}

export function saveActiveGroupId(groupId: string, viewKey: string | null = null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const { activeGroupKey } = storageKeysForView(viewKey);
  try {
    window.localStorage.setItem(activeGroupKey, groupId);
  } catch {
    // Ignore storage access errors.
  }
}

export interface UpsertGroupInput {
  id?: string;
  name: string;
  information?: string | null;
  currencyCode?: string | null;
  currency?: string;
  participants: Array<{ id?: string; name: string }>;
}

export function createNewGroup(input: UpsertGroupInput): Group {
  const groupId = makeId('grp');
  const currencyCode = input.currencyCode?.trim().toUpperCase() || null;
  const currencyObj = currencyCode ? getCurrency(currencyCode) : null;
  const currencySymbol = input.currency?.trim() || currencyObj?.symbol || '$';
  const participants: Participant[] = input.participants
    .map((p) => ({
      id: p.id?.trim() || makeId('p'),
      name: p.name.trim(),
      groupId,
    }))
    .filter((p) => p.name.length > 0);

  return {
    id: groupId,
    name: input.name.trim(),
    information: input.information?.trim() || null,
    currency: currencySymbol,
    currencyCode,
    participants,
    expenses: [],
    activities: [
      {
        id: makeId('act'),
        groupId,
        time: new Date(),
        activityType: ActivityType.UPDATE_GROUP,
        data: `Created group "${input.name.trim()}"`,
      },
    ],
    createdAt: new Date(),
    activeParticipantId: participants[0]?.id ?? null,
    isFavorite: false,
    isDemo: false,
    origin: 'local',
    remoteSource: null,
  };
}

export function updateExistingGroup(group: Group, input: UpsertGroupInput): Group {
  const currencyCode = input.currencyCode?.trim().toUpperCase() || null;
  const currencyObj = currencyCode ? getCurrency(currencyCode) : null;
  const currencySymbol = input.currency?.trim() || currencyObj?.symbol || group.currency;
  const participants: Participant[] = input.participants
    .map((p) => ({
      id: p.id?.trim() || makeId('p'),
      name: p.name.trim(),
      groupId: group.id,
    }))
    .filter((p) => p.name.length > 0);

  const pMap = new Map(participants.map((p) => [p.id, p]));
  const expenses = group.expenses.map((exp) => {
    const updatedPaidBy = pMap.get(exp.paidById) ?? exp.paidBy;
    const updatedPaidFor = exp.paidFor.map((pf) => ({
      ...pf,
      participant: pMap.get(pf.participantId) ?? pf.participant,
    }));
    return {
      ...exp,
      paidBy: updatedPaidBy,
      paidFor: updatedPaidFor,
    };
  });

  const activeParticipantId =
    group.activeParticipantId && pMap.has(group.activeParticipantId)
      ? group.activeParticipantId
      : (participants[0]?.id ?? null);

  return {
    ...group,
    name: input.name.trim(),
    information: input.information?.trim() || null,
    currency: currencySymbol,
    currencyCode,
    participants,
    expenses,
    activeParticipantId,
    activities: [
      {
        id: makeId('act'),
        groupId: group.id,
        time: new Date(),
        activityType: ActivityType.UPDATE_GROUP,
        data: `Updated group settings for "${input.name.trim()}"`,
      },
      ...group.activities,
    ],
  };
}

export interface UpsertExpenseInput {
  id?: string;
  title: string;
  amount: number; // minor units
  expenseDate: Date | string;
  categoryId: number;
  paidById: string;
  splitMode: SplitMode;
  paidFor: Array<{ participantId: string; shares: number }>;
  isReimbursement?: boolean;
  notes?: string | null;
  recurrenceRule?: RecurrenceRule | null;
  originalAmount?: number | null;
  originalCurrency?: string | null;
  conversionRate?: number | null;
}

export function upsertGroupExpense(group: Group, input: UpsertExpenseInput): Group {
  const participantMap = new Map(group.participants.map((p) => [p.id, p]));
  const paidBy = participantMap.get(input.paidById) ?? group.participants[0];
  if (!paidBy) return group;

  const paidFor: ExpensePaidFor[] = input.paidFor
    .filter((pf) => participantMap.has(pf.participantId) && pf.shares > 0)
    .map((pf) => ({
      participantId: pf.participantId,
      participant: participantMap.get(pf.participantId)!,
      shares: Math.round(pf.shares),
    }));

  const normalizedPaidFor =
    paidFor.length > 0 ? paidFor : [{ participantId: paidBy.id, participant: paidBy, shares: 1 }];

  const existing = input.id ? group.expenses.find((e) => e.id === input.id) : undefined;
  const expenseId = existing?.id ?? input.id ?? makeId('exp');

  const expense: Expense = {
    id: expenseId,
    groupId: group.id,
    title: input.title.trim(),
    amount: Math.round(input.amount),
    expenseDate: toUtcDateOnly(input.expenseDate),
    categoryId: input.categoryId,
    category: getCategoryById(input.categoryId),
    paidById: paidBy.id,
    paidBy,
    paidFor: normalizedPaidFor,
    isReimbursement: Boolean(input.isReimbursement),
    splitMode: input.splitMode,
    createdAt: existing?.createdAt ?? new Date(),
    notes: input.notes?.trim() || null,
    recurrenceRule: input.recurrenceRule ?? RecurrenceRule.NONE,
    originalAmount: input.originalAmount ?? null,
    originalCurrency: input.originalCurrency ?? null,
    conversionRate: input.conversionRate ?? null,
  };

  const nextExpenses = existing
    ? group.expenses.map((e) => (e.id === expenseId ? expense : e))
    : [expense, ...group.expenses];

  const activity: Activity = {
    id: makeId('act'),
    groupId: group.id,
    time: new Date(),
    activityType: existing ? ActivityType.UPDATE_EXPENSE : ActivityType.CREATE_EXPENSE,
    participantId: paidBy.id,
    expenseId,
    data: expense.title,
  };

  return {
    ...group,
    expenses: nextExpenses,
    activities: [activity, ...group.activities],
  };
}

export function deleteGroupExpense(group: Group, expenseId: string): Group {
  const target = group.expenses.find((e) => e.id === expenseId);
  if (!target) return group;
  return {
    ...group,
    expenses: group.expenses.filter((e) => e.id !== expenseId),
    activities: [
      {
        id: makeId('act'),
        groupId: group.id,
        time: new Date(),
        activityType: ActivityType.DELETE_EXPENSE,
        participantId: target.paidById,
        expenseId,
        data: target.title,
      },
      ...group.activities,
    ],
  };
}
