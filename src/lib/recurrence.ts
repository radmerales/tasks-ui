import { addDays, addMonths } from './dates';
import { RECURRENCE_OPTIONS, type Recurrence } from '../types';

export const RECURRENCE_LABELS: Record<Recurrence, string> = {
  daily: 'Every day',
  weekdays: 'Every weekday',
  weekly: 'Every week',
  monthly: 'Every month',
};

export const RECURRENCE_SHORT_LABELS: Record<Recurrence, string> = {
  daily: 'Daily',
  weekdays: 'Weekdays',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

export function normalizeRecurrence(value: unknown): Recurrence | null {
  return typeof value === 'string' && (RECURRENCE_OPTIONS as readonly string[]).includes(value)
    ? (value as Recurrence)
    : null;
}

export function recurrenceDescription(rule: Recurrence): string {
  return `Repeats ${RECURRENCE_LABELS[rule].toLowerCase()}`;
}

/**
 * The next occurrence after completing a recurring task. The schedule advances from the
 * task's due date when it is still ahead, otherwise from today so overdue tasks skip missed
 * occurrences instead of piling up in the past.
 */
export function nextRecurrenceDate(
  rule: Recurrence,
  dueDate: string | null,
  today: string,
): string {
  const base = dueDate !== null && dueDate >= today ? dueDate : today;
  switch (rule) {
    case 'daily':
      return addDays(base, 1);
    case 'weekdays': {
      let next = addDays(base, 1);
      // Skip Saturday (6) and Sunday (0).
      for (let guard = 0; guard < 7; guard += 1) {
        const weekday = new Date(`${next}T00:00:00Z`).getUTCDay();
        if (weekday !== 0 && weekday !== 6) break;
        next = addDays(next, 1);
      }
      return next;
    }
    case 'weekly':
      return addDays(base, 7);
    case 'monthly':
      return addMonths(base, 1);
  }
}
