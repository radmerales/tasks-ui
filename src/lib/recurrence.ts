import { addDays, addMonths } from './dates';
import {
  MAX_RECURRENCE_INTERVAL,
  RECURRENCE_OPTIONS,
  RECURRENCE_UNITS,
  type IntervalRecurrence,
  type Recurrence,
  type RecurrencePreset,
  type RecurrenceUnit,
} from '../types';

export const RECURRENCE_LABELS: Record<RecurrencePreset, string> = {
  daily: 'Every day',
  weekdays: 'Every weekday',
  weekly: 'Every week',
  monthly: 'Every month',
};

export const RECURRENCE_SHORT_LABELS: Record<RecurrencePreset, string> = {
  daily: 'Daily',
  weekdays: 'Weekdays',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

const UNIT_LABELS: Record<RecurrenceUnit, { one: string; many: string }> = {
  day: { one: 'day', many: 'days' },
  week: { one: 'week', many: 'weeks' },
  month: { one: 'month', many: 'months' },
};

/** Maps the one-step presets to the matching custom unit, used to seed the picker. */
const PRESET_UNITS: Record<RecurrencePreset, RecurrenceUnit> = {
  daily: 'day',
  weekdays: 'week',
  weekly: 'week',
  monthly: 'month',
};

function isRecurrenceUnit(value: unknown): value is RecurrenceUnit {
  return typeof value === 'string' && (RECURRENCE_UNITS as readonly string[]).includes(value);
}

export function isIntervalRecurrence(value: unknown): value is IntervalRecurrence {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    Object.keys(record).length === 2 &&
    typeof record.every === 'number' &&
    typeof record.unit === 'string'
  );
}

function isPreset(value: unknown): value is RecurrencePreset {
  return typeof value === 'string' && (RECURRENCE_OPTIONS as readonly string[]).includes(value);
}

/** Normalizes any stored or imported repeat rule, rejecting unknown shapes. */
export function normalizeRecurrence(value: unknown): Recurrence | null {
  if (isPreset(value)) return value;
  if (!isIntervalRecurrence(value)) return null;

  const every = value.every;
  if (
    !Number.isInteger(every) ||
    every < 1 ||
    every > MAX_RECURRENCE_INTERVAL ||
    !isRecurrenceUnit(value.unit)
  ) {
    return null;
  }

  // A one-step custom schedule is identical to a preset; keep one canonical form.
  if (every === 1) {
    if (value.unit === 'day') return 'daily';
    if (value.unit === 'week') return 'weekly';
    if (value.unit === 'month') return 'monthly';
  }

  return { every, unit: value.unit };
}

/** The unit that best represents a recurrence rule in the custom interval picker. */
export function recurrenceUnit(rule: Recurrence): RecurrenceUnit {
  return typeof rule === 'string' ? PRESET_UNITS[rule] : rule.unit;
}

/** The interval count for a rule; presets represent one step of their unit. */
export function recurrenceEvery(rule: Recurrence): number {
  return typeof rule === 'string' ? 1 : rule.every;
}

export function recurrenceUnitLabel(unit: RecurrenceUnit, every = 1): string {
  const labels = UNIT_LABELS[unit];
  return every === 1 ? labels.one : labels.many;
}

/** Human-readable label such as "Every 3 days", or "Weekly" in compact contexts. */
export function recurrenceLabel(rule: Recurrence, short = false): string {
  if (typeof rule === 'string') {
    return short ? RECURRENCE_SHORT_LABELS[rule] : RECURRENCE_LABELS[rule];
  }
  return `Every ${rule.every} ${recurrenceUnitLabel(rule.unit, rule.every)}`;
}

export function recurrenceDescription(rule: Recurrence): string {
  if (typeof rule === 'string') {
    return `Repeats ${RECURRENCE_LABELS[rule].toLowerCase()}`;
  }
  return `Repeats every ${rule.every} ${recurrenceUnitLabel(rule.unit, rule.every)}`;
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
  if (typeof rule !== 'string') {
    switch (rule.unit) {
      case 'day':
        return addDays(base, rule.every);
      case 'week':
        return addDays(base, rule.every * 7);
      case 'month':
        return addMonths(base, rule.every);
    }
  }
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
