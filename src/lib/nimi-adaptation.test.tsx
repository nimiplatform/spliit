import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NimiRequireRuntimeResult, NimiShellElement } from '@nimiplatform/app-shell';

const mocks = vi.hoisted(() => ({
  requireNimiRuntime: vi.fn<(...args: unknown[]) => Promise<NimiRequireRuntimeResult>>(),
  getNimiShell: vi.fn<() => NimiShellElement | null>(),
  waitForNimiShell: vi.fn<() => Promise<NimiShellElement>>(),
  isNimiSlotReady: vi.fn(() => true),
}));

vi.mock('@nimiplatform/app-shell', () => ({
  NIMI_CONNECTION_REQUIRED_REASON_CODE: 'NIMI_CONNECTION_REQUIRED',
  isNimiConnectionRequiredResult: (value: unknown) =>
    Boolean(
      value &&
        typeof value === 'object' &&
        (value as { ok?: unknown }).ok === false &&
        (value as { reasonCode?: unknown }).reasonCode === 'NIMI_CONNECTION_REQUIRED',
    ),
  isNimiSlotReady: mocks.isNimiSlotReady,
  requireNimiRuntime: mocks.requireNimiRuntime,
  getNimiShell: mocks.getNimiShell,
  waitForNimiShell: mocks.waitForNimiShell,
}));

import { App } from '@/App';
import { getBalances, getSuggestedReimbursements } from '@/lib/balances';
import { buildGroupCsv, buildWorkspaceJson, parseImportedGroupsJson } from '@/lib/export';
import {
  attachPassiveNimiLifecycle,
  extractReceiptTextWithOcr,
  formatDocumentOcrText,
  streamAssistantTurn,
} from '@/lib/nimi-adapter';
import {
  buildExpenseParserMessages,
  buildSettlementSummaryMessages,
  parseExpenseDraftFromAiOutput,
} from '@/lib/nimi-ai-parser';
import {
  isNotFoundError,
  loadGroupsFromNimiPc,
  NIMI_PC_GROUPS_PATH,
  saveGroupsToNimiPc,
} from '@/lib/nimi-storage';
import { createStarterGroups } from '@/lib/store';
import { SplitMode } from '@/lib/types';

function createMockShellElement(): NimiShellElement {
  return document.createElement('nimi-shell') as unknown as NimiShellElement;
}

describe('Spliit Nimi AI parser & settlement grounding', () => {
  it('parses natural-language izakaya sake uneven split into exact minor-unit shares', () => {
    const [group] = createStarterGroups();
    const aiOutput = [
      'Split ¥14,400 food evenly (¥4,800 each) and ¥4,200 sake between Alice and Carol (¥2,100 each).',
      '```json',
      JSON.stringify({
        title: 'Shinjuku Izakaya',
        amount: 18600,
        paidBy: 'Alice',
        splitMode: 'BY_AMOUNT',
        paidFor: [
          { name: 'Alice', value: 6900 },
          { name: 'Bob', value: 4800 },
          { name: 'Carol', value: 6900 },
        ],
        categoryId: 8,
        expenseDate: '2026-12-18',
        notes: 'Bob had no sake.',
      }),
      '```',
    ].join('\n');

    const draft = parseExpenseDraftFromAiOutput(aiOutput, group);
    expect(draft).not.toBeNull();
    expect(draft!.title).toBe('Shinjuku Izakaya');
    expect(draft!.amountMinor).toBe(18600);
    expect(draft!.paidById).toBe('p_alice');
    expect(draft!.splitMode).toBe(SplitMode.BY_AMOUNT);
    expect(draft!.categoryId).toBe(8);
    expect(draft!.computedShares).toEqual([
      { participantId: 'p_alice', participantName: 'Alice', amountMinor: 6900 },
      { participantId: 'p_bob', participantName: 'Bob', amountMinor: 4800 },
      { participantId: 'p_carol', participantName: 'Carol', amountMinor: 6900 },
    ]);
    const totalShares = draft!.computedShares.reduce((s, item) => s + item.amountMinor, 0);
    expect(totalShares).toBe(18600);
  });

  it('grounds settlement summary prompt in exact getSuggestedReimbursements values', () => {
    const [group] = createStarterGroups();
    const balances = getBalances(group.expenses);
    const reimbursements = getSuggestedReimbursements(balances);
    expect(reimbursements.length).toBeGreaterThan(0);

    const messages = buildSettlementSummaryMessages(group, 'Keep it brief', 'en-US');
    expect(messages[0].role).toBe('system');
    expect(messages[1].text).toContain('Tokyo Weekend Trip');
    expect(messages[1].text).toContain('Exact Suggested Transfers:');
    expect(messages[1].text).toContain('Keep it brief');
    // Verify sum of net balances is exactly 0
    const netSum = Object.values(balances).reduce((acc, b) => acc + b.total, 0);
    expect(netSum).toBe(0);
  });

  it('builds expense parser messages including all group participants and currency digits', () => {
    const [group] = createStarterGroups();
    const messages = buildExpenseParserMessages(group, 'Bob paid 6000 for ramen');
    expect(messages[0].text).toContain('"Alice"');
    expect(messages[0].text).toContain('"Bob"');
    expect(messages[0].text).toContain('"Carol"');
    expect(messages[0].text).toContain('decimal_digits: 0');
    expect(messages[1].text).toBe('Bob paid 6000 for ramen');
  });
});

