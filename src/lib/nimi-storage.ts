import { isNimiConnectionRequiredResult, requireNimiRuntime } from '@nimiplatform/app-shell';
import { deserializeGroups, filterRealGroups, serializeGroups } from './store';
import type { Group } from './types';

export const NIMI_PC_GROUPS_PATH = 'spliit/v1/groups.json';

/**
 * Carrier-neutral not-found check covering gRPC / remote storage error codes AND
 * live Electron Runtime BridgeError objects (`code: 'not-found'`, `message: 'not-found'`,
 * with no HTTP `.status` field).
 */
export function isNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as {
    code?: unknown;
    reasonCode?: unknown;
    message?: unknown;
    details?: { code?: unknown; reasonCode?: unknown };
  };
  const candidates = [
    record.code,
    record.reasonCode,
    record.details?.code,
    record.details?.reasonCode,
  ]
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.toLowerCase());

  if (
    candidates.some(
      (c) =>
        c === 'not-found' ||
        c === 'not_found' ||
        c === 'app_storage_not_found' ||
        c === 'enoent',
    )
  ) {
    return true;
  }

  const message = typeof record.message === 'string' ? record.message.toLowerCase() : '';
  return (
    message === 'not-found' ||
    message.includes('not-found') ||
    message.includes('app_storage_not_found')
  );
}

export type NimiSaveResult =
  | { status: 'saved'; sizeBytes: number; savedAt: string; savedCount: number }
  | { status: 'blocked-demo'; message: string }
  | { status: 'connection-required' };

export type NimiLoadResult =
  | { status: 'loaded'; groups: Group[]; savedAt?: string }
  | { status: 'not-found' }
  | { status: 'connection-required' };

/**
 * Uploads ONLY real (non-demo) groups to Nimi PC private storage.
 * Fails closed before requesting runtime access when only demo groups exist.
 */
export async function saveGroupsToNimiPc(groups: Group[]): Promise<NimiSaveResult> {
  const realGroups = filterRealGroups(groups);
  if (realGroups.length === 0) {
    return {
      status: 'blocked-demo',
      message:
        'Demo preview groups are never uploaded to Nimi PC. Create or connect a real group first.',
    };
  }

  const result = await requireNimiRuntime({
    feature: 'Save Spliit Groups to Nimi PC',
    action: 'storage',
  });
  if (isNimiConnectionRequiredResult(result)) {
    return { status: 'connection-required' };
  }
  const savedAt = new Date().toISOString();
  const rawPayload = {
    schema: 'spliit/v1',
    ownerViewKey: result.scope.viewKey,
    savedAt,
    groups: serializeGroups(realGroups),
  };
  const normalized = JSON.parse(JSON.stringify(rawPayload));
  const doc = await result.scope.client.storage.writeJson(NIMI_PC_GROUPS_PATH, normalized);
  return {
    status: 'saved',
    sizeBytes: doc.sizeBytes,
    savedAt,
    savedCount: realGroups.length,
  };
}

export async function loadGroupsFromNimiPc(): Promise<NimiLoadResult> {
  const result = await requireNimiRuntime({
    feature: 'Load Spliit Groups from Nimi PC',
    action: 'storage',
  });
  if (isNimiConnectionRequiredResult(result)) {
    return { status: 'connection-required' };
  }
  try {
    const doc = await result.scope.client.storage.readJson(NIMI_PC_GROUPS_PATH);
    const value = doc?.value;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { status: 'not-found' };
    }
    const record = value as Record<string, unknown>;
    const groups = deserializeGroups(record.groups);
    const realGroups = groups ? filterRealGroups(groups) : [];
    if (realGroups.length === 0) {
      return { status: 'not-found' };
    }
    return {
      status: 'loaded',
      groups: realGroups,
      savedAt: typeof record.savedAt === 'string' ? record.savedAt : undefined,
    };
  } catch (error) {
    if (isNotFoundError(error)) {
      return { status: 'not-found' };
    }
    throw error;
  }
}
