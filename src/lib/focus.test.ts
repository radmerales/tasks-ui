import { describe, expect, it } from 'vitest';
import {
  buildFocusChartData,
  buildTagBreakdown,
  buildTaskBreakdown,
  createDefaultFocusData,
  formatAxisDuration,
  formatFocusDuration,
  formatTimerClock,
  normalizeFocusMinutes,
  resolveFocusEntries,
  sanitizeFocusData,
  type FocusLogEntry,
} from './focus';
import type { Task } from '../types';

function localIso(year: number, month: number, day: number, hour: number, minute = 0) {
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}

function task(partial: Partial<Task> & Pick<Task, 'id' | 'title'>): Task {
  return {
    description: '',
    tags: [],
    dueDate: null,
    endDate: null,
    parentId: null,
    status: 'todo',
    completedAt: null,
    recurrence: null,
    createdAt: localIso(2026, 12, 20, 9),
    updatedAt: localIso(2026, 12, 20, 9),
    order: 1,
    ...partial,
  };
}

function entry(
  id: string,
  taskId: string,
  startedAt: string,
  seconds: number,
  overrides: Partial<FocusLogEntry> = {},
): FocusLogEntry {
  return {
    id,
    taskId,
    taskTitle: taskId,
    parentId: null,
    tags: [],
    startedAt,
    endedAt: new Date(Date.parse(startedAt) + seconds * 1000).toISOString(),
    seconds,
    ...overrides,
  };
}

describe('focus settings and formatting', () => {
  it('defaults to 25m work and 5m break', () => {
    expect(createDefaultFocusData().settings).toEqual({ workMinutes: 25, breakMinutes: 5 });
    expect(normalizeFocusMinutes(undefined, 'break')).toBe(5);
  });

  it('clamps and snaps durations to 5 minute steps', () => {
    expect(normalizeFocusMinutes(3, 'work')).toBe(10);
    expect(normalizeFocusMinutes(200, 'work')).toBe(90);
    expect(normalizeFocusMinutes(27, 'work')).toBe(25);
    expect(normalizeFocusMinutes(2, 'break')).toBe(5);
    expect(normalizeFocusMinutes(100, 'break')).toBe(60);
  });

  it('sanitizes stored focus data and drops invalid log entries', () => {
    const cleaned = sanitizeFocusData({
      settings: { workMinutes: 45, breakMinutes: 10 },
      log: [
        entry('ok', 'a', localIso(2026, 12, 21, 9), 600, { taskTitle: 'A' }),
        { id: 'bad', taskId: 'b', startedAt: 'nope' },
      ],
    });
    expect(cleaned.settings).toEqual({ workMinutes: 45, breakMinutes: 10 });
    expect(cleaned.log).toHaveLength(1);
    expect(cleaned.log[0]?.taskTitle).toBe('A');
  });

  it('formats durations and timer clocks', () => {
    expect(formatTimerClock(1500)).toBe('25:00');
    expect(formatTimerClock(0)).toBe('0:00');
    expect(formatFocusDuration(45)).toBe('45s');
    expect(formatFocusDuration(55 * 60)).toBe('55m');
    expect(formatFocusDuration(75 * 60)).toBe('1h 15m');
    expect(formatFocusDuration(65 * 60)).toBe('1h 05m');
    expect(formatAxisDuration(3600)).toBe('1h');
    expect(formatAxisDuration(5400)).toBe('1.5h');
  });
});

describe('focus insights aggregation', () => {
  const tasks: Task[] = [
    task({ id: 'root', title: 'Redesign dashboard', tags: ['work', 'work/client'], order: 2 }),
    task({ id: 'sub', title: 'Wireframe filters', parentId: 'root', order: 1 }),
    task({ id: 'notes', title: 'Write release notes', tags: ['work', 'work/internal'], order: 1 }),
  ];
  const today = '2026-12-27'; // Sunday; week starts Monday Dec 21
  const log: FocusLogEntry[] = [
    entry('1', 'root', localIso(2026, 12, 21, 9), 1500, { tags: ['work', 'work/client'] }),
    entry('2', 'sub', localIso(2026, 12, 21, 10), 900, { parentId: 'root', tags: ['work', 'work/client'] }),
    entry('3', 'notes', localIso(2026, 12, 22, 11), 1500, { tags: ['work', 'work/internal'] }),
    entry('4', 'root', localIso(2026, 12, 20, 9), 600, { tags: ['work', 'work/client'] }), // previous week
  ];
  const resolved = resolveFocusEntries(tasks, log);

  it('builds week buckets and rolls subtask time into the root task', () => {
    const chart = buildFocusChartData(resolved, 'week', today, 'task');
    expect(chart.buckets).toHaveLength(7);
    expect(chart.buckets[0]?.label).toBe('Mon');
    const monday = chart.buckets[0]!;
    expect(monday.segments).toHaveLength(1);
    expect(monday.segments[0]?.name).toBe('Redesign dashboard');
    expect(monday.segments[0]?.seconds).toBe(2400);
    expect(monday.segments[0]?.sessions).toBe(2);

    const rows = buildTaskBreakdown(resolved, 'week', today);
    const root = rows.find((row) => row.id === 'root')!;
    expect(root.seconds).toBe(2400);
    expect(root.sessions).toBe(2);
    expect(root.slices.map((slice) => slice.name)).toEqual(['Wireframe filters', 'Direct on parent']);
    expect(root.slices.map((slice) => slice.seconds)).toEqual([900, 1500]);
    expect(root.rollup).toContain('= 40m parent total');
  });

  it('groups today by hour and filters out other days', () => {
    const todayLog = [entry('5', 'notes', localIso(2026, 12, 27, 8), 600, { tags: ['work'] })];
    const todayResolved = resolveFocusEntries(tasks, todayLog);
    const chart = buildFocusChartData(todayResolved, 'today', today, 'task');
    expect(chart.buckets.length).toBeGreaterThanOrEqual(10);
    const hour8 = chart.buckets.find((bucket) => bucket.key === 'h:8');
    expect(hour8?.totalSeconds).toBe(600);
  });

  it('groups 3 months into 13 weekly buckets', () => {
    const chart = buildFocusChartData(resolved, 'months', today, 'task');
    expect(chart.buckets).toHaveLength(13);
    const total = chart.buckets.reduce((sum, bucket) => sum + bucket.totalSeconds, 0);
    expect(total).toBe(4500);
  });

  it('rolls nested tags into parent tags', () => {
    const rows = buildTagBreakdown(resolved, 'week', today);
    const work = rows.find((row) => row.tag === 'work')!;
    expect(work.seconds).toBe(3900);
    expect(work.nested.map((row) => row.tag)).toEqual(['work/client', 'work/internal']);
    expect(work.nested.find((row) => row.tag === 'work/client')?.seconds).toBe(2400);

    const tagChart = buildFocusChartData(resolved, 'week', today, 'tag');
    expect(tagChart.buckets[0]?.segments[0]?.name).toBe('#work');
  });
});
