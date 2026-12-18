import {
  getNimiShell,
  isNimiConnectionRequiredResult,
  isNimiSlotReady,
  requireNimiRuntime,
  waitForNimiShell,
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
 * declared `assistant` slot. Aborts cleanly on both caller signal AND scope.signal.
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
    return aborted
      ? { status: 'canceled', text: fullText }
      : { status: 'completed', text: fullText };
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
  /** Called on scope loss (including transient disconnect) ONLY to cancel in-flight AI work. */
  onAbortInFlightWork: () => void;
  /** Called ONLY on genuine revocation or explicit sign-out (never transient disconnect). */
  onAccountSessionCleared?: () => void;
}

/**
 * Passively attaches lifecycle listeners to the single sibling `<nimi-shell>`.
 * NEVER calls `requireNimiRuntime` on startup, NEVER clears local user groups/expenses
 * on transient disconnect (`nimi:scope-change({ scope: null, retained: true })`).
 */
export function attachPassiveNimiLifecycle(callbacks: NimiLifecycleCallbacks): () => void {
  let disposed = false;
  let boundShell: NimiShellElement | null = null;

  const onScopeChange = (event: Event) => {
    const detail = (
      event as CustomEvent<{
        scope: unknown | null;
        retained?: boolean;
        reason?: string;
      }>
    ).detail;
    if (!detail || detail.scope === null) {
      callbacks.onAbortInFlightWork();
      if (
        detail?.retained === false &&
        (detail.reason === 'signed-out' || detail.reason === 'revoked')
      ) {
        callbacks.onAccountSessionCleared?.();
      }
    }
  };

  const onDisconnected = (event: Event) => {
    const detail = (
      event as CustomEvent<{ manual?: boolean; retained?: boolean }>
    ).detail;
    callbacks.onAbortInFlightWork();
    if (detail?.retained === false && detail?.manual === true) {
      callbacks.onAccountSessionCleared?.();
    }
  };

  const onRevoked = () => {
    callbacks.onAbortInFlightWork();
    callbacks.onAccountSessionCleared?.();
  };

  const bind = (shell: NimiShellElement) => {
    if (disposed || boundShell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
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
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
