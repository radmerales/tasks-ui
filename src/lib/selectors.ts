import { LIMITS, MAX_SUBTASK_DEPTH } from './constants';
import { getNextDays, isValidDateString } from './dates';
import { isTaskDone, isTaskOpen } from './task-status';
import { normalizeTagName } from './tags';
import type { AppData, Task, View } from '../types';

/** True when a tag equals the selected tag or lives beneath it with `/` nesting. */
export function tagMatches(tags: string[], tag: string): boolean {
  return tags.some((entry) => entry === tag || entry.startsWith(`${tag}/`));
}

/** Open root tasks across the workspace. Subtasks live under their parents. */
export function getInboxOpenCount(data: AppData): number {
  return data.tasks.filter((task) => task.parentId === null && isTaskOpen(task)).length;
}

/** Open tasks (including dated subtasks) that are due today or overdue. */
export function getTodayCount(tasks: Task[], today: string): number {
  return tasks.filter(
    (task) => isTaskOpen(task) && task.dueDate !== null && task.dueDate <= today,
  ).length;
}

export function getCompletedCount(tasks: Task[]): number {
  return tasks.filter((task) => task.parentId === null && isTaskDone(task)).length;
}

/** Open root tasks waiting in the backlog (no due date), in manual order. */
export function getBacklogTasks(data: AppData): Task[] {
  return data.tasks
    .filter((task) => task.parentId === null && isTaskOpen(task) && task.dueDate === null)
    .sort(sortByOrder);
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
 * Returns the tasks that belong to a view, already in display order.
 * Inbox, tags, and completed keep subtasks nested under their parents. Dated views
 * (Today, 3 days, Upcoming) also include dated subtasks as standalone entries in
 * addition to rendering them under their parents.
 * Callers pass today's local date so date logic stays deterministic and testable.
 */
export function getTasksForView(data: AppData, view: View, today: string): Task[] {
  const roots = data.tasks.filter((task) => task.parentId === null);

  switch (view.kind) {
    case 'inbox':
      return roots.filter(isTaskOpen).sort(sortByOrder);
    case 'today':
      return data.tasks
        .filter(
          (task) => isTaskOpen(task) && task.dueDate !== null && task.dueDate <= today,
        )
        .sort(sortByDueThenOrder);
    case 'week': {
      const nextDays = new Set(getNextDays(today, 3));
      return data.tasks
        .filter(
          (task) =>
            isTaskOpen(task) && task.dueDate !== null && nextDays.has(task.dueDate),
        )
        .sort(sortByDueThenOrder);
    }
    case 'upcoming':
      return data.tasks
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
        .filter((task) => isTaskOpen(task) && tagMatches(task.tags, view.tag))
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
      return isTaskOpen(task);
    case 'today':
      return isTaskOpen(task) && task.dueDate !== null && task.dueDate <= today;
    case 'week':
      return (
        isTaskOpen(task) &&
        (task.dueDate === null || getNextDays(today, 3).includes(task.dueDate))
      );
    case 'upcoming':
      return isTaskOpen(task) && task.dueDate !== null && task.dueDate > today;
    case 'completed':
      return isTaskDone(task);
    case 'tag':
      return isTaskOpen(task) && tagMatches(task.tags, view.tag);
  }
}

function isValidTimestamp(value: string | null): value is string {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value));
}

function cleanTags(rawTags: string[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of rawTags ?? []) {
    const normalized = normalizeTagName(raw);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    tags.push(normalized);
    if (tags.length >= LIMITS.tagsPerTask) break;
  }
  return tags;
}

/**
 * Repairs persisted/imported task hierarchies:
 *  - drops duplicate task IDs, breaks parent cycles, removes missing parent links
 *  - promotes chains deeper than MAX_SUBTASK_DEPTH to root tasks
 *  - clears root-only tags on subtasks
 *  - forces every descendant of a done task to done, with valid completion timestamps
 */
export function sanitizeData(data: AppData): AppData {
  const now = new Date().toISOString();

  const baseTasks = data.tasks
    .filter((task, index, all) => all.findIndex((t) => t.id === task.id) === index)
    .slice(0, LIMITS.tasks)
    .map((task) => ({
      ...task,
      title: task.title.trim() || 'Untitled task',
      description: (task.description ?? '').slice(0, LIMITS.taskDescription),
      parentId:
        typeof task.parentId === 'string' && task.parentId.length > 0 ? task.parentId : null,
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

  const normalized = new Map<string, Task>();

  for (const task of baseTasks) {
    const resolution = resolved.get(task.id) ?? { parentId: null, depth: 0 };
    const isSubtask = resolution.parentId !== null;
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
      status,
      completedAt,
      tags: isSubtask ? [] : task.tags,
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
    tasks: baseTasks.map((task) => normalized.get(task.id) as Task),
  };
}
