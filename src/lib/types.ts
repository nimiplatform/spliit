import type currencyData from './currency-data.json';

export type Locale = keyof typeof currencyData;

export type GroupOrigin = 'demo' | 'local' | 'remote';

export interface RemoteGroupSource {
  serverUrl: string;
  remoteGroupId: string;
  lastSyncedAt?: string;
}

export const SplitMode = {
  EVENLY: 'EVENLY',
  BY_SHARES: 'BY_SHARES',
  BY_PERCENTAGE: 'BY_PERCENTAGE',
  BY_AMOUNT: 'BY_AMOUNT',
} as const;

export type SplitMode = (typeof SplitMode)[keyof typeof SplitMode];

export const RecurrenceRule = {
  NONE: 'NONE',
  DAILY: 'DAILY',
  WEEKLY: 'WEEKLY',
  MONTHLY: 'MONTHLY',
  YEARLY: 'YEARLY',
} as const;

export type RecurrenceRule = (typeof RecurrenceRule)[keyof typeof RecurrenceRule];

export const ActivityType = {
  UPDATE_GROUP: 'UPDATE_GROUP',
  CREATE_EXPENSE: 'CREATE_EXPENSE',
  UPDATE_EXPENSE: 'UPDATE_EXPENSE',
  DELETE_EXPENSE: 'DELETE_EXPENSE',
} as const;

export type ActivityType = (typeof ActivityType)[keyof typeof ActivityType];

export interface Participant {
  id: string;
  name: string;
  groupId?: string;
}

export interface Category {
  id: number;
  grouping: string;
  name: string;
}

export interface ExpensePaidFor {
  participant: Participant;
  participantId: string;
  shares: number;
}

export interface Expense {
  id: string;
  groupId: string;
  expenseDate: Date;
  title: string;
  category: Category | null;
  categoryId: number;
  /** Stored in integer minor units of the group currency (e.g. cents for USD, yen for JPY). */
  amount: number;
  originalAmount?: number | null;
  originalCurrency?: string | null;
  conversionRate?: number | null;
  paidBy: Participant;
  paidById: string;
  paidFor: ExpensePaidFor[];
  isReimbursement: boolean;
  splitMode: SplitMode;
  createdAt: Date;
  notes?: string | null;
  recurrenceRule: RecurrenceRule | null;
}

export interface Activity {
  id: string;
  groupId: string;
  time: Date;
  activityType: ActivityType;
  participantId?: string | null;
  expenseId?: string | null;
  data?: string | null;
}

export interface Group {
  id: string;
  name: string;
  information?: string | null;
  currency: string;
  currencyCode?: string | null;
  participants: Participant[];
  expenses: Expense[];
  activities: Activity[];
  createdAt: Date;
  activeParticipantId?: string | null;
  isFavorite?: boolean;
  /** Strict isolation flag: true ONLY for demo/sample preview groups. */
  isDemo?: boolean;
  /** Distinguishes demo preview, device-local real group, and self-hosted Spliit server group. */
  origin?: GroupOrigin;
  /** Present when `origin === 'remote'` (connected to a real self-hosted Spliit `/api/trpc` server). */
  remoteSource?: RemoteGroupSource | null;
}

export type GroupExpense = Expense;
