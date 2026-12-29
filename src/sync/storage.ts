import { openDB } from 'idb';
import type { VaultMeta } from './crypto';
import type { ClockState, FieldVersion, TaskRecord } from './merge';

const DB_NAME = 'tasks-ui-sync';
const DB_VERSION = 1;
const STORE = 'workspaces';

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
}

function getDb() {
  return openDB<SyncDbSchema>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE);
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
