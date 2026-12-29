import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { User } from '@supabase/supabase-js';
import { useTasks } from '../lib/store';
import type { AppData, Task } from '../types';
import { clearAuthSessionStorage, getSupabaseClient } from './client';
import { syncConfigured } from './config';
import {
  checkPassphraseStrength,
  createVault,
  decryptDocument,
  deriveVaultKey,
  encryptDocument,
  hashEnvelope,
  validateEnvelope,
  type Envelope,
  type VaultMeta,
} from './crypto';
import {
  advanceClock,
  applyTaskToRecord,
  buildSyncDocument,
  cloneRecords,
  materializeRecords,
  mergeRecords,
  mergeTagColors,
  nextClock,
  stableStringify,
  validateSyncDocument,
  type Clock,
  type ClockState,
  type FieldVersion,
  type SyncDocument,
  type TaskRecord,
} from './merge';
import {
  clearSyncKey,
  loadSyncKey,
  loadSyncState,
  saveSyncKey,
  saveSyncState,
  type PersistedSyncState,
} from './storage';

type SyncPhase = 'disabled' | 'signed_out' | 'locked' | 'syncing' | 'synced' | 'error';

export interface SyncContextValue {
  configured: boolean;
  userEmail: string | null;
  userId: string | null;
  phase: SyncPhase;
  unlocked: boolean;
  hasVault: boolean;
  error: string | null;
  lastSyncedAt: number | null;
  busy: boolean;
  signUp(email: string, password: string): Promise<string | null>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  connect(passphrase: string): Promise<void>;
  lock(): Promise<void>;
  syncNow(): Promise<void>;
  deleteCloudData(): Promise<void>;
  clearError(): void;
}

const SyncContext = createContext<SyncContextValue | null>(null);

function createState(userId: string): PersistedSyncState {
  const deviceId = crypto.randomUUID();
  return {
    ownerUserId: userId,
    deviceId,
    clock: { wallMs: Date.now(), counter: 0, deviceId },
    records: Object.create(null) as Record<string, TaskRecord>,
    tagColors: null,
    baseGeneration: 0,
    baseRevision: 0,
    baseHash: null,
    vault: null,
    deletedGeneration: null,
    dirty: false,
    lastSyncedAt: null,
  };
}

interface RpcResponse {
  status?: string;
  found?: boolean;
  deleted?: boolean;
  generation?: number;
  revision?: number;
  hash?: string | null;
  envelope?: unknown;
  history?: Array<{ revision: number; hash: string; parentHash: string | null }>;
  historyComplete?: boolean;
  serverTime?: number;
  message?: string;
  [key: string]: unknown;
}

function unwrapRpc(data: unknown): RpcResponse {
  if (Array.isArray(data)) return (data[0] ?? {}) as RpcResponse;
  return (data ?? {}) as RpcResponse;
}

function statusMessage(response: RpcResponse): string {
  switch (response.status) {
    case 'unauthenticated':
      return 'Your session expired. Sign in again.';
    case 'not_allowed':
      return 'This account is not allowed to sync. Only the owner account can sign in.';
    case 'rate_limited':
      return 'Sync is busy. Wait a moment and try again.';
    case 'maintenance':
      return typeof response.message === 'string' ? response.message : 'Sync is temporarily unavailable.';
    case 'update_required':
      return 'This app version is too old to sync. Update the app and try again.';
    case 'deleted':
      return 'Cloud sync data was deleted. Connect again to create a new sync.';
    case 'stale_generation':
      return 'Sync state changed on another device. Lock and reconnect.';
    case 'rollback_detected':
      return 'Remote sync state went backwards. Local data was preserved.';
    case 'vault_mismatch':
      return 'This account is already synced with a different passphrase vault.';
    case 'reset_required':
      return 'Cloud sync needs an explicit reset.';
    case 'config_missing':
      return 'Sync is not configured on the server.';
    case 'invalid_input':
      return 'The sync request was rejected.';
    default:
      return 'Sync failed. Local data was preserved.';
  }
}

function recordsEqual(a: Record<string, TaskRecord>, b: Record<string, TaskRecord>): boolean {
  return stableStringify(a) === stableStringify(b);
}

function verifyHistory(response: RpcResponse, baseRevision: number, baseHash: string | null): void {
  if (response.historyComplete === false) {
    throw new Error('Remote history is incomplete. Export a local backup and reset sync.');
  }
  const history = response.history ?? [];
  let previousHash = baseHash;
  let expectedRevision = baseRevision + 1;
  for (const entry of history) {
    if (entry.revision !== expectedRevision) {
      throw new Error('Remote history is invalid. Local data was preserved.');
    }
    if (expectedRevision > 1 && entry.parentHash !== previousHash) {
      throw new Error('Remote history does not match local state. Local data was preserved.');
    }
    if (expectedRevision === 1 && entry.parentHash !== null) {
      throw new Error('Remote history has an invalid root.');
    }
    previousHash = entry.hash;
    expectedRevision += 1;
  }
  if ((response.revision ?? 0) >= baseRevision + 1) {
    if (expectedRevision - 1 !== response.revision || previousHash !== response.hash) {
      throw new Error('Remote history does not match the current document.');
    }
  }
}

