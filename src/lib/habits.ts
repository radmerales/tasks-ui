import { LIMITS } from './constants';
import { addDays, isValidDateString } from './dates';
import type { AppData, Task } from '../types';

export const HABITS_TAG = 'habits';

function tagsMatch(tags: readonly string[], tag: string): boolean {
  return tags.some((entry) => entry === tag || entry.startsWith(`${tag}/`));
}

/** Only the most recent completions are retained for one habit. */
const MAX_COMPLETIONS_PER_HABIT = 3660;

export const HABIT_MODES = ['today', 'weekly', 'monthly', 'quarterly', 'yearly'] as const;
export type HabitMode = (typeof HABIT_MODES)[number];

export const HABIT_MODE_LABELS: Record<HabitMode, string> = {
  today: 'Today',
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

/** A subtask counts as a habit when it inherits the tag from an ancestor root task. */
export function isHabitTask(
  task: Pick<Task, 'tags' | 'parentId'>,
  allTasks?: readonly Task[],
): boolean {
  if (task.parentId === null) return tagsMatch(task.tags, HABITS_TAG);
  if (!allTasks) return false;

  const byId = new Map(allTasks.map((entry) => [entry.id, entry]));
  const seen = new Set<string>();
  let parentId: string | null = task.parentId;
  while (parentId !== null && !seen.has(parentId)) {
    seen.add(parentId);
    const parent = byId.get(parentId);
    if (!parent) return false;
    if (parent.parentId === null) return tagsMatch(parent.tags, HABITS_TAG);
    parentId = parent.parentId;
  }
  return false;
}

function sortRootTasks(a: Task, b: Task): number {
  if (a.order !== b.order) return b.order - a.order;
  const created = a.createdAt.localeCompare(b.createdAt);
  if (created !== 0) return created;
  return a.id.localeCompare(b.id);
}

/** Every root task tagged #habits, including habits already checked off. */
export function getHabitTasks(tasks: readonly Task[]): Task[] {
  return tasks
    .filter((task) => task.parentId === null && tagsMatch(task.tags, HABITS_TAG))
    .sort(sortRootTasks);
}

export function getHabitCompletionDates(
  data: Pick<AppData, 'habitCompletions'>,
  taskId: string,
): string[] {
  return data.habitCompletions?.[taskId] ?? [];
}

export function isHabitDateCompleted(dates: readonly string[], date: string): boolean {
  return dates.includes(date);
}

/**
 * Consecutive completed days ending today. If today has not been checked in yet,
 * yesterday's streak still counts so the habit does not look "broken" in the morning.
 */
export function getHabitStreak(dates: readonly string[], today: string): number {
  const completed = new Set(dates);
  let cursor = completed.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (completed.has(cursor) && streak <= completed.size) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

/** Monday-first week containing `today`. */
export function getHabitWeekDates(today: string): string[] {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const mondayOffset = (weekday + 6) % 7;
  const monday = addDays(today, -mondayOffset);
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

/**
 * A chronological grid of complete Monday-first weeks ending with the current week.
 * The last item is always the Sunday of the week containing `today`.
 */
export function getHabitHeatmapDates(today: string, weeks: number): string[] {
  if (!Number.isInteger(weeks) || weeks < 1) throw new Error('Invalid week count');
  const week = getHabitWeekDates(today);
  const start = addDays(week[0] as string, -(weeks - 1) * 7);
  return Array.from({ length: weeks * 7 }, (_, index) => addDays(start, index));
}

export function getHabitWeekCount(mode: HabitMode): number {
  switch (mode) {
    case 'today':
    case 'weekly':
      return 1;
    case 'monthly':
      return 6;
    case 'quarterly':
      return 14;
    case 'yearly':
      return 53;
  }
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function isoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/** Calendar bounds for the current day, week, month, quarter, or year. */
export function getHabitPeriodBounds(
  today: string,
  mode: HabitMode,
): { start: string; end: string } {
  if (mode === 'today') return { start: today, end: today };
  if (mode === 'weekly') {
    const week = getHabitWeekDates(today);
    return { start: week[0] as string, end: week[6] as string };
  }

  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  if (mode === 'monthly') {
    return {
      start: isoDate(year, month, 1),
      end: isoDate(year, month, daysInMonth(year, month)),
    };
  }
  if (mode === 'quarterly') {
    const quarterStart = Math.floor(month / 3) * 3;
    const quarterEnd = quarterStart + 2;
    return {
      start: isoDate(year, quarterStart, 1),
      end: isoDate(year, quarterEnd, daysInMonth(year, quarterEnd)),
    };
  }
  return {
    start: `${year}-01-01`,
    end: `${year}-12-31`,
  };
}

/**
 * Complete Monday-first weeks covering the current calendar period. Dates outside
 * `start`/`end` are padding cells and must not be rendered as part of the period.
 */
export function getHabitPeriodGrid(
  today: string,
  mode: HabitMode,
): { start: string; end: string; dates: string[]; weeks: number } {
  const { start, end } = getHabitPeriodBounds(today, mode);
  const gridStart = getHabitWeekDates(start)[0] as string;
  const gridEnd = getHabitWeekDates(end)[6] as string;
  const dates: string[] = [];
  let cursor = gridStart;
  while (cursor <= gridEnd) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return { start, end, dates, weeks: dates.length / 7 };
}

/** Number of completed check-ins inside the current timeline window. */
export function getHabitRangeCount(
  dates: readonly string[],
  today: string,
  mode: HabitMode,
): { done: number; elapsed: number; total: number } {
  const { start, end } = getHabitPeriodBounds(today, mode);
  const completed = new Set(dates);
  let done = 0;
  let elapsed = 0;
  let total = 0;
  let cursor = start;
  while (cursor <= end) {
    total += 1;
    if (cursor <= today) {
      elapsed += 1;
      if (completed.has(cursor)) done += 1;
    }
    cursor = addDays(cursor, 1);
  }
  return { done, elapsed, total };
}

export function getHabitsDoneOn(
  data: Pick<AppData, 'tasks' | 'habitCompletions'>,
  date: string,
): number {
  return getHabitTasks(data.tasks).filter((task) =>
    getHabitCompletionDates(data, task.id).includes(date),
  ).length;
}

/** Keeps only well-formed, de-duplicated completion dates for existing tasks. */
export function sanitizeHabitCompletions(
  raw: unknown,
  taskIds?: ReadonlySet<string>,
): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const cleaned: Record<string, string[]> = {};
  let entries = 0;

  for (const [taskId, dates] of Object.entries(raw as Record<string, unknown>)) {
    if (entries >= LIMITS.tasks) break;
    if (taskIds && !taskIds.has(taskId)) continue;
    if (!Array.isArray(dates)) continue;

    const unique = new Set<string>();
    for (const date of dates) {
      if (isValidDateString(date)) unique.add(date);
    }
    if (unique.size === 0) continue;

    cleaned[taskId] = [...unique].sort().slice(-MAX_COMPLETIONS_PER_HABIT);
    entries += 1;
  }

  return cleaned;
}
