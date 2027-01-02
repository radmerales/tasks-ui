import { z } from 'zod';
import {
  DATA_VERSION,
  MAX_RECURRENCE_INTERVAL,
  RECURRENCE_OPTIONS,
  RECURRENCE_UNITS,
  TASK_STATUSES,
  type AppData,
  type Task,
} from '../types';
import { LIMITS } from './constants';
import { isValidDateString } from './dates';
import { normalizeRecurrence } from './recurrence';
import { createId } from './ids';
import { sanitizeData } from './selectors';
import { normalizeTagName, TAG_COLOR_COUNT } from './tags';

const idSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/, 'Invalid identifier');

const timestampSchema = z
  .string()
  .min(1)
  .max(64)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid timestamp');

const tagSchema = z
  .string()
  .max(LIMITS.tagLength)
  .refine(
    (value) => normalizeTagName(value) === value,
    'Tags must be lowercase letters, numbers, hyphens, underscores, or nested with /',
  );

const tagColorsSchema = z.record(
  tagSchema,
  z.number().int().min(0).max(TAG_COLOR_COUNT - 1),
);

/** Optional per-habit check-in history; older backups simply omit it. */
const habitCompletionsSchema = z
  .record(
    idSchema,
    z.array(z.string().refine((value) => isValidDateString(value), 'Invalid check-in date')).max(3660),
  )
  .optional();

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

const recurrenceIntervalSchema = z
  .object({
    every: z.number().int().min(1).max(MAX_RECURRENCE_INTERVAL),
    unit: z.enum(RECURRENCE_UNITS),
  })
  .strict();

const recurrenceSchema = z.union([z.enum(RECURRENCE_OPTIONS), recurrenceIntervalSchema]);

const taskCoreFields = {
  id: idSchema,
  title: z.string().trim().min(1).max(LIMITS.taskTitle),
  description: z.string().max(LIMITS.taskDescription),
  tags: z.array(tagSchema).max(LIMITS.tagsPerTask),
  dueDate: z
    .string()
    .nullable()
    .refine((value) => value === null || isValidDateString(value), 'Invalid due date'),
  endDate: z
    .string()
    .nullable()
    .refine((value) => value === null || isValidDateString(value), 'Invalid end date')
    .optional(),
  // Current tasks use status; older backups use a completed boolean. Both are accepted.
  status: z.enum(TASK_STATUSES).optional(),
  completed: z.boolean().optional(),
  completedAt: timestampSchema.nullable().optional(),
  recurrence: recurrenceSchema.nullable().optional(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  order: z.number().finite(),
};

/** Version 1 and 2 stored custom list identifiers on every task. */
const legacyTaskFields = {
  ...taskCoreFields,
  listId: idSchema,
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
    ...legacyTaskFields,
    subtasks: z.array(legacySubtaskSchema).max(LIMITS.subtasksPerTask).default([]),
  })
  .strict()
  .superRefine(requireStatus);

const rawV2TaskSchema = z
  .object({
    ...legacyTaskFields,
    parentId: idSchema.nullable().default(null),
  })
  .strict()
  .superRefine(requireStatus);

const rawV3TaskSchema = z
  .object({
    ...taskCoreFields,
    parentId: idSchema.nullable().default(null),
  })
  .strict()
  .superRefine(requireStatus);

const listSchema = z
  .object({
    id: idSchema,
    name: z.string().trim().min(1).max(80),
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
  })
  .strict();

const rawAppDataV1Schema = z
  .object({
    version: z.literal(1),
    tasks: z.array(rawV1TaskSchema).max(LIMITS.tasks),
    lists: z.array(listSchema).min(1).max(200),
    tagColors: tagColorsSchema.optional(),
    habitCompletions: habitCompletionsSchema,
  })
  .strict()
  .superRefine((raw, ctx) => {
    // Reject legacy files that would explode into too many tasks before flattening.
    const total = raw.tasks.reduce((count, task) => count + 1 + task.subtasks.length, 0);
    if (total > LIMITS.tasks) {
      ctx.addIssue({ code: 'custom', message: 'Too many tasks after subtask expansion' });
    }
  });

const rawAppDataV2Schema = z
  .object({
    version: z.literal(2),
    tasks: z.array(rawV2TaskSchema).max(LIMITS.tasks),
    lists: z.array(listSchema).min(1).max(200),
    tagColors: tagColorsSchema.optional(),
    habitCompletions: habitCompletionsSchema,
  })
  .strict();

const rawAppDataV3Schema = z
  .object({
    version: z.literal(3),
    tasks: z.array(rawV3TaskSchema).max(LIMITS.tasks),
    tagColors: tagColorsSchema.optional(),
    habitCompletions: habitCompletionsSchema,
  })
  .strict();