function expectedParentHash(
  response: RpcResponse,
  baseRevision: number,
  baseHash: string | null,
): string | null {
  if ((response.revision ?? 0) <= 1) return null;
  const history = response.history ?? [];
  const parentRevision = (response.revision ?? 1) - 1;
  if (parentRevision === baseRevision && baseRevision > 0) return baseHash;
  const match = history.find((entry) => entry.revision === parentRevision);
  return match?.hash ?? null;
}

function verifyDecryptedDocument(
  response: RpcResponse,
  document: SyncDocument,
  baseRevision: number,
  baseHash: string | null,
): void {
  const revision = response.revision ?? 0;
  if (document.lineage.parentRevision !== Math.max(0, revision - 1)) {
    throw new Error('Encrypted lineage does not match server revision. Local data was preserved.');
  }
  const parentHash = expectedParentHash(response, baseRevision, baseHash);
  if (revision > 1 && parentHash !== null && document.lineage.parentHash !== parentHash) {
    throw new Error('Encrypted lineage does not match server history. Local data was preserved.');
  }
  if (revision === 1 && document.lineage.parentHash !== null) {
    throw new Error('Encrypted lineage root is invalid.');
  }
}

function envelopeArgs(envelope: Envelope) {
  return {
    p_format: envelope.format,
    p_schema: envelope.schema,
    p_vault_id: envelope.vaultId,
    p_kdf_alg: envelope.kdf.alg,
    p_kdf_iterations: envelope.kdf.iterations,
    p_kdf_salt: envelope.kdf.salt,
    p_cipher_alg: envelope.cipher.alg,
    p_iv: envelope.cipher.iv,
    p_ciphertext: envelope.cipher.ciphertext,
  };
}

function vaultMetaFromEnvelope(envelope: Envelope): VaultMeta {
  return { vaultId: envelope.vaultId, kdf: { ...envelope.kdf } };
}

async function documentFromResponse(
  response: RpcResponse,
  key: CryptoKey,
  userId: string,
  baseRevision: number,
  baseHash: string | null,
): Promise<{ envelope: Envelope; document: SyncDocument }> {
  const envelope = validateEnvelope(response.envelope);
  const verifiedHash = await hashEnvelope(envelope);
  if (verifiedHash !== response.hash) {
    throw new Error('Remote document hash mismatch. Local data was preserved.');
  }
  const decrypted = await decryptDocument<unknown>(envelope, key, userId);
  const document = validateSyncDocument(decrypted);
  verifyDecryptedDocument(response, document, baseRevision, baseHash);
  return { envelope, document };
}

function diffRecordsFromData(
  baseRecords: Record<string, TaskRecord>,
  data: AppData,
  next: () => Clock,
  deleteMissing: boolean,
): { records: Record<string, TaskRecord>; changed: boolean } {
  const records = cloneRecords(baseRecords);
  let changed = false;
  const currentIds = new Set<string>();
  for (const task of data.tasks) {
    currentIds.add(task.id);
    const previous = records[task.id];
    const updated = applyTaskToRecord(previous, task, next);
    if (updated && updated !== previous) {
      records[task.id] = updated;
      changed = true;
    }
  }
  if (deleteMissing) {
    for (const [id, record] of Object.entries(records)) {
      if (currentIds.has(id) || record.deleted.value) continue;
      records[id] = { ...record, deleted: { value: true, clock: next() } };
      changed = true;
    }
  }
  return { records, changed };
}

function recordsFromLocalTasks(tasks: Task[], next: () => Clock): Record<string, TaskRecord> {
  const records: Record<string, TaskRecord> = Object.create(null) as Record<string, TaskRecord>;
  for (const task of tasks) {
    const created = applyTaskToRecord(undefined, task, next);
    if (created) records[task.id] = created;
  }
  return records;
}

function sameAppData(a: AppData, b: AppData): boolean {
  const sortTasks = (tasks: Task[]) => [...tasks].sort((x, y) => x.id.localeCompare(y.id));
  return (
    stableStringify(sortTasks(a.tasks)) === stableStringify(sortTasks(b.tasks)) &&
    stableStringify(a.tagColors ?? {}) === stableStringify(b.tagColors ?? {})
  );
}