describe('Nimi Runtime streaming, cancellation, OCR, and storage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  it('returns connection-required quietly without throwing when disconnected', async () => {
    mocks.requireNimiRuntime.mockResolvedValue({
      ok: false,
      reason: 'disconnected',
      reasonCode: 'NIMI_CONNECTION_REQUIRED',
      prompted: true,
      slotId: 'assistant',
    });

    const onDelta = vi.fn();
    const res = await streamAssistantTurn({
      feature: 'AI Expense Parser',
      messages: [{ role: 'user', text: 'Dinner 3000' }],
      onDelta,
    });

    expect(res).toEqual({ status: 'connection-required' });
    expect(onDelta).not.toHaveBeenCalled();
  });

  it('streams deltas and calls stream.cancel() when caller signal or scope.signal aborts', async () => {
    const scopeAbort = new AbortController();
    const userAbort = new AbortController();
    const cancelFn = vi.fn().mockResolvedValue(undefined);

    let releaseSecondChunk!: () => void;
    const waitSecondChunk = new Promise<void>((resolve) => {
      releaseSecondChunk = resolve;
    });

    const fakeStream = {
      cancel: cancelFn,
      async *[Symbol.asyncIterator]() {
        yield { type: 'delta', sequence: '1', traceId: 't1', itemIndex: 0, text: 'Hello ' };
        await waitSecondChunk;
        yield { type: 'delta', sequence: '2', traceId: 't1', itemIndex: 0, text: 'world' };
        yield { type: 'completed', sequence: '3', traceId: 't1', finishReason: 'stop' };
      },
    };

    mocks.requireNimiRuntime.mockResolvedValue({
      ok: true,
      scope: {
        viewKey: 'v1',
        signal: scopeAbort.signal,
        features: {} as never,
        client: {
          ai: {
            text: {
              streamTurn: vi.fn().mockResolvedValue(fakeStream),
            },
          },
        } as never,
      },
    });

    const chunks: string[] = [];
    const turnPromise = streamAssistantTurn({
      feature: 'AI Expense Parser',
      messages: [{ role: 'user', text: 'Test' }],
      signal: userAbort.signal,
      onDelta: (chunk) => {
        chunks.push(chunk);
        // Abort via scope.signal right after first delta
        scopeAbort.abort();
        releaseSecondChunk();
      },
    });

    const result = await turnPromise;
    expect(result.status).toBe('canceled');
    expect(chunks).toEqual(['Hello ']);
    expect(cancelFn).toHaveBeenCalledTimes(1);
  });

  it('formats multi-line document OCR words cleanly and runs receipt OCR pipeline', async () => {
    const formatted = formatDocumentOcrText({
      imageArtifactId: 'art_1',
      width: 600,
      height: 800,
      words: [
        { text: 'RAMEN', box: { x1: 100, y1: 10, x2: 180, y2: 30 }, blockIndex: 0, lineIndex: 0 },
        { text: 'ICHIRAN', box: { x1: 10, y1: 10, x2: 90, y2: 30 }, blockIndex: 0, lineIndex: 0 },
        { text: 'TOTAL', box: { x1: 10, y1: 50, x2: 80, y2: 70 }, blockIndex: 1, lineIndex: 0 },
        { text: '¥4,500', box: { x1: 200, y1: 50, x2: 260, y2: 70 }, blockIndex: 1, lineIndex: 0 },
      ],
    });
    expect(formatted).toBe('ICHIRAN RAMEN\nTOTAL ¥4,500');

    const scopeAbort = new AbortController();
    mocks.requireNimiRuntime.mockResolvedValue({
      ok: true,
      scope: {
        viewKey: 'v1',
        signal: scopeAbort.signal,
        features: {} as never,
        client: {
          ai: {
            artifacts: {
              uploadStream: vi.fn().mockResolvedValue({ artifactId: 'art_receipt', sizeBytes: 12, mimeType: 'image/png' }),
            },
            scenarioJobs: {
              submit: vi.fn().mockResolvedValue({ job: { jobId: 'job_ocr_1', status: 'running' } }),
              subscribe: vi.fn().mockResolvedValue({
                cancel: vi.fn().mockResolvedValue(undefined),
                async *[Symbol.asyncIterator]() {
                  yield { eventType: 'completed', job: { jobId: 'job_ocr_1', status: 'completed' } };
                },
              }),
              get: vi.fn().mockResolvedValue({
                job: { jobId: 'job_ocr_1', status: 'completed' },
                documentOcr: {
                  imageArtifactId: 'art_receipt',
                  width: 400,
                  height: 600,
                  words: [
                    { text: 'SUSHI', box: { x1: 10, y1: 10, x2: 60, y2: 20 }, blockIndex: 0, lineIndex: 0 },
                    { text: '¥8,400', box: { x1: 100, y1: 10, x2: 160, y2: 20 }, blockIndex: 0, lineIndex: 0 },
                  ],
                },
              }),
              cancel: vi.fn().mockResolvedValue({ job: { jobId: 'job_ocr_1', status: 'canceled' } }),
            },
          },
        } as never,
      },
    });

    const file = new File([new Uint8Array([137, 80, 78, 71])], 'receipt.png', { type: 'image/png' });
    // Polyfill arrayBuffer if jsdom File lacks it
    if (typeof file.arrayBuffer !== 'function') {
      Object.defineProperty(file, 'arrayBuffer', {
        value: async () => new Uint8Array([137, 80, 78, 71]).buffer,
      });
    }
    const res = await extractReceiptTextWithOcr(file);
    expect(res).toEqual({ status: 'completed', text: 'SUSHI ¥8,400' });
  });

  it('normalizes JSON on Nimi PC save and handles BridgeError not-found cleanly on load', async () => {
    const groups = createStarterGroups();
    const writeJson = vi.fn().mockResolvedValue({ value: {}, sizeBytes: 1024 });
    const bridgeNotFoundError = Object.assign(new Error('not-found'), { code: 'not-found' });
    const readJson = vi.fn().mockRejectedValue(bridgeNotFoundError);

    expect(isNotFoundError(bridgeNotFoundError)).toBe(true);

    mocks.requireNimiRuntime.mockResolvedValue({
      ok: true,
      scope: {
        viewKey: 'v1',
        signal: new AbortController().signal,
        features: {} as never,
        client: {
          storage: {
            writeJson,
            readJson,
            removeJson: vi.fn(),
          },
        } as never,
      },
    });

    const saveRes = await saveGroupsToNimiPc(groups);
    expect(saveRes.status).toBe('saved');
    expect(writeJson).toHaveBeenCalledTimes(1);
    expect(writeJson.mock.calls[0][0]).toBe(NIMI_PC_GROUPS_PATH);
    // Normalized payload must contain plain ISO strings (no Date instances)
    const savedPayload = writeJson.mock.calls[0][1] as { groups: Array<{ createdAt: unknown }> };
    expect(typeof savedPayload.groups[0].createdAt).toBe('string');

    const loadRes = await loadGroupsFromNimiPc();
    expect(loadRes).toEqual({ status: 'not-found' });
  });

  it('exports exact CSV shares and round-trips workspace JSON', () => {
    const groups = createStarterGroups();
    const csv = buildGroupCsv(groups[0]);
    expect(csv).toContain('Shinjuku Izakaya Dinner');
    expect(csv).toContain('6900,4800,6900');

    const exported = buildWorkspaceJson(groups);
    const reimported = parseImportedGroupsJson(exported);
    expect(reimported).toHaveLength(1);
    expect(reimported[0].name).toBe('Tokyo Weekend Trip');
    expect(reimported[0].expenses).toHaveLength(groups[0].expenses.length);
  });
});

