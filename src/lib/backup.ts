import { z } from 'zod';
import {
  DATA_VERSION,
  INBOX_ID,
  TASK_STATUSES,
  type AppData,
  type Task,
  type TaskList,
} from '../types';
import { LIMITS } from './constants';
import { isValidDateString } from './dates';
import { createId } from './ids';
import { sanitizeData } from './selectors';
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

/** Subtasks as they were stored inside a parent task in backup version 1. */
const legacySubtaskSchema = z
  .object({
    id: idSchema,
    title: z.string().trim().min(1).max(LIMITS.subtaskTitle),
    completed: z.boolean(),
    completedAt: timestampSchema.nullable(),
    createdAt: timestampSchema,
  })
  .strict();

const baseTaskFields = {
  id: idSchema,
  title: z.string().trim().min(1).max(LIMITS.taskTitle),
  description: z.string().max(LIMITS.taskDescription),
  tags: z.array(tagSchema).max(LIMITS.tagsPerTask),
  dueDate: z
    .string()
    .nullable()
    .refine((value) => value === null || isValidDateString(value), 'Invalid due date'),
  listId: idSchema,
  // Current tasks use status; older backups use a completed boolean. Both are accepted.
  status: z.enum(TASK_STATUSES).optional(),
  completed: z.boolean().optional(),
  completedAt: timestampSchema.nullable().optional(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  order: z.number().finite(),
};

function requireStatus(
  task: { status?: string; completed?: boolean },
  ctx: z.RefinementCtx,
) {
  if (task.status === undefined && task.completed === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['status'],
      message: 'A task needs a status or a legacy completed flag',
    });
  }
}

const rawV1TaskSchema = z
  .object({
    ...baseTaskFields,
    subtasks: z.array(legacySubtaskSchema).max(LIMITS.subtasksPerTask).default([]),
  })
  .strict()
  .superRefine(requireStatus);

const rawV2TaskSchema = z
  .object({
    ...baseTaskFields,
    parentId: idSchema.nullable().default(null),
  })
  .strict()
  .superRefine(requireStatus);

const listSchema = z
  .object({
    id: idSchema,
    name: z.string().trim().min(1).max(LIMITS.listName),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
  })
  .strict();

const rawAppDataSchema = z.union([
  z
    .object({
      version: z.literal(1),
      tasks: z.array(rawV1TaskSchema).max(LIMITS.tasks),
      lists: z.array(listSchema).min(1).max(LIMITS.lists),
    })
    .strict(),
  z
    .object({
      version: z.literal(2),
      tasks: z.array(rawV2TaskSchema).max(LIMITS.tasks),
      lists: z.array(listSchema).min(1).max(LIMITS.lists),
    })
    .strict(),
]);

type RawV1Task = z.infer<typeof rawV1TaskSchema>;
type RawV2Task = z.infer<typeof rawV2TaskSchema>;
type RawAppData = z.infer<typeof rawAppDataSchema>;

function upgradeTask(raw: RawV1Task | RawV2Task, parentId: string | null): Task {
  const status = raw.status ?? (raw.completed ? 'done' : 'todo');
  const completedAt = status === 'done' ? (raw.completedAt ?? raw.updatedAt) : null;

  return {
    id: raw.id,
    title: raw.title,
    description: raw.description,
    tags: raw.tags,
    dueDate: raw.dueDate,
    listId: raw.listId,
    parentId,
    status,
    completedAt,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    order: raw.order,
  };
}

function flattenLegacySubtasks(rawTask: RawV1Task, rootListId: string): Task[] {
  return rawTask.subtasks.map((subtask, index) => {
    const status = subtask.completed ? 'done' : 'todo';
    return {
      id: subtask.id,
      title: subtask.title,
      description: '',
      tags: [],
      dueDate: null,
      listId: rootListId,
      parentId: rawTask.id,
      status,
      completedAt: status === 'done' ? (subtask.completedAt ?? rawTask.updatedAt) : null,
      createdAt: subtask.createdAt,
      updatedAt: subtask.completedAt ?? subtask.createdAt,
      order: index + 1,
    };
  });
}

/**
 * Converts raw stored/imported data into the current flat task hierarchy:
 *  - version 1: embedded Subtask[] become child Task elements with parentId
 *  - version 2: tasks already carry parentId
 */
function migrateAppData(raw: RawAppData): AppData {
  if (raw.version === 2) {
    return {
      version: DATA_VERSION,
      lists: raw.lists,
      tasks: raw.tasks.map((task) => upgradeTask(task, task.parentId)),
    };
  }

  // Reserve every root ID first so flattened subtask IDs can never collide with a root.
  const usedIds = new Set(raw.tasks.map((task) => task.id));
  const tasks: Task[] = [];

  for (const rawTask of raw.tasks) {
    const root = upgradeTask(rawTask, null);
    root.tags = [...root.tags];
    tasks.push(root);

    for (const subtask of flattenLegacySubtasks(rawTask, rawTask.listId)) {
      if (usedIds.has(subtask.id)) {
        let candidate = createId('subtask');
        while (usedIds.has(candidate)) candidate = createId('subtask');
        subtask.id = candidate;
      }
      usedIds.add(subtask.id);
      tasks.push(subtask);
    }
  }

  return { version: DATA_VERSION, lists: raw.lists, tasks };
}

export const appDataSchema = rawAppDataSchema.transform(migrateAppData);

const rawBackupFileSchema = z
  .object({
    app: z.literal('tasks-ui'),
    version: z.union([z.literal(1), z.literal(2)]),
    exportedAt: timestampSchema,
    data: appDataSchema,
  })
  .strict();

export const backupFileSchema = rawBackupFileSchema.transform((raw) => ({
  app: raw.app,
  version: DATA_VERSION,
  exportedAt: raw.exportedAt,
  data: raw.data,
}));

export type BackupFile = z.infer<typeof backupFileSchema>;

export function backupFilename(today: string): string {
  return `tasks-backup-${today}.json`;
}

export function createBackup(data: AppData, now: Date = new Date()): BackupFile {
  return {
    app: 'tasks-ui',
    version: DATA_VERSION,
    exportedAt: now.toISOString(),
    data: {
      version: DATA_VERSION,
      lists: data.lists.map((list) => ({ ...list })),
      tasks: data.tasks.map((task) => ({
        ...task,
        tags: [...task.tags],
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

function createFallbackInbox(): TaskList {
  const now = new Date().toISOString();
  return { id: INBOX_ID, name: 'Inbox', createdAt: now, updatedAt: now };
}

/**
 * Validates an exported backup file (version 1 or 2) and returns normalized AppData.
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
  if (backup.data.tasks.length > LIMITS.tasks) {
    return { ok: false, error: 'That backup contains too many tasks.' };
  }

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
