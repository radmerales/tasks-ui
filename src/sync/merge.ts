import { LIMITS, MAX_SUBTASK_DEPTH } from '../lib/constants';
import { isValidDateString } from '../lib/dates';
import { normalizeRecurrence } from '../lib/recurrence';
import { normalizeTagName, TAG_COLOR_COUNT } from '../lib/tags';
import { RECURRENCE_OPTIONS, type AppData, type Recurrence, type Task, type TaskStatus } from '../types';

export interface Clock {
  wallMs: number;
  counter: number;
  deviceId: string;
}

export interface ClockState {
  wallMs: number;
  counter: number;
  deviceId: string;
}

export interface FieldVersion<T> {
  value: T;
  clock: Clock;
}

export interface WorkValue {
  status: TaskStatus;
  completedAt: string | null;
}

export interface TaskRecord {
  createdAt: FieldVersion<string>;
  title: FieldVersion<string>;
  description: FieldVersion<string>;
  tags: FieldVersion<string[]>;
  dueDate: FieldVersion<string | null>;
  endDate: FieldVersion<string | null>;
  recurrence: FieldVersion<Recurrence | null>;
  parentId: FieldVersion<string | null>;
  order: FieldVersion<number>;
  work: FieldVersion<WorkValue>;
  deleted: FieldVersion<boolean>;
}

export interface SyncLineage {
  parentRevision: number;
  parentHash: string | null;
}

export interface SyncDocument {
  format: 'tasks-ui-sync';
  schema: 1;
  lineage: SyncLineage;
  records: Record<string, TaskRecord>;
  tagColors: FieldVersion<Record<string, number>>;
}

const ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BANNED_IDS = new Set(['__proto__', 'prototype', 'constructor']);
const TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const STATUSES = new Set<TaskStatus>(['todo', 'doing', 'done']);
const RECURRENCES = new Set<Recurrence>(RECURRENCE_OPTIONS);
const MAX_RECORDS = LIMITS.tasks * 2;

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${stableStringify(entry)}`).join(',')}}`;
}

export function compareClock(a: Clock, b: Clock): number {
  if (a.wallMs !== b.wallMs) return a.wallMs - b.wallMs;
  if (a.counter !== b.counter) return a.counter - b.counter;
  return a.deviceId.localeCompare(b.deviceId);
}

function compareField<T>(a: FieldVersion<T>, b: FieldVersion<T>): number {
  const clockCompare = compareClock(a.clock, b.clock);
  if (clockCompare !== 0) return clockCompare;
  const aValue = stableStringify(a.value);
  const bValue = stableStringify(b.value);
  return aValue.localeCompare(bValue);
}

function pickField<T>(a: FieldVersion<T>, b: FieldVersion<T>): FieldVersion<T> {
  return compareField(a, b) >= 0 ? a : b;
}

export function nextClock(state: ClockState): Clock {
  const now = Date.now();
  let wallMs = Math.max(now, state.wallMs);
  let counter = wallMs === state.wallMs ? state.counter + 1 : 0;
  if (counter > 1_000_000) {
    wallMs += 1;
    counter = 0;
  }
  state.wallMs = wallMs;
  state.counter = counter;
  return { wallMs, counter, deviceId: state.deviceId };
}

export function advanceClock(state: ClockState, observed: Clock): void {
  if (observed.wallMs > state.wallMs) {
    state.wallMs = observed.wallMs;
    state.counter = observed.counter;
  } else if (observed.wallMs === state.wallMs && observed.counter > state.counter) {
    state.counter = observed.counter;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertClock(value: unknown): asserts value is Clock {
  if (!isObject(value)) throw new Error('Invalid sync clock');
  if (
    !Number.isSafeInteger(value.wallMs) ||
    (value.wallMs as number) < 0 ||
    (value.wallMs as number) > 9_000_000_000_000_000 ||
    !Number.isSafeInteger(value.counter) ||
    (value.counter as number) < 0 ||
    (value.counter as number) > 1_000_000 ||
    typeof value.deviceId !== 'string' ||
    !UUID_RE.test(value.deviceId)
  ) {
    throw new Error('Invalid sync clock');
  }
}

function assertField(value: unknown): asserts value is FieldVersion<unknown> {
  if (!isObject(value) || !('value' in value)) throw new Error('Invalid sync field');
  assertClock(value.clock);
}

function assertTimestamp(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    value.length > 64 ||
    !TIMESTAMP_RE.test(value) ||
    Number.isNaN(Date.parse(value))
  ) {
    throw new Error('Invalid sync timestamp');
  }
}

function assertId(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    !ID_RE.test(value) ||
    BANNED_IDS.has(value)
  ) {
    throw new Error('Invalid task id');
  }
}