function reconcileTagColors(
  existing: FieldVersion<Record<string, number>> | null,
  data: AppData,
  next: () => Clock,
): { tagColors: FieldVersion<Record<string, number>>; changed: boolean } {
  const current = data.tagColors ?? {};
  if (!existing) {
    return { tagColors: { value: { ...current }, clock: next() }, changed: true };
  }
  if (stableStringify(existing.value) === stableStringify(current)) {
    return { tagColors: existing, changed: false };
  }
  return { tagColors: { value: { ...current }, clock: next() }, changed: true };
}

function emptyTagColors(clock: Clock): FieldVersion<Record<string, number>> {
  return { value: {}, clock };
}

async function callRpc(name: string, args: Record<string, unknown>): Promise<RpcResponse> {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Sync is not configured.');
  const { data: response, error } = await supabase.rpc(name, args);
  if (error) throw new Error('Sync request failed. Check your connection and try again.');
  return unwrapRpc(response);
}

export function SyncProvider({ children }: { children: ReactNode }) {
  const { data, replaceData } = useTasks();
  const dataRef = useRef(data);
  const replaceDataRef = useRef(replaceData);
  useEffect(() => {
    dataRef.current = data;
  }, [data]);
  useEffect(() => {
    replaceDataRef.current = replaceData;
  }, [replaceData]);

  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [phase, setPhase] = useState<SyncPhase>(syncConfigured ? 'signed_out' : 'disabled');
  const [unlocked, setUnlocked] = useState(false);
  const [hasVault, setHasVault] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const userIdRef = useRef<string | null>(null);
  const stateRef = useRef<PersistedSyncState | null>(null);
  const keyRef = useRef<CryptoKey | null>(null);
  const unlockedRef = useRef(false);
  const busyRef = useRef(false);
  const skipLocalDiffRef = useRef(false);
  const syncPromiseRef = useRef<Promise<void> | null>(null);
  const followUpSyncRef = useRef(false);
  const showSyncingTimerRef = useRef<number | null>(null);

  const setUnlockedState = useCallback((value: boolean) => {
    unlockedRef.current = value;
    setUnlocked(value);
  }, []);

  const resetSessionState = useCallback(() => {
    keyRef.current = null;
    stateRef.current = null;
    skipLocalDiffRef.current = false;
    setUnlockedState(false);
    setHasVault(false);
    setLastSyncedAt(null);
  }, [setUnlockedState]);

  const handleUser = useCallback(
    async (user: User | null) => {
      const nextUserId = user?.id ?? null;
      if (nextUserId === userIdRef.current) {
        if (user) setUserEmail(user.email ?? null);
        return;
      }
      userIdRef.current = nextUserId;
      setUserId(nextUserId);
      setUserEmail(user?.email ?? null);
      setError(null);
      resetSessionState();
      if (!syncConfigured) {
        setPhase('disabled');
        return;
      }
      if (!nextUserId) {
        setPhase('signed_out');
        return;
      }
      try {
        const state = await loadSyncState(nextUserId);
        if (userIdRef.current !== nextUserId) return;
        stateRef.current = state;
        setHasVault(Boolean(state?.vault));
        setLastSyncedAt(state?.lastSyncedAt ?? null);
        if (state?.vault) {
          let storedKey: CryptoKey | null = null;
          try {
            storedKey = await loadSyncKey(nextUserId);
          } catch {
            storedKey = null;
          }
          if (userIdRef.current !== nextUserId) return;
          if (storedKey) {
            keyRef.current = storedKey;
            setUnlockedState(true);
            setPhase('synced');
            return;
          }
        }
        setPhase('locked');
      } catch {
        setError('Could not load local sync state.');
        setPhase('error');
      }
    },
    [resetSessionState],
  );

  useEffect(() => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setPhase('disabled');
      return;
    }
    let active = true;
    void supabase.auth.getSession().then(({ data: sessionData }) => {
      if (!active) return;
      void handleUser(sessionData.session?.user ?? null);
    });
    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      void handleUser(session?.user ?? null);
    });
    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [handleUser]);

  const persistState = useCallback(async (state: PersistedSyncState) => {
    stateRef.current = state;
    await saveSyncState(state);
  }, []);

  const applyData = useCallback((next: AppData) => {
    if (!sameAppData(dataRef.current, next)) {
      dataRef.current = next;
      replaceDataRef.current(next);
    }
  }, []);

  const startSyncingIndicator = useCallback(() => {
    if (showSyncingTimerRef.current !== null) {
      window.clearTimeout(showSyncingTimerRef.current);
    }
    showSyncingTimerRef.current = window.setTimeout(() => {
      showSyncingTimerRef.current = null;
      setPhase('syncing');
    }, 300);
  }, []);

  const finishSyncingIndicator = useCallback((next: SyncPhase) => {
    if (showSyncingTimerRef.current !== null) {
      window.clearTimeout(showSyncingTimerRef.current);
      showSyncingTimerRef.current = null;
    }
    setPhase(next);
  }, []);

  useEffect(
    () => () => {
      if (showSyncingTimerRef.current !== null) {
        window.clearTimeout(showSyncingTimerRef.current);
      }
    },
    [],
  );

  const performSync = useCallback(async (): Promise<void> => {
    if (syncPromiseRef.current) return syncPromiseRef.current;
    const currentUserId = userIdRef.current;
    const key = keyRef.current;
    const initial = stateRef.current;
    if (!currentUserId || !key || !initial?.vault) {
      throw new Error('Sync is locked. Enter your sync passphrase first.');
    }

    const run = (async () => {
      startSyncingIndicator();
      setError(null);
      const state = structuredClone(initial) as PersistedSyncState;
      const next = () => nextClock(state.clock as ClockState);
      const vault = state.vault as VaultMeta;

      let localRecords: Record<string, TaskRecord>;
      let changedLocal = false;
      let localTagColors: FieldVersion<Record<string, number>>;
      if (skipLocalDiffRef.current) {
        skipLocalDiffRef.current = false;
        localRecords = cloneRecords(state.records);
      } else {
        const diff = diffRecordsFromData(
          state.records,
          dataRef.current,
          next,
          state.baseGeneration > 0 || state.baseRevision > 0 || state.dirty,
        );
        localRecords = diff.records;
        changedLocal = diff.changed;
      }
      const localTagDelta = reconcileTagColors(state.tagColors, dataRef.current, next);
      localTagColors = localTagDelta.tagColors;
      changedLocal = changedLocal || localTagDelta.changed;

      const get = await callRpc('get_sync_state', {
        p_client_schema: 1,
        p_generation: state.baseGeneration,
        p_since_revision: state.baseRevision,
      });

      if (get.deleted || get.status === 'deleted') {
        throw new Error(statusMessage({ ...get, status: 'deleted' }));
      }
      if (get.status && !['ok', 'conflict'].includes(get.status)) {
        throw new Error(statusMessage(get));
      }

      let remoteDocument: SyncDocument | null = null;
      let generation = state.baseGeneration;
      let baseRevision = state.baseRevision;
      let baseHash = state.baseHash;
      let remoteExists = false;

      if (get.found) {
        if (get.generation === undefined || get.revision === undefined) {
          throw new Error('Remote response was incomplete.');
        }
        if (state.baseGeneration > 0 && get.generation !== state.baseGeneration) {
          throw new Error(statusMessage({ status: 'stale_generation' }));
        }
        if (get.revision < baseRevision) {
          throw new Error(statusMessage({ status: 'rollback_detected' }));
        }
        if (get.revision === baseRevision && baseRevision > 0 && get.hash !== baseHash) {
          throw new Error(statusMessage({ status: 'rollback_detected' }));
        }
        const verifyBaseRevision = state.baseGeneration === get.generation ? baseRevision : 0;
        const verifyBaseHash = state.baseGeneration === get.generation ? baseHash : null;
        if (get.revision > verifyBaseRevision) {
          verifyHistory(get, verifyBaseRevision, verifyBaseHash);
        }
        const result = await documentFromResponse(
          get,
          key,
          currentUserId,
          verifyBaseRevision,
          verifyBaseHash,
        );
        remoteDocument = result.document;
        generation = get.generation ?? generation;
        baseRevision = get.revision ?? baseRevision;
        baseHash = get.hash ?? baseHash;
        remoteExists = true;
        // Re-read local data after the network round-trip so edits made while the
        // request was in flight are not overwritten by a stale snapshot.
        if (state.baseGeneration > 0 && state.baseGeneration === get.generation) {
          const refreshed = diffRecordsFromData(state.records, dataRef.current, next, true);
          localRecords = refreshed.records;
          changedLocal = changedLocal || refreshed.changed;
          const refreshedColors = reconcileTagColors(state.tagColors, dataRef.current, next);
          localTagColors = refreshedColors.tagColors;
          changedLocal = changedLocal || refreshedColors.changed;
        } else if (state.tagColors === null) {
          localTagColors =
            Object.keys(dataRef.current.tagColors ?? {}).length > 0
              ? { value: { ...dataRef.current.tagColors }, clock: next() }
              : remoteDocument.tagColors;
        }
        localRecords = mergeRecords(localRecords, remoteDocument.records);
        localTagColors = mergeTagColors(localTagColors, remoteDocument.tagColors);
      } else {
        if (state.baseGeneration > 0 || state.baseRevision > 0) {
          throw new Error(statusMessage({ status: 'reset_required' }));
        }
        generation = 1;
        baseRevision = 0;
        baseHash = null;
      }

      const dirty =
        changedLocal ||
        state.dirty ||
        !remoteDocument ||
        !recordsEqual(localRecords, remoteDocument.records) ||
        stableStringify(localTagColors.value) !== stableStringify(remoteDocument.tagColors.value);
      const dataSnapshot = dataRef.current;

      if (remoteExists && !dirty) {
        const previousSyncedAt = state.lastSyncedAt;
        const remoteAdvanced = (get.revision ?? 0) > state.baseRevision;
        state.records = localRecords;
        state.tagColors = localTagColors;
        state.baseGeneration = generation;
        state.baseRevision = baseRevision;
        state.baseHash = baseHash;
        state.dirty = false;
        state.lastSyncedAt =
          previousSyncedAt === null || remoteAdvanced ? Date.now() : previousSyncedAt;
        advanceClock(state.clock, {
          wallMs: get.serverTime ?? Date.now(),
          counter: 0,
          deviceId: state.clock.deviceId,
        });
        await persistState(state);
        const materialized = materializeRecords(localRecords, localTagColors.value);
        if (dataRef.current !== dataSnapshot) {
          followUpSyncRef.current = true;
        } else {
          applyData(materialized);
        }
        setLastSyncedAt(state.lastSyncedAt);
        finishSyncingIndicator('synced');
        return;
      }

      let attempts = 0;
      while (attempts < 3) {
        attempts += 1;
        const parentRevision = remoteExists ? baseRevision : 0;
        const parentHash = remoteExists ? baseHash : null;
        const currentGeneration = remoteExists ? generation : 1;
        const document = buildSyncDocument(
          localRecords,
          { parentRevision, parentHash },
          localTagColors,
        );
        const envelope = await encryptDocument(document, key, vault, currentUserId);
        const response = await callRpc('commit_sync_state', {
          p_client_schema: 1,
          p_generation: currentGeneration,
          p_base_revision: parentRevision,
          ...envelopeArgs(envelope),
        });

        if (response.status === 'ok') {
          if (response.revision !== parentRevision + 1) {
            throw new Error('Server revision mismatch. Local data was preserved.');
          }
          const expectedHash = await hashEnvelope(envelope);
          if (response.hash !== expectedHash) {
            throw new Error('Server hash mismatch. Local data was preserved.');
          }
          state.records = localRecords;
          state.tagColors = localTagColors;
          state.baseGeneration = response.generation ?? currentGeneration;
          state.baseRevision = response.revision ?? 1;
          state.baseHash = response.hash ?? null;
          state.dirty = false;
          state.lastSyncedAt = Date.now();
          advanceClock(state.clock, {
            wallMs: response.serverTime ?? Date.now(),
            counter: 0,
            deviceId: state.clock.deviceId,
          });
          await persistState(state);
          const materialized = materializeRecords(localRecords, localTagColors.value);
          if (dataRef.current !== dataSnapshot) {
            // A local edit landed while the commit was in flight; keep the newer UI
            // state and schedule a follow-up sync instead of rolling it back.
            followUpSyncRef.current = true;
          } else {
            applyData(materialized);
          }
          setLastSyncedAt(state.lastSyncedAt);
          finishSyncingIndicator('synced');
          return;
        }

        if (response.status === 'conflict' && attempts < 3) {
          if (response.generation !== currentGeneration) {
            throw new Error(statusMessage({ status: 'stale_generation' }));
          }
          verifyHistory(response, baseRevision, baseHash);
          const conflict = await documentFromResponse(
            response,
            key,
            currentUserId,
            baseRevision,
            baseHash,
          );
          localRecords = mergeRecords(localRecords, conflict.document.records);
          localTagColors = mergeTagColors(localTagColors, conflict.document.tagColors);
          baseRevision = response.revision ?? baseRevision;
          baseHash = response.hash ?? baseHash;
          remoteExists = true;
          continue;
        }

        throw new Error(statusMessage(response));
      }
      throw new Error('Sync conflict could not be resolved. Local data was preserved.');
    })();

    const wrapped = (async () => {
      try {
        await run;
      } catch (caught) {
        const message =
          caught instanceof Error ? caught.message : 'Sync failed. Local data was preserved.';
        setError(message);
        finishSyncingIndicator('error');
        throw caught;
      } finally {
        syncPromiseRef.current = null;
        if (followUpSyncRef.current) {
          followUpSyncRef.current = false;
          if (unlockedRef.current && userIdRef.current) {
            window.setTimeout(() => {
              void performSync().catch(() => undefined);
            }, 250);
          }
        }
      }
    })();
    syncPromiseRef.current = wrapped;
    return wrapped;
  }, [applyData, finishSyncingIndicator, persistState, startSyncingIndicator]);

  const syncNow = useCallback(async () => {
    if (busyRef.current) return;
    try {
      await performSync();
    } catch {
      // performSync already set a safe user-facing error.
    }
  }, [performSync]);

  // Debounced auto-sync after local edits while unlocked. Do not depend on phase:
  // syncing changes phase, which would otherwise schedule an endless sync loop.
  useEffect(() => {
    if (!syncConfigured || !unlocked || !userId) return;
    const timer = window.setTimeout(() => {
      void syncNow();
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [data, syncNow, unlocked, userId]);

  // Auto-unlocked sessions sync on open/close, every minute while open, and when
  // returning online/focused or backgrounding the app.
  useEffect(() => {
    if (!syncConfigured || !unlocked || !userId) return;
    void syncNow();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void syncNow();
    }, 60_000);
    const syncWhenActive = () => {
      if (document.visibilityState === 'visible') void syncNow();
    };
    const syncWhenClosing = () => {
      void syncNow();
    };
    const handleVisibilityChange = () => {
      void syncNow();
    };
    window.addEventListener('focus', syncWhenActive);
    window.addEventListener('online', syncWhenActive);
    window.addEventListener('pageshow', syncWhenActive);
    window.addEventListener('pagehide', syncWhenClosing);
    window.addEventListener('beforeunload', syncWhenClosing);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncWhenActive);
      window.removeEventListener('online', syncWhenActive);
      window.removeEventListener('pageshow', syncWhenActive);
      window.removeEventListener('pagehide', syncWhenClosing);
      window.removeEventListener('beforeunload', syncWhenClosing);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [syncNow, unlocked, userId]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const supabase = getSupabaseClient();
      if (!supabase) throw new Error('Sync is not configured.');
      setBusy(true);
      setError(null);
      try {
        const { data: result, error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (authError || !result.user) {
          throw new Error('Sign in failed. Check your email and password.');
        }
        await handleUser(result.user);
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : 'Sign in failed.';
        setError(message);
        throw caught;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [handleUser],
  );

  const signUp = useCallback(
    async (email: string, password: string): Promise<string | null> => {
      const supabase = getSupabaseClient();
      if (!supabase) throw new Error('Sync is not configured.');
      setBusy(true);
      setError(null);
      try {
        const { data: result, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (authError) throw new Error(authError.message || 'Could not create account.');
        if (!result.session || !result.user) {
          return 'Check your email to confirm your account, then sign in.';
        }
        await handleUser(result.user);
        return null;
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : 'Could not create account.';
        setError(message);
        throw caught;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [handleUser],
  );

  const signOut = useCallback(async () => {
    const currentUserId = userIdRef.current;
    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        await supabase.auth.signOut({ scope: 'local' });
      } catch {
        // Local cleanup below is authoritative.
      }
    }
    clearAuthSessionStorage();
    if (currentUserId) {
      try {
        await clearSyncKey(currentUserId);
      } catch {
        // The in-memory key is still cleared below.
      }
    }
    userIdRef.current = null;
    resetSessionState();
    setUserId(null);
    setUserEmail(null);
    setError(null);
    setPhase(syncConfigured ? 'signed_out' : 'disabled');
  }, [resetSessionState]);

  const connect = useCallback(
    async (passphrase: string) => {
      const supabase = getSupabaseClient();
      const currentUserId = userIdRef.current;
      if (!supabase || !currentUserId) throw new Error('Sign in first.');
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setError(null);
      try {
        const state = stateRef.current
          ? (structuredClone(stateRef.current) as PersistedSyncState)
          : createState(currentUserId);
        const next = () => nextClock(state.clock as ClockState);

        const get = await callRpc('get_sync_state', {
          p_client_schema: 1,
          p_generation: state.baseGeneration,
          p_since_revision: state.baseRevision,
        });
        if (get.status && !['ok', 'conflict'].includes(get.status)) {
          throw new Error(statusMessage(get));
        }

        if (get.deleted || get.status === 'deleted') {
          const strengthError = checkPassphraseStrength(passphrase);
          if (strengthError) throw new Error(strengthError);
          const vault = createVault();
          const key = await deriveVaultKey(passphrase, vault.kdf.salt, vault.kdf.iterations);
          const localRecords = recordsFromLocalTasks(dataRef.current.tasks, next);
          const localTagColors = reconcileTagColors(null, dataRef.current, next).tagColors;
          const document = buildSyncDocument(
            localRecords,
            { parentRevision: 0, parentHash: null },
            localTagColors,
          );
          const envelope = await encryptDocument(document, key, vault, currentUserId);
          const response = await callRpc('reset_sync_state', {
            p_client_schema: 1,
            p_generation: get.generation ?? 1,
            ...envelopeArgs(envelope),
          });
          if (response.status !== 'ok') throw new Error(statusMessage(response));
          const expectedHash = await hashEnvelope(envelope);
          if (response.hash !== expectedHash) throw new Error('Server hash mismatch. Local data was preserved.');
          state.vault = vault;
          state.records = localRecords;
          state.tagColors = localTagColors;
          state.baseGeneration = response.generation ?? 1;
          state.baseRevision = response.revision ?? 1;
          state.baseHash = response.hash ?? null;
          state.dirty = false;
          state.deletedGeneration = null;
          state.lastSyncedAt = Date.now();
          advanceClock(state.clock, {
            wallMs: response.serverTime ?? Date.now(),
            counter: 0,
            deviceId: state.clock.deviceId,
          });
          keyRef.current = key;
          await saveSyncKey(currentUserId, key);
          await persistState(state);
          setUnlockedState(true);
          setHasVault(true);
          setLastSyncedAt(state.lastSyncedAt);
          applyData(materializeRecords(localRecords, localTagColors.value));
          setPhase('synced');
          return;
        }

        if (get.found) {
          if (get.generation === undefined || get.revision === undefined || !get.envelope) {
            throw new Error('Remote response was incomplete.');
          }
          if (state.baseGeneration > 0 && get.generation !== state.baseGeneration) {
            throw new Error(statusMessage({ status: 'stale_generation' }));
          }
          if (get.revision < state.baseRevision) {
            throw new Error(statusMessage({ status: 'rollback_detected' }));
          }
          const verifyBaseRevision =
            state.baseGeneration === get.generation ? state.baseRevision : 0;
          const verifyBaseHash = state.baseGeneration === get.generation ? state.baseHash : null;
          if (get.revision > verifyBaseRevision) {
            verifyHistory(get, verifyBaseRevision, verifyBaseHash);
          }
          const remoteEnvelope = validateEnvelope(get.envelope);
          if (
            state.vault &&
            state.baseRevision > 0 &&
            state.vault.vaultId !== remoteEnvelope.vaultId
          ) {
            throw new Error(statusMessage({ status: 'vault_mismatch' }));
          }
          const key = await deriveVaultKey(
            passphrase,
            remoteEnvelope.kdf.salt,
            remoteEnvelope.kdf.iterations,
          );
          const remote = await documentFromResponse(
            get,
            key,
            currentUserId,
            verifyBaseRevision,
            verifyBaseHash,
          );

          let localRecords: Record<string, TaskRecord>;
          let changedLocal = false;
          let localTagColors: FieldVersion<Record<string, number>>;
          if (state.baseGeneration === get.generation && state.baseRevision > 0) {
            const diff = diffRecordsFromData(state.records, dataRef.current, next, true);
            localRecords = diff.records;
            changedLocal = diff.changed;
            const tagDelta = reconcileTagColors(state.tagColors, dataRef.current, next);
            localTagColors = tagDelta.tagColors;
            changedLocal = changedLocal || tagDelta.changed;
          } else {
            // First connect to an existing remote vault: keep remote tasks authoritative,
            // add only local tasks whose IDs are not already present remotely.
            const remoteIds = new Set(Object.keys(remote.document.records));
            const localOnly = dataRef.current.tasks.filter((task) => !remoteIds.has(task.id));
            localRecords = recordsFromLocalTasks(localOnly, next);
            changedLocal = localOnly.length > 0;
            if (Object.keys(dataRef.current.tagColors ?? {}).length > 0) {
              localTagColors = reconcileTagColors(null, dataRef.current, next).tagColors;
              changedLocal = true;
            } else {
              localTagColors = remote.document.tagColors;
            }
          }
          const merged = mergeRecords(localRecords, remote.document.records);
          const mergedTagColors = mergeTagColors(localTagColors, remote.document.tagColors);
          const dirty =
            changedLocal ||
            state.dirty ||
            !recordsEqual(merged, remote.document.records) ||
            stableStringify(mergedTagColors.value) !== stableStringify(remote.document.tagColors.value);

          state.vault = vaultMetaFromEnvelope(remoteEnvelope);
          state.records = merged;
          state.tagColors = mergedTagColors;
          state.baseGeneration = get.generation;
          state.baseRevision = get.revision;
          state.baseHash = get.hash ?? null;
          state.dirty = dirty;
          state.deletedGeneration = null;
          advanceClock(state.clock, {
            wallMs: get.serverTime ?? Date.now(),
            counter: 0,
            deviceId: state.clock.deviceId,
          });
          keyRef.current = key;
          await saveSyncKey(currentUserId, key);
          await persistState(state);
          setUnlockedState(true);
          setHasVault(true);
          setLastSyncedAt(state.lastSyncedAt);
          applyData(materializeRecords(merged, mergedTagColors.value));
          skipLocalDiffRef.current = true;
          if (dirty) {
            await performSync();
          } else {
            setPhase('synced');
          }
          return;
        }

        // No remote state yet: create a new vault unless one already exists locally.
        let vault: VaultMeta;
        let key: CryptoKey;
        if (state.vault) {
          vault = state.vault;
          key = await deriveVaultKey(passphrase, vault.kdf.salt, vault.kdf.iterations);
        } else {
          const strengthError = checkPassphraseStrength(passphrase);
          if (strengthError) throw new Error(strengthError);
          vault = createVault();
          key = await deriveVaultKey(passphrase, vault.kdf.salt, vault.kdf.iterations);
        }
        const localRecords = recordsFromLocalTasks(dataRef.current.tasks, next);
        const localTagColors = reconcileTagColors(state.tagColors, dataRef.current, next).tagColors;
        const localDocTagColors = localTagColors ?? emptyTagColors(next());
        state.vault = vault;
        state.records = localRecords;
        state.tagColors = localDocTagColors;
        state.baseGeneration = 0;
        state.baseRevision = 0;
        state.baseHash = null;
        state.dirty = true;
        state.deletedGeneration = null;
        keyRef.current = key;
        await saveSyncKey(currentUserId, key);
        await persistState(state);
        setUnlockedState(true);
        setHasVault(true);
        applyData(materializeRecords(localRecords, localDocTagColors.value));
        skipLocalDiffRef.current = true;
        await performSync();
      } catch (caught) {
        const message =
          caught instanceof Error ? caught.message : 'Could not start sync. Local data was preserved.';
        setError(message);
        setPhase(keyRef.current ? 'error' : 'locked');
        throw caught;
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [applyData, performSync, persistState, setUnlockedState],
  );

  const lock = useCallback(async () => {
    const currentUserId = userIdRef.current;
    keyRef.current = null;
    skipLocalDiffRef.current = false;
    setUnlockedState(false);
    setPhase('locked');
    setError(null);
    if (currentUserId) {
      try {
        await clearSyncKey(currentUserId);
      } catch {
        // The in-memory key is still cleared.
      }
    }
  }, [setUnlockedState]);

  const deleteCloudData = useCallback(async () => {
    if (!userIdRef.current || !keyRef.current) throw new Error('Unlock sync first.');
    setBusy(true);
    setError(null);
    try {
      const response = await callRpc('delete_my_sync_data', { p_client_schema: 1 });
      if (response.deleted === false) {
        throw new Error('No cloud sync data was found.');
      }
      if (
        response.status &&
        !['ok', 'deleted'].includes(response.status)
      ) {
        throw new Error(statusMessage(response));
      }
      const state = stateRef.current
        ? (structuredClone(stateRef.current) as PersistedSyncState)
        : createState(userIdRef.current);
      state.vault = null;
      state.records = Object.create(null) as Record<string, TaskRecord>;
      state.baseGeneration = 0;
      state.baseRevision = 0;
      state.baseHash = null;
      state.dirty = false;
      state.deletedGeneration = response.generation ?? null;
      state.lastSyncedAt = null;
      keyRef.current = null;
      await clearSyncKey(userIdRef.current);
      await persistState(state);
      setUnlockedState(false);
      setHasVault(false);
      setLastSyncedAt(null);
      setPhase('locked');
      setError('Cloud sync data was deleted. Local tasks were kept. Connect again with a new passphrase to start a new sync.');
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : 'Could not delete cloud data.';
      setError(message);
      setPhase('error');
      throw caught;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [persistState, setUnlockedState]);

  const value = useMemo<SyncContextValue>(
    () => ({
      configured: syncConfigured,
      userEmail,
      userId,
      phase,
      unlocked,
      hasVault,
      error,
      lastSyncedAt,
      busy,
      signUp,
      signIn,
      signOut,
      connect,
      lock,
      syncNow,
      deleteCloudData,
      clearError: () => setError(null),
    }),
    [
      userEmail,
      userId,
      phase,
      unlocked,
      hasVault,
      error,
      lastSyncedAt,
      busy,
      signUp,
      signIn,
      signOut,
      connect,
      lock,
      syncNow,
      deleteCloudData,
    ],
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncContextValue {
  const context = useContext(SyncContext);
  if (!context) throw new Error('useSync must be used within SyncProvider');
  return context;
}
