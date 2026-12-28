export const DATA_VERSION = 3 as const;

/** Task workflow: to do → doing (half-filled circle) → done → to do. */
export const TASK_STATUSES = ['todo', 'doing', 'done'] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

export interface Task {
  id: string;
  title: string;
  description: string;
  /** Only root tasks carry tags; subtasks inherit their parent's context. */
  tags: string[];
  /** Local calendar date in YYYY-MM-DD format, or null when unscheduled. */
  dueDate: string | null;
  /** Null for top-level tasks; points at the parent task for subtasks. */
  parentId: string | null;
  status: TaskStatus;
  /** Set only while status is "done"; cleared when a task is reopened. */
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Root tasks sort higher first; siblings sort lower first (checklist order). */
  order: number;
}

export interface AppData {
  version: typeof DATA_VERSION;
  tasks: Task[];
}

export type View =
  | { kind: 'inbox' }
  | { kind: 'today' }
  | { kind: 'week' }
  | { kind: 'upcoming' }
  | { kind: 'completed' }
  | { kind: 'tag'; tag: string };

export interface TaskDraft {
  title: string;
  description?: string;
  tags?: string[];
  dueDate?: string | null;
}

export type TaskPatch = Partial<Pick<Task, 'title' | 'description' | 'tags' | 'dueDate'>>;

/** Where a dragged task should land relative to a drop target row. */
export type TaskDropPosition = 'before' | 'after' | 'inside';
