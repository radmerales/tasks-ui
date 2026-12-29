import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  daysBetween,
  formatDueLabel,
  formatFullDate,
  formatDateRangeLabel,
  formatLocalDate,
  formatMonthYear,
  formatUpcomingHeading,
  getMonthGridDates,
  isValidDateString,
  startOfMonth,
  millisecondsUntilNextLocalMidnight,
  todayString,
  upcomingWeekendDate,
} from './dates';

describe('dates', () => {
  it('formats local calendar dates as YYYY-MM-DD', () => {
    expect(formatLocalDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(formatLocalDate(new Date(2026, 11, 31, 0, 1))).toBe('2026-12-31');
    expect(todayString(new Date(2026, 6, 9, 12))).toBe('2026-07-09');
  });

  it('validates real calendar dates only', () => {
    expect(isValidDateString('2026-12-27')).toBe(true);
    expect(isValidDateString('2028-02-29')).toBe(true);
    expect(isValidDateString('2026-02-29')).toBe(false);
    expect(isValidDateString('2026-02-30')).toBe(false);
    expect(isValidDateString('2026-13-01')).toBe(false);
    expect(isValidDateString('2026-1-1')).toBe(false);
    expect(isValidDateString(20261227)).toBe(false);
    expect(isValidDateString(null)).toBe(false);
  });

  it('adds days across month, year, and leap boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-27', 7)).toBe('2027-01-03');
    expect(() => addDays('nope', 1)).toThrow();
  });

  it('adds calendar months and clamps to the last day of shorter months', () => {
    expect(addMonths('2026-12-27', 1)).toBe('2027-01-27');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2026-12-31', 2)).toBe('2027-02-28');
    expect(() => addMonths('nope', 1)).toThrow();
  });

  it('builds month grids and headings', () => {
    expect(startOfMonth('2026-12-27')).toBe('2026-12-01');
    expect(formatMonthYear('2026-12-01')).toBe('December 2026');
    // December 2026 starts on Tuesday, so the first week begins Sunday Nov 29.
    const december = getMonthGridDates('2026-12-01');
    expect(december).toHaveLength(35);
    expect(december[0]).toBe('2026-11-29');
    expect(december[34]).toBe('2027-01-02');
    // August 2026 starts on Saturday and needs a sixth week.
    const august = getMonthGridDates('2026-08-01');
    expect(august).toHaveLength(42);
    expect(august[0]).toBe('2026-07-26');
    expect(august[41]).toBe('2026-09-05');
  });

  it('finds the upcoming weekend date', () => {
    // 2026-12-27 is a Sunday, 2026-12-28 a Monday, 2026-12-30 a Wednesday.
    expect(upcomingWeekendDate('2026-12-27')).toBe('2026-12-27');
    expect(upcomingWeekendDate('2026-12-28')).toBe('2027-01-02');
    expect(upcomingWeekendDate('2026-12-30')).toBe('2027-01-02');
    expect(upcomingWeekendDate('2027-01-02')).toBe('2027-01-02');
    expect(() => upcomingWeekendDate('nope')).toThrow();
  });

  it('computes calendar-day differences', () => {
    expect(daysBetween('2026-12-27', '2026-12-27')).toBe(0);
    expect(daysBetween('2026-12-27', '2026-12-28')).toBe(1);
    expect(daysBetween('2026-12-27', '2026-12-26')).toBe(-1);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
  });

  it('produces friendly due labels', () => {
    const today = '2026-12-27';
    expect(formatDueLabel('2026-12-27', today)).toBe('Today');
    expect(formatDueLabel('2026-12-28', today)).toBe('Tomorrow');
    expect(formatDueLabel('2026-12-26', today)).toBe('Yesterday');
    expect(formatDueLabel('2026-12-30', today)).toBe('Wednesday');
    expect(formatDueLabel('2027-01-04', today)).toBe('Jan 4, 2027');
    expect(formatDueLabel('2026-11-20', today)).toBe('Nov 20');
  });

  it('formats upcoming headings and full dates', () => {
    expect(formatUpcomingHeading('2026-12-28', '2026-12-27')).toBe(
      'Tomorrow · Monday, Dec 28',
    );
    expect(formatUpcomingHeading('2026-12-30', '2026-12-27')).toBe('Wednesday, Dec 30');
    expect(formatFullDate('2026-12-27')).toBe('Sunday, December 27, 2026');
  });

  it('formats multi-day date ranges and falls back to a single date', () => {
    const today = '2026-12-27';
    expect(formatDateRangeLabel('2026-12-27', null, today)).toBe('Today');
    expect(formatDateRangeLabel('2026-12-27', '2026-12-27', today)).toBe('Today');
    expect(formatDateRangeLabel('2026-12-27', '2026-12-30', today)).toBe(
      'Today – Dec 30',
    );
    expect(formatDateRangeLabel('2026-12-30', '2027-01-02', today)).toBe(
      'Dec 30 – Jan 2, 2027',
    );
  });

  it('calculates the delay until the next local midnight', () => {
    const late = new Date(2026, 11, 27, 23, 59, 30);
    expect(millisecondsUntilNextLocalMidnight(late)).toBe(31_000);
    const morning = new Date(2026, 11, 27, 9, 0, 0);
    expect(millisecondsUntilNextLocalMidnight(morning)).toBe(15 * 60 * 60 * 1000 + 1000);
  });
});
