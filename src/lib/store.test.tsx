import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { INBOX_ID, type Task } from '../types';
import { createMemoryStorage, type StorageAdapter } from './storage';
import { TaskProvider, useTasks } from './store';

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

    expect(result.current.data.lists).toHaveLength(1);
    expect(result.current.data.lists[0]?.id).toBe(INBOX_ID);
    expect(result.current.data.tasks).toEqual([]);

    await waitFor(async () => {
      expect((await storage.load())?.lists[0]?.id).toBe(INBOX_ID);
    });
  });

  it('adds tasks with cleaned fields and increasing order', async () => {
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
      completed: false,
      order: 1,
    });
    expect(createdSecond).toMatchObject({
      title: 'Second task',
      dueDate: null,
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
      expect(saved?.tasks).toHaveLength(2);
      expect(saved?.tasks.find((task) => task.id === createdFirst.id)?.tags).toEqual([
        'work',
        'focus',
      ]);
    });
  });

  it('updates tasks, toggles completion, and ignores invalid edits', async () => {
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

    act(() => {
      result.current.setTaskCompleted(task.id, true);
    });
    updated = result.current.data.tasks.find((entry) => entry.id === task.id);
    expect(updated?.completed).toBe(true);
    expect(updated?.completedAt).not.toBeNull();

    act(() => {
      result.current.setTaskCompleted(task.id, false);
    });
    updated = result.current.data.tasks.find((entry) => entry.id === task.id);
    expect(updated?.completed).toBe(false);
    expect(updated?.completedAt).toBeNull();

    expect(result.current.updateTask('missing', { title: 'Nope' })).toBeNull();
    expect(result.current.setTaskCompleted('missing', true)).toBeNull();
  });

  it('deletes and restores tasks without duplicating them', async () => {
    const { result } = await setup();
    let task!: Task;
    act(() => {
      task = result.current.addTask({ title: 'Temporary', tags: ['x'] })!;
    });

    let removed: Task | null = null;
    act(() => {
      removed = result.current.deleteTask(task.id);
    });
    expect(removed).not.toBeNull();
    expect(result.current.data.tasks).toHaveLength(0);
    expect(result.current.deleteTask(task.id)).toBeNull();

    act(() => {
      expect(result.current.restoreTask(removed as Task)).toBe(true);
    });
    expect(result.current.data.tasks).toHaveLength(1);
    expect(result.current.data.tasks[0]?.title).toBe('Temporary');
    act(() => {
      expect(result.current.restoreTask(removed as Task)).toBe(false);
    });
    expect(result.current.data.tasks).toHaveLength(1);
  });

  it('creates, renames, and deletes lists while keeping tasks safe', async () => {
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
    });

    let task!: Task;
    act(() => {
      task = result.current.addTask({ title: 'In list', listId })!;
    });
    expect(task.listId).toBe(listId);

    act(() => {
      const renamed = result.current.renameList(listId, 'Renamed');
      expect(renamed.ok).toBe(true);
      expect(result.current.renameList(INBOX_ID, 'Nope').ok).toBe(false);
      expect(result.current.renameList(listId, 'INBOX').ok).toBe(false);
    });
    expect(result.current.data.lists.find((list) => list.id === listId)?.name).toBe('Renamed');

    act(() => {
      expect(result.current.deleteList(listId)).toBe(true);
    });
    expect(result.current.data.lists.some((list) => list.id === listId)).toBe(false);
    expect(result.current.data.tasks.find((entry) => entry.id === task.id)?.listId).toBe(INBOX_ID);
    expect(result.current.deleteList(listId)).toBe(false);
    expect(result.current.deleteList(INBOX_ID)).toBe(false);
  });

  it('replaces data, enforces limits, and seeds samples only when empty', async () => {
    const { result } = await setup();

    act(() => {
      expect(result.current.seedSample()).toBe(true);
    });
    expect(result.current.data.tasks.length).toBeGreaterThan(5);
    expect(result.current.data.lists.some((list) => list.name === 'Work')).toBe(true);

    act(() => {
      expect(result.current.seedSample()).toBe(false);
    });

    const custom = {
      version: 1 as const,
      lists: [],
      tasks: [
        {
          id: 'only-task',
          title: 'Backup task',
          description: '',
          tags: [],
          dueDate: null,
          listId: 'nowhere',
          completed: false,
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
      first.result.current.addTask({ title: 'Survives reload', tags: ['persist'] });
    });
    await waitFor(async () => {
      expect((await storage.load())?.tasks).toHaveLength(1);
    });
    first.unmount();

    const second = await setup(storage);
    expect(second.result.current.data.tasks).toHaveLength(1);
    expect(second.result.current.data.tasks[0]).toMatchObject({
      title: 'Survives reload',
      tags: ['persist'],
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
