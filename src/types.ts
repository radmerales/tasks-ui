export const DATA_VERSION = 3 as const;

/** Task workflow: to do → doing (half-filled circle) → done → to do. */
export const TASK_STATUSES = ['todo', 'doing', 'done'] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Recurring repeat presets. */
export const RECURRENCE_OPTIONS = ['daily', 'weekdays', 'weekly', 'monthly'] as const;

export type RecurrencePreset = (typeof RECURRENCE_OPTIONS)[number];

/** Units available for custom "every N days/weeks/months" schedules. */
export const RECURRENCE_UNITS = ['day', 'week', 'month'] as const;

export type RecurrenceUnit = (typeof RECURRENCE_UNITS)[number];

/** Largest custom interval allowed, to keep schedules practical and input safe. */
export const MAX_RECURRENCE_INTERVAL = 99;

/** Custom interval such as every 3 days, every 2 weeks, or every 6 months. */
export interface IntervalRecurrence {
  every: number;
  unit: RecurrenceUnit;
}

export type Recurrence = RecurrencePreset | IntervalRecurrence;

export interface Task {
  id: string;
  title: string;
  description: string;
  /** Only root tasks carry tags; subtasks inherit their parent's context. */
  tags: string[];
  /** Local start/due date in YYYY-MM-DD format, or null when unscheduled. */
  dueDate: string | null;
  /** Optional inclusive end date for multi-day tasks; null by default. */
  endDate: string | null;
  /** Null for top-level tasks; points at the parent task for subtasks. */
  parentId: string | null;
  status: TaskStatus;
  /** Set only while status is "done"; cleared when a task is reopened. */
  completedAt: string | null;
  /** Repeat schedule for recurring tasks; null for one-off tasks. */
  recurrence: Recurrence | null;
  createdAt: string;
  updatedAt: string;
  /** Root tasks sort higher first; siblings sort lower first (checklist order). */
  order: number;
}

export interface AppData {
  version: typeof DATA_VERSION;
  tasks: Task[];
  /** Optional per-tag palette overrides; tags without an entry use a deterministic hash. */
  tagColors: Record<string, number>;
  /** Completed check-in dates (YYYY-MM-DD) keyed by root task id for #habits tasks. */
  habitCompletions?: Record<string, string[]>;
}

export type View =
  | { kind: 'inbox' }
  | { kind: 'all' }
  | { kind: 'today' }
  | { kind: 'habits' }
  | { kind: 'calendar' }
  | { kind: 'completed' }
  | { kind: 'insights' }
  | { kind: 'tag'; tag: string };

export interface TaskDraft {
  title: string;
  description?: string;
  tags?: string[];
  dueDate?: string | null;
  endDate?: string | null;
  recurrence?: Recurrence | null;
}

export type TaskPatch = Partial<
  Pick<Task, 'title' | 'description' | 'tags' | 'dueDate' | 'endDate' | 'recurrence'>
>;

/** Where a dragged task should land relative to a drop target row. */
export type TaskDropPosition = 'before' | 'after' | 'inside';
