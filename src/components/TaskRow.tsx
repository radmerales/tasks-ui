import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  AlignLeft,
  CalendarDays,
  CalendarPlus,
  Check,
  List as ListIcon,
  ListPlus,
  ListTree,
  MoreHorizontal,
  Pencil,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { buildGoogleCalendarUrl } from '../lib/calendar';
import { cn } from '../lib/cn';
import { formatDueLabel } from '../lib/dates';
import { getListName } from '../lib/selectors';
import { getSubtaskProgress } from '../lib/subtasks';
import {
  statusActionLabel,
  statusLabel,
  statusMenuLabel,
} from '../lib/task-status';
import type { Subtask, Task, TaskList } from '../types';
import { TagPill } from './TagPill';

interface TaskRowProps {
  task: Task;
  lists: TaskList[];
  today: string;
  showList: boolean;
  onOpen: (task: Task) => void;
  onAddSubtask: (task: Task) => void;
  onToggle: (task: Task) => void;
  onToggleSubtask: (task: Task, subtask: Subtask) => void;
  onRequestDelete: (task: Task) => void;
  onTagClick: (tag: string) => void;
}

const MAX_VISIBLE_TAGS = 3;

export function TaskRow({
  task,
  lists,
  today,
  showList,
  onOpen,
  onAddSubtask,
  onToggle,
  onToggleSubtask,
  onRequestDelete,
  onTagClick,
}: TaskRowProps) {
  const isDone = task.status === 'done';
  const isDoing = task.status === 'doing';
  const overdue = !isDone && task.dueDate !== null && task.dueDate < today;
  const dueToday = !isDone && task.dueDate === today;
  const upcoming = !isDone && task.dueDate !== null && task.dueDate > today;

  const visibleTags = task.tags.slice(0, MAX_VISIBLE_TAGS);
  const hiddenTagCount = task.tags.length - visibleTags.length;
  const subtaskProgress = getSubtaskProgress(task.subtasks ?? []);
  const openSubtasks = isDone ? [] : subtaskProgress.open;
  const hasMeta =
    showList ||
    task.dueDate !== null ||
    task.description.trim().length > 0 ||
    task.tags.length > 0 ||
    subtaskProgress.total > 0;

  function handleAddToCalendar() {
    if (!task.dueDate) return;
    const url = buildGoogleCalendarUrl(task);
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  return (
    <div
      className="group/row relative -mx-2 flex items-start gap-3 rounded-lg border-b border-line px-2 py-3 transition-colors hover:bg-hover/70"
      data-testid="task-row"
      data-task-id={task.id}
      data-status={task.status}
      data-completed={isDone ? 'true' : 'false'}
    >
      <button
        type="button"
        aria-label={`Mark "${task.title}" as ${statusActionLabel(task.status)}`}
        title={`${statusLabel(task.status)} — click to mark as ${statusActionLabel(task.status)}`}
        onClick={(event) => {
          event.stopPropagation();
          onToggle(task);
        }}
        data-testid="task-status"
        data-status={task.status}
        className={cn(
          'mt-0.5 flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-all',
          isDone
            ? 'border-accent bg-accent text-white'
            : isDoing
              ? 'border-accent bg-canvas text-accent hover:bg-accent-soft'
              : 'border-[#bbb6b2] bg-canvas text-accent hover:border-accent hover:bg-accent-soft',
        )}
      >
        {isDone ? (
          <Check size={12} strokeWidth={3} aria-hidden="true" />
        ) : isDoing ? (
          <span
            aria-hidden="true"
            data-testid="status-doing-fill"
            className="status-doing-fill block h-[11px] w-[11px] rounded-full"
          />
        ) : (
          <Check
            size={12}
            strokeWidth={3}
            aria-hidden="true"
            className="opacity-0 transition-opacity group-hover/row:opacity-100"
          />
        )}
      </button>

      <div
        className="min-w-0 flex-1 cursor-pointer"
        onClick={() => onOpen(task)}
        data-testid="task-content"
      >
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onOpen(task);
          }}
          className={cn(
            'block w-full truncate text-left text-[14px] leading-[22px] font-normal outline-none',
            isDone ? 'text-faint line-through' : 'text-ink',
          )}
        >
          {task.title}
        </button>

        {hasMeta && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs leading-4">
            {task.description.trim().length > 0 && (
              <span className="inline-flex items-center text-faint" title="Has a description">
                <AlignLeft size={12} aria-hidden="true" />
                <span className="sr-only">Has a description</span>
              </span>
            )}

            {task.dueDate !== null && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 font-medium',
                  isDone
                    ? 'text-faint'
                    : overdue
                      ? 'text-danger'
                      : dueToday
                        ? 'text-today'
                        : upcoming
                          ? 'text-upcoming'
                          : 'text-muted',
                )}
              >
                <CalendarDays size={12} aria-hidden="true" />
                {formatDueLabel(task.dueDate, today)}
              </span>
            )}

            {showList && (
              <span className="inline-flex items-center gap-1 text-muted">
                <ListIcon size={12} aria-hidden="true" />
                {getListName(lists, task.listId)}
              </span>
            )}

            {subtaskProgress.total > 0 && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 font-medium',
                  isDone ? 'text-faint' : 'text-muted',
                )}
                title={`${subtaskProgress.completed} of ${subtaskProgress.total} subtasks completed`}
                data-testid="subtask-progress"
              >
                <ListTree size={12} aria-hidden="true" />
                {subtaskProgress.completed}/{subtaskProgress.total}
              </span>
            )}

            {visibleTags.length > 0 && (
              <span className="inline-flex flex-wrap items-center gap-1">
                {visibleTags.map((tag) => (
                  <TagPill
                    key={tag}
                    tag={tag}
                    onClick={isDone ? undefined : () => onTagClick(tag)}
                  />
                ))}
                {hiddenTagCount > 0 && (
                  <span
                    className="text-[11px] font-medium text-faint"
                    title={task.tags
                      .slice(MAX_VISIBLE_TAGS)
                      .map((tag) => `#${tag}`)
                      .join(' ')}
                  >
                    +{hiddenTagCount}
                  </span>
                )}
              </span>
            )}
          </div>
        )}

        {openSubtasks.length > 0 && (
          <ul
            className="mt-2 space-y-1.5 border-l-2 border-line pl-3"
            aria-label={`Open subtasks for ${task.title}`}
          >
            {openSubtasks.map((subtask) => (
              <li key={subtask.id} className="flex items-start gap-2.5" data-testid="subtask-row">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={false}
                  aria-label={`Complete subtask "${subtask.title}"`}
                  data-testid="subtask-checkbox"
                  onClick={(event) => {
                    event.stopPropagation();
                    onToggleSubtask(task, subtask);
                  }}
                  className="group/sub mt-[2px] flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full border-[1.5px] border-[#bbb6b2] bg-canvas text-accent transition-colors hover:border-accent hover:bg-accent-soft"
                >
                  <Check
                    size={10}
                    strokeWidth={3}
                    aria-hidden="true"
                    className="opacity-0 transition-opacity group-hover/sub:opacity-100"
                  />
                </button>
                <span className="min-w-0 flex-1 text-[13px] leading-[19px] text-ink">
                  {subtask.title}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            className="icon-btn -mt-0.5 -mr-1 h-8 w-8 opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100"
            aria-label={`More actions for "${task.title}"`}
          >
            <MoreHorizontal size={17} aria-hidden="true" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="menu-content"
            align="end"
            sideOffset={4}
            collisionPadding={12}
          >
            <DropdownMenu.Item className="menu-item" onSelect={() => onOpen(task)}>
              <Pencil size={15} className="text-muted" aria-hidden="true" />
              Edit task
            </DropdownMenu.Item>
            {!isDone && (
              <DropdownMenu.Item className="menu-item" onSelect={() => onAddSubtask(task)}>
                <ListPlus size={15} className="text-muted" aria-hidden="true" />
                Add subtask
              </DropdownMenu.Item>
            )}
            {task.dueDate && !isDone && (
              <DropdownMenu.Item className="menu-item" onSelect={handleAddToCalendar}>
                <CalendarPlus size={15} className="text-muted" aria-hidden="true" />
                Add to Google Calendar
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Item className="menu-item" onSelect={() => onToggle(task)}>
              {task.status === 'done' ? (
                <RotateCcw size={15} className="text-muted" aria-hidden="true" />
              ) : task.status === 'doing' ? (
                <Check size={15} className="text-muted" aria-hidden="true" />
              ) : (
                <Play size={15} className="text-muted" aria-hidden="true" />
              )}
              {statusMenuLabel(task.status)}
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="menu-separator" />
            <DropdownMenu.Item
              className="menu-item text-danger focus:bg-danger-soft"
              onSelect={() => onRequestDelete(task)}
            >
              <Trash2 size={15} aria-hidden="true" />
              Delete task
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
