import { useMemo, useRef, useState } from 'react';
import {
  Download,
  HardDriveDownload,
  HardDriveUpload,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { defaultCurrencyList } from '@/lib/currency';
import {
  buildGroupCsv,
  buildGroupJson,
  buildWorkspaceJson,
  parseImportedGroupsJson,
  triggerTextDownload,
} from '@/lib/export';
import { loadGroupsFromNimiPc, saveGroupsToNimiPc } from '@/lib/nimi-storage';
import type { UpsertGroupInput } from '@/lib/store';
import type { Group } from '@/lib/types';

interface SettingsTabProps {
  group: Group;
  allGroups: Group[];
  onUpdateGroup: (input: UpsertGroupInput) => void;
  onDeleteGroup: (groupId: string) => void;
  onImportGroups: (imported: Group[]) => void;
  onReplaceAllGroups: (groups: Group[]) => void;
  onResetDemo: () => void;
  pcStorageStatus: string | null;
  onSetPcStorageStatus: (msg: string | null) => void;
}

export function SettingsTab({
  group,
  allGroups,
  onUpdateGroup,
  onDeleteGroup,
  onImportGroups,
  onReplaceAllGroups,
  onResetDemo,
  pcStorageStatus,
  onSetPcStorageStatus,
}: SettingsTabProps) {
  const [name, setName] = useState(group.name);
  const [information, setInformation] = useState(group.information ?? '');
  const [currencyCode, setCurrencyCode] = useState(group.currencyCode ?? '');
  const [customSymbol, setCustomSymbol] = useState(group.currency);
  const [participants, setParticipants] = useState(
    group.participants.map((p) => ({ id: p.id, name: p.name })),
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [storageBusy, setStorageBusy] = useState<'save' | 'load' | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const currencies = useMemo(() => defaultCurrencyList('en-US'), []);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = participants
      .map((p) => ({ id: p.id, name: p.name.trim() }))
      .filter((p) => p.name.length > 0);
    if (!name.trim() || cleaned.length === 0) return;
    const selectedCurr = currencies.find((c) => c.code === currencyCode);
    onUpdateGroup({
      id: group.id,
      name: name.trim(),
      information: information.trim() || null,
      currencyCode: currencyCode || null,
      currency: selectedCurr?.symbol || customSymbol || '$',
      participants: cleaned,
    });
    setSavedNotice('Group settings saved.');
    setTimeout(() => setSavedNotice(null), 2500);
  };

  const handleExportCsv = () => {
    const csv = buildGroupCsv(group);
    const slug = group.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'spliit-group';
    triggerTextDownload(`${slug}-expenses.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handleExportGroupJson = () => {
    const json = buildGroupJson(group);
    const slug = group.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'spliit-group';
    triggerTextDownload(`${slug}.json`, json, 'application/json;charset=utf-8');
  };

  const handleExportWorkspaceJson = () => {
    triggerTextDownload('spliit-workspace.json', buildWorkspaceJson(allGroups), 'application/json;charset=utf-8');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedGroupsJson(text);
      onImportGroups(imported);
      setImportMessage(`Imported ${imported.length} ${imported.length === 1 ? 'group' : 'groups'}.`);
    } catch (err) {
      setImportMessage(err instanceof Error ? err.message : 'Failed to import JSON.');
    }
  };

  const handleSaveToNimiPc = async () => {
    setStorageBusy('save');
    onSetPcStorageStatus(null);
    try {
      const res = await saveGroupsToNimiPc(allGroups);
      if (res.status === 'saved') {
        onSetPcStorageStatus(`Saved ${allGroups.length} group(s) to Nimi PC (${res.sizeBytes} bytes).`);
      }
    } catch (err) {
      onSetPcStorageStatus(err instanceof Error ? err.message : 'Failed to save to Nimi PC.');
    } finally {
      setStorageBusy(null);
    }
  };

  const handleLoadFromNimiPc = async () => {
    setStorageBusy('load');
    onSetPcStorageStatus(null);
    try {
      const res = await loadGroupsFromNimiPc();
      if (res.status === 'loaded') {
        onReplaceAllGroups(res.groups);
        onSetPcStorageStatus(`Loaded ${res.groups.length} group(s) from Nimi PC.`);
      } else if (res.status === 'not-found') {
        onSetPcStorageStatus('No saved Spliit backup found on Nimi PC yet.');
      }
    } catch (err) {
      onSetPcStorageStatus(err instanceof Error ? err.message : 'Failed to load from Nimi PC.');
    } finally {
      setStorageBusy(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Group metadata & participants */}
      <form
        onSubmit={handleSave}
        className="space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5"
      >
        <div>
          <h2 className="text-base font-semibold">Group Settings</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Update the group title, currency, notes, and member list.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1 text-sm">
            <span className="font-medium">Group Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
              maxLength={50}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
            />
          </label>

          <label className="block space-y-1 text-sm">
            <span className="font-medium">Currency</span>
            <select
              value={currencyCode}
              onChange={(e) => {
                const code = e.target.value;
                setCurrencyCode(code);
                const found = currencies.find((c) => c.code === code);
                if (found) setCustomSymbol(found.symbol);
              }}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
            >
              <option value="">Custom ({customSymbol})</option>
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol}) — {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block space-y-1 text-sm">
          <span className="font-medium">Group Notes</span>
          <textarea
            rows={2}
            value={information}
            onChange={(e) => setInformation(e.target.value)}
            placeholder="Trip dates, payment details, or house rules..."
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
          />
        </label>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Participants</span>
            <button
              type="button"
              onClick={() => setParticipants((prev) => [...prev, { id: '', name: '' }])}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--surface-muted)]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Member
            </button>
          </div>
          <div className="space-y-2">
            {participants.map((p, idx) => (
              <div key={p.id || `new-${idx}`} className="flex items-center gap-2">
                <input
                  type="text"
                  value={p.name}
                  onChange={(e) =>
                    setParticipants((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)),
                    )
                  }
                  placeholder={`Member ${idx + 1}`}
                  className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm outline-none focus:border-emerald-600"
                />
                {participants.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setParticipants((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove participant"
                    className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            <Save className="h-4 w-4" />
            Save Changes
          </button>
          {savedNotice && <span className="text-xs font-medium text-emerald-600">{savedNotice}</span>}
        </div>
      </form>

      {/* Export / Import */}
      <section className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div>
          <h2 className="text-base font-semibold">Export &amp; Import</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Download spreadsheet-ready CSV reports or portable JSON backups.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            data-testid="export-csv-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium hover:bg-[var(--surface-muted)]"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportGroupJson}
            data-testid="export-json-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium hover:bg-[var(--surface-muted)]"
          >
            <Download className="h-4 w-4" />
            Export Group JSON
          </button>
          <button
            type="button"
            onClick={handleExportWorkspaceJson}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium hover:bg-[var(--surface-muted)]"
          >
            <Download className="h-4 w-4" />
            Export All Groups
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium hover:bg-[var(--surface-muted)]"
          >
            <Upload className="h-4 w-4" />
            Import JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            className="hidden"
          />
        </div>
        {importMessage && <p className="text-xs text-[var(--text-muted)]">{importMessage}</p>}
      </section>

      {/* Optional on-demand Nimi PC Backup (non-intrusive, strictly inside Settings) */}
      <section className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <div>
          <h2 className="text-base font-semibold">Nimi PC Backup</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Groups stay in local browser storage automatically. Optionally save or restore your
            groups with your Nimi PC storage on demand.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={storageBusy !== null}
            onClick={handleSaveToNimiPc}
            data-testid="nimi-spliit-save-pc-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium hover:bg-[var(--surface-muted)] disabled:opacity-50"
          >
            <HardDriveUpload className="h-4 w-4" />
            {storageBusy === 'save' ? 'Saving...' : 'Save to Nimi PC'}
          </button>
          <button
            type="button"
            disabled={storageBusy !== null}
            onClick={handleLoadFromNimiPc}
            data-testid="nimi-spliit-load-pc-btn"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium hover:bg-[var(--surface-muted)] disabled:opacity-50"
          >
            <HardDriveDownload className="h-4 w-4" />
            {storageBusy === 'load' ? 'Loading...' : 'Load from Nimi PC'}
          </button>
        </div>
        {pcStorageStatus && (
          <p className="text-xs text-[var(--text-muted)]" data-testid="nimi-spliit-pc-status">
            {pcStorageStatus}
          </p>
        )}
      </section>

      {/* Danger / Reset */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <button
          type="button"
          onClick={onResetDemo}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Restore Demo Group
        </button>
        {allGroups.length > 1 && (
          <button
            type="button"
            onClick={() => onDeleteGroup(group.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-400 dark:hover:bg-rose-950/40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete This Group
          </button>
        )}
      </section>
    </div>
  );
}
