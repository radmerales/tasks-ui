import { describe, expect, it } from 'vitest';
import { LIMITS } from './constants';
import { addDays } from './dates';
import { createSampleData } from './sample-data';
import {
  getAllTasksCount,
  getCompletedCount,
  getInboxOpenCount,
  getTasksForView,
  getTodayCount,
  groupTasksByDate,
  sanitizeData,
  splitTodayTasks,
  taskMatchesView,
} from './selectors';
import { DATA_VERSION, type AppData, type Task } from '../types';

const TODAY = '2026-12-27';

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: 'task-1',
    title: 'Task',
    description: '',
    tags: [],
    dueDate: null,
    endDate: null,
    parentId: null,
    status: 'todo',
    completedAt: null,
    recurrence: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    order: 1,
    ...overrides,
  };
}

function makeData(tasks: Task[]): AppData {
  const sample = createSampleData(TODAY, new Date('2026-12-27T12:00:00.000Z'));
  return { ...sample, tasks };
}

describe('view selectors', () => {
  it('returns only untagged open root tasks in Inbox ordered by manual order', () => {
    const data = makeData([
      makeTask({ id: 'a', order: 1 }),
      makeTask({ id: 'b', order: 3 }),
      makeTask({ id: 'c', order: 2 }),
      makeTask({ id: 'tagged', tags: ['work'], order: 5 }),
      makeTask({ id: 'd', status: 'done', order: 9 }),
      makeTask({ id: 'child-of-a', parentId: 'a', order: 99 }),
    ]);

    // Subtasks are rendered under their parent, never as standalone view rows.
    expect(getTasksForView(data, { kind: 'inbox' }, TODAY).map((task) => task.id)).toEqual([
      'b',
      'c',
      'a',
    ]);
  });

  it('returns every root task in All tasks with open tasks before completed ones', () => {
    const data = makeData([
      makeTask({ id: 'open-low', order: 1 }),
      makeTask({ id: 'tagged', tags: ['work'], order: 4 }),
      makeTask({ id: 'open-high', order: 3 }),
      makeTask({ id: 'done-old', status: 'done', completedAt: '2026-12-25T10:00:00.000Z' }),
      makeTask({ id: 'done-new', status: 'done', completedAt: '2026-12-26T10:00:00.000Z' }),
      makeTask({ id: 'child', parentId: 'open-low', order: 99 }),
    ]);

    expect(getTasksForView(data, { kind: 'all' }, TODAY).map((task) => task.id)).toEqual([
      'tagged',
      'open-high',
      'open-low',
      'done-new',
      'done-old',
    ]);
  });

  it('includes overdue tasks in Today and sorts by due date then order', () => {
    const data = makeData([
      makeTask({ id: 'today-low', dueDate: TODAY, order: 1 }),
      makeTask({ id: 'today-high', dueDate: TODAY, order: 5 }),
      makeTask({ id: 'overdue', dueDate: addDays(TODAY, -2), order: 2 }),
      makeTask({ id: 'tomorrow', dueDate: addDays(TODAY, 1) }),
      makeTask({ id: 'done', dueDate: TODAY, status: 'done' }),
      makeTask({ id: 'undated' }),
    ]);

    const today = getTasksForView(data, { kind: 'today' }, TODAY);
    expect(today.map((task) => task.id)).toEqual(['overdue', 'today-high', 'today-low']);

    const split = splitTodayTasks(today, TODAY);
    expect(split.overdue.map((task) => task.id)).toEqual(['overdue']);
    expect(split.today.map((task) => task.id)).toEqual(['today-high', 'today-low']);
  });

  it('groups dated tasks by date and leaves undated tasks for the bottom of All tasks', () => {
    const data = makeData([
      makeTask({ id: 'today', dueDate: TODAY }),
      makeTask({ id: 'later-b', dueDate: '2026-12-30', order: 1 }),
      makeTask({ id: 'later-a', dueDate: '2026-12-30', order: 4 }),
      makeTask({ id: 'tomorrow', dueDate: '2026-12-28' }),
      makeTask({ id: 'done', dueDate: '2026-12-29', status: 'done' }),
      makeTask({ id: 'undated', order: 9 }),
    ]);

    const all = getTasksForView(data, { kind: 'all' }, TODAY);
    const groups = groupTasksByDate(all);
    expect(groups.map((group) => group.date)).toEqual([
      TODAY,
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
    ]);
    expect(groups[3]?.tasks.map((task) => task.id)).toEqual(['later-a', 'later-b']);
    expect(all.filter((task) => task.dueDate === null).map((task) => task.id)).toEqual(['undated']);
  });

  it('returns completed tasks newest first and filters by exact or nested tags', () => {
    const data = makeData([
      makeTask({ id: 'old', status: 'done', completedAt: '2026-12-25T10:00:00.000Z' }),
      makeTask({ id: 'new', status: 'done', completedAt: '2026-12-26T10:00:00.000Z' }),
      makeTask({ id: 'tagged-open', tags: ['work'], order: 3 }),
      makeTask({ id: 'nested-client', tags: ['work/client'], order: 2 }),
      makeTask({ id: 'nested-urgent', tags: ['work/client/urgent'], order: 1 }),
      makeTask({ id: 'other', tags: ['personal'], order: 4 }),
      makeTask({ id: 'tagged-done', tags: ['work'], status: 'done' }),
    ]);

    expect(getTasksForView(data, { kind: 'completed' }, TODAY).map((task) => task.id)).toEqual([
      'new',
      'old',
      'tagged-done',
    ]);
    expect(getTasksForView(data, { kind: 'tag', tag: 'work' }, TODAY).map((task) => task.id)).toEqual([
      'tagged-open',
      'nested-client',
      'nested-urgent',
    ]);
    expect(
      getTasksForView(data, { kind: 'tag', tag: 'work/client' }, TODAY).map((task) => task.id),
    ).toEqual(['nested-client', 'nested-urgent']);
    expect(
      getTasksForView(data, { kind: 'tag', tag: 'work/client/urgent' }, TODAY).map(
        (task) => task.id,
      ),
    ).toEqual(['nested-urgent']);
  });

  it('computes sidebar counts and matches created tasks to views', () => {
    const data = createSampleData(TODAY, new Date('2026-12-27T12:00:00.000Z'));

    expect(getInboxOpenCount(data)).toBe(0);
    expect(getAllTasksCount(data)).toBe(9);
    expect(getTodayCount(data.tasks, TODAY)).toBe(3);
    expect(getCompletedCount(data.tasks)).toBe(1);

    const todayTask = data.tasks.find((task) => task.id === 'sample-review-brief')!;
    expect(taskMatchesView(todayTask, { kind: 'today' }, TODAY)).toBe(true);
    expect(taskMatchesView(todayTask, { kind: 'tag', tag: 'work' }, TODAY)).toBe(true);
    expect(taskMatchesView(todayTask, { kind: 'tag', tag: 'home' }, TODAY)).toBe(false);
    expect(taskMatchesView(todayTask, { kind: 'inbox' }, TODAY)).toBe(false);
    expect(taskMatchesView(todayTask, { kind: 'all' }, TODAY)).toBe(true);

    const untagged = makeTask({ id: 'untagged' });
    expect(taskMatchesView(untagged, { kind: 'inbox' }, TODAY)).toBe(true);
    expect(taskMatchesView(untagged, { kind: 'all' }, TODAY)).toBe(true);

    expect(taskMatchesView(todayTask, { kind: 'calendar' }, TODAY)).toBe(true);
    expect(
      taskMatchesView(
        data.tasks.find((task) => task.id === 'sample-dentist')!,
        { kind: 'calendar' },
        TODAY,
      ),
    ).toBe(false);

    const nested = makeTask({ id: 'nested', tags: ['work/client'] });
    expect(taskMatchesView(nested, { kind: 'tag', tag: 'work' }, TODAY)).toBe(true);
    expect(taskMatchesView(nested, { kind: 'tag', tag: 'work/client' }, TODAY)).toBe(true);
    expect(taskMatchesView(nested, { kind: 'tag', tag: 'work/other' }, TODAY)).toBe(false);
  });
});

