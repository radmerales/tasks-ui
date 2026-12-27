import { MAX_SUBTASK_DEPTH } from './constants';
import { isTaskOpen } from './task-status';
import type { Task, TaskDropPosition } from '../types';

export interface SubtaskProgress {
  total: number;
  completed: number;
  /** Direct open subtasks in checklist order. */
  open: Task[];
}

function compareSiblings(a: Task, b: Task): number {
  if (a.order !== b.order) return a.order - b.order;
  const created = a.createdAt.localeCompare(b.createdAt);
  if (created !== 0) return created;
  return a.id.localeCompare(b.id);
}

/** Direct children of a task in checklist order. */
export function getDirectChildren(
  tasks: Task[],
  parentId: string,
  options: { openOnly?: boolean } = {},
): Task[] {
  return tasks
    .filter(
      (task) =>
        task.parentId === parentId && (!options.openOnly || isTaskOpen(task)),
    )
    .sort(compareSiblings);
}

/** Direct open subtasks in checklist order. */
export function getOpenSubtasks(tasks: Task[], parentId: string): Task[] {
  return getDirectChildren(tasks, parentId, { openOnly: true });
}

/** A task plus all of its descendants, depth-first in checklist order. */
export function getSubtreeTasks(tasks: Task[], taskId: string): Task[] {
  const byParent = new Map<string, Task[]>();
  const byId = new Map(tasks.map((task) => [task.id, task]));

  for (const task of tasks) {
    if (!task.parentId) continue;
    const siblings = byParent.get(task.parentId) ?? [];
    siblings.push(task);
    byParent.set(task.parentId, siblings);
  }
  for (const siblings of byParent.values()) siblings.sort(compareSiblings);

  const root = byId.get(taskId);
  if (!root) return [];

  const result: Task[] = [];
  const seen = new Set<string>();
  const stack: Task[] = [root];

  while (stack.length > 0) {
    const current = stack.pop() as Task;
    if (seen.has(current.id)) continue;
    seen.add(current.id);
    result.push(current);

    const children = byParent.get(current.id) ?? [];
    for (let index = children.length - 1; index >= 0; index -= 1) {
      stack.push(children[index] as Task);
    }
  }

  return result;
}

export function getDescendantTasks(tasks: Task[], taskId: string): Task[] {
  return getSubtreeTasks(tasks, taskId).slice(1);
}

/**
 * Progress for a parent counts every descendant task, so nested steps are included
 * in the parent's completed/total summary.
 */
export function getSubtaskProgress(tasks: Task[], parentId: string): SubtaskProgress {
  const descendants = getDescendantTasks(tasks, parentId);
  const completed = descendants.filter((task) => !isTaskOpen(task)).length;
  return {
    total: descendants.length,
    completed,
    open: getOpenSubtasks(tasks, parentId),
  };
}

/** Depth of a task in the hierarchy: root tasks are 0, direct subtasks are 1, and so on. */
export function getTaskDepth(tasks: Task[], taskId: string): number {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  let depth = 0;
  let current = byId.get(taskId);
  const seen = new Set<string>();

  while (current?.parentId) {
    if (seen.has(current.id)) return 0;
    seen.add(current.id);
    const parent = byId.get(current.parentId);
    if (!parent) return 0;
    depth += 1;
    current = parent;
  }

  return depth;
}

export function canAddSubtask(tasks: Task[], parentId: string): boolean {
  return getTaskDepth(tasks, parentId) < MAX_SUBTASK_DEPTH;
}

/** IDs of a task and all descendants. */
export function getSubtreeIds(tasks: Task[], taskId: string): Set<string> {
  return new Set(getSubtreeTasks(tasks, taskId).map((task) => task.id));
}


/** Height of a task's subtree: a leaf is 0, a task with one level of children is 1. */
export function getSubtreeHeight(tasks: Task[], taskId: string): number {
  const rootDepth = getTaskDepth(tasks, taskId);
  return getDescendantTasks(tasks, taskId).reduce(
    (height, descendant) => Math.max(height, getTaskDepth(tasks, descendant.id) - rootDepth),
    0,
  );
}

/**
 * Whether a task can be dropped relative to another task without creating a cycle,
 * nesting below the maximum depth, or placing anything under a completed task.
 */
export function canMoveTask(
  tasks: Task[],
  taskId: string,
  targetId: string,
  position: TaskDropPosition,
): boolean {
  const task = tasks.find((entry) => entry.id === taskId);
  const target = tasks.find((entry) => entry.id === targetId);
  if (!task || !target) return false;
  // Includes taskId === targetId and dropping a task into one of its own descendants.
  if (getSubtreeIds(tasks, taskId).has(targetId)) return false;
  if (task.status === 'done' || target.status === 'done') return false;

  const destinationParentId = position === 'inside' ? target.id : target.parentId;
  if (destinationParentId !== null) {
    const parent = tasks.find((entry) => entry.id === destinationParentId);
    if (!parent || parent.status === 'done') return false;
  }

  const destinationDepth =
    destinationParentId === null ? 0 : getTaskDepth(tasks, destinationParentId) + 1;
  return destinationDepth + getSubtreeHeight(tasks, taskId) <= MAX_SUBTASK_DEPTH;
}
