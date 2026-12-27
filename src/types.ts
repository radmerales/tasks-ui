export const DATA_VERSION = 1 as const;
export const INBOX_ID = 'inbox';

/** Task workflow: to do → doing (half-filled circle) → done → to do. */
export const TASK_STATUSES = ['todo', 'doing', 'done'] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
  completedAt: string | null;
  createdAt: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  tags: string[];
  /** Local calendar date in YYYY-MM-DD format, or null when unscheduled. */
  dueDate: string | null;
  listId: string;
  status: TaskStatus;
  /** Set only while status is "done"; cleared when a task is reopened. */
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Higher values sort first within a list. */
  order: number;
  /** Lightweight checklist steps owned by this task; never shown as standalone tasks. */
  subtasks: Subtask[];
}

export interface TaskList {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppData {
  version: typeof DATA_VERSION;
  tasks: Task[];
  lists: TaskList[];
}

export type View =
  | { kind: 'inbox' }
  | { kind: 'today' }
  | { kind: 'upcoming' }
  | { kind: 'completed' }
  | { kind: 'list'; listId: string }
  | { kind: 'tag'; tag: string };

export interface TaskDraft {
  title: string;
  description?: string;
  tags?: string[];
  dueDate?: string | null;
  listId?: string;
}

export type TaskPatch = Partial<
  Pick<Task, 'title' | 'description' | 'tags' | 'dueDate' | 'listId' | 'subtasks'>
>;