function validateRecord(raw: unknown): asserts raw is TaskRecord {
  if (!isObject(raw)) throw new Error('Invalid sync record');
  const hasEndDate = 'endDate' in raw;
  const hasRecurrence = 'recurrence' in raw;
  const keys = Object.keys(raw).filter((key) => key !== 'endDate' && key !== 'recurrence').sort();
  if (
    keys.join(',') !==
    'createdAt,deleted,description,dueDate,order,parentId,tags,title,work'
  ) {
    throw new Error('Invalid sync record fields');
  }
  assertField(raw.createdAt);
  assertTimestamp(raw.createdAt.value);
  assertField(raw.title);
  if (typeof raw.title.value !== 'string' || raw.title.value.trim().length === 0 || raw.title.value.length > LIMITS.taskTitle) {
    throw new Error('Invalid task title');
  }
  assertField(raw.description);
  if (typeof raw.description.value !== 'string' || raw.description.value.length > LIMITS.taskDescription) {
    throw new Error('Invalid task description');
  }
  assertField(raw.tags);
  if (!Array.isArray(raw.tags.value) || raw.tags.value.length > LIMITS.tagsPerTask) {
    throw new Error('Invalid task tags');
  }
  for (const tag of raw.tags.value) {
    if (typeof tag !== 'string' || tag.length > LIMITS.tagLength || normalizeTagName(tag) !== tag) {
      throw new Error('Invalid task tag');
    }
  }
  assertField(raw.dueDate);
  if (raw.dueDate.value !== null && (typeof raw.dueDate.value !== 'string' || !isValidDateString(raw.dueDate.value))) {
    throw new Error('Invalid task due date');
  }
  if (hasEndDate) {
    assertField(raw.endDate);
    if (raw.endDate.value !== null && (typeof raw.endDate.value !== 'string' || !isValidDateString(raw.endDate.value))) {
      throw new Error('Invalid task end date');
    }
  } else {
    raw.endDate = { value: null, clock: (raw.createdAt as FieldVersion<string>).clock };
  }
  if (hasRecurrence) {
    assertField(raw.recurrence);
    if (raw.recurrence.value !== null && (typeof raw.recurrence.value !== 'string' || !RECURRENCES.has(raw.recurrence.value as Recurrence))) {
      throw new Error('Invalid task recurrence');
    }
  } else {
    raw.recurrence = { value: null, clock: (raw.createdAt as FieldVersion<string>).clock };
  }
  assertField(raw.parentId);
  if (raw.parentId.value !== null) assertId(raw.parentId.value);
  assertField(raw.order);
  if (typeof raw.order.value !== 'number' || !Number.isFinite(raw.order.value) || Math.abs(raw.order.value) > 1_000_000_000) {
    throw new Error('Invalid task order');
  }
  assertField(raw.work);
  if (!isObject(raw.work.value)) throw new Error('Invalid task work state');
  const work = raw.work.value;
  if (typeof work.status !== 'string' || !STATUSES.has(work.status as TaskStatus)) {
    throw new Error('Invalid task status');
  }
  if (work.status === 'done') {
    assertTimestamp(work.completedAt);
  } else if (work.completedAt !== null) {
    throw new Error('Invalid completion timestamp');
  }
  assertField(raw.deleted);
  if (typeof raw.deleted.value !== 'boolean') throw new Error('Invalid deleted flag');
}

