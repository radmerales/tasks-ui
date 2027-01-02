import { describe, expect, it } from 'vitest';
import {
  nextRecurrenceDate,
  normalizeRecurrence,
  recurrenceDescription,
  recurrenceLabel,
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

  it('normalizes custom day, week, and month intervals', () => {
    expect(normalizeRecurrence({ every: 3, unit: 'day' })).toEqual({ every: 3, unit: 'day' });
    expect(normalizeRecurrence({ every: 2, unit: 'week' })).toEqual({ every: 2, unit: 'week' });
    expect(normalizeRecurrence({ every: 6, unit: 'month' })).toEqual({ every: 6, unit: 'month' });
    // One-step intervals collapse to their matching preset.
    expect(normalizeRecurrence({ every: 1, unit: 'day' })).toBe('daily');
    expect(normalizeRecurrence({ every: 1, unit: 'week' })).toBe('weekly');
    expect(normalizeRecurrence({ every: 1, unit: 'month' })).toBe('monthly');
  });

  it('rejects malformed custom intervals', () => {
    expect(normalizeRecurrence({ every: 0, unit: 'day' })).toBeNull();
    expect(normalizeRecurrence({ every: 100, unit: 'day' })).toBeNull();
    expect(normalizeRecurrence({ every: 1.5, unit: 'day' })).toBeNull();
    expect(normalizeRecurrence({ every: '3', unit: 'day' })).toBeNull();
    expect(normalizeRecurrence({ every: 3, unit: 'year' })).toBeNull();
    expect(normalizeRecurrence({ every: 3, unit: 'day', extra: true })).toBeNull();
  });

  it('describes each schedule with a loop label', () => {
    expect(recurrenceDescription('daily')).toBe('Repeats every day');
    expect(recurrenceDescription('weekdays')).toBe('Repeats every weekday');
    expect(recurrenceDescription('weekly')).toBe('Repeats every week');
    expect(recurrenceDescription('monthly')).toBe('Repeats every month');
    expect(recurrenceDescription({ every: 3, unit: 'day' })).toBe('Repeats every 3 days');
    expect(recurrenceDescription({ every: 2, unit: 'week' })).toBe('Repeats every 2 weeks');
    expect(recurrenceDescription({ every: 6, unit: 'month' })).toBe('Repeats every 6 months');
  });

  it('labels custom intervals for trigger buttons', () => {
    expect(recurrenceLabel({ every: 3, unit: 'day' })).toBe('Every 3 days');
    expect(recurrenceLabel({ every: 2, unit: 'week' }, true)).toBe('Every 2 weeks');
    expect(recurrenceLabel({ every: 4, unit: 'month' })).toBe('Every 4 months');
  });

  it('advances from the due date when it is still ahead', () => {
    // 2026-12-27 is a Sunday.
    expect(nextRecurrenceDate('daily', '2026-12-30', '2026-12-27')).toBe('2026-12-31');
    expect(nextRecurrenceDate('weekly', '2026-12-30', '2026-12-27')).toBe('2027-01-06');
    expect(nextRecurrenceDate('monthly', '2026-12-30', '2026-12-27')).toBe('2027-01-30');
    expect(nextRecurrenceDate('weekdays', '2026-12-31', '2026-12-27')).toBe('2027-01-01');
  });

  it('advances custom day, week, and month intervals', () => {
    expect(nextRecurrenceDate({ every: 3, unit: 'day' }, '2026-12-30', '2026-12-27')).toBe(
      '2027-01-02',
    );
    expect(nextRecurrenceDate({ every: 2, unit: 'week' }, '2026-12-30', '2026-12-27')).toBe(
      '2027-01-13',
    );
    // Clamps to the shorter target month just like monthly presets.
    expect(nextRecurrenceDate({ every: 2, unit: 'month' }, '2026-12-30', '2026-12-27')).toBe(
      '2027-02-28',
    );
  });

  it('skips weekends for weekdays and starts from today when overdue', () => {
    // Friday 2026-12-25 + 1 weekday lands on Monday 2026-12-28.
    expect(nextRecurrenceDate('weekdays', '2026-12-25', '2026-12-25')).toBe('2026-12-28');
    // Overdue daily task uses today instead of piling up in the past.
    expect(nextRecurrenceDate('daily', '2026-12-20', '2026-12-27')).toBe('2026-12-28');
    expect(nextRecurrenceDate('daily', null, '2026-12-27')).toBe('2026-12-28');
    expect(
      nextRecurrenceDate({ every: 3, unit: 'week' }, '2026-12-20', '2026-12-27'),
    ).toBe('2027-01-17');
  });
});