const rawAppDataSchema = z.union([
  rawAppDataV1Schema,
  rawAppDataV2Schema,
  rawAppDataV3Schema,
]);

type RawV1Task = z.infer<typeof rawV1TaskSchema>;
type RawV2Task = z.infer<typeof rawV2TaskSchema>;
type RawV3Task = z.infer<typeof rawV3TaskSchema>;
type RawAppData = z.infer<typeof rawAppDataSchema>;

function upgradeTask(raw: RawV1Task | RawV2Task | RawV3Task, parentId: string | null): Task {
  const status = raw.status ?? (raw.completed ? 'done' : 'todo');
  const completedAt = status === 'done' ? (raw.completedAt ?? raw.updatedAt) : null;

  return {
    id: raw.id,
    title: raw.title,
    description: raw.description,
    tags: [...raw.tags],
    dueDate: raw.dueDate,
    endDate: raw.endDate ?? null,
    parentId,
    status,
    completedAt,
    recurrence: normalizeRecurrence(raw.recurrence),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    order: raw.order,
  };
}

function flattenLegacySubtasks(rawTask: RawV1Task): Task[] {
  return rawTask.subtasks.map((subtask, index) => {
    const status = subtask.completed ? 'done' : 'todo';
    return {
      id: subtask.id,
      title: subtask.title,
      description: '',
      tags: [],
      dueDate: null,
      endDate: null,
      parentId: rawTask.id,
      status,
      completedAt: status === 'done' ? (subtask.completedAt ?? rawTask.updatedAt) : null,
      recurrence: null,
      createdAt: subtask.createdAt,
      updatedAt: subtask.completedAt ?? subtask.createdAt,
      order: index + 1,
    };
  });
}

/**
 * Converts raw stored/imported data into the current flat task hierarchy:
 *  - version 1: embedded Subtask[] become child Task elements with parentId
 *  - version 2: tasks already carry parentId; legacy lists are discarded
 *  - version 3: current shape with tags only
 */
function migrateAppData(raw: RawAppData): AppData {
  if (raw.version === 3) {
    return {
      version: DATA_VERSION,
      tasks: raw.tasks.map((task) => upgradeTask(task, task.parentId)),
      tagColors: raw.tagColors ?? {},
      habitCompletions: raw.habitCompletions ?? {},
    };
  }

  if (raw.version === 2) {
    return {
      version: DATA_VERSION,
      tasks: raw.tasks.map((task) => upgradeTask(task, task.parentId)),
      tagColors: raw.tagColors ?? {},
      habitCompletions: raw.habitCompletions ?? {},
    };
  }

  // Reserve every root ID first so flattened subtask IDs can never collide with a root.
  const usedIds = new Set(raw.tasks.map((task) => task.id));
  const tasks: Task[] = [];

  for (const rawTask of raw.tasks) {
    const root = upgradeTask(rawTask, null);
    tasks.push(root);

    for (const subtask of flattenLegacySubtasks(rawTask)) {
      if (usedIds.has(subtask.id)) {
        let candidate = createId('subtask');
        while (usedIds.has(candidate)) candidate = createId('subtask');
        subtask.id = candidate;
      }
      usedIds.add(subtask.id);
      tasks.push(subtask);
    }
  }

  return {
    version: DATA_VERSION,
    tasks,
    tagColors: raw.tagColors ?? {},
    habitCompletions: raw.habitCompletions ?? {},
  };
}

export const appDataSchema = rawAppDataSchema.transform(migrateAppData);

const rawBackupFileSchema = z
  .object({
    app: z.literal('tasks-ui'),
    version: z.union([z.literal(1), z.literal(2), z.literal(3)]),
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
  const habitCompletions = data.habitCompletions ?? {};
  const hasHabitHistory = Object.keys(habitCompletions).length > 0;
  return {
    app: 'tasks-ui',
    version: DATA_VERSION,
    exportedAt: now.toISOString(),
    data: {
      version: DATA_VERSION,
      tagColors: { ...data.tagColors },
      tasks: data.tasks.map((task) => ({
        ...task,
        tags: [...task.tags],
      })),
      ...(hasHabitHistory
        ? {
            habitCompletions: Object.fromEntries(
              Object.entries(habitCompletions).map(([taskId, dates]) => [taskId, [...dates]]),
            ),
          }
        : {}),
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
 * Validates an exported backup file (version 1, 2, or 3) and returns normalized AppData.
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

  const duplicateTask = findDuplicate(backup.data.tasks.map((task) => task.id));
  if (duplicateTask) {
    return { ok: false, error: 'That backup contains duplicate task identifiers.' };
  }

  const data = sanitizeData(backup.data);
  return { ok: true, data };
}
