import { LIMITS } from './constants';
import { createId } from './ids';
import type { Subtask } from '../types';

const SUBTASK_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

function isValidTimestamp(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value));
}

export interface NormalizeSubtaskOptions {
  /** Completed parents can only own completed subtasks. */
  forceCompleted?: boolean;
  now?: string;
}

export interface SubtaskProgress {
  total: number;
  completed: number;
  open: Subtask[];
}

/**
 * Cleans a subtask checklist before it is stored, exported, or shown:
 * trims titles, enforces limits, removes duplicates, and keeps completion
 * timestamps consistent with completion state.
 */
export function normalizeSubtasks(
  raw: readonly Subtask[] | null | undefined,
  options: NormalizeSubtaskOptions = {},
): Subtask[] {
  const now = options.now ?? new Date().toISOString();
  const forceCompleted = options.forceCompleted === true;
  const result: Subtask[] = [];
  const seen = new Set<string>();

  if (!Array.isArray(raw)) return result;

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;

    const title =
      typeof item.title === 'string'
        ? item.title.trim().slice(0, LIMITS.subtaskTitle)
        : '';
    if (!title) continue;

    let id =
      typeof item.id === 'string' && SUBTASK_ID_RE.test(item.id) ? item.id : createId('subtask');
    while (seen.has(id)) id = createId('subtask');
    seen.add(id);

    const wasCompleted = Boolean(item.completed);
    const completed = forceCompleted ? true : wasCompleted;
    const createdAt = isValidTimestamp(item.createdAt) ? item.createdAt : now;
    const completedAt = completed
      ? wasCompleted && isValidTimestamp(item.completedAt)
        ? item.completedAt
        : now
      : null;

    result.push({ id, title, completed, completedAt, createdAt });
    if (result.length >= LIMITS.subtasksPerTask) break;
  }

  return result;
}

export function getSubtaskProgress(subtasks: readonly Subtask[]): SubtaskProgress {
  const open = subtasks.filter((subtask) => !subtask.completed);
  return {
    total: subtasks.length,
    completed: subtasks.length - open.length,
    open,
  };
}
