import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FileImage,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { getBalances, getSuggestedReimbursements } from '@/lib/balances';
import {
  extractReceiptTextWithOcr,
  SLOT_ASSISTANT,
  SLOT_OCR,
  streamAssistantTurn,
} from '@/lib/nimi-adapter';
import {
  buildExpenseParserMessages,
  buildSettlementSummaryMessages,
  parseExpenseDraftFromAiOutput,
  type ParsedExpenseDraft,
} from '@/lib/nimi-ai-parser';
import type { UpsertExpenseInput } from '@/lib/store';
import type { Group } from '@/lib/types';
import { formatCurrency, getCurrencyFromGroup } from '@/lib/utils';

export type AiAssistantMode = 'parse' | 'settlement';

interface AiAssistantModalProps {
  group: Group;
  locale: string;
  initialMode: AiAssistantMode;
  abortGenerationToken: number;
  onClose: () => void;
  onApplyExpense: (input: UpsertExpenseInput) => void;
}

const SAMPLE_PROMPTS = [
  'Alice paid ¥18,600 for izakaya dinner for Alice, Bob, and Carol; Bob didn\'t drink so Alice & Carol split ¥4,200 sake.',
  'Bob paid ¥9,000 for museum tickets split evenly between everyone.',
  'Carol paid ¥6,400 for airport taxi; Alice owes 50% and Bob & Carol split the rest.',
];

