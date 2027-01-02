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
import { addDays, daysBetween, isValidDateString, todayString } from './dates';
import {
  getHabitCompletionDates,
  getHabitStreak,
  getHabitTasks,
  isHabitTask,
  sanitizeHabitCompletions,
} from './habits';
import { canMoveTask, getSubtreeIds, getSubtreeTasks, getTaskDepth } from './hierarchy';
import { createId } from './ids';
import { nextRecurrenceDate, normalizeRecurrence } from './recurrence';
import { sanitizeData } from './selectors';
import { createIndexedDbStorage, type StorageAdapter } from './storage';
import { normalizeTagName, TAG_COLOR_COUNT } from './tags';
import {
  DATA_VERSION,
  type AppData,
  type Task,
  type TaskDraft,
  type TaskDropPosition,
  type TaskPatch,
  type TaskStatus,
} from '../types';

export const STORAGE_WARNING =
  "Browser storage is unavailable. Changes in this tab won't be kept after you close it — export a backup before leaving.";

export function createEmptyData(): AppData {
  return {
    version: DATA_VERSION,
    tasks: [],
    tagColors: {},
    habitCompletions: {},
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

/** Keeps endDate valid and on or after the start date; endDate requires a start date. */
function normalizeEndDate(dueDate: string | null, endDate: string | null | undefined): string | null {
  if (dueDate === null || !isValidDateString(endDate)) return null;
  return endDate < dueDate ? dueDate : endDate;
}

/** Shifts an explicit end date by the same span when the start date moves. */
function shiftEndDate(task: Task, newStart: string | null): string | null {
  if (newStart === null || task.endDate === null || task.dueDate === null) return null;
  const span = Math.max(0, daysBetween(task.dueDate, task.endDate));
  return addDays(newStart, span);
}

function sortRootSiblings(a: Task, b: Task): number {
  if (a.order !== b.order) return b.order - a.order;
  const created = a.createdAt.localeCompare(b.createdAt);
  if (created !== 0) return created;
  return a.id.localeCompare(b.id);
}

/** Applies a sibling reorder/nesting move and optionally updates the moved task's due date. */
function buildMove(
  previous: AppData,
  taskId: string,
  targetId: string,
  position: TaskDropPosition,
  dueDateOverride?: string | null,
  endDateOverride?: string | null,
): { tasks: Task[]; snapshot: Task[] } | null {
  if (!canMoveTask(previous.tasks, taskId, targetId, position)) return null;

  const task = previous.tasks.find((entry) => entry.id === taskId);
  const target = previous.tasks.find((entry) => entry.id === targetId);
  if (!task || !target) return null;

  const destinationParentId = position === 'inside' ? targetId : target.parentId;
  const now = new Date().toISOString();
  const movedTask: Task = {
    ...task,
    parentId: destinationParentId,
    tags: destinationParentId === null ? task.tags : [],
    dueDate: dueDateOverride !== undefined ? dueDateOverride : task.dueDate,
    endDate:
      endDateOverride !== undefined
        ? normalizeEndDate(
            dueDateOverride !== undefined ? dueDateOverride : task.dueDate,
            endDateOverride,
          )
        : normalizeEndDate(
            dueDateOverride !== undefined ? dueDateOverride : task.dueDate,
            task.endDate,
          ),
    updatedAt: now,
  };

  const destinationSiblings = previous.tasks
    .filter((entry) => entry.parentId === destinationParentId && entry.id !== taskId)
    .sort((a, b) => {
      if (a.order !== b.order) {
        // Root tasks sort highest first; subtasks sort lowest first.
        return destinationParentId === null ? b.order - a.order : a.order - b.order;
      }
      const created = a.createdAt.localeCompare(b.createdAt);
      if (created !== 0) return created;
      return a.id.localeCompare(b.id);
    });

  let insertIndex = destinationSiblings.length;
  if (position !== 'inside') {
    const targetIndex = destinationSiblings.findIndex((entry) => entry.id === targetId);
    if (targetIndex < 0) return null;
    insertIndex = targetIndex + (position === 'after' ? 1 : 0);
  }

  const orderedSiblings = [
    ...destinationSiblings.slice(0, insertIndex),
    movedTask,
    ...destinationSiblings.slice(insertIndex),
  ];
  const updates = new Map<string, Task>();
  orderedSiblings.forEach((entry, index) => {
    const order = destinationParentId === null ? orderedSiblings.length - index : index + 1;
    if (entry.id === taskId) {
      updates.set(entry.id, { ...movedTask, order });
    } else if (entry.order !== order) {
      updates.set(entry.id, { ...entry, order });
    }
  });

  const snapshot: Task[] = [];
  const tasks = previous.tasks.map((entry) => {
    const updated = updates.get(entry.id);
    if (
      !updated ||
      (updated.parentId === entry.parentId &&
        updated.order === entry.order &&
        updated.dueDate === entry.dueDate &&
        updated.endDate === entry.endDate &&
        updated.tags.length === entry.tags.length &&
        updated.tags.every((tag, index) => tag === entry.tags[index]))
    ) {
      return entry;
    }
    snapshot.push(entry);
    return updated;
  });
  if (snapshot.length === 0) return null;

  return { tasks, snapshot };
}

export interface TaskContextValue {
  data: AppData;
  ready: boolean;
  /** Resolves once every queued IndexedDB write has finished. */
  flushPersistence(): Promise<void>;
  storageWarning: string | null;
  dismissedStorageWarning: boolean;
  dismissStorageWarning(): void;
  addTask(draft: TaskDraft): Task | null;
  addSubtask(parentId: string, title: string, dueDate?: string | null): Task | null;
  updateTask(id: string, patch: TaskPatch): Task | null;
  setTaskStatus(id: string, status: TaskStatus): Task | null;
  /** Restores status + completedAt for a snackbar Undo; snapshot contains the whole affected subtree. */
  restoreTaskStatuses(snapshot: Task[]): boolean;
  /**
   * Toggles a habit check-in for one date (today or earlier). Today's check-in also drives
   * the root task's status: done when today is checked, partial when history exists, else todo.
   */
  toggleHabitCompletion(
    id: string,
    date: string,
  ): { completed: boolean; dates: string[]; streak: number; allDoneToday: boolean } | null;
  /** Restores one habit's check-in history, e.g. for an Undo action. */
  restoreHabitCompletions(id: string, dates: string[]): boolean;
  deleteTask(id: string): Task[] | null;
  restoreTasks(tasks: Task[]): boolean;
  /** Moves a task (with its subtree) before/after a sibling or inside a new parent. Returns the changed original tasks for Undo, or null when the move is invalid/no-op. */
  moveTask(taskId: string, targetId: string, position: TaskDropPosition): Task[] | null;
  /**
   * Moves a root task to a calendar date in the week board. When a target card is given the
   * task is inserted before/after it; otherwise it lands at the bottom of the day column.
   */
  moveTaskToDate(
    taskId: string,
    dueDate: string | null,
    targetId?: string | null,
    position?: TaskDropPosition,
  ): Task[] | null;
  /** Restores hierarchy/order/root fields from a move snapshot without overwriting unrelated edits. */
  restoreTaskPlacements(snapshot: Task[]): boolean;
  replaceData(data: AppData): void;
  /** Sets a tag's palette color, or removes the override when colorIndex is null. */
  setTagColor(tag: string, colorIndex: number | null): boolean;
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
      const order =
        previous.tasks
          .filter((task) => task.parentId === null)
          .reduce((max, task) => Math.max(max, task.order), 0) + 1;
      const dueDate = isValidDateString(draft.dueDate) ? draft.dueDate : null;
      const task: Task = {
        id: createId(),
        title,
        description: (draft.description ?? '').slice(0, LIMITS.taskDescription),
        tags: cleanTags(draft.tags),
        dueDate,
        endDate: normalizeEndDate(
          dueDate,
          isValidDateString(draft.endDate) ? draft.endDate : null,
        ),
        parentId: null,
        status: 'todo',
        completedAt: null,
        recurrence: normalizeRecurrence(draft.recurrence),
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
    (parentId: string, rawTitle: string, dueDate?: string | null): Task | null => {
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
        dueDate: isValidDateString(dueDate) ? dueDate : null,
        endDate: null,
        parentId,
        status: 'todo',
        completedAt: null,
        recurrence: null,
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
      const dueDate =
        patch.dueDate !== undefined
          ? isValidDateString(patch.dueDate)
            ? patch.dueDate
            : null
          : existing.dueDate;
      const rawEndDate =
        patch.endDate !== undefined
          ? isValidDateString(patch.endDate)
            ? patch.endDate
            : null
          : existing.endDate;
      const recurrence =
        patch.recurrence !== undefined
          ? normalizeRecurrence(patch.recurrence)
          : existing.recurrence;
      const updated: Task = {
        ...existing,
        title: nextTitle,
        description:
          patch.description !== undefined
            ? patch.description.slice(0, LIMITS.taskDescription)
            : existing.description,
        // Subtasks inherit their parent's tags but can schedule their own due date.
        tags: isSubtask
          ? []
          : patch.tags !== undefined
            ? cleanTags(patch.tags)
            : existing.tags,
        dueDate,
        endDate: normalizeEndDate(dueDate, rawEndDate),
        recurrence,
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
      const habit = isHabitTask(existing);
      const today = todayString();
      let updatedTask: Task | null = null;

      // Completing a recurring task rolls it forward to its next occurrence instead of
      // finishing it permanently. Its subtasks reset so the next cycle starts clean.
      // Habits are tracked per date, so they stay completed for today instead.
      if (status === 'done' && existing.recurrence !== null && !wasDone && !habit) {
        const nextDueDate = nextRecurrenceDate(existing.recurrence, existing.dueDate, today);
        const nextEndDate =
          existing.endDate !== null && existing.dueDate !== null
            ? addDays(nextDueDate, Math.max(0, daysBetween(existing.dueDate, existing.endDate)))
            : null;
        mutate((prev) => {
          const subtreeIds = getSubtreeIds(prev.tasks, id);
          const tasks = prev.tasks.map((task) => {
            if (task.id === id) {
              updatedTask = {
                ...task,
                status: 'todo',
                completedAt: null,
                dueDate: nextDueDate,
                endDate: nextEndDate,
                updatedAt: now,
              };
              return updatedTask;
            }
            if (subtreeIds.has(task.id)) {
              if (task.status === 'todo' && task.completedAt === null) return task;
              return { ...task, status: 'todo' as const, completedAt: null, updatedAt: now };
            }
            return task;
          });
          return { ...prev, tasks };
        });
        return updatedTask;
      }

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

        if (!habit) return { ...prev, tasks };

        // A habit marked done logs today's check-in; reopening removes today's check-in
        // while keeping earlier history intact.
        const current = getHabitCompletionDates(prev, id);
        const nextDates =
          status === 'done'
            ? [...new Set([...current, today])].sort()
            : current.filter((date) => date !== today);
        const habitCompletions = { ...(prev.habitCompletions ?? {}) };
        if (nextDates.length > 0) habitCompletions[id] = nextDates;
        else delete habitCompletions[id];
        return { ...prev, tasks, habitCompletions };
      });

      return updatedTask;
    },
    [mutate],
  );

  const toggleHabitCompletion = useCallback(
    (
      id: string,
      date: string,
    ): { completed: boolean; dates: string[]; streak: number; allDoneToday: boolean } | null => {
      if (!isValidDateString(date)) return null;
      const previous = dataRef.current;
      const existing = previous.tasks.find((task) => task.id === id);
      if (!existing || !isHabitTask(existing)) return null;

      const today = todayString();
      if (date > today) return null;

      const now = new Date().toISOString();
      const current = getHabitCompletionDates(previous, id);
      const completed = !current.includes(date);
      const nextDates = (
        completed ? [...current, date] : current.filter((entry) => entry !== date)
      ).sort();
      const todayDone = nextDates.includes(today);
      const nextStatus: TaskStatus = todayDone
        ? 'done'
        : nextDates.length > 0
          ? 'doing'
          : 'todo';
      const wasDone = existing.status === 'done';
      let updatedTask: Task | null = null;

      mutate((prev) => {
        const subtreeIds = getSubtreeIds(prev.tasks, id);
        const tasks = prev.tasks.map((task) => {
          if (task.id === id) {
            updatedTask = {
              ...task,
              status: nextStatus,
              completedAt: nextStatus === 'done' ? (task.completedAt ?? now) : null,
              updatedAt: now,
            };
            return updatedTask;
          }
          if (!subtreeIds.has(task.id)) return task;
          if (nextStatus === 'done') {
            return task.status === 'done'
              ? task
              : { ...task, status: 'done' as const, completedAt: now, updatedAt: now };
          }
          if (wasDone) {
            return { ...task, status: 'todo' as const, completedAt: null, updatedAt: now };
          }
          return task;
        });

        const habitCompletions = { ...(prev.habitCompletions ?? {}) };
        if (nextDates.length > 0) habitCompletions[id] = nextDates;
        else delete habitCompletions[id];
        return { ...prev, tasks, habitCompletions };
      });

      const otherHabitsDoneToday = getHabitTasks(previous.tasks)
        .filter((task) => task.id !== id)
        .every((task) => getHabitCompletionDates(previous, task.id).includes(today));
      const allDoneToday = completed && todayDone && otherHabitsDoneToday;

      return {
        completed,
        dates: nextDates,
        streak: getHabitStreak(nextDates, today),
        allDoneToday,
      };
    },
    [mutate],
  );

  const restoreHabitCompletions = useCallback(
    (id: string, dates: string[]): boolean => {
      const previous = dataRef.current;
      if (!previous.tasks.some((task) => task.id === id)) return false;
      const nextDates = sanitizeHabitCompletions({ [id]: dates })[id] ?? [];
      const currentDates = getHabitCompletionDates(previous, id);
      if (
        currentDates.length === nextDates.length &&
        currentDates.every((date, index) => date === nextDates[index])
      ) {
        return false;
      }

      mutate((prev) => {
        const habitCompletions = { ...(prev.habitCompletions ?? {}) };
        if (nextDates.length > 0) habitCompletions[id] = nextDates;
        else delete habitCompletions[id];
        return { ...prev, habitCompletions };
      });
      return true;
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
            dueDate: original.dueDate,
            endDate: original.endDate,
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
      const restored = candidates.map((task) => {
        const parentId =
          task.parentId && task.parentId !== task.id && availableIds.has(task.parentId)
            ? task.parentId
            : null;
        return {
          ...task,
          parentId,
          tags: parentId === null ? cleanTags(task.tags) : [],
          dueDate: isValidDateString(task.dueDate) ? task.dueDate : null,
          endDate: normalizeEndDate(
            isValidDateString(task.dueDate) ? task.dueDate : null,
            task.endDate,
          ),
        };
      });

      mutate((prev) => ({ ...prev, tasks: [...prev.tasks, ...restored] }));
      return true;
    },
    [mutate],
  );

  const moveTask = useCallback(
    (taskId: string, targetId: string, position: TaskDropPosition): Task[] | null => {
      const previous = dataRef.current;
      const result = buildMove(previous, taskId, targetId, position);
      if (!result) return null;
      mutate(() => ({ ...previous, tasks: result.tasks }));
      return result.snapshot;
    },
    [mutate],
  );

  const moveTaskToDate = useCallback(
    (
      taskId: string,
      dueDate: string | null,
      targetId: string | null = null,
      position: TaskDropPosition = 'after',
    ): Task[] | null => {
      if (dueDate !== null && !isValidDateString(dueDate)) return null;
      const previous = dataRef.current;
      const task = previous.tasks.find((entry) => entry.id === taskId);
      if (!task || task.status === 'done') return null;

      const nextEndDate = shiftEndDate(task, dueDate);

      // Subtasks keep their checklist position and only move to the dropped date.
      if (task.parentId !== null) {
        if (task.dueDate === dueDate && task.endDate === nextEndDate) return null;
        const now = new Date().toISOString();
        const updated: Task = { ...task, dueDate, endDate: nextEndDate, updatedAt: now };
        mutate((prev) => ({
          ...prev,
          tasks: prev.tasks.map((entry) => (entry.id === taskId ? updated : entry)),
        }));
        return [task];
      }

      if (targetId !== null) {
        const target = previous.tasks.find((entry) => entry.id === targetId);
        if (
          !target ||
          target.id === taskId ||
          target.parentId !== null ||
          target.status === 'done'
        ) {
          return null;
        }
        const dropPosition = position === 'inside' ? 'after' : position;
        const result = buildMove(previous, taskId, targetId, dropPosition, dueDate, nextEndDate);
        if (!result) return null;
        mutate(() => ({ ...previous, tasks: result.tasks }));
        return result.snapshot;
      }

      const dayRoots = previous.tasks
        .filter(
          (entry) =>
            entry.parentId === null &&
            entry.status !== 'done' &&
            entry.dueDate === dueDate &&
            entry.id !== taskId,
        )
        .sort(sortRootSiblings);
      const lastRoot = dayRoots[dayRoots.length - 1];

      if (lastRoot) {
        const result = buildMove(previous, taskId, lastRoot.id, 'after', dueDate, nextEndDate);
        if (!result) return null;
        mutate(() => ({ ...previous, tasks: result.tasks }));
        return result.snapshot;
      }

      if (task.dueDate === dueDate && task.endDate === nextEndDate) return null;
      const now = new Date().toISOString();
      const updated: Task = { ...task, dueDate, endDate: nextEndDate, updatedAt: now };
      mutate((prev) => ({
        ...prev,
        tasks: prev.tasks.map((entry) => (entry.id === taskId ? updated : entry)),
      }));
      return [task];
    },
    [mutate],
  );

  const restoreTaskPlacements = useCallback(
    (snapshot: Task[]): boolean => {
      const byId = new Map(snapshot.map((task) => [task.id, task]));
      if (byId.size === 0) return false;
      let changed = false;
      mutate((prev) => {
        const tasks = prev.tasks.map((task) => {
          const original = byId.get(task.id);
          if (!original) return task;
          if (
            task.parentId === original.parentId &&
            task.order === original.order &&
            task.dueDate === original.dueDate &&
            task.endDate === original.endDate &&
            task.updatedAt === original.updatedAt &&
            task.tags.length === original.tags.length &&
            task.tags.every((tag, index) => tag === original.tags[index])
          ) {
            return task;
          }
          changed = true;
          return {
            ...task,
            parentId: original.parentId,
            order: original.order,
            tags: original.tags,
            dueDate: original.dueDate,
            endDate: original.endDate,
            updatedAt: original.updatedAt,
          };
        });
        return changed ? { ...prev, tasks } : prev;
      });
      return changed;
    },
    [mutate],
  );

  const replaceData = useCallback(
    (next: AppData) => {
      mutate(() => sanitizeData(next));
    },
    [mutate],
  );

  const setTagColor = useCallback(
    (rawTag: string, colorIndex: number | null): boolean => {
      const tag = normalizeTagName(rawTag);
      if (!tag) return false;
      if (
        colorIndex !== null &&
        (!Number.isInteger(colorIndex) ||
          colorIndex < 0 ||
          colorIndex >= TAG_COLOR_COUNT)
      ) {
        return false;
      }

      const current = dataRef.current.tagColors ?? {};
      if (colorIndex === null) {
        if (!(tag in current)) return false;
        const { [tag]: _removed, ...rest } = current;
        mutate((prev) => ({ ...prev, tagColors: rest }));
        return true;
      }

      if (current[tag] === colorIndex) return false;
      mutate((prev) => ({
        ...prev,
        tagColors: { ...(prev.tagColors ?? {}), [tag]: colorIndex },
      }));
      return true;
    },
    [mutate],
  );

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
      toggleHabitCompletion,
      restoreHabitCompletions,
      deleteTask,
      restoreTasks,
      moveTask,
      moveTaskToDate,
      restoreTaskPlacements,
      replaceData,
      setTagColor,
    }),
    [
      addSubtask,
      addTask,
      data,
      deleteTask,
      dismissedStorageWarning,
      dismissStorageWarning,
      flushPersistence,
      moveTask,
      moveTaskToDate,
      ready,
      replaceData,
      restoreHabitCompletions,
      restoreTaskPlacements,
      restoreTaskStatuses,
      restoreTasks,
      setTagColor,
      setTaskStatus,
      storageWarning,
      toggleHabitCompletion,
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

/** Like useTasks, but returns null outside a provider (useful for leaf components). */
export function useOptionalTasks(): TaskContextValue | null {
  return useContext(TaskContext);
}