describe('Spliit App UI: passive startup, AI apply flow, and transient disconnect preservation', () => {
  let shellEl: NimiShellElement;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    shellEl = createMockShellElement();
    document.body.appendChild(shellEl);
    mocks.getNimiShell.mockReturnValue(shellEl);
    mocks.waitForNimiShell.mockResolvedValue(shellEl);
  });

  afterEach(() => {
    shellEl.remove();
  });

  it('boots passively without calling requireNimiRuntime and preserves all expenses across transient disconnect', async () => {
    render(<App />);

    // Cold launch immediately shows starter group with zero login wall & zero startup runtime prompt
    expect(screen.getByTestId('active-group-title')).toHaveTextContent('Tokyo Weekend Trip');
    expect(screen.getAllByTestId('expense-row')).toHaveLength(4);
    expect(mocks.requireNimiRuntime).not.toHaveBeenCalled();

    // Add a new local expense
    fireEvent.click(screen.getByTestId('add-expense-btn'));
    fireEvent.change(screen.getByTestId('expense-title-input'), {
      target: { value: 'Ramen Lunch' },
    });
    fireEvent.change(screen.getByTestId('expense-amount-input'), {
      target: { value: '3600' },
    });
    fireEvent.click(screen.getByTestId('expense-save-btn'));

    expect(screen.getAllByTestId('expense-row')).toHaveLength(5);
    expect(screen.getByText('Ramen Lunch')).toBeInTheDocument();

    // Simulate transient disconnect (nimi:scope-change with scope: null, retained: true)
    const onAbort = vi.fn();
    const onCleared = vi.fn();
    const detach = attachPassiveNimiLifecycle({
      onAbortInFlightWork: onAbort,
      onAccountSessionCleared: onCleared,
    });

    shellEl.dispatchEvent(
      new CustomEvent('nimi:scope-change', {
        detail: { scope: null, viewKey: 'v1', retained: true, reason: 'transient-disconnect' },
      }),
    );

    // Must abort in-flight work ONLY, must NOT treat as signed-out, must NOT wipe expenses!
    expect(onAbort).toHaveBeenCalledTimes(1);
    expect(onCleared).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('expense-row')).toHaveLength(5);
    expect(screen.getByText('Ramen Lunch')).toBeInTheDocument();
    detach();
  });

  it('runs AI Split Assistant on demand, streams output, and applies parsed expense into the group', async () => {
    const aiPayload = [
      'Split ¥3,000 matcha evenly between Alice, Bob, and Carol.',
      '```json',
      JSON.stringify({
        title: 'Uji Matcha Parfait',
        amount: 3000,
        paidBy: 'Bob',
        splitMode: 'EVENLY',
        paidFor: [
          { name: 'Alice', value: 1 },
          { name: 'Bob', value: 1 },
          { name: 'Carol', value: 1 },
        ],
        categoryId: 7,
        expenseDate: '2026-12-18',
        notes: 'Afternoon dessert.',
      }),
      '```',
    ].join('\n');

    mocks.requireNimiRuntime.mockResolvedValue({
      ok: true,
      scope: {
        viewKey: 'v1',
        signal: new AbortController().signal,
        features: {} as never,
        client: {
          ai: {
            text: {
              streamTurn: vi.fn().mockResolvedValue({
                cancel: vi.fn().mockResolvedValue(undefined),
                async *[Symbol.asyncIterator]() {
                  yield { type: 'delta', sequence: '1', traceId: 't1', itemIndex: 0, text: aiPayload };
                  yield { type: 'completed', sequence: '2', traceId: 't1', finishReason: 'stop' };
                },
              }),
            },
          },
        } as never,
      },
    });

    render(<App />);
    expect(screen.getAllByTestId('expense-row')).toHaveLength(4);

    fireEvent.click(screen.getByTestId('nimi-spliit-ai-btn'));
    fireEvent.change(screen.getByTestId('nimi-spliit-prompt'), {
      target: { value: 'Bob paid ¥3,000 for Uji Matcha Parfait split evenly' },
    });
    fireEvent.click(screen.getByTestId('nimi-spliit-run-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('nimi-spliit-output')).toHaveTextContent('Uji Matcha Parfait');
    });

    const applyBtn = screen.getByTestId('nimi-spliit-apply-btn');
    fireEvent.click(applyBtn);

    await waitFor(() => {
      expect(screen.getAllByTestId('expense-row')).toHaveLength(5);
    });
    expect(screen.getByText('Uji Matcha Parfait')).toBeInTheDocument();
  });

  it('settles all balances to zero when Mark as paid is clicked for suggested reimbursements', () => {
    render(<App />);
    fireEvent.click(screen.getByTestId('tab-balances'));

    let buttons = screen.queryAllByRole('button', { name: /mark as paid/i });
    expect(buttons.length).toBeGreaterThan(0);

    while (buttons.length > 0) {
      fireEvent.click(buttons[0]);
      buttons = screen.queryAllByRole('button', { name: /mark as paid/i });
    }

    expect(screen.getByText(/everyone is completely settled up/i)).toBeInTheDocument();
  });
});
