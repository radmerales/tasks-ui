import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { MAX_SUBTASK_DEPTH } from './constants';
import { addDays, todayString } from './dates';
import { getSubtreeTasks } from './hierarchy';
import { createMemoryStorage, type StorageAdapter } from './storage';
import { TaskProvider, useTasks } from './store';
import { DATA_VERSION, type Task } from '../types';

function wrapperFor(storage: StorageAdapter) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <TaskProvider storage={storage} enableBroadcast={false}>
        {children}
      </TaskProvider>
    );
  };
}

async function setup(storage: StorageAdapter = createMemoryStorage()) {
  const view = renderHook(() => useTasks(), { wrapper: wrapperFor(storage) });
  await waitFor(() => expect(view.result.current.ready).toBe(true));
  return view;
}

describe('task store', () => {
  it('loads empty tag-only data and persists it', async () => {
    const storage = createMemoryStorage();
    const { result } = await setup(storage);

    expect(result.current.data.version).toBe(DATA_VERSION);
    expect(result.current.data.tasks).toEqual([]);
    expect('lists' in result.current.data).toBe(false);

    await waitFor(async () => {
      expect((await storage.load())?.tasks).toEqual([]);
    });
  });

  it('adds root tasks with cleaned fields and increasing root order', async () => {
    const storage = createMemoryStorage();
    const { result } = await setup(storage);

    let first: Task | null = null;
    let second: Task | null = null;
    act(() => {
      first = result.current.addTask({
        title: '  Review brief  ',
        description: 'Notes',
        tags: ['Work', 'work', ' focus ', 'not valid!'],
        dueDate: '2026-12-28',
      });
      second = result.current.addTask({
        title: 'Second task',
        dueDate: 'not-a-date',
      });
    });

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    const createdFirst = first as unknown as Task;
    const createdSecond = second as unknown as Task;

    expect(createdFirst).toMatchObject({
      title: 'Review brief',
      description: 'Notes',
      tags: ['work', 'focus'],
      dueDate: '2026-12-28',
      parentId: null,
      status: 'todo',
      completedAt: null,
      order: 1,
    });
    expect(createdSecond).toMatchObject({
      title: 'Second task',
      dueDate: null,
      parentId: null,
      order: 2,
    });
    expect(result.current.data.tasks).toHaveLength(2);

    let rejected: Task | null = null;
    act(() => {
      rejected = result.current.addTask({ title: '   ' });
    });
    expect(rejected).toBeNull();
    expect(result.current.data.tasks).toHaveLength(2);

    await waitFor(async () => {
      const saved = await storage.load();
      expect(saved?.version).toBe(DATA_VERSION);
      expect(saved?.tasks).toHaveLength(2);
      expect(saved?.tasks.find((task) => task.id === createdFirst.id)?.tags).toEqual([
        'work',
        'focus',
      ]);
    });
  });

  it('updates tasks, cycles status, and ignores invalid edits', async () => {
    const { result } = await setup();
    let task!: Task;
    act(() => {
      task = result.current.addTask({ title: 'Original' })!;
    });

    act(() => {
      result.current.updateTask(task.id, {
        title: '  Updated  ',
        description: 'More detail',
        tags: ['Home', '#bad tag', 'home'],
        dueDate: '2026-12-31',
      });
    });

    let updated = result.current.data.tasks.find((entry) => entry.id === task.id);
    expect(updated).toMatchObject({
      title: 'Updated',
      description: 'More detail',
      tags: ['home'],
      dueDate: '2026-12-31',
    });
    expect(Date.parse(updated?.updatedAt ?? '')).toBeGreaterThanOrEqual(Date.parse(task.updatedAt));

    let badResult: Task | null = updated ?? null;
    act(() => {
      badResult = result.current.updateTask(task.id, { title: '   ' });
    });
    expect(badResult).toBeNull();
    expect(result.current.data.tasks[0]?.title).toBe('Updated');

    expect(updated?.status).toBe('todo');

    act(() => {
      result.current.setTaskStatus(task.id, 'doing');
    });
    updated = result.current.data.tasks.find((entry) => entry.id === task.id);
    expect(updated?.status).toBe('doing');
    expect(updated?.completedAt).toBeNull();

    act(() => {
      result.current.setTaskStatus(task.id, 'done');
    });
    updated = result.current.data.tasks.find((entry) => entry.id === task.id);
    expect(updated?.status).toBe('done');
    expect(updated?.completedAt).not.toBeNull();

    act(() => {
      result.current.setTaskStatus(task.id, 'todo');
    });
    updated = result.current.data.tasks.find((entry) => entry.id === task.id);
    expect(updated?.status).toBe('todo');
    expect(updated?.completedAt).toBeNull();

    expect(result.current.updateTask('missing', { title: 'Nope' })).toBeNull();
    expect(result.current.setTaskStatus('missing', 'done')).toBeNull();
  });

  it('creates subtasks as their own task elements with inherited context and nesting', async () => {
    const { result } = await setup();
    let parent!: Task;
    let child!: Task;
    let nested!: Task;
    act(() => {
      parent = result.current.addTask({ title: 'Launch', tags: ['work/client'] })!;
      child = result.current.addSubtask(parent.id, '  Phase 1  ')!;
      nested = result.current.addSubtask(child.id, 'Draft announcement')!;
    });

    expect(child).toMatchObject({
      title: 'Phase 1',
      parentId: parent.id,
      description: '',
      tags: [],
      dueDate: null,
      status: 'todo',
      order: 1,
    });
    expect(child.id).not.toBe(parent.id);
    expect(nested).toMatchObject({
      title: 'Draft announcement',
      parentId: child.id,
      order: 1,
    });

    // Sibling checklist order increases; a nested task does not affect root ordering.
    let sibling!: Task;
    act(() => {
      sibling = result.current.addSubtask(parent.id, 'Phase 2')!;
    });
    expect(sibling.order).toBe(2);
    expect(child.order).toBe(1);

    // Rejects blanks, missing parents, and done parents.
    act(() => {
      expect(result.current.addSubtask(parent.id, '   ')).toBeNull();
      expect(result.current.addSubtask('missing-parent', 'Nope')).toBeNull();
      result.current.setTaskStatus(parent.id, 'done');
      expect(result.current.addSubtask(parent.id, 'Blocked while done')).toBeNull();
      result.current.setTaskStatus(parent.id, 'todo');
    });

    // Editing a subtask updates its title/description/due date but ignores root-only tags.
    act(() => {
      result.current.updateTask(child.id, {
        title: 'Phase 1 — updated',
        description: 'Child description',
        tags: ['ignored'],
        dueDate: '2026-12-30',
      });
    });
    const edited = result.current.data.tasks.find((entry) => entry.id === child.id)!;
    expect(edited).toMatchObject({
      title: 'Phase 1 — updated',
      description: 'Child description',
      tags: [],
      dueDate: '2026-12-30',
      parentId: parent.id,
    });

    // Subtasks can be created with their own due date.
    let datedChild!: Task;
    act(() => {
      datedChild = result.current.addSubtask(parent.id, 'Phase 3', '2027-01-05')!;
    });
    expect(datedChild).toMatchObject({ title: 'Phase 3', dueDate: '2027-01-05' });

    expect(result.current.data.tasks).toHaveLength(5);
  });

  it('enforces the maximum subtask nesting depth', async () => {
    const { result } = await setup();
    let current!: Task;
    const created: Task[] = [];
    act(() => {
      current = result.current.addTask({ title: 'Level 0' })!;
      created.push(current);
      for (let level = 1; level <= MAX_SUBTASK_DEPTH; level += 1) {
        const next = result.current.addSubtask(current.id, `Level ${level}`);
        expect(next).not.toBeNull();
        current = next as Task;
        created.push(current);
      }
    });
    expect(created).toHaveLength(MAX_SUBTASK_DEPTH + 1);

    act(() => {
      expect(result.current.addSubtask(current.id, 'Too deep')).toBeNull();
      // A sibling at the deepest allowed level still works.
      const parentOfDeepest = created[created.length - 2]!;
      expect(result.current.addSubtask(parentOfDeepest.id, 'Deep sibling')).not.toBeNull();
    });
    expect(result.current.data.tasks).toHaveLength(MAX_SUBTASK_DEPTH + 2);
  });

  it('moves tasks as subtasks or siblings and restores placements for undo', async () => {
    const { result } = await setup();
    let source!: Task;
    let sourceChild!: Task;
    let target!: Task;
    let targetChild!: Task;
    let third!: Task;
    act(() => {
      source = result.current.addTask({
        title: 'Source',
        tags: ['work'],
        dueDate: '2026-12-28',
      })!;
      sourceChild = result.current.addSubtask(source.id, 'Source child')!;
      target = result.current.addTask({ title: 'Target' })!;
      targetChild = result.current.addSubtask(target.id, 'Target child')!;
      third = result.current.addTask({ title: 'Third' })!;
    });
    const originalSource = result.current.data.tasks.find((task) => task.id === source.id)!;

    // Drop Source onto Target: it becomes a subtask, its subtree follows,
    // root-only tags are cleared, and its due date is kept.
    let snapshot: Task[] | null = null;
    act(() => {
      snapshot = result.current.moveTask(source.id, target.id, 'inside');
    });
    expect(snapshot).not.toBeNull();
    expect(result.current.data.tasks.find((task) => task.id === source.id)).toMatchObject({
      parentId: target.id,
      tags: [],
      dueDate: '2026-12-28',
    });
    expect(result.current.data.tasks.find((task) => task.id === sourceChild.id)?.parentId).toBe(
      source.id,
    );
    expect(getSubtreeTasks(result.current.data.tasks, target.id).map((task) => task.id)).toEqual([
      target.id,
      targetChild.id,
      source.id,
      sourceChild.id,
    ]);

    // Undo restores the original parent, order, tags, due date, and timestamp.
    act(() => {
      expect(result.current.restoreTaskPlacements(snapshot as Task[])).toBe(true);
    });
    expect(result.current.data.tasks.find((task) => task.id === source.id)).toMatchObject({
      parentId: null,
      tags: ['work'],
      dueDate: '2026-12-28',
      order: originalSource.order,
      updatedAt: originalSource.updatedAt,
    });
    expect(getSubtreeTasks(result.current.data.tasks, target.id).map((task) => task.id)).toEqual([
      target.id,
      targetChild.id,
    ]);

    // Dropping inside a subtask nests it at the next level.
    act(() => {
      snapshot = result.current.moveTask(source.id, targetChild.id, 'inside');
    });
    expect(snapshot).not.toBeNull();
    expect(result.current.data.tasks.find((task) => task.id === source.id)?.parentId).toBe(
      targetChild.id,
    );
    expect(getSubtreeTasks(result.current.data.tasks, target.id).map((task) => task.id)).toEqual([
      target.id,
      targetChild.id,
      source.id,
      sourceChild.id,
    ]);

    // Reorder root tasks before/after siblings; root-only fields survive.
    act(() => {
      result.current.restoreTaskPlacements(snapshot as Task[]);
      snapshot = result.current.moveTask(source.id, target.id, 'before');
    });
    expect(snapshot).not.toBeNull();
    const rootsAfter = result.current.data.tasks
      .filter((task) => task.parentId === null)
      .sort((a, b) => b.order - a.order)
      .map((task) => task.id);
    expect(rootsAfter).toEqual([third.id, source.id, target.id]);
    expect(result.current.data.tasks.find((task) => task.id === source.id)).toMatchObject({
      tags: ['work'],
      dueDate: '2026-12-28',
    });

    // Outdent a subtask by dropping it before a root task.
    act(() => {
      snapshot = result.current.moveTask(sourceChild.id, target.id, 'before');
    });
    expect(snapshot).not.toBeNull();
    expect(result.current.data.tasks.find((task) => task.id === sourceChild.id)).toMatchObject({
      parentId: null,
      tags: [],
      dueDate: null,
    });
    expect(
      result.current.data.tasks
        .filter((task) => task.parentId === null)
        .sort((a, b) => b.order - a.order)
        .map((task) => task.id),
    ).toEqual([third.id, source.id, sourceChild.id, target.id]);

    // Cycles, self-drops, missing tasks, and completed targets are rejected.
    expect(result.current.moveTask(target.id, targetChild.id, 'inside')).toBeNull();
    expect(result.current.moveTask(source.id, source.id, 'inside')).toBeNull();
    expect(result.current.moveTask(source.id, 'missing', 'inside')).toBeNull();
    act(() => {
      result.current.setTaskStatus(target.id, 'done');
    });
    expect(result.current.moveTask(source.id, target.id, 'inside')).toBeNull();
  });

  it('deletes and restores a whole subtask subtree without duplicating tasks', async () => {
    const { result } = await setup();
    let parent!: Task;
    let child!: Task;
    let nested!: Task;
    act(() => {
      parent = result.current.addTask({ title: 'Parent', tags: ['keep'] })!;
      child = result.current.addSubtask(parent.id, 'Child')!;
      nested = result.current.addSubtask(child.id, 'Nested')!;
    });

    // Deleting a middle subtask removes it and its descendants but keeps the root.
    let removedChild!: Task[] | null;
    act(() => {
      removedChild = result.current.deleteTask(child.id);
    });
    expect(removedChild?.map((task) => task.id).sort()).toEqual([child.id, nested.id].sort());
    expect(result.current.data.tasks.map((task) => task.id)).toEqual([parent.id]);
    expect(result.current.deleteTask(child.id)).toBeNull();

    act(() => {
      expect(result.current.restoreTasks(removedChild as Task[])).toBe(true);
    });
    expect(result.current.data.tasks).toHaveLength(3);
    expect(
      result.current.data.tasks.find((task) => task.id === nested.id)?.parentId,
    ).toBe(child.id);
    act(() => {
      expect(result.current.restoreTasks(removedChild as Task[])).toBe(false);
    });
    expect(result.current.data.tasks).toHaveLength(3);

    // Deleting the root removes the entire subtree; restoring brings all of it back.
    let removedRoot!: Task[] | null;
    act(() => {
      removedRoot = result.current.deleteTask(parent.id);
    });
    expect(removedRoot).toHaveLength(3);
    expect(result.current.data.tasks).toHaveLength(0);
    act(() => {
      expect(result.current.restoreTasks(removedRoot as Task[])).toBe(true);
    });
    expect(result.current.data.tasks).toHaveLength(3);
    expect(result.current.data.tasks.find((task) => task.id === parent.id)).toMatchObject({
      title: 'Parent',
      tags: ['keep'],
      parentId: null,
    });
  });

  it('stores normalized nested tags and ignores invalid slash paths', async () => {
    const { result } = await setup();
    let task!: Task;
    act(() => {
      task = result.current.addTask({
        title: 'Tagged task',
        tags: ['Work/Client', 'work/client', 'bad//tag', 'home'],
      })!;
    });
    expect(task.tags).toEqual(['work/client', 'home']);

    act(() => {
      result.current.updateTask(task.id, {
        tags: ['Work/Client/Urgent', '/bad', 'client'],
      });
    });
    expect(result.current.data.tasks.find((entry) => entry.id === task.id)?.tags).toEqual([
      'work/client/urgent',
      'client',
    ]);
  });

  it('moves todo -> doing -> done across nested tasks and restores exact snapshot on undo', async () => {
    const { result } = await setup();
    let root!: Task;
    let childA!: Task;
    let childB!: Task;
    let nestedA!: Task;
    let nestedB!: Task;

    act(() => {
      root = result.current.addTask({ title: 'Launch' })!;
      childA = result.current.addSubtask(root.id, 'Phase 1')!;
      childB = result.current.addSubtask(root.id, 'Phase 2')!;
      nestedA = result.current.addSubtask(childA.id, 'Draft announcement')!;
      nestedB = result.current.addSubtask(childA.id, 'Send announcement')!;
      // Pre-complete one nested step and one direct child before the snapshot.
      result.current.setTaskStatus(nestedB.id, 'done');
      result.current.setTaskStatus(childB.id, 'done');
    });
    const find = (id: string) => result.current.data.tasks.find((entry) => entry.id === id)!;
    const nestedDoneAt = find(nestedB.id).completedAt;
    const snapshot = getSubtreeTasks(result.current.data.tasks, root.id);
    expect(snapshot.map((task) => [task.id, task.status])).toEqual([
      [root.id, 'todo'],
      [childA.id, 'todo'],
      [nestedA.id, 'todo'],
      [nestedB.id, 'done'],
      [childB.id, 'done'],
    ]);

    // todo -> doing leaves every descendant untouched.
    act(() => {
      result.current.setTaskStatus(root.id, 'doing');
    });
    expect(find(root.id)).toMatchObject({ status: 'doing', completedAt: null });
    expect(find(childA.id).status).toBe('todo');
    expect(find(nestedA.id).status).toBe('todo');
    expect(find(nestedB.id).status).toBe('done');

    // doing -> done cascades through every descendant while preserving earlier timestamps.
    act(() => {
      result.current.setTaskStatus(root.id, 'done');
    });
    expect(find(root.id).status).toBe('done');
    expect(find(childA.id).status).toBe('done');
    expect(find(nestedA.id).status).toBe('done');
    expect(find(nestedB.id).status).toBe('done');
    expect(find(childB.id).status).toBe('done');
    expect(find(nestedB.id).completedAt).toBe(nestedDoneAt);
    for (const id of [root.id, childA.id, nestedA.id]) {
      expect(find(id).completedAt).not.toBeNull();
    }

    // Undo restores the exact snapshot statuses and timestamps at every level.
    act(() => {
      expect(result.current.restoreTaskStatuses(snapshot)).toBe(true);
    });
    expect(getSubtreeTasks(result.current.data.tasks, root.id).map((task) => [task.id, task.status])).toEqual([
      [root.id, 'todo'],
      [childA.id, 'todo'],
      [nestedA.id, 'todo'],
      [nestedB.id, 'done'],
      [childB.id, 'done'],
    ]);
    expect(find(nestedB.id).completedAt).toBe(nestedDoneAt);

    // done -> todo resets the whole subtree to todo.
    act(() => {
      result.current.setTaskStatus(root.id, 'done');
      result.current.setTaskStatus(root.id, 'todo');
    });
    for (const task of getSubtreeTasks(result.current.data.tasks, root.id)) {
      expect(task.status).toBe('todo');
      expect(task.completedAt).toBeNull();
    }

    // Leaving done for doing also resets descendants; completing a subtask leaves its parent.
    act(() => {
      result.current.setTaskStatus(root.id, 'done');
      result.current.setTaskStatus(root.id, 'doing');
    });
    expect(find(root.id).status).toBe('doing');
    for (const task of getSubtreeTasks(result.current.data.tasks, root.id).slice(1)) {
      expect(task.status).toBe('todo');
      expect(task.completedAt).toBeNull();
    }

    act(() => {
      result.current.setTaskStatus(childA.id, 'done');
    });
    expect(find(childA.id).status).toBe('done');
    expect(find(nestedA.id).status).toBe('done');
    expect(find(root.id).status).toBe('doing');

    expect(result.current.restoreTaskStatuses([{ ...snapshot[0]!, id: 'missing' }])).toBe(false);
  });

  it('persists per-tag color overrides and can reset them', async () => {
    const storage = createMemoryStorage();
    const { result } = await setup(storage);

    act(() => {
      expect(result.current.setTagColor('Work/Client', 4)).toBe(true);
    });
    expect(result.current.data.tagColors).toEqual({ 'work/client': 4 });

    // Selecting the same color again is a no-op.
    act(() => {
      expect(result.current.setTagColor('work/client', 4)).toBe(false);
      expect(result.current.setTagColor('work/client', 99)).toBe(false);
      expect(result.current.setTagColor('bad tag', 1)).toBe(false);
    });

    await waitFor(async () => {
      expect((await storage.load())?.tagColors).toEqual({ 'work/client': 4 });
    });

    act(() => {
      expect(result.current.setTagColor('work/client', null)).toBe(true);
    });
    expect(result.current.data.tagColors).toEqual({});
  });

  it('replaces data and keeps the tag-only data shape', async () => {
    const { result } = await setup();

    const custom = {
      version: DATA_VERSION,
      tagColors: {},
      tasks: [
        {
          id: 'only-task',
          title: 'Backup task',
          description: '',
          tags: [],
          dueDate: null,
          endDate: null,
          parentId: null,
          status: 'todo' as const,
          completedAt: null,
          recurrence: null,
          createdAt: '2026-12-27T00:00:00.000Z',
          updatedAt: '2026-12-27T00:00:00.000Z',
          order: 1,
        },
      ],
    };
    act(() => {
      result.current.replaceData(custom);
    });
    expect(result.current.data.tasks).toHaveLength(1);
    expect(result.current.data.tasks[0]?.title).toBe('Backup task');
    expect('lists' in result.current.data).toBe(false);
  });

  it('tracks optional end dates and shifts ranges when rescheduled', async () => {
    const { result } = await setup();
    let task!: Task;
    act(() => {
      task = result.current.addTask({
        title: 'Range task',
        dueDate: '2026-12-28',
      })!;
    });
    expect(task.endDate).toBeNull();

    act(() => {
      result.current.updateTask(task.id, {
        dueDate: '2026-12-28',
        endDate: '2026-12-31',
      });
    });
    let updated = result.current.data.tasks.find((entry) => entry.id === task.id)!;
    expect(updated).toMatchObject({ dueDate: '2026-12-28', endDate: '2026-12-31' });

    // An end date before the start clamps to the start date.
    act(() => {
      result.current.updateTask(task.id, { endDate: '2026-12-20' });
    });
    updated = result.current.data.tasks.find((entry) => entry.id === task.id)!;
    expect(updated.endDate).toBe('2026-12-28');

    act(() => {
      result.current.updateTask(task.id, { endDate: '2026-12-31' });
    });
    let snapshot: Task[] | null = null;
    act(() => {
      snapshot = result.current.moveTaskToDate(task.id, '2027-01-02');
    });
    updated = result.current.data.tasks.find((entry) => entry.id === task.id)!;
    expect(updated).toMatchObject({ dueDate: '2027-01-02', endDate: '2027-01-05' });

    act(() => {
      if (snapshot) result.current.restoreTaskPlacements(snapshot);
    });
    updated = result.current.data.tasks.find((entry) => entry.id === task.id)!;
    expect(updated).toMatchObject({ dueDate: '2026-12-28', endDate: '2026-12-31' });

    // Clearing the start date also clears the end date.
    act(() => {
      result.current.updateTask(task.id, { dueDate: null });
    });
    updated = result.current.data.tasks.find((entry) => entry.id === task.id)!;
    expect(updated.dueDate).toBeNull();
    expect(updated.endDate).toBeNull();
  });

  it('persists changes for the next session', async () => {
    const storage = createMemoryStorage();
    const first = await setup(storage);
    act(() => {
      const root = first.result.current.addTask({ title: 'Survives reload', tags: ['persist'] })!;
      first.result.current.addSubtask(root.id, 'Nested survives too');
    });
    await waitFor(async () => {
      expect((await storage.load())?.tasks).toHaveLength(2);
    });
    first.unmount();

    const second = await setup(storage);
    expect(second.result.current.data.version).toBe(DATA_VERSION);
    expect(second.result.current.data.tasks).toHaveLength(2);
    expect(second.result.current.data.tasks.find((task) => task.parentId === null)).toMatchObject({
      title: 'Survives reload',
      tags: ['persist'],
    });
    expect(second.result.current.data.tasks.find((task) => task.parentId !== null)).toMatchObject({
      title: 'Nested survives too',
    });
  });

  it('falls back to memory with a warning if storage fails', async () => {
    const failing: StorageAdapter = {
      async load() {
        throw new Error('blocked');
      },
      async save() {
        throw new Error('blocked');
      },
    };
    const { result } = await setup(failing);
    expect(result.current.storageWarning).toContain('Browser storage is unavailable');

    act(() => {
      result.current.addTask({ title: 'Still works in this tab' });
    });
    expect(result.current.data.tasks).toHaveLength(1);

    act(() => {
      result.current.dismissStorageWarning();
    });
    expect(result.current.dismissedStorageWarning).toBe(true);
  });

  it('rolls recurring tasks to their next date instead of completing them', async () => {
    const { result } = await setup();
    const today = todayString();
    let task!: Task;
    let child!: Task;
    act(() => {
      task = result.current.addTask({
        title: 'Daily standup',
        dueDate: today,
        endDate: addDays(today, 2),
        recurrence: 'daily',
      })!;
      child = result.current.addSubtask(task.id, 'Post update')!;
      result.current.setTaskStatus(child.id, 'done');
    });
    expect(task.recurrence).toBe('daily');

    let rolled!: Task | null;
    act(() => {
      rolled = result.current.setTaskStatus(task.id, 'done');
    });
    const stored = result.current.data.tasks.find((entry) => entry.id === task.id)!;
    expect(stored).toMatchObject({
      status: 'todo',
      completedAt: null,
      dueDate: addDays(today, 1),
      endDate: addDays(today, 3),
      recurrence: 'daily',
    });
    expect(rolled?.id).toBe(task.id);
    expect(rolled?.status).toBe('todo');
    // Subtasks reset for the next occurrence.
    expect(result.current.data.tasks.find((entry) => entry.id === child.id)).toMatchObject({
      status: 'todo',
      completedAt: null,
    });

    // Changing or clearing the repeat schedule is stored per task.
    act(() => {
      result.current.updateTask(task.id, { recurrence: 'weekly' });
    });
    expect(result.current.data.tasks.find((entry) => entry.id === task.id)?.recurrence).toBe(
      'weekly',
    );
    act(() => {
      result.current.updateTask(task.id, { recurrence: null });
    });
    expect(result.current.data.tasks.find((entry) => entry.id === task.id)?.recurrence).toBeNull();
  });

  it('stores custom intervals and advances them when completed', async () => {
    const { result } = await setup();
    const today = todayString();
    let task!: Task;
    act(() => {
      task = result.current.addTask({
        title: 'Water the plants',
        dueDate: today,
        recurrence: { every: 3, unit: 'day' },
      })!;
    });
    expect(task.recurrence).toEqual({ every: 3, unit: 'day' });

    act(() => {
      result.current.updateTask(task.id, { recurrence: { every: 2, unit: 'week' } });
    });
    expect(result.current.data.tasks.find((entry) => entry.id === task.id)?.recurrence).toEqual({
      every: 2,
      unit: 'week',
    });

    act(() => {
      result.current.setTaskStatus(task.id, 'done');
    });
    expect(result.current.data.tasks.find((entry) => entry.id === task.id)).toMatchObject({
      status: 'todo',
      dueDate: addDays(today, 14),
      recurrence: { every: 2, unit: 'week' },
    });
  });

  it('restores the previous occurrence date when undoing a recurring completion', async () => {
    const { result } = await setup();
    const today = todayString();
    let task!: Task;
    act(() => {
      task = result.current.addTask({
        title: 'Weekly review',
        dueDate: today,
        recurrence: 'weekly',
      })!;
    });
    const snapshot = [result.current.data.tasks.find((entry) => entry.id === task.id)!];
    act(() => {
      result.current.setTaskStatus(task.id, 'done');
    });
    expect(result.current.data.tasks.find((entry) => entry.id === task.id)?.dueDate).toBe(
      addDays(today, 7),
    );
    act(() => {
      expect(result.current.restoreTaskStatuses(snapshot)).toBe(true);
    });
    expect(result.current.data.tasks.find((entry) => entry.id === task.id)).toMatchObject({
      status: 'todo',
      dueDate: today,
    });
  });
});
