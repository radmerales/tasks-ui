import { describe, expect, it } from 'vitest';
import { backupFilename, createBackup, parseBackupFile } from './backup';
import { LIMITS } from './constants';
import { createSampleData } from './sample-data';
import { addDays } from './dates';
import { DATA_VERSION } from '../types';

const TODAY = '2026-12-27';
const NOW = new Date('2026-12-27T12:00:00.000Z');

/** Converts a current (v3) backup into the old v1 embedded-subtask + lists format. */
function toLegacyV1Backup(backup: ReturnType<typeof createBackup>, includeSubtasks = true) {
  const legacy = JSON.parse(JSON.stringify(backup)) as {
    version: number;
    data: {
      version: number;
      tasks: Array<Record<string, unknown>>;
      lists?: unknown[];
    };
  };
  const roots = legacy.data.tasks.filter((task) => task.parentId === null);
  const children = legacy.data.tasks.filter((task) => task.parentId !== null);

  legacy.version = 1;
  legacy.data.version = 1;
  delete (legacy.data as { tagColors?: unknown }).tagColors;
  legacy.data.lists = [
    {
      id: 'inbox',
      name: 'Inbox',
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    },
  ];
  legacy.data.tasks = roots.map((root) => {
    const { parentId: _parentId, ...rest } = root;
    const rawSubtasks = children
      .filter((child) => child.parentId === root.id)
      .sort((a, b) => Number(a.order) - Number(b.order))
      .map((child) => ({
        id: child.id,
        title: child.title,
        completed: child.status === 'done',
        completedAt: child.completedAt,
        createdAt: child.createdAt,
      }));
    const withList = { ...rest, listId: 'inbox' };
    if (includeSubtasks && rawSubtasks.length > 0) {
      return { ...withList, subtasks: rawSubtasks };
    }
    return withList;
  });
  return legacy;
}

/** Converts a current (v3) backup into the old flat v2 shape with lists/listId. */
function toLegacyV2Backup(backup: ReturnType<typeof createBackup>) {
  const legacy = JSON.parse(JSON.stringify(backup)) as {
    version: number;
    data: {
      version: number;
      tasks: Array<Record<string, unknown>>;
      lists?: unknown[];
    };
  };
  legacy.version = 2;
  legacy.data.version = 2;
  delete (legacy.data as { tagColors?: unknown }).tagColors;
  legacy.data.lists = [
    {
      id: 'inbox',
      name: 'Inbox',
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    },
    {
      id: 'list-work',
      name: 'Work',
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    },
  ];
  legacy.data.tasks = legacy.data.tasks.map((task) => ({ ...task, listId: 'list-work' }));
  return legacy;
}

