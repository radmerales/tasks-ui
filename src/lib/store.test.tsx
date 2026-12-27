import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { MAX_SUBTASK_DEPTH } from './constants';
import { getSubtreeTasks } from './hierarchy';
import { createMemoryStorage, type StorageAdapter } from './storage';
import { TaskProvider, useTasks } from './store';
import { DATA_VERSION, INBOX_ID, type Task } from '../types';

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
  it('loads empty data with an Inbox and persists it', async () => {
    const storage = createMemoryStorage();
    const { result } = await setup(storage);

    expect(result.current.data.version).toBe(DATA_VERSION);
    expect(result.current.data.lists).toHaveLength(1);
    expect(result.current.data.lists[0]?.id).toBe(INBOX_ID);
    expect(result.current.data.tasks).toEqual([]);

    await waitFor(async () => {
      expect((await storage.load())?.lists[0]?.id).toBe(INBOX_ID);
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
        listId: 'missing',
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
      listId: INBOX_ID,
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
      const created = result.current.addList('Projects');
      expect(created.ok).toBe(true);
      const listId = created.ok ? created.list.id : INBOX_ID;
      parent = result.current.addTask({ title: 'Launch', listId })!;
      child = result.current.addSubtask(parent.id, '  Phase 1  ')!;
      nested = result.current.addSubtask(child.id, 'Draft announcement')!;
    });

    expect(child).toMatchObject({
      title: 'Phase 1',
      parentId: parent.id,
      listId: parent.listId,
      description: '',
      tags: [],
      dueDate: null,
      status: 'todo',
      order: 1,
    });
    expect(child.id).not.toBe(parent.id);
    expect(child.listId).not.toBe(INBOX_ID);
    expect(nested).toMatchObject({
      title: 'Draft announcement',
      parentId: child.id,
      listId: parent.listId,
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

    // Editing a subtask updates its title/description but ignores root-only fields.
    act(() => {
      result.current.updateTask(child.id, {
        title: 'Phase 1 — updated',
        description: 'Child description',
        tags: ['ignored'],
        dueDate: '2026-12-30',
        listId: INBOX_ID,
      });
    });
    const edited = result.current.data.tasks.find((entry) => entry.id === child.id)!;
    expect(edited).toMatchObject({
      title: 'Phase 1 — updated',
      description: 'Child description',
      tags: [],
      dueDate: null,
      listId: parent.listId,
      parentId: parent.id,
    });

    expect(result.current.data.tasks).toHaveLength(4);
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

  it('moves a root task’s whole branch when changing or deleting its list', async () => {
    const { result } = await setup();
    let listId = '';
    act(() => {
      const created = result.current.addList('  Side   project  ');
      expect(created.ok).toBe(true);
      if (created.ok) listId = created.list.id;
    });
    expect(listId).not.toBe('');

    act(() => {
      expect(result.current.addList('side project').ok).toBe(false);
      expect(result.current.addList('   ').ok).toBe(false);
      expect(result.current.addList('inbox').ok).toBe(false);
      expect(result.current.renameList(INBOX_ID, 'Nope').ok).toBe(false);
    });

    let task!: Task;
    let child!: Task;
    let nested!: Task;
    act(() => {
      task = result.current.addTask({ title: 'In list', listId })!;
      child = result.current.addSubtask(task.id, 'Child')!;
      nested = result.current.addSubtask(child.id, 'Nested')!;
    });
    expect(task.listId).toBe(listId);
    expect(child.listId).toBe(listId);
    expect(nested.listId).toBe(listId);

    act(() => {
      result.current.updateTask(task.id, { listId: INBOX_ID });
    });
    for (const id of [task.id, child.id, nested.id]) {
      expect(result.current.data.tasks.find((entry) => entry.id === id)?.listId).toBe(INBOX_ID);
    }

    act(() => {
      result.current.updateTask(task.id, { listId });
    });
    for (const id of [task.id, child.id, nested.id]) {
      expect(result.current.data.tasks.find((entry) => entry.id === id)?.listId).toBe(listId);
    }

    act(() => {
      const renamed = result.current.renameList(listId, 'Renamed');
      expect(renamed.ok).toBe(true);
      result.current.renameList(listId, 'INBOX');
    });
    expect(result.current.data.lists.find((list) => list.id === listId)?.name).toBe('Renamed');

    act(() => {
      expect(result.current.deleteList(listId)).toBe(true);
    });
    expect(result.current.data.lists.some((list) => list.id === listId)).toBe(false);
    for (const id of [task.id, child.id, nested.id]) {
      expect(result.current.data.tasks.find((entry) => entry.id === id)?.listId).toBe(INBOX_ID);
    }
    expect(result.current.deleteList(listId)).toBe(false);
    expect(result.current.deleteList(INBOX_ID)).toBe(false);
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

  it('replaces data, enforces limits, and seeds samples only when empty', async () => {
    const { result } = await setup();

    act(() => {
      expect(result.current.seedSample()).toBe(true);
    });
    expect(result.current.data.tasks).toHaveLength(15);
    expect(result.current.data.lists.some((list) => list.name === 'Work')).toBe(true);
    expect(
      result.current.data.tasks.filter((task) => task.parentId === 'sample-review-brief'),
    ).toHaveLength(2);

    act(() => {
      expect(result.current.seedSample()).toBe(false);
    });

    const custom = {
      version: DATA_VERSION,
      lists: [],
      tasks: [
        {
          id: 'only-task',
          title: 'Backup task',
          description: '',
          tags: [],
          dueDate: null,
          listId: 'nowhere',
          parentId: null,
          status: 'todo' as const,
          completedAt: null,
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
    expect(result.current.data.lists[0]?.id).toBe(INBOX_ID);
    expect(result.current.data.tasks[0]?.listId).toBe(INBOX_ID);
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
});