describe('sanitization', () => {
  it('repairs persisted data safely without lists', () => {
    const cleaned = sanitizeData({
      version: DATA_VERSION,
      tagColors: { work: 2, bad: 99, 'Bad Tag': 1 },
      tasks: [
        makeTask({
          id: 'dup',
          title: '  First  ',
          tags: ['Work/Client', 'work/client', 'bad//tag', '  '],
        }),
        makeTask({ id: 'dup', title: 'Second' }),
        makeTask({ id: 'bad-date', dueDate: '2026-02-30' }),
        makeTask({ id: 'trim-title', title: '   ' }),
      ],
    });

    expect(cleaned.tasks.map((task) => task.id)).toEqual(['dup', 'bad-date', 'trim-title']);
    expect(cleaned.tasks[0]).toMatchObject({
      title: 'First',
      tags: ['work/client'],
    });
    expect(cleaned.tasks[1]?.dueDate).toBeNull();
    expect(cleaned.tasks[2]?.title).toBe('Untitled task');
    expect(cleaned.tagColors).toEqual({ work: 2 });
    expect('lists' in cleaned).toBe(false);
  });

  it('sanitizes optional end dates and keeps ranges ordered', () => {
    const cleaned = sanitizeData({
      version: DATA_VERSION,
      tagColors: {},
      tasks: [
        makeTask({ id: 'range', dueDate: TODAY, endDate: addDays(TODAY, 3) }),
        makeTask({ id: 'clamped', dueDate: TODAY, endDate: addDays(TODAY, -2) }),
        makeTask({ id: 'orphan-end', dueDate: null, endDate: TODAY }),
        makeTask({ id: 'bad-end', dueDate: TODAY, endDate: '2026-02-30' }),
      ],
    });
    const byId = new Map(cleaned.tasks.map((task) => [task.id, task]));
    expect(byId.get('range')?.endDate).toBe(addDays(TODAY, 3));
    expect(byId.get('clamped')?.endDate).toBe(TODAY);
    expect(byId.get('orphan-end')?.endDate).toBeNull();
    expect(byId.get('bad-end')?.endDate).toBeNull();
  });

  it('repairs task hierarchies and done cascades when sanitizing', () => {
    const now = '2026-12-27T10:00:00.000Z';
    const cleaned = sanitizeData({
      version: DATA_VERSION,
      tagColors: {},
      tasks: [
        makeTask({ id: 'root', title: 'Root' }),
        makeTask({
          id: 'child-a',
          parentId: 'root',
          tags: ['should-clear'],
          dueDate: TODAY,
          order: 1,
        }),
        makeTask({ id: 'grandchild', parentId: 'child-a', order: 1 }),
        makeTask({ id: 'orphan', parentId: 'missing-parent' }),
        makeTask({ id: 'done-root', status: 'done', completedAt: now }),
        makeTask({ id: 'done-child', parentId: 'done-root', status: 'todo' }),
        makeTask({ id: 'cycle-a', parentId: 'cycle-b' }),
        makeTask({ id: 'cycle-b', parentId: 'cycle-a' }),
      ],
    });
    const byId = new Map(cleaned.tasks.map((task) => [task.id, task]));

    expect(byId.get('child-a')).toMatchObject({
      parentId: 'root',
      tags: [],
      dueDate: TODAY,
    });
    expect(byId.get('grandchild')).toMatchObject({ parentId: 'child-a' });
    expect(byId.get('orphan')?.parentId).toBeNull();
    expect(byId.get('done-child')).toMatchObject({ status: 'done' });
    expect(byId.get('done-child')?.completedAt).toBeTruthy();

    // A parent cycle is broken: one task becomes the root, the other its subtask.
    const cycleA = byId.get('cycle-a');
    const cycleB = byId.get('cycle-b');
    expect([cycleA?.parentId, cycleB?.parentId].filter((parentId) => parentId === null)).toHaveLength(1);
    expect(
      cycleA?.parentId === 'cycle-b' || cycleB?.parentId === 'cycle-a',
    ).toBe(true);
  });

  it('promotes tasks deeper than the supported nesting limit to root tasks', () => {
    const tasks: Task[] = Array.from({ length: 8 }, (_, index) =>
      makeTask({
        id: `level-${index}`,
        parentId: index === 0 ? null : `level-${index - 1}`,
        order: index,
      }),
    );
    const cleaned = sanitizeData({ version: DATA_VERSION, tagColors: {}, tasks });
    const byId = new Map(cleaned.tasks.map((task) => [task.id, task]));

    expect(byId.get('level-0')?.parentId).toBeNull();
    expect(byId.get('level-5')?.parentId).toBe('level-4');
    // Depth 6 is promoted to a new root instead of silently disappearing.
    expect(byId.get('level-6')?.parentId).toBeNull();
    expect(byId.get('level-7')?.parentId).toBe('level-6');
  });

  it('handles a 10,000-deep parent chain iteratively without stack overflow', () => {
    const tasks: Task[] = Array.from({ length: LIMITS.tasks }, (_, index) =>
      makeTask({
        id: `chain-${String(index).padStart(5, '0')}`,
        // Reverse order plus a long chain exercises cycle/depth traversal without recursion.
        parentId: index === 0 ? null : `chain-${String(index - 1).padStart(5, '0')}`,
        order: index,
      }),
    ).reverse();

    const cleaned = sanitizeData({ version: DATA_VERSION, tagColors: {}, tasks });
    expect(cleaned.tasks).toHaveLength(LIMITS.tasks);
    const byId = new Map(cleaned.tasks.map((task) => [task.id, task]));
    expect(byId.get('chain-00000')?.parentId).toBeNull();
    expect(byId.get('chain-00006')?.parentId).toBeNull();
    expect(byId.get('chain-00007')?.parentId).toBe('chain-00006');
  });

  it('is deterministic and never injects the current wall clock', () => {
    const input: AppData = {
      version: DATA_VERSION,
      tagColors: {},
      tasks: [
        makeTask({ id: 'done-root', status: 'done', completedAt: null }),
        makeTask({ id: 'cycle-b', parentId: 'cycle-a' }),
        makeTask({ id: 'cycle-a', parentId: 'cycle-b' }),
      ],
    };

    const first = sanitizeData(input);
    const second = sanitizeData({ ...input, tasks: [...input.tasks].reverse() });
    const normalized = (tasks: Task[]) =>
      [...tasks].sort((a, b) => a.id.localeCompare(b.id)).map(({ id, parentId, completedAt }) => ({
        id,
        parentId,
        completedAt,
      }));
    expect(normalized(second.tasks)).toEqual(normalized(first.tasks));
    const done = first.tasks.find((task) => task.id === 'done-root');
    expect(done?.completedAt).toBe(done?.updatedAt);
    const byId = new Map(first.tasks.map((task) => [task.id, task]));
    expect(byId.get('cycle-a')?.parentId).toBeNull();
    expect(byId.get('cycle-b')?.parentId).toBe('cycle-a');
  });
});
