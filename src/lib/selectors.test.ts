import { describe, expect, it } from 'vitest';
import { addDays } from './dates';
import { createSampleData } from './sample-data';
import {
  getCompletedCount,
  getInboxOpenCount,
  getListName,
  getTasksForView,
  getTodayCount,
  groupTasksByDate,
  sanitizeData,
  splitTodayTasks,
  taskMatchesView,
  validateListName,
} from './selectors';
import { DATA_VERSION, INBOX_ID, type AppData, type Task } from '../types';

const TODAY = '2026-12-27';

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: 'task-1',
    title: 'Task',
    description: '',
    tags: [],
    dueDate: null,
    listId: INBOX_ID,
    parentId: null,
    status: 'todo',
    completedAt: null,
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
  it('returns inbox and list tasks ordered by manual order', () => {
    const data = makeData([
      makeTask({ id: 'a', order: 1 }),
      makeTask({ id: 'b', order: 3 }),
      makeTask({ id: 'c', listId: 'list-work', order: 2 }),
      makeTask({ id: 'd', status: 'done', order: 9 }),
      makeTask({ id: 'child-of-a', parentId: 'a', order: 99 }),
    ]);

    // Subtasks are rendered under their parent, never as standalone view rows.
    expect(getTasksForView(data, { kind: 'inbox' }, TODAY).map((task) => task.id)).toEqual([
      'b',
      'a',
    ]);
    expect(
      getTasksForView(data, { kind: 'list', listId: 'list-work' }, TODAY).map((task) => task.id),
    ).toEqual(['c']);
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

  it('returns only future open tasks for Upcoming, grouped by date', () => {
    const data = makeData([
      makeTask({ id: 'today', dueDate: TODAY }),
      makeTask({ id: 'later-b', dueDate: '2026-12-30', order: 1 }),
      makeTask({ id: 'later-a', dueDate: '2026-12-30', order: 4 }),
      makeTask({ id: 'tomorrow', dueDate: '2026-12-28' }),
      makeTask({ id: 'done', dueDate: '2026-12-29', status: 'done' }),
    ]);

    const upcoming = getTasksForView(data, { kind: 'upcoming' }, TODAY);
    expect(upcoming.map((task) => task.id)).toEqual(['tomorrow', 'later-a', 'later-b']);

    const groups = groupTasksByDate(upcoming);
    expect(groups).toHaveLength(2);
    expect(groups[0]?.date).toBe('2026-12-28');
    expect(groups[1]?.tasks.map((task) => task.id)).toEqual(['later-a', 'later-b']);
  });

  it('returns completed tasks newest first and filters by tag', () => {
    const data = makeData([
      makeTask({ id: 'old', status: 'done', completedAt: '2026-12-25T10:00:00.000Z' }),
      makeTask({ id: 'new', status: 'done', completedAt: '2026-12-26T10:00:00.000Z' }),
      makeTask({ id: 'tagged-open', tags: ['work'], order: 2 }),
      makeTask({ id: 'tagged-low', tags: ['work'], order: 1 }),
      makeTask({ id: 'tagged-done', tags: ['work'], status: 'done' }),
    ]);

    expect(getTasksForView(data, { kind: 'completed' }, TODAY).map((task) => task.id)).toEqual([
      'new',
      'old',
      'tagged-done',
    ]);
    expect(getTasksForView(data, { kind: 'tag', tag: 'work' }, TODAY).map((task) => task.id)).toEqual([
      'tagged-open',
      'tagged-low',
    ]);
  });

  it('computes sidebar counts and matches created tasks to views', () => {
    const data = createSampleData(TODAY, new Date('2026-12-27T12:00:00.000Z'));

    expect(getInboxOpenCount(data)).toBe(3);
    expect(getTodayCount(data.tasks, TODAY)).toBe(3);
    expect(getCompletedCount(data.tasks)).toBe(1);
    expect(getListName(data.lists, 'list-work')).toBe('Work');
    expect(getListName(data.lists, 'missing')).toBe('Inbox');

    const todayTask = data.tasks.find((task) => task.id === 'sample-review-brief');
    expect(todayTask).toBeDefined();
    expect(taskMatchesView(todayTask as Task, { kind: 'today' }, TODAY)).toBe(true);
    expect(taskMatchesView(todayTask as Task, { kind: 'upcoming' }, TODAY)).toBe(false);
    expect(taskMatchesView(todayTask as Task, { kind: 'tag', tag: 'work' }, TODAY)).toBe(true);
    expect(taskMatchesView(todayTask as Task, { kind: 'tag', tag: 'home' }, TODAY)).toBe(false);
    expect(taskMatchesView(todayTask as Task, { kind: 'inbox' }, TODAY)).toBe(true);
  });
});

