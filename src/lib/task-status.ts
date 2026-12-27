import type { Task, TaskStatus } from '../types';

const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To do',
  doing: 'Doing',
  done: 'Done',
};

const STATUS_ACTION_LABELS: Record<TaskStatus, string> = {
  todo: 'doing',
  doing: 'done',
  done: 'to do',
};

const STATUS_MENU_LABELS: Record<TaskStatus, string> = {
  todo: 'Start task',
  doing: 'Complete task',
  done: 'Mark as to do',
};

/** The status a task moves to when its status circle (or menu action) is activated. */
export function nextTaskStatus(status: TaskStatus): TaskStatus {
  switch (status) {
    case 'todo':
      return 'doing';
    case 'doing':
      return 'done';
    case 'done':
      return 'todo';
  }
}

export function statusLabel(status: TaskStatus): string {
  return STATUS_LABELS[status];
}

/** Action phrase used in accessible labels: Mark "X" as {this}. */
export function statusActionLabel(status: TaskStatus): string {
  return STATUS_ACTION_LABELS[status];
}

export function statusMenuLabel(status: TaskStatus): string {
  return STATUS_MENU_LABELS[status];
}

/** Any task that is not done still belongs in Inbox, Today, Upcoming, lists, and tags. */
export function isTaskOpen(task: Pick<Task, 'status'>): boolean {
  return task.status !== 'done';
}

export function isTaskDone(task: Pick<Task, 'status'>): boolean {
  return task.status === 'done';
}
