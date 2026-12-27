import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { LIMITS } from './constants';
import { INBOX_ID, type Subtask, type Task } from '../types';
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
      status: 'todo',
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
          status: 'todo' as const,
          completedAt: null,
          createdAt: '2026-12-27T00:00:00.000Z',
          updatedAt: '2026-12-27T00:00:00.000Z',
          order: 1,
          subtasks: [],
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

  it('stores cleaned subtasks on new and updated tasks', async () => {
    const { result } = await setup();
    let task!: Task;
    act(() => {
      task = result.current.addTask({ title: 'Parent task' })!;
    });
    expect(task.subtasks).toEqual([]);

    const createdAt = '2026-12-27T09:00:00.000Z';
    act(() => {
      result.current.updateTask(task.id, {
        subtasks: [
          { id: 'step-1', title: '  First step  ', completed: false, completedAt: null, createdAt },
          { id: 'step-2', title: 'Second step', completed: true, completedAt: null, createdAt },
          { id: 'step-3', title: '   ', completed: false, completedAt: null, createdAt },
        ],
      });
    });

    const updated = result.current.data.tasks.find((entry) => entry.id === task.id);
    expect(updated?.subtasks).toHaveLength(2);
    expect(updated?.subtasks[0]).toMatchObject({
      id: 'step-1',
      title: 'First step',
      completed: false,
      completedAt: null,
    });
    expect(updated?.subtasks[1]).toMatchObject({
      id: 'step-2',
      title: 'Second step',
      completed: true,
    });
    expect(updated?.subtasks[1]?.completedAt).not.toBeNull();

    const many: Subtask[] = Array.from({ length: LIMITS.subtasksPerTask + 5 }, (_, index) => ({
      id: `step-${index}`,
      title: `Step ${index}`,
      completed: false,
      completedAt: null,
      createdAt,
    }));
    act(() => {
      result.current.updateTask(task.id, { subtasks: many });
    });
    expect(
      result.current.data.tasks.find((entry) => entry.id === task.id)?.subtasks,
    ).toHaveLength(LIMITS.subtasksPerTask);
  });

  it('toggles individual subtasks and keeps completion timestamps consistent', async () => {
    const { result } = await setup();
    let task!: Task;
    act(() => {
      task = result.current.addTask({ title: 'With steps' })!;
    });
    const createdAt = '2026-12-27T09:00:00.000Z';
    act(() => {
      result.current.updateTask(task.id, {
        subtasks: [
          { id: 'a', title: 'Step A', completed: false, completedAt: null, createdAt },
          { id: 'b', title: 'Step B', completed: false, completedAt: null, createdAt },
        ],
      });
    });

    act(() => {
      result.current.setSubtaskCompleted(task.id, 'a', true);
    });
    let updated = result.current.data.tasks.find((entry) => entry.id === task.id);
    expect(updated?.status).toBe('todo');
    expect(updated?.subtasks.find((step) => step.id === 'a')?.completed).toBe(true);
    expect(updated?.subtasks.find((step) => step.id === 'a')?.completedAt).not.toBeNull();
    expect(updated?.subtasks.find((step) => step.id === 'b')?.completed).toBe(false);

    act(() => {
      result.current.setSubtaskCompleted(task.id, 'a', false);
    });
    updated = result.current.data.tasks.find((entry) => entry.id === task.id);
    expect(updated?.subtasks.find((step) => step.id === 'a')).toMatchObject({
      completed: false,
      completedAt: null,
    });

    expect(result.current.setSubtaskCompleted(task.id, 'missing', true)).toBeNull();
    expect(result.current.setSubtaskCompleted('missing-task', 'a', true)).toBeNull();
  });

  it('moves todo -> doing -> done, cascades only into done, and restores exact state on undo', async () => {
    const { result } = await setup();
    let task!: Task;
    act(() => {
      task = result.current.addTask({ title: 'Launch' })!;
    });
    const doneAt = '2026-12-27T08:00:00.000Z';
    act(() => {
      result.current.updateTask(task.id, {
        subtasks: [
          {
            id: 'a',
            title: 'Already done',
            completed: true,
            completedAt: doneAt,
            createdAt: doneAt,
          },
          {
            id: 'b',
            title: 'Still open',
            completed: false,
            completedAt: null,
            createdAt: doneAt,
          },
        ],
      });
    });
    const snapshot = result.current.data.tasks.find((entry) => entry.id === task.id)!;
    expect(snapshot.status).toBe('todo');

    // todo -> doing leaves subtasks and completion timestamps untouched.
    act(() => {
      result.current.setTaskStatus(task.id, 'doing');
    });
    const doing = result.current.data.tasks.find((entry) => entry.id === task.id)!;
    expect(doing.status).toBe('doing');
    expect(doing.completedAt).toBeNull();
    expect(doing.subtasks).toEqual(snapshot.subtasks);

    // doing -> done checks off remaining subtasks while preserving earlier timestamps.
    act(() => {
      result.current.setTaskStatus(task.id, 'done');
    });
    const completed = result.current.data.tasks.find((entry) => entry.id === task.id)!;
    expect(completed.status).toBe('done');
    expect(completed.completedAt).not.toBeNull();
    expect(completed.subtasks.every((step) => step.completed)).toBe(true);
    expect(completed.subtasks.find((step) => step.id === 'a')?.completedAt).toBe(doneAt);
    const autoCompletedAt = completed.subtasks.find((step) => step.id === 'b')?.completedAt;
    expect(autoCompletedAt).not.toBeNull();

    // A done parent refuses to reopen a single step.
    act(() => {
      result.current.setSubtaskCompleted(task.id, 'b', false);
    });
    expect(
      result.current.data.tasks
        .find((entry) => entry.id === task.id)
        ?.subtasks.find((step) => step.id === 'b')?.completed,
    ).toBe(true);

    // Undo restores the pre-completion snapshot: status todo, A stays done, B is open.
    act(() => {
      expect(result.current.restoreTaskStatus(snapshot)).toBe(true);
    });
    const restored = result.current.data.tasks.find((entry) => entry.id === task.id)!;
    expect(restored.status).toBe('todo');
    expect(restored.completedAt).toBeNull();
    expect(restored.subtasks).toEqual(snapshot.subtasks);

    // done -> todo (reopen) resets every step.
    act(() => {
      result.current.setTaskStatus(task.id, 'done');
      result.current.setTaskStatus(task.id, 'todo');
    });
    const reopened = result.current.data.tasks.find((entry) => entry.id === task.id)!;
    expect(reopened.status).toBe('todo');
    expect(reopened.subtasks.every((step) => !step.completed && step.completedAt === null)).toBe(
      true,
    );

    // Leaving done for doing also resets the checklist; updates to a done parent force steps done.
    act(() => {
      result.current.setTaskStatus(task.id, 'done');
      result.current.setTaskStatus(task.id, 'doing');
    });
    const doingAgain = result.current.data.tasks.find((entry) => entry.id === task.id)!;
    expect(doingAgain.status).toBe('doing');
    expect(doingAgain.subtasks.every((step) => !step.completed && step.completedAt === null)).toBe(
      true,
    );

    act(() => {
      result.current.setTaskStatus(task.id, 'done');
      result.current.updateTask(task.id, {
        subtasks: [
          {
            id: 'new',
            title: 'Added while done',
            completed: false,
            completedAt: null,
            createdAt: doneAt,
          },
        ],
      });
    });
    const doneWithNew = result.current.data.tasks.find((entry) => entry.id === task.id)!;
    expect(doneWithNew.subtasks[0]).toMatchObject({
      id: 'new',
      title: 'Added while done',
      completed: true,
    });
    expect(doneWithNew.subtasks[0]?.completedAt).not.toBeNull();

    expect(result.current.restoreTaskStatus({ ...snapshot, id: 'missing' })).toBe(false);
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
