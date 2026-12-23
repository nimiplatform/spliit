import {
  getNimiShell,
  isNimiConnectionRequiredResult,
  isNimiSlotReady,
  requireNimiRuntime,
  waitForNimiShell,
  type NimiAppSessionSnapshot,
  type NimiShellElement,
  type NimiShellSlotState,
} from '@nimiplatform/app-shell';
import type {
  NimiDocumentOcr,
  NimiLocalAppArtifactStreamInput,
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
} from '@nimiplatform/sdk/app';

export const SLOT_ASSISTANT = 'assistant';
export const SLOT_OCR = 'ocr';

const CONFIGURED_POSTURES = new Set([
  'local-configured',
  'cloud-configured',
  'external-configured',
]);

export function isSpliitSlotConfigured(slot: NimiShellSlotState | null | undefined): boolean {
  if (!slot) return false;
  if (isNimiSlotReady(slot)) return true;
  return CONFIGURED_POSTURES.has(slot.posture);
}

export interface StreamAssistantOptions {
  feature: string;
  messages: readonly NimiLocalAppTextMessage[];
  signal?: AbortSignal;
  onDelta: (chunk: string, fullText: string) => void;
}

export type StreamAssistantResult =
  | { status: 'completed'; text: string }
  | { status: 'canceled'; text: string }
  | { status: 'connection-required' }
  | { status: 'failed'; message: string; text: string };

/**
 * Streams a text generation turn on demand through Nimi Runtime using the
 * declared `assistant` slot. Aborts cleanly on both caller signal AND scope.signal,
 * and fails explicitly if the stream ends without a `completed` terminal event.
 */
