import { LIMITS, MAX_SUBTASK_DEPTH } from './constants';
import { isValidDateString } from './dates';
import { getHabitTasks, sanitizeHabitCompletions } from './habits';
import { normalizeRecurrence } from './recurrence';
import { isTaskDone, isTaskOpen } from './task-status';
import { normalizeTagName, sanitizeTagColors } from './tags';
import type { AppData, Task, View } from '../types';

/** True when a tag equals the selected tag or lives beneath it with `/` nesting. */
export function tagMatches(tags: string[], tag: string): boolean {
  return tags.some((entry) => entry === tag || entry.startsWith(`${tag}/`));
}

/** Open untagged root tasks in the Inbox. Subtasks live under their parents. */
export function getInboxOpenCount(data: AppData): number {
  return data.tasks.filter(
    (task) => task.parentId === null && isTaskOpen(task) && task.tags.length === 0,
  ).length;
}

/** Total root tasks across every tag and status. */
export function getAllTasksCount(data: AppData): number {
  return data.tasks.filter((task) => task.parentId === null).length;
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

function sortByOrder(a: Task, b: Task): number {
  if (b.order !== a.order) return b.order - a.order;
  const created = b.createdAt.localeCompare(a.createdAt);
  if (created !== 0) return created;
  return a.id.localeCompare(b.id);
}

function sortByDueThenOrder(a: Task, b: Task): number {
  const dueCompare = (a.dueDate ?? '').localeCompare(b.dueDate ?? '');
  if (dueCompare !== 0) return dueCompare;
  return sortByOrder(a, b);
}

/**
 * Returns the tasks that belong to a view, already in display order.
 * Inbox (untagged), All tasks, tags, and completed keep subtasks nested under their parents. Dated views
 * (Today) also include dated subtasks as standalone entries in addition
 * to rendering them under their parents.
 * Callers pass today's local date so date logic stays deterministic and testable.
 */
export function getTasksForView(data: AppData, view: View, today: string): Task[] {
  const roots = data.tasks.filter((task) => task.parentId === null);

  switch (view.kind) {
    case 'inbox':
      return roots
        .filter((task) => isTaskOpen(task) && task.tags.length === 0)
        .sort(sortByOrder);
    case 'all': {
      const open = roots.filter(isTaskOpen).sort(sortByOrder);
      const done = roots
        .filter(isTaskDone)
        .sort((a, b) =>
          (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt),
        );
      return [...open, ...done];
    }
    case 'today':
      return data.tasks
        .filter(
          (task) => isTaskOpen(task) && task.dueDate !== null && task.dueDate <= today,
        )
        .sort(sortByDueThenOrder);
    case 'habits':
      return getHabitTasks(data.tasks);
    case 'calendar':
      return roots
        .filter((task) => task.dueDate !== null)
        .sort(sortByDueThenOrder);
    case 'completed':
      return roots
        .filter(isTaskDone)
        .sort((a, b) =>
          (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt),
        );
    case 'insights':
      return [];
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
      return isTaskOpen(task) && task.tags.length === 0;
    case 'all':
      return true;
    case 'today':
      return isTaskOpen(task) && task.dueDate !== null && task.dueDate <= today;
    case 'habits':
      return getHabitTasks([task]).length > 0;
    case 'calendar':
      return task.dueDate !== null;
    case 'completed':
      return isTaskDone(task);
    case 'insights':
      return false;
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

const FALLBACK_TIMESTAMP = '1970-01-01T00:00:00.000Z';

function validTimestampOrNull(value: string | null): string | null {
  return isValidTimestamp(value) ? value : null;
}

/**
 * Repairs persisted/imported task hierarchies:
 *  - drops duplicate task IDs, breaks parent cycles, removes missing parent links
 *  - promotes chains deeper than MAX_SUBTASK_DEPTH to root tasks
 *  - clears root-only tags on subtasks
 *  - forces every descendant of a done task to done, with deterministic completion timestamps
 *
 * This function is O(n), iterative (no recursion over untrusted chains), and pure: it
 * never reads the wall clock. The same input always produces the same output.
 */
export function sanitizeData(data: AppData): AppData {
  const seen = new Set<string>();
  const uniqueTasks: Task[] = [];
  for (const task of data.tasks) {
    if (seen.has(task.id)) continue;
    seen.add(task.id);
    uniqueTasks.push(task);
    if (uniqueTasks.length >= LIMITS.tasks) break;
  }

  const baseTasks = uniqueTasks.map((task) => {
    const dueDate =
      task.dueDate !== null && isValidDateString(task.dueDate) ? task.dueDate : null;
    const rawEndDate =
      task.endDate !== undefined && task.endDate !== null && isValidDateString(task.endDate)
        ? task.endDate
        : null;
    const endDate =
      dueDate === null || rawEndDate === null
        ? null
        : rawEndDate < dueDate
          ? dueDate
          : rawEndDate;
    return {
      ...task,
      title: task.title.trim() || 'Untitled task',
      description: (task.description ?? '').slice(0, LIMITS.taskDescription),
      parentId:
        typeof task.parentId === 'string' && task.parentId.length > 0 ? task.parentId : null,
      dueDate,
      endDate,
      tags: cleanTags(task.tags),
      completedAt: validTimestampOrNull(task.completedAt),
      recurrence: normalizeRecurrence(task.recurrence),
    };
  });

  const byId = new Map(baseTasks.map((task) => [task.id, task]));
  const effectiveParent = new Map<string, string | null>();
  for (const task of baseTasks) {
    const rawParent = task.parentId;
    effectiveParent.set(
      task.id,
      rawParent && rawParent !== task.id && byId.has(rawParent) ? rawParent : null,
    );
  }

  // Break cycles deterministically in lexicographic ID order. Each node is visited once;
  // the smallest ID in each cycle becomes the root.
  const state = new Map<string, 0 | 1 | 2>();
  const sortedIds = baseTasks.map((task) => task.id).sort((a, b) => a.localeCompare(b));
  for (const startId of sortedIds) {
    if (state.get(startId) === 2) continue;
    const path: string[] = [];
    const position = new Map<string, number>();
    let current: string | null = startId;

    while (current !== null && state.get(current) !== 2) {
      const currentState = state.get(current) ?? 0;
      if (currentState === 1) {
        const cycleStart = position.get(current);
        if (cycleStart !== undefined) {
          const cycle = path.slice(cycleStart);
          let rootId = cycle[0] as string;
          for (const id of cycle) {
            if (id.localeCompare(rootId) < 0) rootId = id;
          }
          effectiveParent.set(rootId, null);
        }
        break;
      }
      state.set(current, 1);
      position.set(current, path.length);
      path.push(current);
      current = effectiveParent.get(current) ?? null;
    }

    for (const id of path) state.set(id, 2);
  }

  // Resolve depth/effective parents iteratively, promoting nodes beyond the max depth.
  const depths = new Map<string, number>();
  const resolvedParent = new Map<string, string | null>();
  for (const startId of sortedIds) {
    if (depths.has(startId)) continue;
    const path: string[] = [];
    let current: string | null = startId;

    while (current !== null && !depths.has(current)) {
      path.push(current);
      current = effectiveParent.get(current) ?? null;
    }

    for (let index = path.length - 1; index >= 0; index -= 1) {
      const id = path[index] as string;
      const parentId = effectiveParent.get(id) ?? null;
      const parentDepth = parentId === null ? -1 : (depths.get(parentId) ?? -1);
      if (parentId === null || parentDepth < 0) {
        depths.set(id, 0);
        resolvedParent.set(id, null);
      } else if (parentDepth + 1 > MAX_SUBTASK_DEPTH) {
        depths.set(id, 0);
        resolvedParent.set(id, null);
      } else {
        depths.set(id, parentDepth + 1);
        resolvedParent.set(id, parentId);
      }
    }
  }

  const normalized = new Map<string, Task>();
  for (const task of baseTasks) {
    const parentId = resolvedParent.get(task.id) ?? null;
    let status = task.status;
    let completedAt = task.completedAt;

    if (status === 'done') {
      completedAt =
        completedAt ??
        validTimestampOrNull(task.updatedAt) ??
        validTimestampOrNull(task.createdAt) ??
        FALLBACK_TIMESTAMP;
    } else {
      completedAt = null;
    }

    normalized.set(task.id, {
      ...task,
      parentId,
      status,
      completedAt,
      tags: parentId === null ? task.tags : [],
    });
  }

  // Parents always have a smaller depth than their children, so buckets cascade in order.
  const buckets: Task[][] = Array.from({ length: MAX_SUBTASK_DEPTH + 1 }, () => []);
  for (const task of baseTasks) {
    const depth = depths.get(task.id) ?? 0;
    buckets[depth]?.push(task);
  }
  for (let depth = 1; depth <= MAX_SUBTASK_DEPTH; depth += 1) {
    for (const baseTask of buckets[depth] ?? []) {
      const task = normalized.get(baseTask.id);
      if (!task?.parentId) continue;
      const parent = normalized.get(task.parentId);
      if (parent?.status === 'done' && task.status !== 'done') {
        normalized.set(task.id, {
          ...task,
          status: 'done',
          completedAt:
            parent.completedAt ??
            validTimestampOrNull(parent.updatedAt) ??
            validTimestampOrNull(parent.createdAt) ??
            FALLBACK_TIMESTAMP,
        });
      }
    }
  }

  const finalTasks = baseTasks.map((task) => normalized.get(task.id) as Task);
  return {
    version: data.version,
    tasks: finalTasks,
    tagColors: sanitizeTagColors(data.tagColors),
    habitCompletions: sanitizeHabitCompletions(
      data.habitCompletions,
      new Set(finalTasks.map((task) => task.id)),
    ),
  };
}
