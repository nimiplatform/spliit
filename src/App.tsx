import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Globe,
  Moon,
  Plus,
  Receipt,
  RefreshCw,
  Scale,
  Settings,
  ShieldAlert,
  Sparkles,
  Star,
  Sun,
  Users,
} from 'lucide-react';
import { ActivityTab } from './components/ActivityTab';
import { AiAssistantModal, type AiAssistantMode } from './components/AiAssistantModal';
import { BalancesTab } from './components/BalancesTab';
import { ExpenseModal } from './components/ExpenseModal';
import { ExpensesTab } from './components/ExpensesTab';
import { GroupModal } from './components/GroupModal';
import { SettingsTab } from './components/SettingsTab';
import { StatsTab } from './components/StatsTab';
import type { Reimbursement } from './lib/balances';
import { attachPassiveNimiLifecycle } from './lib/nimi-adapter';
import {
  createRemoteSpliitExpense,
  deleteRemoteSpliitExpense,
  fetchRemoteSpliitGroup,
  updateRemoteSpliitExpense,
  updateRemoteSpliitGroup,
} from './lib/spliit-trpc-client';
import {
  createNewGroup,
  createStarterGroups,
  deleteGroupExpense,
  isDemoGroup,
  loadActiveGroupId,
  loadLocalGroups,
  saveActiveGroupId,
  saveLocalGroups,
  updateExistingGroup,
  upsertGroupExpense,
  type UpsertExpenseInput,
  type UpsertGroupInput,
} from './lib/store';
import { SplitMode, type Expense, type Group } from './lib/types';

type TabId = 'expenses' | 'balances' | 'stats' | 'activity' | 'settings';