export async function streamAssistantTurn(
  options: StreamAssistantOptions,
): Promise<StreamAssistantResult> {
  const runtime = await requireNimiRuntime({
    feature: options.feature,
    action: 'ai',
    slotId: SLOT_ASSISTANT,
    signal: options.signal,
  });

  if (isNimiConnectionRequiredResult(runtime)) {
    return { status: 'connection-required' };
  }

  const { scope } = runtime;
  if (options.signal?.aborted || scope.signal.aborted) {
    return { status: 'canceled', text: '' };
  }

  let fullText = '';
  let aborted = false;
  const stream = await scope.client.ai.text.streamTurn({
    selection: { slotId: SLOT_ASSISTANT },
    messages: options.messages,
  });

  const cancelStream = () => {
    aborted = true;
    void stream.cancel().catch(() => {});
  };

  options.signal?.addEventListener('abort', cancelStream, { once: true });
  scope.signal.addEventListener('abort', cancelStream, { once: true });

  try {
    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (aborted || options.signal?.aborted || scope.signal.aborted) {
        return { status: 'canceled', text: fullText };
      }
      if (event.type === 'delta' && event.text) {
        fullText += event.text;
        options.onDelta(event.text, fullText);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'AI generation failed'}${hint}`,
          text: fullText,
        };
      } else if (event.type === 'completed') {
        return { status: 'completed', text: fullText };
      }
    }
    if (aborted || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled', text: fullText };
    }
    return {
      status: 'failed',
      message: 'Model stream ended before completing a response.',
      text: fullText,
    };
  } catch (error) {
    if (aborted || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled', text: fullText };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
      text: fullText,
    };
  } finally {
    options.signal?.removeEventListener('abort', cancelStream);
    scope.signal.removeEventListener('abort', cancelStream);
  }
}

export function formatDocumentOcrText(ocr: NimiDocumentOcr | undefined): string {
  if (!ocr || !Array.isArray(ocr.words) || ocr.words.length === 0) return '';
  const lineBuckets = new Map<string, Array<{ x: number; text: string }>>();
  for (const word of ocr.words) {
    if (!word.text || !word.text.trim()) continue;
    const key = `${String(word.blockIndex).padStart(4, '0')}:${String(word.lineIndex).padStart(4, '0')}`;
    const list = lineBuckets.get(key) ?? [];
    list.push({ x: word.box?.x1 ?? 0, text: word.text.trim() });
    lineBuckets.set(key, list);
  }
  const sortedKeys = Array.from(lineBuckets.keys()).sort();
  return sortedKeys
    .map((key) =>
      lineBuckets
        .get(key)!
        .sort((a, b) => a.x - b.x)
        .map((w) => w.text)
        .join(' '),
    )
    .join('\n')
    .trim();
}

const OCR_IMAGE_MIMES = new Set<NimiLocalAppArtifactStreamInput['mimeType']>([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export type ReceiptOcrResult =
  | { status: 'completed'; text: string }
  | { status: 'canceled' }
  | { status: 'connection-required' }
  | { status: 'failed'; message: string };

export async function extractReceiptTextWithOcr(
  file: File,
  signal?: AbortSignal,
): Promise<ReceiptOcrResult> {
  const mimeType = (file.type || 'image/jpeg') as NimiLocalAppArtifactStreamInput['mimeType'];
  if (!OCR_IMAGE_MIMES.has(mimeType)) {
    return {
      status: 'failed',
      message: 'Unsupported receipt format. Please upload a PNG, JPEG, WebP, or GIF image.',
    };
  }

  const runtime = await requireNimiRuntime({
    feature: 'Receipt Scanner',
    action: 'ai',
    slotId: SLOT_OCR,
    signal,
  });

  if (isNimiConnectionRequiredResult(runtime)) {
    return { status: 'connection-required' };
  }

  const { scope } = runtime;
  if (signal?.aborted || scope.signal.aborted) {
    return { status: 'canceled' };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const uploaded = await scope.client.ai.artifacts.uploadStream({
    body: bytes,
    mimeType,
    signal: signal ?? scope.signal,
  });

  const submitted = await scope.client.ai.scenarioJobs.submit(
    {
      type: 'document-ocr',
      imageArtifactId: uploaded.artifactId,
      languages: ['en', 'zh', 'ja'],
    },
    { selection: { slotId: SLOT_OCR } },
  );

  const jobId = submitted.job.jobId;
  const subscription = await scope.client.ai.scenarioJobs.subscribe(jobId);

  let aborted = false;
  const cancelJob = () => {
    aborted = true;
    void subscription.cancel().catch(() => {});
    void scope.client.ai.scenarioJobs.cancel(jobId, 'user-canceled').catch(() => {});
  };

  signal?.addEventListener('abort', cancelJob, { once: true });
  scope.signal.addEventListener('abort', cancelJob, { once: true });

  try {
    let terminalStatus = submitted.job.status;
    if (
      terminalStatus !== 'completed' &&
      terminalStatus !== 'failed' &&
      terminalStatus !== 'canceled' &&
      terminalStatus !== 'timeout'
    ) {
      for await (const event of subscription) {
        if (aborted || signal?.aborted || scope.signal.aborted) {
          return { status: 'canceled' };
        }
        terminalStatus = event.job.status;
        if (
          terminalStatus === 'completed' ||
          terminalStatus === 'failed' ||
          terminalStatus === 'canceled' ||
          terminalStatus === 'timeout'
        ) {
          break;
        }
      }
    }

    if (aborted || signal?.aborted || scope.signal.aborted || terminalStatus === 'canceled') {
      return { status: 'canceled' };
    }
    if (terminalStatus !== 'completed') {
      return {
        status: 'failed',
        message: `Receipt OCR ended with status: ${terminalStatus}`,
      };
    }

    const fetched = await scope.client.ai.scenarioJobs.get(jobId);
    const extracted = formatDocumentOcrText(fetched.documentOcr);
    if (!extracted) {
      return {
        status: 'failed',
        message: 'No readable text was detected on this receipt image.',
      };
    }
    return { status: 'completed', text: extracted };
  } catch (error) {
    if (aborted || signal?.aborted || scope.signal.aborted) {
      return { status: 'canceled' };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
    };
  } finally {
    signal?.removeEventListener('abort', cancelJob);
    scope.signal.removeEventListener('abort', cancelJob);
  }
}

export interface NimiLifecycleCallbacks {
  /** Called on connection drop, revocation, sign-out, or account switch to cancel in-flight AI/OCR work. */
  onAbortInFlightWork: () => void;
  /** Called ONLY on genuine revocation, explicit sign-out, or account switch (NEVER transient disconnect). */
  onAccountSessionCleared?: () => void;
  /** Called when the active stable account view (`snapshot.view?.viewKey ?? null`) switches. */
  onViewKeyChange?: (viewKey: string | null) => void;
}

/**
 * Passively tracks App Shell 0.28.0 session snapshots via `snapshot.revoked` and
 * `snapshot.view?.viewKey`:
 * - NEVER calls `requireNimiRuntime` on startup.
 * - NEVER treats `snapshot.view === null` alone (e.g. `checking` or `unavailable`) as revocation.
 * - Same-view transient disconnect (`view.viewKey` stable, `scope === null`, `revoked === false`)
 *   preserves active groups, expenses, and account storage scope.
 * - Genuine revocation (`snapshot.revoked === true`), true sign-out
 *   (`identity.status === 'signed-out'`), or account switch (`viewKey` changes A -> B)
 *   aborts in-flight AI/OCR work, clears private remote caches, and switches to the
 *   isolated storage scope without deleting any persisted local user groups.
 */
export function attachPassiveNimiLifecycle(callbacks: NimiLifecycleCallbacks): () => void {
  let disposed = false;
  let boundShell: NimiShellElement | null = null;
  let activeViewKey: string | null = null;
  let wasConnected = false;

  const applySnapshot = (snapshot: NimiAppSessionSnapshot) => {
    const nextViewKey = snapshot.view?.viewKey ?? null;
    const isConnected = snapshot.view?.scope !== null && snapshot.view?.scope !== undefined;

    if (snapshot.revoked) {
      const hadView = activeViewKey !== null;
      activeViewKey = null;
      wasConnected = false;
      callbacks.onAbortInFlightWork();
      callbacks.onAccountSessionCleared?.();
      if (hadView) {
        callbacks.onViewKeyChange?.(null);
      }
      return;
    }

    if (activeViewKey !== null && nextViewKey !== activeViewKey) {
      if (nextViewKey !== null) {
        // Account / view switch (A -> B): isolate storage & clear private caches immediately
        activeViewKey = nextViewKey;
        wasConnected = isConnected;
        callbacks.onAbortInFlightWork();
        callbacks.onAccountSessionCleared?.();
        callbacks.onViewKeyChange?.(nextViewKey);
        return;
      }
      // `snapshot.view === null` alone is NOT revocation.
      if (snapshot.identity.status === 'signed-out') {
        activeViewKey = null;
        wasConnected = false;
        callbacks.onAbortInFlightWork();
        callbacks.onAccountSessionCleared?.();
        callbacks.onViewKeyChange?.(null);
      } else if (wasConnected) {
        wasConnected = false;
        callbacks.onAbortInFlightWork();
      }
      return;
    }

    if (activeViewKey === null && nextViewKey !== null) {
      activeViewKey = nextViewKey;
      wasConnected = isConnected;
      callbacks.onViewKeyChange?.(nextViewKey);
      return;
    }

    // Same-view transient disconnect: abort only in-flight network requests, preserve view & drafts
    if (nextViewKey !== null && !isConnected && wasConnected) {
      wasConnected = false;
      callbacks.onAbortInFlightWork();
      return;
    }

    wasConnected = isConnected;
  };

  const onStateChange = (event: Event) => {
    const snapshot = (event as CustomEvent<{ snapshot?: NimiAppSessionSnapshot }>).detail?.snapshot;
    if (snapshot) {
      applySnapshot(snapshot);
    }
  };

  const onReady = (event: Event) => {
    const snapshot =
      (event as CustomEvent<{ snapshot?: NimiAppSessionSnapshot }>).detail?.snapshot ??
      boundShell?.snapshot;
    if (snapshot) {
      applySnapshot(snapshot);
    }
  };

  const bind = (shell: NimiShellElement) => {
    if (disposed || boundShell) return;
    boundShell = shell;
    shell.addEventListener('nimi:state-change', onStateChange);
    shell.addEventListener('nimi:ready', onReady);
    if (shell.snapshot) {
      applySnapshot(shell.snapshot);
    }
  };

  const existing = getNimiShell();
  if (existing) {
    bind(existing);
  } else {
    void waitForNimiShell({ timeoutMs: 8000 })
      .then((shell) => bind(shell))
      .catch(() => {
        // Standalone test or offline environment without custom element upgrade.
      });
  }

  return () => {
    disposed = true;
    if (boundShell) {
      boundShell.removeEventListener('nimi:state-change', onStateChange);
      boundShell.removeEventListener('nimi:ready', onReady);
      boundShell = null;
    }
  };
}