export function validateSyncDocument(raw: unknown): SyncDocument {
  if (!isObject(raw)) throw new Error('Invalid sync document');
  const hasTagColors = 'tagColors' in raw;
  if (Object.keys(raw).filter((key) => key !== 'tagColors').sort().join(',') !== 'format,lineage,records,schema') {
    throw new Error('Invalid sync document fields');
  }
  if (raw.format !== 'tasks-ui-sync' || raw.schema !== 1) throw new Error('Unsupported sync schema');
  if (!isObject(raw.lineage)) throw new Error('Invalid sync lineage');
  if (Object.keys(raw.lineage).sort().join(',') !== 'parentHash,parentRevision') {
    throw new Error('Invalid sync lineage');
  }
  if (
    !Number.isSafeInteger(raw.lineage.parentRevision) ||
    (raw.lineage.parentRevision as number) < 0 ||
    (raw.lineage.parentHash !== null &&
      (typeof raw.lineage.parentHash !== 'string' || !/^[0-9a-f]{64}$/.test(raw.lineage.parentHash)))
  ) {
    throw new Error('Invalid sync lineage');
  }
  if (!isObject(raw.records)) throw new Error('Invalid sync records');
  const entries = Object.entries(raw.records);
  if (entries.length > MAX_RECORDS) throw new Error('Too many sync records');
  const records: Record<string, TaskRecord> = Object.create(null) as Record<string, TaskRecord>;
  for (const [id, record] of entries) {
    assertId(id);
    validateRecord(record);
    records[id] = record;
  }
  let tagColorsField: FieldVersion<Record<string, number>>;
  if (hasTagColors) {
    assertField(raw.tagColors);
    if (!isObject(raw.tagColors.value)) throw new Error('Invalid tag colors');
    const tagColorEntries = Object.entries(raw.tagColors.value);
    if (tagColorEntries.length > 1000) throw new Error('Too many tag colors');
    const tagColorsValue: Record<string, number> = {};
    for (const [tag, color] of tagColorEntries) {
      if (typeof tag !== 'string' || tag.length > LIMITS.tagLength || normalizeTagName(tag) !== tag) {
        throw new Error('Invalid tag color key');
      }
      if (typeof color !== 'number' || !Number.isInteger(color) || color < 0 || color >= TAG_COLOR_COUNT) {
        throw new Error('Invalid tag color value');
      }
      tagColorsValue[tag] = color;
    }
    tagColorsField = { value: tagColorsValue, clock: raw.tagColors.clock };
  } else {
    tagColorsField = {
      value: {},
      clock: { wallMs: 0, counter: 0, deviceId: '00000000-0000-0000-0000-000000000000' },
    };
  }
  return {
    format: 'tasks-ui-sync',
    schema: 1,
    lineage: {
      parentRevision: raw.lineage.parentRevision as number,
      parentHash: raw.lineage.parentHash as string | null,
    },
    records,
    tagColors: tagColorsField,
  };
}

export function mergeRecords(
  local: Record<string, TaskRecord>,
  remote: Record<string, TaskRecord>,
): Record<string, TaskRecord> {
  const merged: Record<string, TaskRecord> = Object.create(null) as Record<string, TaskRecord>;
  const ids = new Set([...Object.keys(local), ...Object.keys(remote)]);
  for (const id of ids) {
    const a = local[id];
    const b = remote[id];
    if (!a) {
      merged[id] = b as TaskRecord;
      continue;
    }
    if (!b) {
      merged[id] = a;
      continue;
    }
    merged[id] = {
      createdAt: pickField(a.createdAt, b.createdAt),
      title: pickField(a.title, b.title),
      description: pickField(a.description, b.description),
      tags: pickField(a.tags, b.tags),
      dueDate: pickField(a.dueDate, b.dueDate),
      endDate: pickField(a.endDate, b.endDate),
      recurrence: pickField(a.recurrence, b.recurrence),
      parentId: pickField(a.parentId, b.parentId),
      order: pickField(a.order, b.order),
      work: pickField(a.work, b.work),
      deleted: pickField(a.deleted, b.deleted),
    };
  }
  return merged;
}

function maxClockWall(record: TaskRecord): number {
  let max = 0;
  for (const field of Object.values(record)) {
    if (field.clock.wallMs > max) max = field.clock.wallMs;
  }
  return max;
}

