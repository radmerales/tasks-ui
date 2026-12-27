import { describe, expect, it } from 'vitest';
import { LIMITS } from './constants';
import { getSubtaskProgress, normalizeSubtasks } from './subtasks';
import type { Subtask } from '../types';

const NOW = '2026-12-27T12:00:00.000Z';

function step(overrides: Partial<Subtask> = {}): Subtask {
  return {
    id: 'step-1',
    title: 'Step',
    completed: false,
    completedAt: null,
    createdAt: '2026-12-26T10:00:00.000Z',
    ...overrides,
  };
}

describe('subtasks', () => {
  it('trims titles and keeps a valid checklist intact', () => {
    const raw: Subtask[] = [
      step({ id: 'a', title: '  First step  ' }),
      step({
        id: 'b',
        title: 'Second step',
        completed: true,
        completedAt: '2026-12-27T09:00:00.000Z',
      }),
    ];

    expect(normalizeSubtasks(raw, { now: NOW })).toEqual([
      step({ id: 'a', title: 'First step' }),
      step({
        id: 'b',
        title: 'Second step',
        completed: true,
        completedAt: '2026-12-27T09:00:00.000Z',
      }),
    ]);
  });

  it('drops empty entries, caps the list, and never returns duplicate IDs', () => {
    const raw: Subtask[] = [
      step({ id: 'dup', title: 'First' }),
      step({ id: 'dup', title: 'Duplicate id' }),
      step({ id: 'empty', title: '   ' }),
      step({ id: 'bad id!', title: 'Invalid id gets replaced' }),
    ];
    const cleaned = normalizeSubtasks(raw, { now: NOW });

    expect(cleaned).toHaveLength(3);
    expect(cleaned[0]?.id).toBe('dup');
    expect(new Set(cleaned.map((subtask) => subtask.id)).size).toBe(3);
    expect(cleaned[2]?.title).toBe('Invalid id gets replaced');

    const many = Array.from({ length: LIMITS.subtasksPerTask + 10 }, (_, index) =>
      step({ id: `step-${index}`, title: `Step ${index}` }),
    );
    expect(normalizeSubtasks(many, { now: NOW })).toHaveLength(LIMITS.subtasksPerTask);
  });

  it('forces subtasks completed for completed parents and repairs timestamps', () => {
    const raw: Subtask[] = [
      step({ id: 'open', title: 'Open step', completed: false, completedAt: '2026-12-20T00:00:00.000Z' }),
      step({
        id: 'done',
        title: 'Done step',
        completed: true,
        completedAt: 'not-a-date',
        createdAt: 'bad-date',
      }),
      step({ id: 'no-created', title: 'Missing createdAt', createdAt: undefined as unknown as string }),
    ];

    const openParent = normalizeSubtasks(raw, { now: NOW });
    expect(openParent[0]?.completedAt).toBeNull();
    expect(openParent[1]?.completedAt).toBe(NOW);
    expect(openParent[1]?.createdAt).toBe(NOW);
    expect(openParent[2]?.createdAt).toBe(NOW);

    const completedParent = normalizeSubtasks(raw, { forceCompleted: true, now: NOW });
    expect(completedParent.every((subtask) => subtask.completed)).toBe(true);
    expect(completedParent[0]?.completedAt).toBe(NOW);
    expect(completedParent[1]?.completedAt).toBe(NOW);
  });

  it('handles missing or malformed checklists defensively', () => {
    expect(normalizeSubtasks(undefined, { now: NOW })).toEqual([]);
    expect(normalizeSubtasks(null, { now: NOW })).toEqual([]);
    expect(
      normalizeSubtasks([null, 'nope', 42] as unknown as Subtask[], { now: NOW }),
    ).toEqual([]);
  });

  it('computes progress and lists open subtasks in order', () => {
    const subtasks = [
      step({ id: 'a', title: 'A', completed: true, completedAt: NOW }),
      step({ id: 'b', title: 'B' }),
      step({ id: 'c', title: 'C' }),
    ];
    const progress = getSubtaskProgress(subtasks);

    expect(progress.total).toBe(3);
    expect(progress.completed).toBe(1);
    expect(progress.open.map((subtask) => subtask.id)).toEqual(['b', 'c']);
    expect(getSubtaskProgress([])).toEqual({ total: 0, completed: 0, open: [] });
  });
});
