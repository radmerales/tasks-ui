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
import { appDataSchema } from './backup';
import { BROADCAST_CHANNEL, LIMITS } from './constants';
import { isValidDateString, todayString } from './dates';
import { createId } from './ids';
import { createSampleData } from './sample-data';
import { createInboxList, sanitizeData, validateListName } from './selectors';
import { createIndexedDbStorage, type StorageAdapter } from './storage';
import { normalizeSubtasks } from './subtasks';
import { normalizeTagName } from './tags';
import {
  DATA_VERSION,
  INBOX_ID,
  type AppData,
  type Task,
  type TaskDraft,
  type TaskList,
  type TaskPatch,
  type TaskStatus,
} from '../types';

export const STORAGE_WARNING =
  "Browser storage is unavailable. Changes in this tab won't be kept after you close it — export a backup before leaving.";

export function createEmptyData(): AppData {
  return {
    version: DATA_VERSION,
    tasks: [],
    lists: [createInboxList()],
  };
}

function cleanTags(tags: string[] | undefined): string[] {
  if (!tags) return [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of tags) {
    const normalized = normalizeTagName(raw);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      cleaned.push(normalized);
    }
    if (cleaned.length >= LIMITS.tagsPerTask) break;
  }
  return cleaned;
}

function cleanTitle(raw: string): string | null {
  const title = raw.trim();
  if (!title) return null;
  return title.slice(0, LIMITS.taskTitle);
}

export type ListResult =
  | { ok: true; list: TaskList }
  | { ok: false; error: string };

export interface TaskContextValue {
  data: AppData;
  ready: boolean;
  /** Resolves once every queued IndexedDB write has finished. */
  flushPersistence(): Promise<void>;
  storageWarning: string | null;
  dismissedStorageWarning: boolean;
  dismissStorageWarning(): void;
  addTask(draft: TaskDraft): Task | null;
  updateTask(id: string, patch: TaskPatch): Task | null;
  setTaskStatus(id: string, status: TaskStatus): Task | null;
  restoreTaskStatus(snapshot: Task): boolean;
  setSubtaskCompleted(taskId: string, subtaskId: string, completed: boolean): Task | null;
  deleteTask(id: string): Task | null;
  restoreTask(task: Task): boolean;
  addList(name: string): ListResult;
  renameList(id: string, name: string): ListResult;
  deleteList(id: string): boolean;
  replaceData(data: AppData): void;
  seedSample(): boolean;
}

const TaskContext = createContext<TaskContextValue | null>(null);

interface TaskProviderProps {
  children: ReactNode;
  storage?: StorageAdapter;
  enableBroadcast?: boolean;
}

