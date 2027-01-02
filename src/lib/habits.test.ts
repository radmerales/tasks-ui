import { describe, expect, it } from 'vitest';
import {
  getHabitCompletionDates,
  getHabitHeatmapDates,
  getHabitPeriodBounds,
  getHabitPeriodGrid,
  getHabitRangeCount,
  getHabitStreak,
  getHabitTasks,
  getHabitWeekDates,
  isHabitTask,
  sanitizeHabitCompletions,
} from './habits';
import { createSampleData } from './sample-data';
import type { Task } from '../types';

const TODAY = '2027-01-02'; // Saturday

function root(id: string, title: string, tags: string[], order = 1): Task {
  return {
    id,
    title,
    description: '',
    tags,
    dueDate: TODAY,
    endDate: null,
    parentId: null,
    status: 'todo',
    completedAt: null,
    recurrence: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    order,
  };
}

function child(id: string, parentId: string): Task {
  return { ...root(id, 'Subtask', [], 1), parentId };
}

describe('habit helpers', () => {
  it('finds root tasks tagged #habits, including nested tags, and ignores subtasks', () => {
    const tasks = [
      root('water', 'Water', ['habits'], 2),
      root('lift', 'Lift', ['habits/health'], 3),
      root('work', 'Work', ['work'], 4),
      child('sub', 'water'),
    ];
    expect(getHabitTasks(tasks).map((task) => task.id)).toEqual(['lift', 'water']);
    expect(isHabitTask(tasks[0] as Task)).toBe(true);
    expect(isHabitTask(tasks[2] as Task)).toBe(false);
    expect(isHabitTask(tasks[3] as Task, tasks)).toBe(true);
  });

  it('treats yesterday’s streak as active until today is missed', () => {
    const dates = ['2026-12-30', '2026-12-31', '2027-01-01'];
    expect(getHabitStreak(dates, TODAY)).toBe(3);
    expect(getHabitStreak([...dates, TODAY], TODAY)).toBe(4);
    expect(getHabitStreak(['2026-12-29', '2026-12-31'], TODAY)).toBe(0);
  });

  it('builds a Monday-first week and chronological heatmap grid', () => {
    const week = getHabitWeekDates(TODAY);
    expect(week[0]).toBe('2026-12-28');
    expect(week[6]).toBe('2027-01-03');

    const grid = getHabitHeatmapDates(TODAY, 2);
    expect(grid).toHaveLength(14);
    expect(grid[0]).toBe('2026-12-21');
    expect(grid[13]).toBe('2027-01-03');
  });

  it('bounds monthly, quarterly, and yearly views to the current calendar period', () => {
    expect(getHabitPeriodBounds(TODAY, 'monthly')).toEqual({
      start: '2027-01-01',
      end: '2027-01-31',
    });
    expect(getHabitPeriodBounds(TODAY, 'quarterly')).toEqual({
      start: '2027-01-01',
      end: '2027-03-31',
    });
    expect(getHabitPeriodBounds(TODAY, 'yearly')).toEqual({
      start: '2027-01-01',
      end: '2027-12-31',
    });

    const month = getHabitPeriodGrid(TODAY, 'monthly');
    expect(month.weeks).toBe(5);
    expect(month.dates[0]).toBe('2026-12-28');
    expect(month.dates.at(-1)).toBe('2027-01-31');
  });

  it('counts only elapsed check-ins inside the current calendar window', () => {
    const dates = ['2026-12-27', '2026-12-29', '2027-01-01', TODAY];
    expect(getHabitRangeCount(dates, TODAY, 'today')).toEqual({
      done: 1,
      elapsed: 1,
      total: 1,
    });
    expect(getHabitRangeCount(dates, TODAY, 'weekly')).toEqual({
      done: 3,
      elapsed: 6,
      total: 7,
    });
    expect(getHabitRangeCount(dates, TODAY, 'monthly')).toEqual({
      done: 2,
      elapsed: 2,
      total: 31,
    });
    expect(getHabitRangeCount(dates, TODAY, 'quarterly')).toEqual({
      done: 2,
      elapsed: 2,
      total: 90,
    });
    expect(getHabitRangeCount(dates, TODAY, 'yearly')).toEqual({
      done: 2,
      elapsed: 2,
      total: 365,
    });
  });

  it('sanitizes completion history by dropping invalid dates and unknown tasks', () => {
    const cleaned = sanitizeHabitCompletions(
      {
        known: ['2027-01-02', '2027-01-02', 'not-a-date', '2027-01-01'],
        unknown: ['2027-01-01'],
        empty: ['bad'],
      },
      new Set(['known']),
    );
    expect(cleaned).toEqual({ known: ['2027-01-01', '2027-01-02'] });
    expect(getHabitCompletionDates({ habitCompletions: cleaned }, 'known')).toEqual([
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(getHabitCompletionDates({}, 'missing')).toEqual([]);
  });

  it('keeps sample tasks unaffected by habit detection', () => {
    const data = createSampleData(TODAY);
    expect(getHabitTasks(data.tasks)).toHaveLength(0);
  });
});
