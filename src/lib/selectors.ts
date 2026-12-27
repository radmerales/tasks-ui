import { INBOX_DEFAULT_NAME, LIMITS, MAX_SUBTASK_DEPTH } from './constants';
import { isValidDateString } from './dates';
import { isTaskDone, isTaskOpen } from './task-status';
import type { AppData, Task, TaskList, View } from '../types';
import { INBOX_ID } from '../types';

export function createInboxList(now: string = new Date().toISOString()): TaskList {
  return {
    id: INBOX_ID,
    name: INBOX_DEFAULT_NAME,
    createdAt: now,
    updatedAt: now,
  };
}

export function getInboxList(lists: TaskList[]): TaskList {
  return lists.find((list) => list.id === INBOX_ID) ?? createInboxList();
}

export function getListName(lists: TaskList[], listId: string): string {
  return lists.find((list) => list.id === listId)?.name ?? INBOX_DEFAULT_NAME;
}

/** Open root tasks in a list. Subtasks live under their parents and are not counted separately. */
export function getListTaskCount(data: AppData, listId: string): number {
  return data.tasks.filter(
    (task) => task.parentId === null && isTaskOpen(task) && task.listId === listId,
  ).length;
}

export function getInboxOpenCount(data: AppData): number {
  return getListTaskCount(data, INBOX_ID);
}

/** Open root tasks that are due today or overdue. */
export function getTodayCount(tasks: Task[], today: string): number {
  return tasks.filter(
    (task) =>
      task.parentId === null &&
      isTaskOpen(task) &&
      task.dueDate !== null &&
      task.dueDate <= today,
  ).length;
}

export function getCompletedCount(tasks: Task[]): number {
  return tasks.filter((task) => task.parentId === null && isTaskDone(task)).length;
}

function sortByOrder(a: Task, b: Task): number {
  if (b.order !== a.order) return b.order - a.order;
  return b.createdAt.localeCompare(a.createdAt);
}

function sortByDueThenOrder(a: Task, b: Task): number {
  const dueCompare = (a.dueDate ?? '').localeCompare(b.dueDate ?? '');
  if (dueCompare !== 0) return dueCompare;
  return sortByOrder(a, b);
}

/**
 * Returns the root-level tasks that belong to a view, already in display order.
 * Subtasks are rendered nested under their parents rather than as standalone rows here.
 * Callers pass today's local date so date logic stays deterministic and testable.
 */
export function getTasksForView(data: AppData, view: View, today: string): Task[] {
  const roots = data.tasks.filter((task) => task.parentId === null);

  switch (view.kind) {
    case 'inbox':
      return roots.filter((task) => isTaskOpen(task) && task.listId === INBOX_ID).sort(sortByOrder);
    case 'list':
      return roots
        .filter((task) => isTaskOpen(task) && task.listId === view.listId)
        .sort(sortByOrder);
    case 'today':
      return roots
        .filter(
          (task) => isTaskOpen(task) && task.dueDate !== null && task.dueDate <= today,
        )
        .sort(sortByDueThenOrder);
    case 'upcoming':
      return roots
        .filter((task) => isTaskOpen(task) && task.dueDate !== null && task.dueDate > today)
        .sort(sortByDueThenOrder);
    case 'completed':
      return roots
        .filter(isTaskDone)
        .sort((a, b) =>
          (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt),
        );
    case 'tag':
      return roots
        .filter((task) => isTaskOpen(task) && task.tags.includes(view.tag))
        .sort(sortByOrder);
  }
}

export function splitTodayTasks(tasks: Task[], today: string): { overdue: Task[]; today: Task[] } {
  return {
    overdue: tasks.filter((task) => task.dueDate !== null && task.dueDate < today),
    today: tasks.filter((task) => task.dueDate === today),
  };
}

export function groupTasksByDate(tasks: Task[]): Array<{ date: string; tasks: Task[] }> {
  const groups = new Map<string, Task[]>();

  for (const task of tasks) {
    if (!task.dueDate) continue;
    const group = groups.get(task.dueDate) ?? [];
    group.push(task);
    groups.set(task.dueDate, group);
  }

  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, groupedTasks]) => ({ date, tasks: groupedTasks }));
}

export function taskMatchesView(task: Task, view: View, today: string): boolean {
  if (task.parentId !== null) return false;

  switch (view.kind) {
    case 'inbox':
      return isTaskOpen(task) && task.listId === INBOX_ID;
    case 'list':
      return isTaskOpen(task) && task.listId === view.listId;
    case 'today':
      return isTaskOpen(task) && task.dueDate !== null && task.dueDate <= today;
    case 'upcoming':
      return isTaskOpen(task) && task.dueDate !== null && task.dueDate > today;
    case 'completed':
      return isTaskDone(task);
    case 'tag':
      return isTaskOpen(task) && task.tags.includes(view.tag);
  }
}

export function validateListName(
  data: AppData,
  rawName: string,
  excludeListId?: string,
): { ok: true; name: string } | { ok: false; error: string } {
  const name = rawName.trim().replace(/\s+/g, ' ');
  if (name.length === 0) {
    return { ok: false, error: 'Enter a name for the list.' };
  }
  if (name.length > LIMITS.listName) {
    return { ok: false, error: `List names can be up to ${LIMITS.listName} characters.` };
  }

  const duplicate = data.lists.some(
    (list) =>
      list.id !== excludeListId && list.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
  );
  if (duplicate) {
    return { ok: false, error: 'A list with that name already exists.' };
  }

  return { ok: true, name };
}

