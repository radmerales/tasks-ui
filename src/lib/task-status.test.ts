import { describe, expect, it } from 'vitest';
import {
  isTaskDone,
  isTaskOpen,
  nextTaskStatus,
  statusActionLabel,
  statusLabel,
  statusMenuLabel,
} from './task-status';
import { TASK_STATUSES, type TaskStatus } from '../types';

describe('task status', () => {
  it('cycles todo -> doing -> done -> todo', () => {
    expect(nextTaskStatus('todo')).toBe('doing');
    expect(nextTaskStatus('doing')).toBe('done');
    expect(nextTaskStatus('done')).toBe('todo');

    let status: TaskStatus = 'todo';
    const visited: TaskStatus[] = [status];
    for (let step = 0; step < TASK_STATUSES.length; step += 1) {
      status = nextTaskStatus(status);
      visited.push(status);
    }
    expect(visited).toEqual(['todo', 'doing', 'done', 'todo']);
  });

  it('provides labels for every state', () => {
    expect(statusLabel('todo')).toBe('To do');
    expect(statusLabel('doing')).toBe('Doing');
    expect(statusLabel('done')).toBe('Done');

    expect(statusActionLabel('todo')).toBe('doing');
    expect(statusActionLabel('doing')).toBe('done');
    expect(statusActionLabel('done')).toBe('to do');

    expect(statusMenuLabel('todo')).toBe('Start task');
    expect(statusMenuLabel('doing')).toBe('Complete task');
    expect(statusMenuLabel('done')).toBe('Mark as to do');
  });

  it('treats todo and doing as open, and only done as finished', () => {
    expect(isTaskOpen({ status: 'todo' })).toBe(true);
    expect(isTaskOpen({ status: 'doing' })).toBe(true);
    expect(isTaskOpen({ status: 'done' })).toBe(false);

    expect(isTaskDone({ status: 'todo' })).toBe(false);
    expect(isTaskDone({ status: 'doing' })).toBe(false);
    expect(isTaskDone({ status: 'done' })).toBe(true);
  });
});
