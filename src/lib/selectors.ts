import { INBOX_DEFAULT_NAME, LIMITS } from './constants';
import { isValidDateString } from './dates';
import { normalizeSubtasks } from './subtasks';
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

export function getListTaskCount(data: AppData, listId: string): number {
  return data.tasks.filter((task) => isTaskOpen(task) && task.listId === listId).length;
}

export function getInboxOpenCount(data: AppData): number {
  return getListTaskCount(data, INBOX_ID);
}

/** Open tasks that are due today or overdue. */
export function getTodayCount(tasks: Task[], today: string): number {
  return tasks.filter(
    (task) => isTaskOpen(task) && task.dueDate !== null && task.dueDate <= today,
  ).length;
}

export function getCompletedCount(tasks: Task[]): number {
  return tasks.filter(isTaskDone).length;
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
 * Callers pass today's local date so date logic stays deterministic and testable.
 */
export function getTasksForView(data: AppData, view: View, today: string): Task[] {
  const { tasks } = data;

  switch (view.kind) {
    case 'inbox':
      return tasks.filter((task) => isTaskOpen(task) && task.listId === INBOX_ID).sort(sortByOrder);
    case 'list':
      return tasks
        .filter((task) => isTaskOpen(task) && task.listId === view.listId)
        .sort(sortByOrder);
    case 'today':
      return tasks
        .filter(
          (task) => isTaskOpen(task) && task.dueDate !== null && task.dueDate <= today,
        )
        .sort(sortByDueThenOrder);
    case 'upcoming':
      return tasks
        .filter((task) => isTaskOpen(task) && task.dueDate !== null && task.dueDate > today)
        .sort(sortByDueThenOrder);
    case 'completed':
      return tasks
        .filter(isTaskDone)
        .sort((a, b) =>
          (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt),
        );
    case 'tag':
      return tasks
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

/** Basic cleanup used for persisted data and imported backups. */
export function sanitizeData(data: AppData): AppData {
  const now = new Date().toISOString();
  const hasInbox = data.lists.some((list) => list.id === INBOX_ID);
  const lists = hasInbox
    ? data.lists.filter((list, index, all) => all.findIndex((l) => l.id === list.id) === index)
    : [createInboxList(now), ...data.lists];

  const listIds = new Set(lists.map((list) => list.id));
  const tasks = data.tasks
    .filter((task, index, all) => all.findIndex((t) => t.id === task.id) === index)
    .slice(0, LIMITS.tasks)
    .map((task) => {
      const dueDate = task.dueDate === null || isValidDateString(task.dueDate) ? task.dueDate : null;
      return {
        ...task,
        title: task.title.trim() || 'Untitled task',
        listId: listIds.has(task.listId) ? task.listId : INBOX_ID,
        dueDate,
        tags: [
          ...new Set(
            task.tags
              .map((tag) => tag.normalize('NFKC').trim().toLowerCase())
              .filter((tag) => tag.length > 0 && tag.length <= LIMITS.tagLength),
          ),
        ].slice(0, LIMITS.tagsPerTask),
        subtasks: normalizeSubtasks(task.subtasks, {
          forceCompleted: isTaskDone(task),
          now,
        }),
      };
    });

  return { version: data.version, lists, tasks };
}
