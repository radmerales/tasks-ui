import {
  CalendarDays,
  CalendarX,
  Check,
  ListPlus,
  Pencil,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  useCallback,
  useMemo,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { addDays } from '../lib/dates';
import { isHabitTask } from '../lib/habits';
import { canAddSubtask } from '../lib/hierarchy';
import { useTasks } from '../lib/store';
import { statusMenuLabel } from '../lib/task-status';
import type { Task } from '../types';
import { useContextMenu, type ContextMenuEntry } from './ContextMenu';

export interface TaskContextMenuOptions {
  task: Task;
  allTasks: Task[];
  today: string;
  onOpen: (task: Task) => void;
  onAddSubtask?: (task: Task) => void;
  onToggle: (task: Task, reverse?: boolean) => void;
  onRequestDelete: (task: Task) => void;
  /** Allows callers to suppress status changes when a parent lock applies. */
  canChangeStatus?: boolean;
}

function statusActionIcon(status: Task['status']): ReactNode {
  if (status === 'done') return <RotateCcw size={15} aria-hidden="true" />;
  if (status === 'doing') return <Check size={15} aria-hidden="true" />;
  return <Play size={15} aria-hidden="true" />;
}

/**
 * Shared right-click menu for every task surface: task rows, nested subtasks
 * and calendar chips. Actions mirror the visible overflow menu and task
 * detail controls, with quick due-date shortcuts for desktop workflows.
 */
export function useTaskContextMenu({
  task,
  allTasks,
  today,
  onOpen,
  onAddSubtask,
  onToggle,
  onRequestDelete,
  canChangeStatus = true,
}: TaskContextMenuOptions) {
  const { updateTask } = useTasks();
  const { open, menu, close } = useContextMenu();
  const isDone = task.status === 'done';
  const isSubtask = task.parentId !== null;
  const tomorrow = addDays(today, 1);

  const items = useMemo<ContextMenuEntry[]>(() => {
    const entries: ContextMenuEntry[] = [
      {
        id: 'edit',
        label: isSubtask ? 'Edit subtask' : 'Edit task',
        icon: <Pencil size={15} aria-hidden="true" />,
        onSelect: () => onOpen(task),
      },
    ];

    if (onAddSubtask && !isDone && canAddSubtask(allTasks, task.id)) {
      entries.push({
        id: 'add-subtask',
        label: 'Add subtask',
        icon: <ListPlus size={15} aria-hidden="true" />,
        onSelect: () => onAddSubtask(task),
      });
    }

    if (canChangeStatus) {
      entries.push({
        id: 'status',
        label: statusMenuLabel(task.status, isHabitTask(task, allTasks)),
        icon: statusActionIcon(task.status),
        onSelect: () => onToggle(task),
      });
    }

    if (!isDone && canChangeStatus) {
      entries.push({ kind: 'separator' });
      if (task.dueDate !== today) {
        entries.push({
          id: 'due-today',
          label: 'Due today',
          icon: <CalendarDays size={15} aria-hidden="true" />,
          onSelect: () => updateTask(task.id, { dueDate: today }),
        });
      }
      if (task.dueDate !== tomorrow) {
        entries.push({
          id: 'due-tomorrow',
          label: 'Due tomorrow',
          icon: <CalendarDays size={15} aria-hidden="true" />,
          onSelect: () => updateTask(task.id, { dueDate: tomorrow }),
        });
      }
      if (task.dueDate !== null) {
        entries.push({
          id: 'remove-due',
          label: 'Remove due date',
          icon: <CalendarX size={15} aria-hidden="true" />,
          onSelect: () => updateTask(task.id, { dueDate: null, endDate: null }),
        });
      }
    }

    entries.push(
      { kind: 'separator' },
      {
        id: 'delete',
        label: isSubtask ? 'Delete subtask' : 'Delete task',
        icon: <Trash2 size={15} aria-hidden="true" />,
        danger: true,
        onSelect: () => onRequestDelete(task),
      },
    );

    return entries;
  }, [allTasks, canChangeStatus, isDone, isSubtask, onAddSubtask, onOpen, onRequestDelete, onToggle, task, today, tomorrow, updateTask]);

  const onContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      open(event, {
        label: isSubtask ? `Actions for subtask ${task.title}` : `Actions for ${task.title}`,
        items,
        testId: 'task-context-menu',
      });
    },
    [isSubtask, items, open, task.title],
  );

  return { onContextMenu, menu, close };
}
