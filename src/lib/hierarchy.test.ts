import { describe, expect, it } from 'vitest';
import { MAX_SUBTASK_DEPTH } from './constants';
import {
  canAddSubtask,
  getDescendantTasks,
  getDirectChildren,
  getOpenSubtasks,
  getRootTask,
  getSubtaskProgress,
  getSubtreeIds,
  getSubtreeTasks,
  getTaskDepth,
} from './hierarchy';
import { createSampleData } from './sample-data';
import type { Task } from '../types';

const NOW = '2026-12-27T12:00:00.000Z';

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    description: '',
    tags: [],
    dueDate: null,
    listId: 'inbox',
    parentId: null,
    status: 'todo',
    completedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    order: 0,
    ...overrides,
  };
}

describe('task hierarchy helpers', () => {
  it('reads the sample hierarchy as flat task elements', () => {
    const data = createSampleData('2026-12-27', new Date(NOW));

    expect(getDirectChildren(data.tasks, 'sample-review-brief').map((entry) => entry.title)).toEqual([
      'Read the executive summary',
      'Leave comments on the timeline',
    ]);
    expect(getSubtaskProgress(data.tasks, 'sample-review-brief')).toMatchObject({
      total: 2,
      completed: 1,
    });
    expect(getOpenSubtasks(data.tasks, 'sample-review-brief').map((entry) => entry.id)).toEqual([
      'sample-step-leave-comments',
    ]);
    expect(getSubtaskProgress(data.tasks, 'sample-portfolio')).toMatchObject({
      total: 2,
      completed: 2,
      open: [],
    });
    expect(getDirectChildren(data.tasks, 'sample-dentist')).toEqual([]);
  });

  it('orders siblings by checklist order and recurses depth-first for subtrees', () => {
    const tasks: Task[] = [
      task('root', { order: 3 }),
      task('second', { parentId: 'root', order: 2 }),
      task('first', { parentId: 'root', order: 1 }),
      task('first-b', { parentId: 'first', order: 2 }),
      task('first-a', { parentId: 'first', order: 1 }),
      task('deep', { parentId: 'first-a', order: 1 }),
      task('other-root', { order: 1 }),
    ];

    expect(getRootTask(tasks, 'root')?.id).toBe('root');
    expect(getRootTask(tasks, 'first')?.id).toBe('root');
    expect(getRootTask(tasks, 'deep')?.id).toBe('root');
    expect(getRootTask(tasks, 'other-root')?.id).toBe('other-root');
    expect(getRootTask(tasks, 'missing')).toBeNull();

    expect(getDirectChildren(tasks, 'root').map((entry) => entry.id)).toEqual(['first', 'second']);
    expect(getSubtreeTasks(tasks, 'root').map((entry) => entry.id)).toEqual([
      'root',
      'first',
      'first-a',
      'deep',
      'first-b',
      'second',
    ]);
    expect(getDescendantTasks(tasks, 'root').map((entry) => entry.id)).toEqual([
      'first',
      'first-a',
      'deep',
      'first-b',
      'second',
    ]);
    expect([...getSubtreeIds(tasks, 'root')].sort()).toEqual(
      ['root', 'first', 'first-a', 'deep', 'first-b', 'second'].sort(),
    );
    expect(getSubtreeTasks(tasks, 'missing')).toEqual([]);
  });

  it('computes progress across all descendants, not only direct children', () => {
    const tasks: Task[] = [
      task('root'),
      task('a', { parentId: 'root', order: 1, status: 'doing' }),
      task('b', { parentId: 'root', order: 2, status: 'done', completedAt: NOW }),
      task('a1', { parentId: 'a', order: 1, status: 'done', completedAt: NOW }),
      task('a2', { parentId: 'a', order: 2 }),
      task('a1-deep', { parentId: 'a1', order: 1 }),
    ];

    const progress = getSubtaskProgress(tasks, 'root');
    expect(progress.total).toBe(5);
    expect(progress.completed).toBe(2);
    // Direct open subtasks are returned in order; nested open steps belong to their own parent.
    expect(progress.open.map((entry) => entry.id)).toEqual(['a']);
    expect(getSubtaskProgress(tasks, 'a')).toMatchObject({ total: 3, completed: 1 });
    expect(getSubtaskProgress(tasks, 'a1')).toMatchObject({ total: 1, completed: 0 });
    expect(getSubtaskProgress(tasks, 'a2')).toMatchObject({ total: 0, completed: 0 });
  });

  it('derives depth from parent links and enforces the nesting limit', () => {
    const tasks: Task[] = [task('level-0')];
    for (let level = 1; level <= MAX_SUBTASK_DEPTH; level += 1) {
      tasks.push(task(`level-${level}`, { parentId: `level-${level - 1}` }));
    }

    expect(getTaskDepth(tasks, 'level-0')).toBe(0);
    expect(getTaskDepth(tasks, 'level-1')).toBe(1);
    expect(getTaskDepth(tasks, `level-${MAX_SUBTASK_DEPTH}`)).toBe(MAX_SUBTASK_DEPTH);
    expect(getTaskDepth(tasks, 'missing')).toBe(0);

    for (let level = 0; level < MAX_SUBTASK_DEPTH; level += 1) {
      expect(canAddSubtask(tasks, `level-${level}`)).toBe(true);
    }
    expect(canAddSubtask(tasks, `level-${MAX_SUBTASK_DEPTH}`)).toBe(false);
    expect(canAddSubtask(tasks, 'missing')).toBe(true);
  });

  it('is defensive about cycles and missing parents', () => {
    const tasks: Task[] = [
      task('a', { parentId: 'b' }),
      task('b', { parentId: 'a' }),
      task('orphan', { parentId: 'nope' }),
    ];
    expect(getSubtreeTasks(tasks, 'a').map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(getTaskDepth(tasks, 'a')).toBe(0);
    expect(getOpenSubtasks(tasks, 'orphan')).toEqual([]);
  });
});