describe('backup export and import', () => {
  it('names exported backup files by local date', () => {
    expect(backupFilename(TODAY)).toBe('tasks-backup-2026-12-27.json');
  });

  it('round-trips a version 3 tag-only backup with nested task elements', () => {
    const data = createSampleData(TODAY, NOW);
    const backup = createBackup(data, NOW);
    const result = parseBackupFile(JSON.stringify(backup));

    expect(backup.app).toBe('tasks-ui');
    expect(backup.version).toBe(DATA_VERSION);
    expect(backup.version).toBe(3);
    expect(backup.exportedAt).toBe('2026-12-27T12:00:00.000Z');
    expect('lists' in backup.data).toBe(false);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.version).toBe(3);
      expect('lists' in result.data).toBe(false);
      expect(result.data.tasks).toHaveLength(data.tasks.length);
      expect(result.data.tasks).toHaveLength(15);
      expect(result.data.tasks.find((task) => task.id === 'sample-review-brief')).toEqual(
        data.tasks.find((task) => task.id === 'sample-review-brief'),
      );
      expect(
        result.data.tasks.every(
          (task) => !('listId' in task) && !('lists' in result.data),
        ),
      ).toBe(true);

      const children = result.data.tasks.filter(
        (task) => task.parentId === 'sample-review-brief',
      );
      expect(children.map((task) => task.title)).toEqual([
        'Read the executive summary',
        'Leave comments on the timeline',
      ]);
      expect(children.map((task) => task.status)).toEqual(['done', 'todo']);
    }
  });

  it('round-trips task end dates and defaults older backups to null', () => {
    const data = createSampleData(TODAY, NOW);
    const rangeTask = data.tasks.find((task) => task.id === 'sample-demo')!;
    rangeTask.endDate = addDays(rangeTask.dueDate!, 3);

    const backup = createBackup(data, NOW);
    const result = parseBackupFile(JSON.stringify(backup));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(
        result.data.tasks.find((task) => task.id === 'sample-demo')?.endDate,
      ).toBe(addDays(rangeTask.dueDate!, 3));
    }

    const legacy = JSON.parse(JSON.stringify(backup)) as {
      data: { tasks: Array<Record<string, unknown>> };
    };
    for (const task of legacy.data.tasks) delete task.endDate;
    const legacyResult = parseBackupFile(JSON.stringify(legacy));
    expect(legacyResult.ok).toBe(true);
    if (legacyResult.ok) {
      expect(legacyResult.data.tasks.every((task) => task.endDate === null)).toBe(true);
    }
  });

  it('round-trips tag color overrides and accepts older files without them', () => {
    const data = createSampleData(TODAY, NOW);
    data.tagColors = { work: 4, 'work/client': 2 };
    const backup = createBackup(data, NOW);
    expect(backup.data.tagColors).toEqual({ work: 4, 'work/client': 2 });

    const result = parseBackupFile(JSON.stringify(backup));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.tagColors).toEqual({ work: 4, 'work/client': 2 });
    }

    // Older version 3 files predate tagColors and still load with defaults.
    const legacy = JSON.parse(JSON.stringify(backup)) as {
      data: { tagColors?: Record<string, number> };
    };
    delete legacy.data.tagColors;
    const legacyResult = parseBackupFile(JSON.stringify(legacy));
    expect(legacyResult.ok).toBe(true);
    if (legacyResult.ok) {
      expect(legacyResult.data.tagColors).toEqual({});
    }
  });

  it('returns a detached copy so editing a backup never mutates live tasks', () => {
    const data = createSampleData(TODAY, NOW);
    const backup = createBackup(data, NOW);
    const backupTask = backup.data.tasks.find((task) => task.id === 'sample-review-brief')!;
    const backupSubtask = backup.data.tasks.find(
      (task) => task.id === 'sample-step-read-summary',
    )!;
    backupTask.tags.push('extra');
    backupSubtask.title = 'Changed in backup';

    expect(data.tasks.find((task) => task.id === 'sample-review-brief')?.tags).toEqual([
      'work',
      'focus',
    ]);
    expect(data.tasks.find((task) => task.id === 'sample-step-read-summary')?.title).toBe(
      'Read the executive summary',
    );
  });

  it('imports legacy version 2 lists backups as tag-only data', () => {
    const legacy = toLegacyV2Backup(createBackup(createSampleData(TODAY, NOW), NOW));
    legacy.data.tasks[0]!.tags = ['work/client'];
    const result = parseBackupFile(JSON.stringify(legacy));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.version).toBe(3);
    expect('lists' in result.data).toBe(false);
    expect(result.data.tasks).toHaveLength(15);
    expect(result.data.tasks.every((task) => !('listId' in task))).toBe(true);
    expect(result.data.tasks.find((task) => task.id === 'sample-review-brief')?.tags).toEqual([
      'work/client',
    ]);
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
      task.completedAt = null; // old files may omit the real completion time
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

  it('migrates version 1 embedded subtasks into their own task elements', () => {
    const legacy = toLegacyV1Backup(createBackup(createSampleData(TODAY, NOW), NOW));
    const result = parseBackupFile(JSON.stringify(legacy));

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.data.version).toBe(3);
    expect('lists' in result.data).toBe(false);
    expect(result.data.tasks).toHaveLength(15);

    const root = result.data.tasks.find((task) => task.title === 'Review project brief')!;
    const children = result.data.tasks.filter((task) => task.parentId === root.id);
    expect(root.parentId).toBeNull();
    expect(children.map((task) => task.title)).toEqual([
      'Read the executive summary',
      'Leave comments on the timeline',
    ]);
    expect(children[0]).toMatchObject({
      id: 'sample-step-read-summary',
      status: 'done',
      parentId: root.id,
      tags: [],
      dueDate: null,
    });
    expect(children[1]).toMatchObject({
      id: 'sample-step-leave-comments',
      status: 'todo',
      completedAt: null,
    });
    expect(result.data.tasks.some((task) => 'subtasks' in task)).toBe(false);
    expect(result.data.tasks.every((task) => !('listId' in task))).toBe(true);
  });

  it('accepts version 1 backups from before subtasks existed', () => {
    const legacy = toLegacyV1Backup(createBackup(createSampleData(TODAY, NOW), NOW), false);
    const result = parseBackupFile(JSON.stringify(legacy));

    expect(result.ok).toBe(true);
    if (result.ok) {
      // Only the nine root tasks existed before embedded subtasks were introduced.
      expect(result.data.tasks).toHaveLength(9);
      expect(result.data.tasks.every((task) => task.parentId === null)).toBe(true);
    }
  });

  it('validates version 1 subtask fields and repairs colliding subtask IDs', () => {
    const data = createSampleData(TODAY, NOW);

    const duplicateIds = toLegacyV1Backup(createBackup(data, NOW));
    const review = duplicateIds.data.tasks.find(
      (task) => task.id === 'sample-review-brief',
    ) as { subtasks: Array<{ id: string }> };
    review.subtasks[1]!.id = review.subtasks[0]!.id;

    const repaired = parseBackupFile(JSON.stringify(duplicateIds));
    expect(repaired.ok).toBe(true);
    if (repaired.ok) {
      const children = repaired.data.tasks.filter(
        (task) => task.parentId === 'sample-review-brief',
      );
      expect(children).toHaveLength(2);
      expect(new Set(children.map((task) => task.id)).size).toBe(2);
    }

    // A subtask ID that collides with any root task ID is also regenerated.
    const rootCollision = toLegacyV1Backup(createBackup(data, NOW));
    const collisionReview = rootCollision.data.tasks.find(
      (task) => task.id === 'sample-review-brief',
    ) as { subtasks: Array<{ id: string }> };
    collisionReview.subtasks[0]!.id = 'sample-dentist';
    const collisionResult = parseBackupFile(JSON.stringify(rootCollision));
    expect(collisionResult.ok).toBe(true);
    if (collisionResult.ok) {
      const ids = collisionResult.data.tasks.map((task) => task.id);
      expect(new Set(ids).size).toBe(ids.length);
    }

    const emptyTitle = toLegacyV1Backup(createBackup(data, NOW));
    const emptyStep = emptyTitle.data.tasks.find(
      (task) => task.id === 'sample-review-brief',
    ) as { subtasks: Array<{ title: string }> };
    emptyStep.subtasks[0]!.title = '   ';
    expect(parseBackupFile(JSON.stringify(emptyTitle)).ok).toBe(false);

    const tooMany = toLegacyV1Backup(createBackup(data, NOW));
    const withMany = tooMany.data.tasks.find(
      (task) => task.id === 'sample-review-brief',
    ) as { subtasks: unknown[] };
    withMany.subtasks = Array.from({ length: LIMITS.subtasksPerTask + 1 }, (_, index) => ({
      id: `sub-${index}`,
      title: `Step ${index}`,
      completed: false,
      completedAt: null,
      createdAt: NOW.toISOString(),
    }));
    expect(parseBackupFile(JSON.stringify(tooMany)).ok).toBe(false);

    const notArray = toLegacyV1Backup(createBackup(data, NOW));
    (notArray.data.tasks[0] as { subtasks: unknown }).subtasks = 'nope';
    expect(parseBackupFile(JSON.stringify(notArray)).ok).toBe(false);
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
    future.version = 4;
    expect(parseBackupFile(JSON.stringify(future)).ok).toBe(false);

    // Current backups no longer carry lists.
    const withLists = createBackup(data, NOW) as unknown as {
      data: { lists: unknown[] };
    };
    withLists.data.lists = [];
    expect(parseBackupFile(JSON.stringify(withLists)).ok).toBe(false);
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

    const badNestedTag = createBackup(data, NOW);
    badNestedTag.data.tasks[0]!.tags = ['work//client'];
    expect(parseBackupFile(JSON.stringify(badNestedTag)).ok).toBe(false);

    const nestedSubtasksField = createBackup(data, NOW) as unknown as {
      data: { tasks: Array<Record<string, unknown>> };
    };
    nestedSubtasksField.data.tasks[0]!.subtasks = [];
    expect(parseBackupFile(JSON.stringify(nestedSubtasksField)).ok).toBe(false);

    const duplicateTask = createBackup(data, NOW);
    duplicateTask.data.tasks.push({ ...duplicateTask.data.tasks[0]! });
    expect(parseBackupFile(JSON.stringify(duplicateTask))).toEqual({
      ok: false,
      error: 'That backup contains duplicate task identifiers.',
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

  it('rejects legacy v1 files that expand past the task limit and oversized timestamps', () => {
    const subtask = {
      id: 'sub',
      title: 'Step',
      completed: false,
      completedAt: null,
      createdAt: NOW.toISOString(),
    };
    const legacy = {
      app: 'tasks-ui',
      version: 1,
      exportedAt: NOW.toISOString(),
      data: {
        version: 1,
        lists: [{ id: 'inbox', name: 'Inbox', createdAt: NOW.toISOString(), updatedAt: NOW.toISOString() }],
        tasks: Array.from({ length: 201 }, (_, index) => ({
          id: `root-${index}`,
          title: `Root ${index}`,
          description: '',
          tags: [],
          dueDate: null,
          status: 'todo',
          completedAt: null,
          createdAt: NOW.toISOString(),
          updatedAt: NOW.toISOString(),
          order: index,
          listId: 'inbox',
          subtasks: Array.from({ length: 50 }, (_, subIndex) => ({
            ...subtask,
            id: `sub-${index}-${subIndex}`,
          })),
        })),
      },
    };
    expect(parseBackupFile(JSON.stringify(legacy)).ok).toBe(false);

    const longTimestamp = createBackup(createSampleData(TODAY, NOW), NOW);
    longTimestamp.data.tasks[0]!.createdAt = `${' '.repeat(70)}${NOW.toISOString()}`;
    expect(parseBackupFile(JSON.stringify(longTimestamp)).ok).toBe(false);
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