const TABS: Array<{ id: TabId; label: string; Icon: typeof Receipt }> = [
  { id: 'expenses', label: 'Expenses', Icon: Receipt },
  { id: 'balances', label: 'Balances', Icon: Scale },
  { id: 'stats', label: 'Stats', Icon: BarChart3 },
  { id: 'activity', label: 'Activity', Icon: Activity },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

function resolveInitialDark(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = window.localStorage.getItem('nimi-spliit:theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
  } catch {
    // Ignore storage access errors.
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

export function App() {
  const [activeViewKey, setActiveViewKey] = useState<string | null>(null);
  const loadedViewKeyRef = useRef<string | null>(null);

  const [groups, setGroups] = useState<Group[]>(() => loadLocalGroups(null));
  const [activeGroupId, setActiveGroupId] = useState<string>(() => loadActiveGroupId(groups, null));
  const [activeTab, setActiveTab] = useState<TabId>('expenses');
  const [isDark, setIsDark] = useState<boolean>(() => resolveInitialDark());

  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiMode, setAiMode] = useState<AiAssistantMode>('parse');
  const [abortGenerationToken, setAbortGenerationToken] = useState(0);
  const [pcStorageStatus, setPcStorageStatus] = useState<string | null>(null);
  const [remoteSyncBusy, setRemoteSyncBusy] = useState(false);
  const [remoteSyncError, setRemoteSyncError] = useState<string | null>(null);

  const locale = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';

  // Persist groups strictly inside the currently loaded account view scope (`activeViewKey`),
  // preventing cross-account contamination during view switches.
  useEffect(() => {
    if (loadedViewKeyRef.current !== activeViewKey) return;
    saveLocalGroups(groups, activeViewKey);
  }, [groups, activeViewKey]);

  useEffect(() => {
    if (loadedViewKeyRef.current !== activeViewKey) return;
    if (activeGroupId) saveActiveGroupId(activeGroupId, activeViewKey);
  }, [activeGroupId, activeViewKey]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      window.localStorage.setItem('nimi-spliit:theme', isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage access errors.
    }
  }, [isDark]);

  // Passive App Shell 0.28.0 lifecycle listener:
  // - Never calls requireNimiRuntime on mount.
  // - Same-view transient disconnect keeps activeViewKey & all groups/drafts intact.
  // - True sign-out, revocation (snapshot.revoked), or account switch (viewKey A -> B)
  //   aborts in-flight AI/OCR work, clears private remote caches, and switches isolated
  //   storage namespace WITHOUT ever deleting persisted local user groups.
  useEffect(() => {
    return attachPassiveNimiLifecycle({
      onAbortInFlightWork: () => {
        setAbortGenerationToken((n) => n + 1);
      },
      onAccountSessionCleared: () => {
        setPcStorageStatus(null);
        setRemoteSyncError(null);
      },
      onViewKeyChange: (nextViewKey) => {
        const nextGroups = loadLocalGroups(nextViewKey);
        const nextActiveId = loadActiveGroupId(nextGroups, nextViewKey);
        loadedViewKeyRef.current = nextViewKey;
        setActiveViewKey(nextViewKey);
        setGroups(nextGroups);
        setActiveGroupId(nextActiveId);
        setRemoteSyncError(null);
      },
    });
  }, []);

  const activeGroup = useMemo(
    () => groups.find((g) => g.id === activeGroupId) ?? groups[0],
    [groups, activeGroupId],
  );

  const updateActiveGroup = (updater: (group: Group) => Group) => {
    if (!activeGroup) return;
    setGroups((prev) => prev.map((g) => (g.id === activeGroup.id ? updater(g) : g)));
  };

  const handleSyncRemoteGroup = (remoteGroup: Group) => {
    setRemoteSyncError(null);
    setGroups((prev) => {
      const idx = prev.findIndex((g) => g.id === remoteGroup.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = {
          ...remoteGroup,
          isFavorite: prev[idx]!.isFavorite,
          activeParticipantId: prev[idx]!.activeParticipantId ?? remoteGroup.activeParticipantId,
        };
        return next;
      }
      return [remoteGroup, ...prev];
    });
    setActiveGroupId(remoteGroup.id);
    setGroupModalOpen(false);
  };

  const handleRefreshActiveRemoteGroup = async () => {
    if (
      !activeGroup ||
      isDemoGroup(activeGroup) ||
      activeGroup.origin !== 'remote' ||
      !activeGroup.remoteSource
    ) {
      return;
    }
    setRemoteSyncBusy(true);
    setRemoteSyncError(null);
    try {
      const refreshed = await fetchRemoteSpliitGroup({
        serverUrl: activeGroup.remoteSource.serverUrl,
        groupId: activeGroup.remoteSource.remoteGroupId,
      });
      handleSyncRemoteGroup(refreshed);
    } catch (err) {
      setRemoteSyncError(err instanceof Error ? err.message : 'Failed to refresh remote group.');
    } finally {
      setRemoteSyncBusy(false);
    }
  };

  const handleSaveExpense = async (input: UpsertExpenseInput) => {
    if (
      activeGroup &&
      !isDemoGroup(activeGroup) &&
      activeGroup.origin === 'remote' &&
      activeGroup.remoteSource
    ) {
      setRemoteSyncBusy(true);
      setRemoteSyncError(null);
      try {
        if (input.id) {
          await updateRemoteSpliitExpense({
            serverUrl: activeGroup.remoteSource.serverUrl,
            groupId: activeGroup.remoteSource.remoteGroupId,
            expenseId: input.id,
            input,
            participantId: activeGroup.activeParticipantId ?? undefined,
          });
        } else {
          await createRemoteSpliitExpense({
            serverUrl: activeGroup.remoteSource.serverUrl,
            groupId: activeGroup.remoteSource.remoteGroupId,
            input,
            participantId: activeGroup.activeParticipantId ?? undefined,
          });
        }
        const refreshed = await fetchRemoteSpliitGroup({
          serverUrl: activeGroup.remoteSource.serverUrl,
          groupId: activeGroup.remoteSource.remoteGroupId,
        });
        handleSyncRemoteGroup(refreshed);
        setExpenseModalOpen(false);
        setEditingExpense(null);
      } catch (err) {
        setRemoteSyncError(
          err instanceof Error ? err.message : 'Failed to save expense to Spliit server.',
        );
      } finally {
        setRemoteSyncBusy(false);
      }
      return;
    }

    updateActiveGroup((g) => upsertGroupExpense(g, input));
    setExpenseModalOpen(false);
    setEditingExpense(null);
  };

  const handleDeleteExpense = async (expenseId: string) => {
    if (
      activeGroup &&
      !isDemoGroup(activeGroup) &&
      activeGroup.origin === 'remote' &&
      activeGroup.remoteSource
    ) {
      setRemoteSyncBusy(true);
      setRemoteSyncError(null);
      try {
        await deleteRemoteSpliitExpense({
          serverUrl: activeGroup.remoteSource.serverUrl,
          groupId: activeGroup.remoteSource.remoteGroupId,
          expenseId,
          participantId: activeGroup.activeParticipantId ?? undefined,
        });
        const refreshed = await fetchRemoteSpliitGroup({
          serverUrl: activeGroup.remoteSource.serverUrl,
          groupId: activeGroup.remoteSource.remoteGroupId,
        });
        handleSyncRemoteGroup(refreshed);
      } catch (err) {
        setRemoteSyncError(
          err instanceof Error ? err.message : 'Failed to delete expense on Spliit server.',
        );
      } finally {
        setRemoteSyncBusy(false);
      }
      return;
    }
    updateActiveGroup((g) => deleteGroupExpense(g, expenseId));
  };

  const handleMarkReimbursementPaid = (reimbursement: Reimbursement) => {
    if (!activeGroup) return;
    const fromName =
      activeGroup.participants.find((p) => p.id === reimbursement.from)?.name ?? 'Member';
    const toName =
      activeGroup.participants.find((p) => p.id === reimbursement.to)?.name ?? 'Member';
    void handleSaveExpense({
      title: `Reimbursement: ${fromName} → ${toName}`,
      amount: reimbursement.amount,
      expenseDate: new Date(),
      categoryId: 1,
      paidById: reimbursement.from,
      splitMode: SplitMode.EVENLY,
      paidFor: [{ participantId: reimbursement.to, shares: 100 }],
      isReimbursement: true,
      notes: 'Recorded from suggested reimbursements.',
    });
  };

  const handleCreateGroup = (input: UpsertGroupInput) => {
    const created = createNewGroup(input);
    setGroups((prev) => [created, ...prev]);
    setActiveGroupId(created.id);
    setActiveTab('expenses');
    setGroupModalOpen(false);
  };

  const handleUpdateGroup = async (input: UpsertGroupInput) => {
    if (
      activeGroup &&
      !isDemoGroup(activeGroup) &&
      activeGroup.origin === 'remote' &&
      activeGroup.remoteSource
    ) {
      setRemoteSyncBusy(true);
      setRemoteSyncError(null);
      try {
        const refreshed = await updateRemoteSpliitGroup({
          serverUrl: activeGroup.remoteSource.serverUrl,
          groupId: activeGroup.remoteSource.remoteGroupId,
          input,
          participantId: activeGroup.activeParticipantId ?? undefined,
        });
        handleSyncRemoteGroup(refreshed);
      } catch (err) {
        setRemoteSyncError(
          err instanceof Error ? err.message : 'Failed to update group on Spliit server.',
        );
      } finally {
        setRemoteSyncBusy(false);
      }
      return;
    }
    updateActiveGroup((g) => updateExistingGroup(g, input));
  };

  const handleDeleteGroup = (groupId: string) => {
    setGroups((prev) => {
      const next = prev.filter((g) => g.id !== groupId);
      if (next.length === 0) return createStarterGroups();
      if (activeGroupId === groupId) {
        setActiveGroupId(next[0].id);
      }
      return next;
    });
    setActiveTab('expenses');
  };

  const handleImportGroups = (imported: Group[]) => {
    setGroups((prev) => {
      const existingIds = new Set(prev.map((g) => g.id));
      const merged = [...prev];
      for (const imp of imported) {
        if (existingIds.has(imp.id)) {
          const idx = merged.findIndex((g) => g.id === imp.id);
          if (idx >= 0) merged[idx] = imp;
        } else {
          merged.unshift(imp);
        }
      }
      return merged;
    });
    if (imported[0]) {
      setActiveGroupId(imported[0].id);
    }
  };

  const handleReplaceAllGroups = (nextGroups: Group[]) => {
    if (nextGroups.length === 0) return;
    setGroups(nextGroups);
    setActiveGroupId(nextGroups[0].id);
  };

  const handleResetDemo = () => {
    const starter = createStarterGroups();
    setGroups((prev) => {
      const others = prev.filter((g) => !isDemoGroup(g));
      return [...starter, ...others];
    });
    setActiveGroupId(starter[0].id);
    setActiveTab('expenses');
  };

  const openAiAssistant = (mode: AiAssistantMode) => {
    setAiMode(mode);
    setAiModalOpen(true);
  };

  if (!activeGroup) return null;
  const activeIsDemo = isDemoGroup(activeGroup);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {/* Clean Spliit Header (ZERO permanent Nimi banners/badges) */}
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <img src="./logo.svg" alt="Spliit" className="h-7 w-7" />
              <span className="text-lg font-bold tracking-tight text-emerald-700 dark:text-emerald-400">
                Spliit
              </span>
            </div>

            <div className="h-5 w-px bg-[var(--border)]" />

            <div className="flex items-center gap-1.5">
              <select
                value={activeGroup.id}
                onChange={(e) => setActiveGroupId(e.target.value)}
                aria-label="Select group"
                data-testid="group-switcher"
                className="max-w-[210px] truncate rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-sm font-medium outline-none focus:border-emerald-600"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.isFavorite ? '★ ' : ''}
                    {isDemoGroup(g) ? '[Demo] ' : g.origin === 'remote' ? '[Server] ' : ''}
                    {g.name}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => updateActiveGroup((g) => ({ ...g, isFavorite: !g.isFavorite }))}
                aria-label={activeGroup.isFavorite ? 'Remove favorite' : 'Favorite group'}
                className="rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--surface-muted)]"
              >
                <Star
                  className={`h-4 w-4 ${
                    activeGroup.isFavorite ? 'fill-amber-400 text-amber-400' : ''
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={() => setGroupModalOpen(true)}
                aria-label="Create new group"
                data-testid="new-group-btn"
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs font-medium transition hover:bg-[var(--surface-muted)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New Group</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Active user ("Who am I?") */}
            <label className="hidden items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs text-[var(--text-muted)] md:inline-flex">
              <Users className="h-3.5 w-3.5" />
              <span>Viewing as</span>
              <select
                value={activeGroup.activeParticipantId ?? activeGroup.participants[0]?.id ?? ''}
                onChange={(e) =>
                  updateActiveGroup((g) => ({ ...g, activeParticipantId: e.target.value }))
                }
                aria-label="Active participant"
                className="bg-transparent font-medium text-[var(--text)] outline-none"
              >
                {activeGroup.participants.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            {/* On-demand AI Split Assistant trigger */}
            <button
              type="button"
              onClick={() => openAiAssistant('parse')}
              data-testid="nimi-spliit-ai-btn"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white shadow-xs transition hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              <Sparkles className="h-4 w-4" />
              <span>AI Split Assistant</span>
            </button>

            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-5xl px-4 py-6">
        {remoteSyncError && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {remoteSyncError}
          </div>
        )}

        {/* Group Header & Navigation Tabs */}
        <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight" data-testid="active-group-title">
                {activeGroup.name}
              </h1>
              {activeIsDemo && (
                <span
                  data-testid="demo-mode-badge"
                  className="inline-flex items-center gap-1 rounded-full border border-amber-400/70 bg-amber-100/80 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900 dark:border-amber-600/60 dark:bg-amber-950/60 dark:text-amber-200"
                >
                  <ShieldAlert className="h-3 w-3" />
                  Demo Preview · Isolated
                </span>
              )}
              {activeGroup.origin === 'remote' && activeGroup.remoteSource && (
                <button
                  type="button"
                  disabled={remoteSyncBusy}
                  onClick={() => void handleRefreshActiveRemoteGroup()}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 transition hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300"
                >
                  <Globe className="h-3 w-3" />
                  <span>Self-Hosted Sync</span>
                  <RefreshCw className={`h-3 w-3 ${remoteSyncBusy ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>
            {activeGroup.information && (
              <p className="mt-1 max-w-2xl text-sm text-[var(--text-muted)]">
                {activeGroup.information}
              </p>
            )}
          </div>

          <nav
            aria-label="Group sections"
            className="inline-flex shrink-0 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1"
          >
            {TABS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  data-testid={`tab-${id}`}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-sm font-medium transition ${
                    active
                      ? 'bg-emerald-700 text-white shadow-xs dark:bg-emerald-600'
                      : 'text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Active Tab View */}
        {activeTab === 'expenses' && (
          <ExpensesTab
            group={activeGroup}
            locale={locale}
            onAddExpense={() => {
              setEditingExpense(null);
              setExpenseModalOpen(true);
            }}
            onEditExpense={(exp) => {
              setEditingExpense(exp);
              setExpenseModalOpen(true);
            }}
            onDeleteExpense={(id) => void handleDeleteExpense(id)}
            onOpenAiParser={() => openAiAssistant('parse')}
          />
        )}

        {activeTab === 'balances' && (
          <BalancesTab
            group={activeGroup}
            locale={locale}
            onMarkReimbursementPaid={handleMarkReimbursementPaid}
            onOpenSettlementAi={() => openAiAssistant('settlement')}
            onCreateRealGroup={() => setGroupModalOpen(true)}
          />
        )}

        {activeTab === 'stats' && <StatsTab group={activeGroup} locale={locale} />}

        {activeTab === 'activity' && <ActivityTab group={activeGroup} locale={locale} />}

        {activeTab === 'settings' && (
          <SettingsTab
            key={activeGroup.id}
            group={activeGroup}
            allGroups={groups}
            onUpdateGroup={handleUpdateGroup}
            onDeleteGroup={handleDeleteGroup}
            onImportGroups={handleImportGroups}
            onReplaceAllGroups={handleReplaceAllGroups}
            onSyncRemoteGroup={handleSyncRemoteGroup}
            onResetDemo={handleResetDemo}
            pcStorageStatus={pcStorageStatus}
            onSetPcStorageStatus={setPcStorageStatus}
          />
        )}
      </main>

      {/* Modals */}
      {expenseModalOpen && (
        <ExpenseModal
          group={activeGroup}
          locale={locale}
          initialExpense={editingExpense}
          onClose={() => {
            setExpenseModalOpen(false);
            setEditingExpense(null);
          }}
          onSave={(input) => void handleSaveExpense(input)}
        />
      )}

      {groupModalOpen && (
        <GroupModal
          onClose={() => setGroupModalOpen(false)}
          onCreate={handleCreateGroup}
          onConnectRemote={handleSyncRemoteGroup}
        />
      )}

      {aiModalOpen && (
        <AiAssistantModal
          group={activeGroup}
          locale={locale}
          initialMode={aiMode}
          abortGenerationToken={abortGenerationToken}
          onClose={() => setAiModalOpen(false)}
          onApplyExpense={(input) => void handleSaveExpense(input)}
        />
      )}
    </div>
  );
}
