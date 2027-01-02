import type { Task, TaskStatus } from '../types';

const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To do',
  doing: 'Doing',
  done: 'Done',
};

const HABIT_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To do',
  doing: 'Partial',
  done: 'Done',
};

const STATUS_ACTION_LABELS: Record<TaskStatus, string> = {
  todo: 'doing',
  doing: 'done',
  done: 'to do',
};

const HABIT_STATUS_ACTION_LABELS: Record<TaskStatus, string> = {
  todo: 'partial',
  doing: 'done',
  done: 'to do',
};

const STATUS_MENU_LABELS: Record<TaskStatus, string> = {
  todo: 'Start task',
  doing: 'Complete task',
  done: 'Mark as to do',
};

const HABIT_STATUS_MENU_LABELS: Record<TaskStatus, string> = {
  todo: 'Mark as partial',
  doing: 'Complete habit',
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

/** The status a task moves to when its status circle is Ctrl/⌘-clicked. */
export function previousTaskStatus(status: TaskStatus): TaskStatus {
  switch (status) {
    case 'todo':
      return 'done';
    case 'doing':
      return 'todo';
    case 'done':
      return 'doing';
  }
}

export function statusLabel(status: TaskStatus, isHabit = false): string {
  return (isHabit ? HABIT_STATUS_LABELS : STATUS_LABELS)[status];
}

/** Action phrase used in accessible labels: Mark "X" as {this}. */
export function statusActionLabel(status: TaskStatus, isHabit = false): string {
  return (isHabit ? HABIT_STATUS_ACTION_LABELS : STATUS_ACTION_LABELS)[status];
}

/** Reverse action phrase shown in the status circle tooltip. */
export function statusPreviousActionLabel(status: TaskStatus, isHabit = false): string {
  return statusLabel(previousTaskStatus(status), isHabit).toLowerCase();
}

export function statusMenuLabel(status: TaskStatus, isHabit = false): string {
  return (isHabit ? HABIT_STATUS_MENU_LABELS : STATUS_MENU_LABELS)[status];
}

/** Any task that is not done still belongs in Inbox, Today, All tasks, and tag views. */
export function isTaskOpen(task: Pick<Task, 'status'>): boolean {
  return task.status !== 'done';
}

export function isTaskDone(task: Pick<Task, 'status'>): boolean {
  return task.status === 'done';
}