function resolveParents(ids: string[], parentById: Map<string, string | null>) {
  const effective = new Map<string, string | null>();
  for (const id of ids) {
    const parent = parentById.get(id) ?? null;
    effective.set(id, parent !== null && parent !== id && parentById.has(parent) ? parent : null);
  }

  const state = new Map<string, 0 | 1 | 2>();
  for (const startId of ids) {
    if (state.get(startId) === 2) continue;
    const path: string[] = [];
    const position = new Map<string, number>();
    let current: string | null = startId;
    while (current !== null && state.get(current) !== 2) {
      const currentState = state.get(current) ?? 0;
      if (currentState === 1) {
        const cycleStart = position.get(current);
        if (cycleStart !== undefined) {
          const cycle = path.slice(cycleStart);
          let rootId = cycle[0] as string;
          for (const id of cycle) {
            if (id.localeCompare(rootId) < 0) rootId = id;
          }
          effective.set(rootId, null);
        }
        break;
      }
      state.set(current, 1);
      position.set(current, path.length);
      path.push(current);
      current = effective.get(current) ?? null;
    }
    for (const id of path) state.set(id, 2);
  }

  const depths = new Map<string, number>();
  const resolvedParent = new Map<string, string | null>();
  for (const startId of ids) {
    if (depths.has(startId)) continue;
    const path: string[] = [];
    let current: string | null = startId;
    while (current !== null && !depths.has(current)) {
      path.push(current);
      current = effective.get(current) ?? null;
    }
    for (let index = path.length - 1; index >= 0; index -= 1) {
      const id = path[index] as string;
      const parentId = effective.get(id) ?? null;
      const parentDepth = parentId === null ? -1 : (depths.get(parentId) ?? -1);
      if (parentId === null || parentDepth < 0 || parentDepth + 1 > MAX_SUBTASK_DEPTH) {
        depths.set(id, 0);
        resolvedParent.set(id, null);
      } else {
        depths.set(id, parentDepth + 1);
        resolvedParent.set(id, parentId);
      }
    }
  }
  return { depths, resolvedParent };
}

function timestampFromMs(ms: number): string {
  const safe = Math.min(Math.max(ms, 0), 8_640_000_000_000_000);
  return new Date(safe).toISOString();
}

export function mergeTagColors(
  a: FieldVersion<Record<string, number>>,
  b: FieldVersion<Record<string, number>>,
): FieldVersion<Record<string, number>> {
  return pickField(a, b);
}

export function materializeRecords(
  records: Record<string, TaskRecord>,
  tagColors: Record<string, number> = {},
): AppData {
  const activeIds = Object.entries(records)
    .filter(([, record]) => !record.deleted.value)
    .map(([id]) => id)
    .sort((a, b) => a.localeCompare(b));
  if (activeIds.length > LIMITS.tasks) throw new Error('Too many active tasks to sync.');

  const activeSet = new Set(activeIds);
  const parentById = new Map<string, string | null>();
  for (const id of activeIds) {
    const parent = records[id]!.parentId.value;
    parentById.set(id, parent !== null && activeSet.has(parent) ? parent : null);
  }
  const { depths, resolvedParent } = resolveParents(activeIds, parentById);

  const normalized = new Map<string, Task>();
  for (const id of activeIds) {
    const record = records[id]!;
    const parentId = resolvedParent.get(id) ?? null;
    let status = record.work.value.status;
    let completedAt = record.work.value.completedAt;
    if (status === 'done') {
      completedAt =
        completedAt ??
        timestampFromMs(record.work.clock.wallMs) ??
        timestampFromMs(maxClockWall(record));
    } else {
      completedAt = null;
    }
    normalized.set(id, {
      id,
      title: record.title.value,
      description: record.description.value,
      tags: parentId === null ? [...record.tags.value] : [],
      dueDate: record.dueDate.value,
      endDate: record.endDate.value,
      recurrence: normalizeRecurrence(record.recurrence.value),
      parentId,
      status,
      completedAt,
      createdAt: record.createdAt.value,
      updatedAt: timestampFromMs(maxClockWall(record)),
      order: record.order.value,
    });
  }

  const buckets: Task[][] = Array.from({ length: MAX_SUBTASK_DEPTH + 1 }, () => []);
  for (const id of activeIds) {
    const task = normalized.get(id)!;
    if (task.parentId === null) {
      buckets[0]!.push(task);
    } else {
      const depth = depths.get(id) ?? 0;
      buckets[depth]?.push(task);
    }
  }
  for (let depth = 1; depth <= MAX_SUBTASK_DEPTH; depth += 1) {
    for (const task of buckets[depth] ?? []) {
      if (!task.parentId) continue;
      const parent = normalized.get(task.parentId);
      if (parent?.status === 'done' && task.status !== 'done') {
        normalized.set(task.id, {
          ...task,
          status: 'done',
          completedAt: parent.completedAt ?? timestampFromMs(maxClockWall(records[parent.id]!)),
        });
      }
    }
  }

  return {
    version: 3,
    tasks: activeIds.map((id) => normalized.get(id)!),
    tagColors: { ...tagColors },
  };
}

