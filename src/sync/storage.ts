import { openDB } from 'idb';
import type { VaultMeta } from './crypto';
import type { ClockState, FieldVersion, TaskRecord } from './merge';

const DB_NAME = 'tasks-ui-sync';
const DB_VERSION = 2;
const STORE = 'workspaces';
const KEY_STORE = 'keys';

export interface PersistedSyncState {
  ownerUserId: string;
  deviceId: string;
  clock: ClockState;
  records: Record<string, TaskRecord>;
  tagColors: FieldVersion<Record<string, number>> | null;
  baseGeneration: number;
  baseRevision: number;
  baseHash: string | null;
  vault: VaultMeta | null;
  deletedGeneration: number | null;
  dirty: boolean;
  lastSyncedAt: number | null;
}

interface SyncDbSchema {
  workspaces: {
    key: string;
    value: PersistedSyncState;
  };
  keys: {
    key: string;
    value: CryptoKey;
  };
}

function getDb() {
  return openDB<SyncDbSchema>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
      }
      if (!db.objectStoreNames.contains(KEY_STORE)) {
        db.createObjectStore(KEY_STORE);
      }
    },
  });
}

export async function loadSyncState(userId: string): Promise<PersistedSyncState | null> {
  const db = await getDb();
  const state = await db.get(STORE, userId);
  if (!state) return null;
  if (state.ownerUserId !== userId) return null;
  if (!('tagColors' in state)) state.tagColors = null;
  // Records persisted before recurring tasks existed lack the recurrence field.
  const records = state.records as Record<string, TaskRecord> | undefined;
  for (const record of Object.values(records ?? {})) {
    if (!record.recurrence) {
      record.recurrence = { value: null, clock: record.createdAt.clock };
    }
  }
  return state;
}

export async function saveSyncState(state: PersistedSyncState): Promise<void> {
  const db = await getDb();
  await db.put(STORE, state, state.ownerUserId);
}

export async function clearSyncState(userId: string): Promise<void> {
  const db = await getDb();
  await db.delete(STORE, userId);
}

export async function loadSyncKey(userId: string): Promise<CryptoKey | null> {
  const db = await getDb();
  const key = await db.get(KEY_STORE, userId);
  return key ?? null;
}

export async function saveSyncKey(userId: string, key: CryptoKey): Promise<void> {
  const db = await getDb();
  await db.put(KEY_STORE, key, userId);
}

export async function clearSyncKey(userId: string): Promise<void> {
  const db = await getDb();
  await db.delete(KEY_STORE, userId);
}
