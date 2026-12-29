import { describe, expect, it } from 'vitest';
import { MAX_SUBTASK_DEPTH } from './constants';
import {
  canAddSubtask,
  canMoveTask,
  getDescendantTasks,
  getDirectChildren,
  getOpenSubtasks,
  getSubtaskProgress,
  getSubtreeHeight,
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
    endDate: null,
    parentId: null,
    status: 'todo',
    completedAt: null,
    recurrence: null,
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

  it('validates drag-and-drop moves against cycles, done tasks, and depth limits', () => {
    const tasks: Task[] = [
      task('root-a'),
      task('child-a', { parentId: 'root-a', order: 1 }),
      task('grandchild-a', { parentId: 'child-a', order: 1 }),
      task('root-b'),
      task('sub-b', { parentId: 'root-b', order: 1 }),
      task('doing-target', { status: 'doing' }),
      task('done-task', { status: 'done', completedAt: NOW }),
    ];

    expect(getSubtreeHeight(tasks, 'root-a')).toBe(2);
    expect(getSubtreeHeight(tasks, 'child-a')).toBe(1);
    expect(getSubtreeHeight(tasks, 'grandchild-a')).toBe(0);
    expect(getSubtreeHeight(tasks, 'root-b')).toBe(1);

    // Root or subtask can be nested inside another root or subtask.
    expect(canMoveTask(tasks, 'root-a', 'root-b', 'inside')).toBe(true);
    expect(canMoveTask(tasks, 'root-a', 'sub-b', 'inside')).toBe(true);
    expect(canMoveTask(tasks, 'sub-b', 'child-a', 'inside')).toBe(true);
    // Reordering/outdenting as a sibling is allowed.
    expect(canMoveTask(tasks, 'child-a', 'root-b', 'before')).toBe(true);
    expect(canMoveTask(tasks, 'sub-b', 'root-a', 'after')).toBe(true);
    expect(canMoveTask(tasks, 'root-a', 'root-b', 'after')).toBe(true);
    // Self, descendant, and done tasks/targets are rejected.
    expect(canMoveTask(tasks, 'root-a', 'root-a', 'inside')).toBe(false);
    expect(canMoveTask(tasks, 'root-a', 'grandchild-a', 'inside')).toBe(false);
    expect(canMoveTask(tasks, 'done-task', 'root-b', 'inside')).toBe(false);
    expect(canMoveTask(tasks, 'root-b', 'done-task', 'inside')).toBe(false);
    expect(canMoveTask(tasks, 'root-b', 'doing-target', 'inside')).toBe(true);
    expect(canMoveTask(tasks, 'root-b', 'missing', 'inside')).toBe(false);
    expect(canMoveTask(tasks, 'missing', 'root-b', 'inside')).toBe(false);

    // A three-level subtree (height 2) cannot become a child of a depth-4 task.
    const depthTasks: Task[] = [task('l0')];
    for (let level = 1; level <= MAX_SUBTASK_DEPTH; level += 1) {
      depthTasks.push(task(`l${level}`, { parentId: `l${level - 1}`, order: 1 }));
    }
    depthTasks.push(task('short', { parentId: 'l0', order: 2 }));
    expect(canMoveTask(depthTasks, 'l4', 'l4', 'inside')).toBe(false);
    expect(canMoveTask(depthTasks, 'l4', 'l5', 'inside')).toBe(false);
    expect(canMoveTask(depthTasks, 'short', 'l4', 'inside')).toBe(true);
    // Moving a deep chain under any subtask exceeds the max depth.
    expect(canMoveTask(depthTasks, 'l0', 'l0', 'inside')).toBe(false);
    expect(canMoveTask(depthTasks, 'l1', 'l2', 'inside')).toBe(false);
    // A leaf can still become a sibling at the deepest existing level.
    expect(canMoveTask(depthTasks, 'short', 'l5', 'before')).toBe(true);
    const withChildren: Task[] = [
      task('a'),
      task('a1', { parentId: 'a', order: 1 }),
      task('a2', { parentId: 'a1', order: 1 }),
      task('b'),
      task('l1', { parentId: 'b', order: 1 }),
      task('l2', { parentId: 'l1', order: 1 }),
      task('l3', { parentId: 'l2', order: 1 }),
      task('l4', { parentId: 'l3', order: 1 }),
      task('l5', { parentId: 'l4', order: 1 }),
    ];
    // 'a' has height 2, so under depth-3 'l3' the deepest node would be depth 6.
    expect(canMoveTask(withChildren, 'a', 'l3', 'inside')).toBe(false);
    expect(canMoveTask(withChildren, 'a', 'l2', 'inside')).toBe(true);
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