function taskFields(task: Task): Omit<TaskRecord, 'deleted'> {
  return {
    createdAt: { value: task.createdAt, clock: { wallMs: 0, counter: 0, deviceId: '' } },
    title: { value: task.title, clock: { wallMs: 0, counter: 0, deviceId: '' } },
    description: { value: task.description, clock: { wallMs: 0, counter: 0, deviceId: '' } },
    tags: { value: [...task.tags], clock: { wallMs: 0, counter: 0, deviceId: '' } },
    dueDate: { value: task.dueDate, clock: { wallMs: 0, counter: 0, deviceId: '' } },
    endDate: { value: task.endDate, clock: { wallMs: 0, counter: 0, deviceId: '' } },
    recurrence: { value: task.recurrence, clock: { wallMs: 0, counter: 0, deviceId: '' } },
    parentId: { value: task.parentId, clock: { wallMs: 0, counter: 0, deviceId: '' } },
    order: { value: task.order, clock: { wallMs: 0, counter: 0, deviceId: '' } },
    work: {
      value: { status: task.status, completedAt: task.status === 'done' ? task.completedAt : null },
      clock: { wallMs: 0, counter: 0, deviceId: '' },
    },
  };
}

export function recordFromTask(task: Task, clock: Clock): TaskRecord {
  const fields = taskFields(task);
  return {
    createdAt: { value: fields.createdAt.value, clock },
    title: { value: fields.title.value, clock },
    description: { value: fields.description.value, clock },
    tags: { value: fields.tags.value, clock },
    dueDate: { value: fields.dueDate.value, clock },
    endDate: { value: fields.endDate.value, clock },
    recurrence: { value: fields.recurrence.value, clock },
    parentId: { value: fields.parentId.value, clock },
    order: { value: fields.order.value, clock },
    work: { value: fields.work.value, clock },
    deleted: { value: false, clock },
  };
}

/**
 * Updates an existing record from the current local task, allocating a fresh clock only
 * for fields that actually changed. A missing task becomes a tombstone.
 */
export function applyTaskToRecord(
  record: TaskRecord | undefined,
  task: Task | undefined,
  next: () => Clock,
): TaskRecord | null {
  if (!task) {
    if (!record || record.deleted.value) return record ?? null;
    return { ...record, deleted: { value: true, clock: next() } };
  }
  if (!record || record.deleted.value) {
    return recordFromTask(task, next());
  }
  const fields = taskFields(task);
  let changed = false;
  const updated: TaskRecord = { ...record };
  (Object.keys(fields) as Array<keyof typeof fields>).forEach((field) => {
    const currentValue = record[field].value;
    const nextValue = fields[field].value;
    if (stableStringify(currentValue) !== stableStringify(nextValue)) {
      // @ts-expect-error each key is a compatible FieldVersion union member
      updated[field] = { value: nextValue, clock: next() };
      changed = true;
    }
  });
  return changed ? updated : record;
}

export function buildSyncDocument(
  records: Record<string, TaskRecord>,
  lineage: SyncLineage,
  tagColors: FieldVersion<Record<string, number>>,
): SyncDocument {
  return {
    format: 'tasks-ui-sync',
    schema: 1,
    lineage,
    records,
    tagColors,
  };
}

export function cloneRecords(records: Record<string, TaskRecord>): Record<string, TaskRecord> {
  return JSON.parse(JSON.stringify(records)) as Record<string, TaskRecord>;
}
