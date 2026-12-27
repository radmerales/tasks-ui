import { z } from 'zod';
import {
  DATA_VERSION,
  INBOX_ID,
  TASK_STATUSES,
  type AppData,
  type Task,
} from '../types';
import { LIMITS } from './constants';
import { isValidDateString } from './dates';
import { sanitizeData } from './selectors';
import { normalizeSubtasks } from './subtasks';
import { normalizeTagName } from './tags';

const idSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/, 'Invalid identifier');

const timestampSchema = z
  .string()
  .min(1)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid timestamp');

const tagSchema = z
  .string()
  .max(LIMITS.tagLength)
  .refine(
    (value) => normalizeTagName(value) === value,
    'Tags must be lowercase letters, numbers, hyphens or underscores',
  );

const subtaskSchema = z
  .object({
    id: idSchema,
    title: z.string().trim().min(1).max(LIMITS.subtaskTitle),
    completed: z.boolean(),
    completedAt: timestampSchema.nullable(),
    createdAt: timestampSchema,
  })
  .strict();

/**
 * Accepts both task shapes:
 *  - current: `status: "todo" | "doing" | "done"`
 *  - legacy (before the Doing state): `completed: boolean`
 * Older exports also omitted subtasks, so those default to an empty checklist.
 */
const rawTaskSchema = z
  .object({
    id: idSchema,
    title: z.string().trim().min(1).max(LIMITS.taskTitle),
    description: z.string().max(LIMITS.taskDescription),
    tags: z.array(tagSchema).max(LIMITS.tagsPerTask),
    dueDate: z
      .string()
      .nullable()
      .refine((value) => value === null || isValidDateString(value), 'Invalid due date'),
    listId: idSchema,
    status: z.enum(TASK_STATUSES).optional(),
    completed: z.boolean().optional(),
    completedAt: timestampSchema.nullable().optional(),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
    order: z.number().finite(),
    subtasks: z.array(subtaskSchema).max(LIMITS.subtasksPerTask).default([]),
  })
  .strict()
  .superRefine((task, ctx) => {
    if (task.status === undefined && task.completed === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['status'],
        message: 'A task needs a status or a legacy completed flag',
      });
    }
  });

function upgradeRawTask(raw: z.infer<typeof rawTaskSchema>): Task {
  const status = raw.status ?? (raw.completed ? 'done' : 'todo');
  const completedAt = status === 'done' ? (raw.completedAt ?? raw.updatedAt) : null;

  return {
    id: raw.id,
    title: raw.title,
    description: raw.description,
    tags: raw.tags,
    dueDate: raw.dueDate,
    listId: raw.listId,
    status,
    completedAt,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    order: raw.order,
    subtasks: normalizeSubtasks(raw.subtasks, {
      forceCompleted: status === 'done',
      now: raw.updatedAt,
    }),
  };
}

const taskSchema = rawTaskSchema.transform(upgradeRawTask);

const listSchema = z
  .object({
    id: idSchema,
    name: z.string().trim().min(1).max(LIMITS.listName),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
  })
  .strict();

export const appDataSchema = z
  .object({
    version: z.literal(DATA_VERSION),
    tasks: z.array(taskSchema).max(LIMITS.tasks),
    lists: z.array(listSchema).min(1).max(LIMITS.lists),
  })
  .strict();

export const backupFileSchema = z
  .object({
    app: z.literal('tasks-ui'),
    version: z.literal(DATA_VERSION),
    exportedAt: timestampSchema,
    data: appDataSchema,
  })
  .strict();

export type BackupFile = z.infer<typeof backupFileSchema>;

export function createBackup(data: AppData, now: Date = new Date()): BackupFile {
  return {
    app: 'tasks-ui',
    version: DATA_VERSION,
    exportedAt: now.toISOString(),
    data: {
      version: data.version,
      lists: data.lists.map((list) => ({ ...list })),
      tasks: data.tasks.map((task) => ({
        ...task,
        tags: [...task.tags],
        subtasks: task.subtasks.map((subtask) => ({ ...subtask })),
      })),
    },
  };
}

export type ParseResult =
  | { ok: true; data: AppData }
  | { ok: false; error: string };

function findDuplicate(values: string[]): string | null {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) return value;
    seen.add(value);
  }
  return null;
}

/**
 * Validates an exported backup file and returns normalized AppData.
 * All fields are checked against strict schemas before they enter the store.
 */
export function parseBackupFile(text: string): ParseResult {
  if (new TextEncoder().encode(text).length > LIMITS.backupBytes) {
    return { ok: false, error: 'That backup file is too large (maximum 5 MB).' };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }

  const parsed = backupFileSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'That file is not a valid Tasks UI backup. Choose a JSON file exported from this app.',
    };
  }

  const backup = parsed.data;
  const duplicateList = findDuplicate(backup.data.lists.map((list) => list.id));
  if (duplicateList) {
    return { ok: false, error: 'That backup contains duplicate list identifiers.' };
  }

  const duplicateTask = findDuplicate(backup.data.tasks.map((task) => task.id));
  if (duplicateTask) {
    return { ok: false, error: 'That backup contains duplicate task identifiers.' };
  }

  // Make sure Inbox exists even for hand-edited backups.
  const hasInbox = backup.data.lists.some((list) => list.id === INBOX_ID);
  const data = sanitizeData({
    version: DATA_VERSION,
    lists: hasInbox ? backup.data.lists : [createFallbackInbox(), ...backup.data.lists],
    tasks: backup.data.tasks,
  });

  return { ok: true, data };
}

function createFallbackInbox() {
  const now = new Date().toISOString();
  return { id: INBOX_ID, name: 'Inbox', createdAt: now, updatedAt: now };
}
