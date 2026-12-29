import { describe, expect, it } from 'vitest';
import {
  nextRecurrenceDate,
  normalizeRecurrence,
  recurrenceDescription,
} from './recurrence';

describe('recurrence helpers', () => {
  it('normalizes only known recurrence presets', () => {
    expect(normalizeRecurrence('daily')).toBe('daily');
    expect(normalizeRecurrence('weekdays')).toBe('weekdays');
    expect(normalizeRecurrence('weekly')).toBe('weekly');
    expect(normalizeRecurrence('monthly')).toBe('monthly');
    expect(normalizeRecurrence('yearly')).toBeNull();
    expect(normalizeRecurrence(undefined)).toBeNull();
    expect(normalizeRecurrence(null)).toBeNull();
  });

  it('describes each schedule with a loop label', () => {
    expect(recurrenceDescription('daily')).toBe('Repeats every day');
    expect(recurrenceDescription('weekdays')).toBe('Repeats every weekday');
    expect(recurrenceDescription('weekly')).toBe('Repeats every week');
    expect(recurrenceDescription('monthly')).toBe('Repeats every month');
  });

  it('advances from the due date when it is still ahead', () => {
    // 2026-12-27 is a Sunday.
    expect(nextRecurrenceDate('daily', '2026-12-30', '2026-12-27')).toBe('2026-12-31');
    expect(nextRecurrenceDate('weekly', '2026-12-30', '2026-12-27')).toBe('2027-01-06');
    expect(nextRecurrenceDate('monthly', '2026-12-30', '2026-12-27')).toBe('2027-01-30');
    expect(nextRecurrenceDate('weekdays', '2026-12-31', '2026-12-27')).toBe('2027-01-01');
  });

  it('skips weekends for weekdays and starts from today when overdue', () => {
    // Friday 2026-12-25 + 1 weekday lands on Monday 2026-12-28.
    expect(nextRecurrenceDate('weekdays', '2026-12-25', '2026-12-25')).toBe('2026-12-28');
    // Overdue daily task uses today instead of piling up in the past.
    expect(nextRecurrenceDate('daily', '2026-12-20', '2026-12-27')).toBe('2026-12-28');
    expect(nextRecurrenceDate('daily', null, '2026-12-27')).toBe('2026-12-28');
  });
});
