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
import { BROADCAST_CHANNEL, LIMITS, MAX_SUBTASK_DEPTH } from './constants';
import { isValidDateString, todayString } from './dates';
import { getSubtreeIds, getSubtreeTasks, getTaskDepth } from './hierarchy';
import { createId } from './ids';
import { createSampleData } from './sample-data';
import { createInboxList, sanitizeData, validateListName } from './selectors';
import { createIndexedDbStorage, type StorageAdapter } from './storage';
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
  addSubtask(parentId: string, title: string): Task | null;
  updateTask(id: string, patch: TaskPatch): Task | null;
  setTaskStatus(id: string, status: TaskStatus): Task | null;
  /** Restores status + completedAt for a snackbar Undo; snapshot contains the whole affected subtree. */
  restoreTaskStatuses(snapshot: Task[]): boolean;
  deleteTask(id: string): Task[] | null;
  restoreTasks(tasks: Task[]): boolean;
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
      const order =
        previous.tasks
          .filter((task) => task.parentId === null)
          .reduce((max, task) => Math.max(max, task.order), 0) + 1;
      const task: Task = {
        id: createId(),
        title,
        description: (draft.description ?? '').slice(0, LIMITS.taskDescription),
        tags: cleanTags(draft.tags),
        dueDate: isValidDateString(draft.dueDate) ? draft.dueDate : null,
        listId,
        parentId: null,
        status: 'todo',
        completedAt: null,
        createdAt: now,
        updatedAt: now,
        order,
      };

      mutate((prev) => ({ ...prev, tasks: [task, ...prev.tasks] }));
      return task;
    },
    [mutate],
  );

  const addSubtask = useCallback(
    (parentId: string, rawTitle: string): Task | null => {
      const title = rawTitle.trim().slice(0, LIMITS.taskTitle);
      if (!title) return null;

      const previous = dataRef.current;
      const parent = previous.tasks.find((task) => task.id === parentId);
      if (!parent || parent.status === 'done') return null;
      if (previous.tasks.length >= LIMITS.tasks) return null;
      if (getTaskDepth(previous.tasks, parentId) >= MAX_SUBTASK_DEPTH) return null;

      const now = new Date().toISOString();
      const order =
        previous.tasks
          .filter((task) => task.parentId === parentId)
          .reduce((max, task) => Math.max(max, task.order), 0) + 1;
      const child: Task = {
        id: createId('subtask'),
        title,
        description: '',
        tags: [],
        dueDate: null,
        listId: parent.listId,
        parentId,
        status: 'todo',
        completedAt: null,
        createdAt: now,
        updatedAt: now,
        order,
      };

      mutate((prev) => ({ ...prev, tasks: [...prev.tasks, child] }));
      return child;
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

      const isSubtask = existing.parentId !== null;
      const now = new Date().toISOString();
      const nextListId =
        !isSubtask &&
        patch.listId !== undefined &&
        previous.lists.some((list) => list.id === patch.listId)
          ? patch.listId
          : existing.listId;
      const updated: Task = {
        ...existing,
        title: nextTitle,
        description:
          patch.description !== undefined
            ? patch.description.slice(0, LIMITS.taskDescription)
            : existing.description,
        // Subtasks inherit list/tags/due date from their branch; only root tasks edit them.
        tags: isSubtask
          ? []
          : patch.tags !== undefined
            ? cleanTags(patch.tags)
            : existing.tags,
        dueDate: isSubtask
          ? null
          : patch.dueDate !== undefined
            ? isValidDateString(patch.dueDate)
              ? patch.dueDate
              : null
            : existing.dueDate,
        listId: nextListId,
        updatedAt: now,
      };

      mutate((prev) => {
        const movedList = !isSubtask && nextListId !== existing.listId;
        const movedIds = movedList ? getSubtreeIds(prev.tasks, id) : null;
        return {
          ...prev,
          tasks: prev.tasks.map((task) => {
            if (task.id === id) return updated;
            if (!movedIds?.has(task.id)) return task;
            return { ...task, listId: nextListId, updatedAt: now };
          }),
        };
      });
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
      let updatedTask: Task | null = null;

      // Entering "done" cascades completion through every descendant; leaving "done"
      // resets all descendants to To do. Moving between todo and doing leaves them alone.
      mutate((prev) => {
        const subtreeIds = getSubtreeIds(prev.tasks, id);
        const tasks = prev.tasks.map((task) => {
          if (task.id === id) {
            updatedTask = {
              ...task,
              status,
              completedAt: status === 'done' ? now : null,
              updatedAt: now,
            };
            return updatedTask;
          }
          if (!subtreeIds.has(task.id)) return task;

          if (status === 'done') {
            return task.status === 'done'
              ? task
              : { ...task, status: 'done' as const, completedAt: now, updatedAt: now };
          }
          if (wasDone) {
            return { ...task, status: 'todo' as const, completedAt: null, updatedAt: now };
          }
          return task;
        });
        return { ...prev, tasks };
      });

      return updatedTask;
    },
    [mutate],
  );

  const restoreTaskStatuses = useCallback(
    (snapshot: Task[]): boolean => {
      const previous = dataRef.current;
      const existingIds = new Set(previous.tasks.map((task) => task.id));
      const snapshots = new Map(
        snapshot.filter((task) => existingIds.has(task.id)).map((task) => [task.id, task]),
      );
      if (snapshots.size === 0) return false;

      const now = new Date().toISOString();
      mutate((prev) => ({
        ...prev,
        tasks: prev.tasks.map((task) => {
          const original = snapshots.get(task.id);
          if (!original) return task;
          return {
            ...task,
            status: original.status,
            completedAt: original.completedAt,
            updatedAt: now,
          };
        }),
      }));
      return true;
    },
    [mutate],
  );

  const deleteTask = useCallback(
    (id: string): Task[] | null => {
      const previous = dataRef.current;
      const removed = getSubtreeTasks(previous.tasks, id);
      if (removed.length === 0) return null;
      const removedIds = new Set(removed.map((task) => task.id));
      mutate((prev) => ({
        ...prev,
        tasks: prev.tasks.filter((task) => !removedIds.has(task.id)),
      }));
      return removed;
    },
    [mutate],
  );

  const restoreTasks = useCallback(
    (tasks: Task[]): boolean => {
      const previous = dataRef.current;
      const existingIds = new Set(previous.tasks.map((task) => task.id));
      const candidates = tasks.filter((task) => !existingIds.has(task.id));
      if (candidates.length === 0) return false;
      if (previous.tasks.length + candidates.length > LIMITS.tasks) return false;

      const availableIds = new Set([...existingIds, ...candidates.map((task) => task.id)]);
      const listIds = new Set(previous.lists.map((list) => list.id));
      const restored = candidates.map((task) => {
        const parentId =
          task.parentId && task.parentId !== task.id && availableIds.has(task.parentId)
            ? task.parentId
            : null;
        return {
          ...task,
          parentId,
          listId: listIds.has(task.listId) ? task.listId : INBOX_ID,
          tags: parentId === null ? cleanTags(task.tags) : [],
          dueDate: parentId === null ? task.dueDate : null,
        };
      });

      mutate((prev) => ({ ...prev, tasks: [...prev.tasks, ...restored] }));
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
      addSubtask,
      updateTask,
      setTaskStatus,
      restoreTaskStatuses,
      deleteTask,
      restoreTasks,
      addList,
      renameList,
      deleteList,
      replaceData,
      seedSample,
    }),
    [
      addList,
      addSubtask,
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
      restoreTaskStatuses,
      restoreTasks,
      seedSample,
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