export function TaskProvider({
  children,
  storage: providedStorage,
  enableBroadcast = true,
}: TaskProviderProps) {
  const storageRef = useRef<StorageAdapter | null>(providedStorage ?? null);
  if (!storageRef.current) storageRef.current = createIndexedDbStorage();
  const storage = storageRef.current;

  const [data, setData] = useState<AppData>(() => createEmptyData());
  const dataRef = useRef(data);
  const [ready, setReady] = useState(false);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [dismissedStorageWarning, setDismissedStorageWarning] = useState(false);
  const persistQueue = useRef<Promise<void>>(Promise.resolve());
  const channelRef = useRef<BroadcastChannel | null>(null);

  const applyData = useCallback((next: AppData) => {
    dataRef.current = next;
    setData(next);
  }, []);

  const warnStorage = useCallback(() => {
    setStorageWarning(STORAGE_WARNING);
    setDismissedStorageWarning(false);
  }, []);

  // Initial load from IndexedDB.
  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const stored = await storage.load();
        if (cancelled) return;

        if (stored) {
          const parsed = appDataSchema.safeParse(stored);
          if (parsed.success) {
            applyData(sanitizeData(parsed.data));
          } else {
            const empty = createEmptyData();
            applyData(empty);
            warnStorage();
          }
        } else {
          const empty = createEmptyData();
          applyData(empty);
          await storage.save(empty);
        }
      } catch {
        if (!cancelled) warnStorage();
      } finally {
        if (!cancelled) setReady(true);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [applyData, storage, warnStorage]);

  // Keep multiple tabs in sync.
  useEffect(() => {
    if (!enableBroadcast || typeof BroadcastChannel === 'undefined') return;

    const channel = new BroadcastChannel(BROADCAST_CHANNEL);
    channelRef.current = channel;

    channel.onmessage = (event: MessageEvent) => {
      if (event.data?.type !== 'changed') return;
      void (async () => {
        try {
          const stored = await storage.load();
          if (!stored) return;
          const parsed = appDataSchema.safeParse(stored);
          if (parsed.success) applyData(sanitizeData(parsed.data));
        } catch {
          // Another tab's sync failure should not break this tab.
        }
      })();
    };

    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, [applyData, enableBroadcast, storage]);

  const mutate = useCallback(
    (updater: (previous: AppData) => AppData) => {
      const next = updater(dataRef.current);
      if (next === dataRef.current) return;
      applyData(next);

      persistQueue.current = persistQueue.current.then(async () => {
        try {
          await storage.save(next);
          channelRef.current?.postMessage({ type: 'changed' });
        } catch {
          warnStorage();
        }
      });
    },
    [applyData, storage, warnStorage],
  );

  const addTask = useCallback(
    (draft: TaskDraft): Task | null => {
      const title = cleanTitle(draft.title);
      if (!title) return null;

      const previous = dataRef.current;
      if (previous.tasks.length >= LIMITS.tasks) return null;
      const now = new Date().toISOString();
      const listId =
        draft.listId && previous.lists.some((list) => list.id === draft.listId)
          ? draft.listId
          : INBOX_ID;
      const order = previous.tasks.reduce((max, task) => Math.max(max, task.order), 0) + 1;
      const task: Task = {
        id: createId(),
        title,
        description: (draft.description ?? '').slice(0, LIMITS.taskDescription),
        tags: cleanTags(draft.tags),
        dueDate: isValidDateString(draft.dueDate) ? draft.dueDate : null,
        listId,
        status: 'todo',
        completedAt: null,
        createdAt: now,
        updatedAt: now,
        order,
        subtasks: [],
      };

      mutate((prev) => ({ ...prev, tasks: [task, ...prev.tasks] }));
      return task;
    },
    [mutate],
  );

  const updateTask = useCallback(
    (id: string, patch: TaskPatch): Task | null => {
      const previous = dataRef.current;
      const existing = previous.tasks.find((task) => task.id === id);
      if (!existing) return null;

      const nextTitle = patch.title !== undefined ? cleanTitle(patch.title) : existing.title;
      if (!nextTitle) return null;

      const now = new Date().toISOString();
      let updated: Task = {
        ...existing,
        title: nextTitle,
        description:
          patch.description !== undefined
            ? patch.description.slice(0, LIMITS.taskDescription)
            : existing.description,
        tags: patch.tags !== undefined ? cleanTags(patch.tags) : existing.tags,
        dueDate:
          patch.dueDate !== undefined
            ? isValidDateString(patch.dueDate)
              ? patch.dueDate
              : null
            : existing.dueDate,
        listId:
          patch.listId !== undefined &&
          previous.lists.some((list) => list.id === patch.listId)
            ? patch.listId
            : existing.listId,
        subtasks: normalizeSubtasks(patch.subtasks ?? existing.subtasks, {
          forceCompleted: existing.status === 'done',
          now,
        }),
        updatedAt: now,
      };

      mutate((prev) => ({
        ...prev,
        tasks: prev.tasks.map((task) => (task.id === id ? updated : task)),
      }));
      return updated;
    },
    [mutate],
  );

  const setTaskStatus = useCallback(
    (id: string, status: TaskStatus): Task | null => {
      const previous = dataRef.current;
      const existing = previous.tasks.find((task) => task.id === id);
      if (!existing) return null;
      if (existing.status === status) return existing;

      const now = new Date().toISOString();
      const wasDone = existing.status === 'done';
      // Entering "done" checks off remaining steps; leaving "done" resets the checklist.
      const subtasks =
        status === 'done'
          ? normalizeSubtasks(existing.subtasks, { forceCompleted: true, now })
          : wasDone
            ? normalizeSubtasks(
                (existing.subtasks ?? []).map((subtask) => ({
                  ...subtask,
                  completed: false,
                  completedAt: null,
                })),
                { now },
              )
            : normalizeSubtasks(existing.subtasks, { now });
      const updated: Task = {
        ...existing,
        status,
        completedAt: status === 'done' ? now : null,
        subtasks,
        updatedAt: now,
      };

      mutate((prev) => ({
        ...prev,
        tasks: prev.tasks.map((task) => (task.id === id ? updated : task)),
      }));
      return updated;
    },
    [mutate],
  );

  const restoreTaskStatus = useCallback(
    (snapshot: Task): boolean => {
      const existing = dataRef.current.tasks.find((task) => task.id === snapshot.id);
      if (!existing) return false;

      const now = new Date().toISOString();
      const restored: Task = {
        ...existing,
        status: snapshot.status,
        completedAt: snapshot.completedAt,
        subtasks: normalizeSubtasks(snapshot.subtasks, {
          forceCompleted: snapshot.status === 'done',
          now,
        }),
        updatedAt: now,
      };
      mutate((prev) => ({
        ...prev,
        tasks: prev.tasks.map((task) => (task.id === snapshot.id ? restored : task)),
      }));
      return true;
    },
    [mutate],
  );

  const setSubtaskCompleted = useCallback(
    (taskId: string, subtaskId: string, completed: boolean): Task | null => {
      const previous = dataRef.current;
      const existing = previous.tasks.find((task) => task.id === taskId);
      if (!existing) return null;

      const subtask = existing.subtasks.find((entry) => entry.id === subtaskId);
      if (!subtask) return null;
      // A done parent can only own completed steps until it is reopened.
      if (existing.status === 'done' && !completed) return existing;
      if (subtask.completed === completed) return existing;

      const now = new Date().toISOString();
      const updated: Task = {
        ...existing,
        subtasks: existing.subtasks.map((entry) =>
          entry.id === subtaskId
            ? {
                ...entry,
                completed,
                completedAt: completed ? now : null,
              }
            : entry,
        ),
        updatedAt: now,
      };
      mutate((prev) => ({
        ...prev,
        tasks: prev.tasks.map((task) => (task.id === taskId ? updated : task)),
      }));
      return updated;
    },
    [mutate],
  );

  const deleteTask = useCallback(
    (id: string): Task | null => {
      const existing = dataRef.current.tasks.find((task) => task.id === id);
      if (!existing) return null;
      mutate((prev) => ({ ...prev, tasks: prev.tasks.filter((task) => task.id !== id) }));
      return existing;
    },
    [mutate],
  );

  const restoreTask = useCallback(
    (task: Task): boolean => {
      const previous = dataRef.current;
      if (previous.tasks.some((existing) => existing.id === task.id)) return false;
      if (previous.tasks.length >= LIMITS.tasks) return false;

      const listId = previous.lists.some((list) => list.id === task.listId)
        ? task.listId
        : INBOX_ID;
      const now = new Date().toISOString();
      const restored: Task = {
        ...task,
        listId,
        updatedAt: now,
        tags: cleanTags(task.tags),
        subtasks: normalizeSubtasks(task.subtasks, {
          forceCompleted: task.status === 'done',
          now,
        }),
      };

      mutate((prev) => ({ ...prev, tasks: [restored, ...prev.tasks] }));
      return true;
    },
    [mutate],
  );

  const addList = useCallback(
    (rawName: string): ListResult => {
      const previous = dataRef.current;
      if (previous.lists.length >= LIMITS.lists) {
        return { ok: false, error: `You can have up to ${LIMITS.lists} lists.` };
      }
      const validation = validateListName(previous, rawName);
      if (!validation.ok) return validation;

      const now = new Date().toISOString();
      const list: TaskList = {
        id: createId(),
        name: validation.name,
        createdAt: now,
        updatedAt: now,
      };
      mutate((prev) => ({ ...prev, lists: [...prev.lists, list] }));
      return { ok: true, list };
    },
    [mutate],
  );

  const renameList = useCallback(
    (id: string, rawName: string): ListResult => {
      if (id === INBOX_ID) {
        return { ok: false, error: 'Inbox cannot be renamed.' };
      }
      const previous = dataRef.current;
      const existing = previous.lists.find((list) => list.id === id);
      if (!existing) return { ok: false, error: 'That list no longer exists.' };

      const validation = validateListName(previous, rawName, id);
      if (!validation.ok) return validation;

      const updated: TaskList = {
        ...existing,
        name: validation.name,
        updatedAt: new Date().toISOString(),
      };
      mutate((prev) => ({
        ...prev,
        lists: prev.lists.map((list) => (list.id === id ? updated : list)),
      }));
      return { ok: true, list: updated };
    },
    [mutate],
  );

  const deleteList = useCallback(
    (id: string): boolean => {
      const previous = dataRef.current;
      if (id === INBOX_ID || !previous.lists.some((list) => list.id === id)) return false;
      const now = new Date().toISOString();

      mutate((prev) => ({
        ...prev,
        lists: prev.lists.filter((list) => list.id !== id),
        tasks: prev.tasks.map((task) =>
          task.listId === id ? { ...task, listId: INBOX_ID, updatedAt: now } : task,
        ),
      }));
      return true;
    },
    [mutate],
  );

  const replaceData = useCallback(
    (next: AppData) => {
      mutate(() => sanitizeData(next));
    },
    [mutate],
  );

  const seedSample = useCallback((): boolean => {
    if (dataRef.current.tasks.length > 0) return false;
    const sample = createSampleData(todayString());
    const previous = dataRef.current;
    const listIdMap = new Map<string, string>();
    const lists = [...previous.lists];

    for (const sampleList of sample.lists) {
      if (sampleList.id === INBOX_ID) {
        listIdMap.set(sampleList.id, INBOX_ID);
        continue;
      }
      const byId = previous.lists.find((list) => list.id === sampleList.id);
      if (byId) {
        listIdMap.set(sampleList.id, byId.id);
        continue;
      }
      const byName = previous.lists.find(
        (list) => list.name.toLowerCase() === sampleList.name.toLowerCase(),
      );
      if (byName) {
        listIdMap.set(sampleList.id, byName.id);
        continue;
      }
      lists.push(sampleList);
      listIdMap.set(sampleList.id, sampleList.id);
    }

    const tasks = sample.tasks.map((task) => ({
      ...task,
      listId: listIdMap.get(task.listId) ?? INBOX_ID,
    }));
    mutate(() => ({ ...previous, lists, tasks }));
    return true;
  }, [mutate]);

  const dismissStorageWarning = useCallback(() => setDismissedStorageWarning(true), []);
  const flushPersistence = useCallback(() => persistQueue.current, []);

  const value = useMemo<TaskContextValue>(
    () => ({
      data,
      ready,
      flushPersistence,
      storageWarning,
      dismissedStorageWarning,
      dismissStorageWarning,
      addTask,
      updateTask,
      setTaskStatus,
      restoreTaskStatus,
      setSubtaskCompleted,
      deleteTask,
      restoreTask,
      addList,
      renameList,
      deleteList,
      replaceData,
      seedSample,
    }),
    [
      addList,
      addTask,
      data,
      deleteList,
      deleteTask,
      dismissedStorageWarning,
      dismissStorageWarning,
      flushPersistence,
      ready,
      renameList,
      replaceData,
      restoreTask,
      restoreTaskStatus,
      seedSample,
      setSubtaskCompleted,
      setTaskStatus,
      storageWarning,
      updateTask,
    ],
  );

  return <TaskContext.Provider value={value}>{children}</TaskContext.Provider>;
}

export function useTasks(): TaskContextValue {
  const context = useContext(TaskContext);
  if (!context) {
    throw new Error('useTasks must be used within a TaskProvider');
  }
  return context;
}