export function AiAssistantModal({
  group,
  locale,
  initialMode,
  abortGenerationToken,
  onClose,
  onApplyExpense,
}: AiAssistantModalProps) {
  const [mode, setMode] = useState<AiAssistantMode>(initialMode);
  const [prompt, setPrompt] = useState('');
  const [output, setOutput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [isScanningOcr, setIsScanningOcr] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const currency = useMemo(() => getCurrencyFromGroup(group), [group]);
  const balances = useMemo(() => getBalances(group.expenses), [group.expenses]);
  const reimbursements = useMemo(() => getSuggestedReimbursements(balances), [balances]);

  // Abort any in-flight AI stream when scope aborts / transient disconnect fires,
  // while keeping user's prompt & group books completely intact.
  useEffect(() => {
    if (abortGenerationToken > 0 && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setIsStreaming(false);
      setIsScanningOcr(false);
    }
  }, [abortGenerationToken]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const parsedDraft: ParsedExpenseDraft | null = useMemo(() => {
    if (mode !== 'parse' || !output.trim()) return null;
    return parseExpenseDraftFromAiOutput(output, group);
  }, [mode, output, group]);

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
    setIsScanningOcr(false);
  };

  const handleRun = async () => {
    if (mode === 'parse' && !prompt.trim()) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMessage(null);
    setOutput('');
    setIsStreaming(true);

    const messages =
      mode === 'parse'
        ? buildExpenseParserMessages(group, prompt)
        : buildSettlementSummaryMessages(group, prompt, locale);

    try {
      const result = await streamAssistantTurn({
        feature: mode === 'parse' ? 'AI Expense Parser' : 'Settlement Summary',
        messages,
        signal: controller.signal,
        onDelta: (_chunk, fullText) => {
          setOutput(fullText);
        },
      });

      if (result.status === 'connection-required') {
        // Nimi Center drawer handles connection/model guidance cleanly; no redundant error toast.
        return;
      }
      if (result.status === 'failed') {
        setErrorMessage(result.message);
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setIsStreaming(false);
    }
  };

  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setErrorMessage(null);
    setIsScanningOcr(true);

    try {
      const res = await extractReceiptTextWithOcr(file, controller.signal);
      if (res.status === 'connection-required') {
        return;
      }
      if (res.status === 'completed') {
        setPrompt((prev) =>
          prev.trim()
            ? `${prev.trim()}\n\nScanned receipt:\n${res.text}`
            : `Scanned receipt (${file.name}):\n${res.text}`,
        );
      } else if (res.status === 'failed') {
        setErrorMessage(res.message);
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setIsScanningOcr(false);
    }
  };

  const handleApplyDraft = () => {
    if (!parsedDraft) return;
    onApplyExpense({
      title: parsedDraft.title,
      amount: parsedDraft.amountMinor,
      expenseDate: parsedDraft.expenseDate,
      categoryId: parsedDraft.categoryId,
      paidById: parsedDraft.paidById,
      splitMode: parsedDraft.splitMode,
      paidFor: parsedDraft.paidFor.map((pf) => ({
        participantId: pf.participantId,
        shares: pf.shares,
      })),
      notes: parsedDraft.notes || null,
    });
    onClose();
  };

  const handleCopySummary = async () => {
    if (!output.trim()) return;
    try {
      await navigator.clipboard.writeText(output.trim());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  const participantName = (id: string) =>
    group.participants.find((p) => p.id === id)?.name ?? id;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="AI Split Assistant"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xl">
        {/* Header with inline model pill */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-semibold">AI Split Assistant</h2>
          </div>
          <div className="flex items-center gap-2">
            <nimi-model-pill slot-id={SLOT_ASSISTANT} />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Split Assistant"
              className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Mode tabs */}
        <div className="flex items-center gap-2 border-b border-[var(--border)] bg-[var(--bg)] px-5 py-2.5">
          <button
            type="button"
            onClick={() => {
              setMode('parse');
              setErrorMessage(null);
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              mode === 'parse'
                ? 'bg-emerald-700 text-white dark:bg-emerald-600'
                : 'text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]'
            }`}
          >
            Parse Expense
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('settlement');
              setErrorMessage(null);
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              mode === 'settlement'
                ? 'bg-emerald-700 text-white dark:bg-emerald-600'
                : 'text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]'
            }`}
          >
            Settlement Summary
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {mode === 'parse' ? (
            <>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="nimi-spliit-prompt" className="text-xs font-medium text-[var(--text-muted)]">
                    Describe the expense in plain language (or scan a receipt image):
                  </label>
                  <div className="flex items-center gap-2">
                    <nimi-model-pill slot-id={SLOT_OCR} />
                    <button
                      type="button"
                      disabled={isScanningOcr || isStreaming}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--surface-muted)] disabled:opacity-50"
                    >
                      {isScanningOcr ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileImage className="h-3.5 w-3.5" />
                      )}
                      <span>{isScanningOcr ? 'Scanning...' : 'Scan Receipt'}</span>
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleReceiptUpload}
                      className="hidden"
                    />
                  </div>
                </div>
                <textarea
                  id="nimi-spliit-prompt"
                  data-testid="nimi-spliit-prompt"
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="e.g. Alice paid ¥18,600 for izakaya dinner for Alice, Bob, and Carol; Bob didn't drink so Alice & Carol split ¥4,200 sake."
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
                />
                <div className="flex flex-wrap gap-1.5">
                  {SAMPLE_PROMPTS.map((sample, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setPrompt(sample)}
                      className="max-w-full truncate rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11px] text-[var(--text-muted)] transition hover:border-emerald-600/50 hover:text-[var(--text)]"
                    >
                      Try: {sample.slice(0, 56)}…
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                <div className="font-semibold text-[var(--text)]">
                  Grounded in exact Spliit transfers ({group.name})
                </div>
                {reimbursements.length === 0 ? (
                  <p className="mt-1 text-[var(--text-muted)]">
                    Everyone is already settled up (0 transfers required).
                  </p>
                ) : (
                  <ul className="mt-1.5 space-y-1 text-[var(--text-muted)]">
                    {reimbursements.map((r, i) => (
                      <li key={i}>
                        • <strong>{participantName(r.from)}</strong> pays{' '}
                        <strong>{participantName(r.to)}</strong>{' '}
                        <span className="font-semibold text-[var(--text)]">
                          {formatCurrency(currency, r.amount, locale)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <textarea
                data-testid="nimi-spliit-prompt"
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Optional note (e.g. include Venmo handle @alice, write in Chinese or Japanese, keep it playful)..."
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
              />
            </div>
          )}

          {/* Action bar */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRun}
              disabled={isStreaming || isScanningOcr || (mode === 'parse' && !prompt.trim())}
              data-testid="nimi-spliit-run-btn"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-emerald-800 disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500"
            >
              {isStreaming ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>{mode === 'parse' ? 'Parse Expense' : 'Draft Settlement'}</span>
            </button>

            <button
              type="button"
              onClick={handleCancel}
              disabled={!isStreaming && !isScanningOcr}
              data-testid="nimi-spliit-cancel-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-medium text-[var(--text)] transition hover:bg-[var(--surface-muted)] disabled:opacity-40"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Stop</span>
            </button>
          </div>

          {errorMessage && (
            <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
              {errorMessage}
            </div>
          )}

          {/* Live streaming output */}
          {(output || isStreaming) && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Assistant Output
                </span>
                {mode === 'settlement' && output.trim() && (
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] px-2 py-1 text-xs font-medium hover:bg-[var(--surface-muted)]"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                )}
              </div>
              <pre
                data-testid="nimi-spliit-output"
                className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 font-sans text-sm leading-relaxed"
              >
                {output || (isStreaming ? 'Thinking...' : '')}
              </pre>
            </div>
          )}

          {/* Structured expense preview card (Parse mode) */}
          {parsedDraft && (
            <div className="space-y-3 rounded-xl border border-emerald-500/40 bg-emerald-50/50 p-4 dark:bg-emerald-950/30">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Ready to Add to {group.name}
                  </div>
                  <div className="mt-0.5 text-base font-bold">{parsedDraft.title}</div>
                  <div className="text-xs text-[var(--text-muted)]">
                    Paid by <strong>{parsedDraft.paidByName}</strong> · {parsedDraft.categoryLabel} ·{' '}
                    {parsedDraft.expenseDate} · {parsedDraft.splitMode}
                  </div>
                </div>
                <div className="text-lg font-bold tabular-nums">
                  {formatCurrency(currency, parsedDraft.amountMinor, locale)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-xs sm:grid-cols-3">
                {parsedDraft.computedShares.map((s) => (
                  <div
                    key={s.participantId}
                    className="flex items-center justify-between rounded-lg bg-[var(--surface)] px-2.5 py-1.5"
                  >
                    <span className="truncate font-medium">{s.participantName}</span>
                    <span className="font-semibold tabular-nums">
                      {formatCurrency(currency, s.amountMinor, locale)}
                    </span>
                  </div>
                ))}
              </div>

              {parsedDraft.notes && (
                <p className="text-xs text-[var(--text-muted)]">{parsedDraft.notes}</p>
              )}

              <button
                type="button"
                onClick={handleApplyDraft}
                data-testid="nimi-spliit-apply-btn"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                <Plus className="h-4 w-4" />
                <span>Add to Group</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
