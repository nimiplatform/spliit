import { useMemo, useState } from 'react';
import { Globe, Plus, Trash2, X } from 'lucide-react';
import { defaultCurrencyList } from '@/lib/currency';
import {
  createRemoteSpliitGroup,
  fetchRemoteSpliitGroup,
  parseSpliitGroupTarget,
} from '@/lib/spliit-trpc-client';
import type { UpsertGroupInput } from '@/lib/store';
import type { Group } from '@/lib/types';

interface GroupModalProps {
  onClose: () => void;
  onCreate: (input: UpsertGroupInput) => void;
  onConnectRemote?: (group: Group) => void;
}

export function GroupModal({ onClose, onCreate, onConnectRemote }: GroupModalProps) {
  const currencies = useMemo(() => defaultCurrencyList('en-US'), []);
  const [mode, setMode] = useState<'local' | 'remote-join' | 'remote-create'>('local');
  const [name, setName] = useState('');
  const [currencyCode, setCurrencyCode] = useState('USD');
  const [information, setInformation] = useState('');
  const [participants, setParticipants] = useState(['Alice', 'Bob', 'Carol']);
  const [serverUrl, setServerUrl] = useState('');
  const [remoteGroupId, setRemoteGroupId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'remote-join') {
      setBusy(true);
      try {
        const target = parseSpliitGroupTarget(serverUrl, remoteGroupId);
        const group = await fetchRemoteSpliitGroup({
          serverUrl: target.serverUrl,
          groupId: target.groupId,
        });
        onConnectRemote?.(group);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch remote group.');
      } finally {
        setBusy(false);
      }
      return;
    }

    const cleaned = participants.map((p) => p.trim()).filter(Boolean);
    if (name.trim().length < 2 || cleaned.length === 0) return;
    const curr = currencies.find((c) => c.code === currencyCode);
    const input: UpsertGroupInput = {
      name: name.trim(),
      currencyCode,
      currency: curr?.symbol || '$',
      information: information.trim() || null,
      participants: cleaned.map((p) => ({ name: p })),
    };

    if (mode === 'remote-create') {
      setBusy(true);
      try {
        const remoteGroup = await createRemoteSpliitGroup({ serverUrl, input });
        onConnectRemote?.(remoteGroup);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to create remote group.');
      } finally {
        setBusy(false);
      }
      return;
    }

    onCreate(input);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Create Group"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <h2 className="text-base font-semibold">New Real Group</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {onConnectRemote && (
          <div className="flex gap-1.5 border-b border-[var(--border)] bg-[var(--bg)] px-5 py-2.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode('local');
                setError(null);
              }}
              className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                mode === 'local'
                  ? 'bg-emerald-700 text-white dark:bg-emerald-600'
                  : 'text-[var(--text-muted)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              Local Device
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('remote-join');
                setError(null);
              }}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-medium transition ${
                mode === 'remote-join'
                  ? 'bg-emerald-700 text-white dark:bg-emerald-600'
                  : 'text-[var(--text-muted)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              <Globe className="h-3 w-3" />
              Join Server
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('remote-create');
                setError(null);
              }}
              className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                mode === 'remote-create'
                  ? 'bg-emerald-700 text-white dark:bg-emerald-600'
                  : 'text-[var(--text-muted)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              Create on Server
            </button>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 p-5">
          {(mode === 'remote-join' || mode === 'remote-create') && (
            <label className="block space-y-1 text-sm">
              <span className="font-medium">
                {mode === 'remote-join'
                  ? 'Self-Hosted Spliit URL (or full /groups/ URL)'
                  : 'Self-Hosted Spliit Server URL'}
              </span>
              <input
                type="url"
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="https://spliit.example.com"
                required
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </label>
          )}

          {mode === 'remote-join' ? (
            <label className="block space-y-1 text-sm">
              <span className="font-medium">Group ID (optional if included in URL)</span>
              <input
                type="text"
                value={remoteGroupId}
                onChange={(e) => setRemoteGroupId(e.target.value)}
                placeholder="e.g. abc123XYZ"
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
              />
            </label>
          ) : (
            <>
              <label className="block space-y-1 text-sm">
                <span className="font-medium">Group Name</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Lisbon Road Trip, Apartment 4B"
                  required
                  minLength={2}
                  data-testid="new-group-name-input"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </label>

              <label className="block space-y-1 text-sm">
                <span className="font-medium">Currency</span>
                <select
                  value={currencyCode}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
                >
                  {currencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.symbol}) — {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">Participants</span>
                  <button
                    type="button"
                    onClick={() => setParticipants((prev) => [...prev, ''])}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-xs font-medium hover:bg-[var(--surface-muted)]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add
                  </button>
                </div>
                <div className="space-y-2">
                  {participants.map((p, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={p}
                        onChange={(e) =>
                          setParticipants((prev) =>
                            prev.map((v, i) => (i === idx ? e.target.value : v)),
                          )
                        }
                        placeholder={`Participant ${idx + 1}`}
                        required
                        className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-sm outline-none focus:border-emerald-600"
                      />
                      {participants.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setParticipants((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove member"
                          className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <label className="block space-y-1 text-sm">
                <span className="font-medium">Notes (optional)</span>
                <input
                  type="text"
                  value={information}
                  onChange={(e) => setInformation(e.target.value)}
                  placeholder="Optional description"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm outline-none focus:border-emerald-600"
                />
              </label>
            </>
          )}

          {error && (
            <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium hover:bg-[var(--surface-muted)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              data-testid="create-group-submit-btn"
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              {busy
                ? 'Connecting…'
                : mode === 'remote-join'
                  ? 'Join Remote Group'
                  : mode === 'remote-create'
                    ? 'Create on Server'
                    : 'Create Group'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
