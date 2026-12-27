import { describe, expect, it } from 'vitest';
import { createBackup, parseBackupFile } from './backup';
import { LIMITS } from './constants';
import { createSampleData } from './sample-data';
import { DATA_VERSION, INBOX_ID } from '../types';

const TODAY = '2026-12-27';
const NOW = new Date('2026-12-27T12:00:00.000Z');

describe('backup export and import', () => {
  it('round-trips an exported backup', () => {
    const data = createSampleData(TODAY, NOW);
    const backup = createBackup(data, NOW);
    const result = parseBackupFile(JSON.stringify(backup));

    expect(backup.app).toBe('tasks-ui');
    expect(backup.version).toBe(DATA_VERSION);
    expect(backup.exportedAt).toBe('2026-12-27T12:00:00.000Z');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.tasks).toHaveLength(data.tasks.length);
      expect(result.data.lists).toEqual(data.lists);
      expect(result.data.tasks.find((task) => task.id === 'sample-review-brief')).toEqual(
        data.tasks.find((task) => task.id === 'sample-review-brief'),
      );
      expect(
        result.data.tasks.find((task) => task.id === 'sample-review-brief')?.subtasks,
      ).toHaveLength(2);
    }
  });

  it('returns a detached copy so editing a backup never mutates live tasks', () => {
    const data = createSampleData(TODAY, NOW);
    const backup = createBackup(data, NOW);
    const backupTask = backup.data.tasks.find((task) => task.id === 'sample-review-brief')!;
    backupTask.subtasks[0]!.title = 'Changed in backup';
    backupTask.tags.push('extra');

    const originalTask = data.tasks.find((task) => task.id === 'sample-review-brief')!;
    expect(originalTask.subtasks[0]?.title).toBe('Read the executive summary');
    expect(originalTask.tags).toEqual(['work', 'focus']);
  });

  it('migrates legacy completed booleans into todo/done statuses', () => {
    const backup = createBackup(createSampleData(TODAY, NOW), NOW);
    const legacy = JSON.parse(JSON.stringify(backup)) as {
      data: { tasks: Array<Record<string, unknown>> };
    };

    for (const task of legacy.data.tasks) {
      const wasCompleted = task.status === 'done';
      delete task.status;
      task.completed = wasCompleted;
      if (wasCompleted) task.completedAt = null; // old files may omit the real completion time
      else task.completedAt = null;
    }

    const result = parseBackupFile(JSON.stringify(legacy));
    expect(result.ok).toBe(true);
    if (result.ok) {
      const byId = new Map(result.data.tasks.map((task) => [task.id, task]));
      expect(byId.get('sample-portfolio')).toMatchObject({ status: 'done' });
      expect(byId.get('sample-portfolio')?.completedAt).toBeTruthy();
      expect(byId.get('sample-review-brief')).toMatchObject({
        status: 'todo',
        completedAt: null,
      });
      // Legacy files cannot express doing; those tasks migrate to todo.
      expect(byId.get('sample-demo')).toMatchObject({ status: 'todo', completedAt: null });
      expect(result.data.tasks.every((task) => !('completed' in task))).toBe(true);
    }

    // A task with neither status nor legacy completed flag is rejected.
    const neither = JSON.parse(JSON.stringify(backup)) as {
      data: { tasks: Array<Record<string, unknown>> };
    };
    delete neither.data.tasks[0]!.status;
    expect(parseBackupFile(JSON.stringify(neither)).ok).toBe(false);
  });

  it('accepts backups exported before subtasks existed', () => {
    const backup = createBackup(createSampleData(TODAY, NOW), NOW);
    const legacy = JSON.parse(JSON.stringify(backup)) as {
      data: { tasks: Array<Record<string, unknown>> };
    };
    for (const task of legacy.data.tasks) delete task.subtasks;

    const result = parseBackupFile(JSON.stringify(legacy));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.tasks).toHaveLength(9);
      expect(result.data.tasks.every((task) => Array.isArray(task.subtasks))).toBe(true);
      expect(result.data.tasks.every((task) => task.subtasks.length === 0)).toBe(true);
    }
  });

  it('validates subtask fields and repairs duplicate subtask IDs', () => {
    const data = createSampleData(TODAY, NOW);
    const duplicateIds = createBackup(data, NOW);
    const review = duplicateIds.data.tasks.find((task) => task.id === 'sample-review-brief')!;
    review.subtasks[1]!.id = review.subtasks[0]!.id;

    const repaired = parseBackupFile(JSON.stringify(duplicateIds));
    expect(repaired.ok).toBe(true);
    if (repaired.ok) {
      const subtasks = repaired.data.tasks.find((task) => task.id === 'sample-review-brief')!.subtasks;
      expect(subtasks).toHaveLength(2);
      expect(new Set(subtasks.map((step) => step.id)).size).toBe(2);
    }

    const emptyTitle = createBackup(data, NOW);
    const emptyStep = emptyTitle.data.tasks.find((task) => task.id === 'sample-review-brief')!;
    emptyStep.subtasks[0]!.title = '   ';
    expect(parseBackupFile(JSON.stringify(emptyTitle)).ok).toBe(false);

    const tooMany = createBackup(data, NOW);
    const withMany = tooMany.data.tasks.find((task) => task.id === 'sample-review-brief')!;
    withMany.subtasks = Array.from({ length: LIMITS.subtasksPerTask + 1 }, (_, index) => ({
      id: `sub-${index}`,
      title: `Step ${index}`,
      completed: false,
      completedAt: null,
      createdAt: NOW.toISOString(),
    }));
    expect(parseBackupFile(JSON.stringify(tooMany)).ok).toBe(false);

    const notArray = createBackup(data, NOW) as unknown as {
      data: { tasks: Array<Record<string, unknown>> };
    };
    notArray.data.tasks[0]!.subtasks = 'nope';
    expect(parseBackupFile(JSON.stringify(notArray)).ok).toBe(false);
  });

  it('adds Inbox when a hand-edited backup omits it', () => {
    const backup = createBackup(createSampleData(TODAY, NOW), NOW);
    backup.data.lists = backup.data.lists.filter((list) => list.id !== INBOX_ID);
    const result = parseBackupFile(JSON.stringify(backup));

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.lists[0]?.id).toBe(INBOX_ID);
      expect(result.data.tasks.find((task) => task.id === 'sample-dentist')?.listId).toBe(INBOX_ID);
    }
  });

  it('rejects malformed JSON and wrong file shapes', () => {
    expect(parseBackupFile('not json')).toEqual({
      ok: false,
      error: 'That file is not valid JSON.',
    });

    const wrongApp = parseBackupFile(JSON.stringify({ app: 'other', version: 1 }));
    expect(wrongApp.ok).toBe(false);

    const data = createSampleData(TODAY, NOW);
    const noWrapper = parseBackupFile(JSON.stringify(data));
    expect(noWrapper.ok).toBe(false);

    const future = createBackup(data, NOW) as unknown as { version: number };
    future.version = 2;
    expect(parseBackupFile(JSON.stringify(future)).ok).toBe(false);
  });

  it('rejects backups with invalid fields, duplicate IDs, or too much data', () => {
    const data = createSampleData(TODAY, NOW);

    const badTask = createBackup(data, NOW);
    (badTask.data.tasks[0] as { title: string }).title = '   ';
    expect(parseBackupFile(JSON.stringify(badTask)).ok).toBe(false);

    const badDate = createBackup(data, NOW);
    (badDate.data.tasks[0] as { dueDate: string | null }).dueDate = '2026-02-30';
    expect(parseBackupFile(JSON.stringify(badDate)).ok).toBe(false);

    const badTag = createBackup(data, NOW);
    badTag.data.tasks[0]!.tags = ['Not Normalized'];
    expect(parseBackupFile(JSON.stringify(badTag)).ok).toBe(false);

    const duplicateTask = createBackup(data, NOW);
    duplicateTask.data.tasks.push({ ...duplicateTask.data.tasks[0]! });
    expect(parseBackupFile(JSON.stringify(duplicateTask))).toEqual({
      ok: false,
      error: 'That backup contains duplicate task identifiers.',
    });

    const duplicateList = createBackup(data, NOW);
    duplicateList.data.lists.push({ ...duplicateList.data.lists[0]! });
    expect(parseBackupFile(JSON.stringify(duplicateList))).toEqual({
      ok: false,
      error: 'That backup contains duplicate list identifiers.',
    });

    const tooManyTasks = createBackup(data, NOW);
    (tooManyTasks.data as { tasks: unknown[] }).tasks = new Array(LIMITS.tasks + 1).fill({});
    expect(parseBackupFile(JSON.stringify(tooManyTasks)).ok).toBe(false);

    const huge = ' '.repeat(LIMITS.backupBytes + 1);
    expect(parseBackupFile(huge)).toEqual({
      ok: false,
      error: 'That backup file is too large (maximum 5 MB).',
    });
  });

  it('rejects prototype-pollution style extras through strict schemas', () => {
    const backup = createBackup(createSampleData(TODAY, NOW), NOW) as unknown as Record<
      string,
      unknown
    >;
    backup.__proto__ = { polluted: true };
    backup.extra = 'nope';
    expect(parseBackupFile(JSON.stringify(backup)).ok).toBe(false);
  });
});