function isValidTimestamp(value: string | null): value is string {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value));
}

function cleanTags(rawTags: string[]): string[] {
  return [
    ...new Set(
      (rawTags ?? [])
        .map((tag) => tag.normalize('NFKC').trim().toLowerCase())
        .filter((tag) => tag.length > 0 && tag.length <= LIMITS.tagLength),
    ),
  ].slice(0, LIMITS.tagsPerTask);
}

/**
 * Repairs persisted/imported task hierarchies:
 *  - drops duplicate task IDs, breaks parent cycles, removes missing parent links
 *  - promotes chains deeper than MAX_SUBTASK_DEPTH to root tasks
 *  - makes subtasks inherit their root list and clears root-only fields (tags/due date)
 *  - forces every descendant of a done task to done, with valid completion timestamps
 */
export function sanitizeData(data: AppData): AppData {
  const now = new Date().toISOString();
  const hasInbox = data.lists.some((list) => list.id === INBOX_ID);
  const lists = hasInbox
    ? data.lists.filter((list, index, all) => all.findIndex((l) => l.id === list.id) === index)
    : [createInboxList(now), ...data.lists.slice(0, LIMITS.lists - 1)];

  const listIds = new Set(lists.map((list) => list.id));
  const baseTasks = data.tasks
    .filter((task, index, all) => all.findIndex((t) => t.id === task.id) === index)
    .slice(0, LIMITS.tasks)
    .map((task) => ({
      ...task,
      title: task.title.trim() || 'Untitled task',
      description: (task.description ?? '').slice(0, LIMITS.taskDescription),
      parentId:
        typeof task.parentId === 'string' && task.parentId.length > 0 ? task.parentId : null,
      listId: listIds.has(task.listId) ? task.listId : INBOX_ID,
      dueDate: task.dueDate === null || isValidDateString(task.dueDate) ? task.dueDate : null,
      tags: cleanTags(task.tags),
      completedAt: isValidTimestamp(task.completedAt) ? task.completedAt : null,
    }));

  const byId = new Map(baseTasks.map((task) => [task.id, task]));
  const resolved = new Map<string, { parentId: string | null; depth: number }>();

  function resolveNode(
    id: string,
    trail: Set<string>,
  ): { parentId: string | null; depth: number } {
    const cached = resolved.get(id);
    if (cached) return cached;

    const task = byId.get(id) as Task;
    const rawParent = task.parentId;
    if (!rawParent || rawParent === id || !byId.has(rawParent)) {
      const root = { parentId: null, depth: 0 };
      resolved.set(id, root);
      return root;
    }

    if (trail.has(rawParent)) {
      // Break the cycle at this task; the rest of the chain becomes its descendants.
      const root = { parentId: null, depth: 0 };
      resolved.set(id, root);
      return root;
    }

    trail.add(id);
    const parentResolution = resolveNode(rawParent, trail);
    trail.delete(id);

    const resolution =
      parentResolution.depth + 1 > MAX_SUBTASK_DEPTH
        ? { parentId: null, depth: 0 }
        : { parentId: rawParent, depth: parentResolution.depth + 1 };
    resolved.set(id, resolution);
    return resolution;
  }

  for (const task of baseTasks) resolveNode(task.id, new Set());

  function findRoot(id: string): Task {
    let current = byId.get(id) as Task;
    const guard = new Set<string>();
    while (guard.size <= MAX_SUBTASK_DEPTH + 1) {
      guard.add(current.id);
      const parentId = resolved.get(current.id)?.parentId ?? null;
      if (!parentId) break;
      const parent = byId.get(parentId);
      if (!parent || guard.has(parent.id)) break;
      current = parent;
    }
    return current;
  }

  const normalized = new Map<string, Task>();

  for (const task of baseTasks) {
    const resolution = resolved.get(task.id) ?? { parentId: null, depth: 0 };
    const isSubtask = resolution.parentId !== null;
    const root = findRoot(task.id);
    const rootListId = listIds.has(root.listId) ? root.listId : INBOX_ID;
    let status = task.status;
    let completedAt = task.completedAt;

    if (status === 'done') {
      completedAt = completedAt ?? now;
    } else {
      completedAt = null;
    }

    normalized.set(task.id, {
      ...task,
      parentId: resolution.parentId,
      listId: rootListId,
      status,
      completedAt,
      tags: isSubtask ? [] : task.tags,
      dueDate: isSubtask ? null : task.dueDate,
    });
  }

  // Process parents before children so a done parent cascades completion through all levels.
  const byDepth = [...baseTasks].sort(
    (a, b) => (resolved.get(a.id)?.depth ?? 0) - (resolved.get(b.id)?.depth ?? 0),
  );
  for (const baseTask of byDepth) {
    const task = normalized.get(baseTask.id) as Task;
    if (!task.parentId) continue;
    const parent = normalized.get(task.parentId);
    if (parent?.status === 'done' && task.status !== 'done') {
      normalized.set(task.id, {
        ...task,
        status: 'done',
        completedAt: task.completedAt ?? parent.completedAt ?? now,
      });
    }
  }

  return {
    version: data.version,
    lists,
    tasks: baseTasks.map((task) => normalized.get(task.id) as Task),
  };
}