describe('list validation and sanitization', () => {
  it('validates list names', () => {
    const data = makeData([]);
    expect(validateListName(data, '  Side   project ')).toEqual({
      ok: true,
      name: 'Side project',
    });
    expect(validateListName(data, 'inbox')).toEqual({
      ok: false,
      error: 'A list with that name already exists.',
    });
    expect(validateListName(data, 'work')).toEqual({
      ok: false,
      error: 'A list with that name already exists.',
    });
    expect(validateListName(data, 'Work', 'list-work').ok).toBe(true);
    expect(validateListName(data, '   ').ok).toBe(false);
    expect(validateListName(data, 'x'.repeat(81)).ok).toBe(false);
  });

  it('repairs persisted data safely', () => {
    const cleaned = sanitizeData({
      version: DATA_VERSION,
      lists: [],
      tasks: [
        makeTask({ id: 'dup', title: '  First  ', listId: 'missing', tags: ['Work', 'work', '  '] }),
        makeTask({ id: 'dup', title: 'Second' }),
        makeTask({ id: 'bad-date', dueDate: '2026-02-30' }),
        makeTask({ id: 'trim-title', title: '   ' }),
      ],
    });

    expect(cleaned.lists).toHaveLength(1);
    expect(cleaned.lists[0]?.id).toBe(INBOX_ID);
    expect(cleaned.tasks.map((task) => task.id)).toEqual(['dup', 'bad-date', 'trim-title']);
    expect(cleaned.tasks[0]).toMatchObject({
      title: 'First',
      listId: INBOX_ID,
      tags: ['work'],
    });
    expect(cleaned.tasks[1]?.dueDate).toBeNull();
    expect(cleaned.tasks[2]?.title).toBe('Untitled task');
  });

  it('repairs task hierarchies, list inheritance, and done cascades when sanitizing', () => {
    const now = '2026-12-27T10:00:00.000Z';
    const cleaned = sanitizeData({
      version: DATA_VERSION,
      lists: createSampleData(TODAY).lists.slice(0, 2), // Inbox + Work
      tasks: [
        makeTask({ id: 'root', title: 'Root', listId: 'list-work' }),
        makeTask({
          id: 'child-a',
          parentId: 'root',
          listId: INBOX_ID,
          tags: ['should-clear'],
          dueDate: TODAY,
          order: 1,
        }),
        makeTask({ id: 'grandchild', parentId: 'child-a', listId: INBOX_ID, order: 1 }),
        makeTask({ id: 'orphan', parentId: 'missing-parent', listId: INBOX_ID }),
        makeTask({ id: 'done-root', status: 'done', completedAt: now }),
        makeTask({ id: 'done-child', parentId: 'done-root', status: 'todo' }),
        makeTask({ id: 'cycle-a', parentId: 'cycle-b' }),
        makeTask({ id: 'cycle-b', parentId: 'cycle-a' }),
      ],
    });
    const byId = new Map(cleaned.tasks.map((task) => [task.id, task]));

    expect(byId.get('child-a')).toMatchObject({
      parentId: 'root',
      listId: 'list-work',
      tags: [],
      dueDate: null,
    });
    expect(byId.get('grandchild')).toMatchObject({
      parentId: 'child-a',
      listId: 'list-work',
    });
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
    const cleaned = sanitizeData({ version: DATA_VERSION, lists: [makeData([]).lists[0]!], tasks });
    const byId = new Map(cleaned.tasks.map((task) => [task.id, task]));

    expect(byId.get('level-0')?.parentId).toBeNull();
    expect(byId.get('level-5')?.parentId).toBe('level-4');
    // Depth 6 is promoted to a new root instead of silently disappearing.
    expect(byId.get('level-6')?.parentId).toBeNull();
    expect(byId.get('level-7')?.parentId).toBe('level-6');
  });
});
