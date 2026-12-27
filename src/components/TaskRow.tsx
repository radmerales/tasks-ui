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
import { getOpenSubtasks, getSubtaskProgress } from '../lib/hierarchy';
import { getListName } from '../lib/selectors';
import { statusMenuLabel } from '../lib/task-status';
import type { Task, TaskList } from '../types';
import { TagPill } from './TagPill';
import { TaskStatusButton } from './TaskStatusButton';

interface TaskRowProps {
  task: Task;
  allTasks: Task[];
  lists: TaskList[];
  today: string;
  showList: boolean;
  onOpen: (task: Task) => void;
  onAddSubtask: (task: Task) => void;
  onToggle: (task: Task) => void;
  onRequestDelete: (task: Task) => void;
  onTagClick: (tag: string) => void;
}

const MAX_VISIBLE_TAGS = 3;

interface SubtaskItemProps {
  task: Task;
  allTasks: Task[];
  onOpen: (task: Task) => void;
  onToggle: (task: Task) => void;
}

/** One nested task element; recurses into its own open subtasks. */
function SubtaskItem({ task, allTasks, onOpen, onToggle }: SubtaskItemProps) {
  const nestedProgress = getSubtaskProgress(allTasks, task.id);
  const children = getOpenSubtasks(allTasks, task.id);
  const hasDescription = task.description.trim().length > 0;

  return (
    <li
      data-testid="subtask-row"
      data-task-id={task.id}
      data-status={task.status}
    >
      <div className="flex items-start gap-2.5">
        <TaskStatusButton
          small
          status={task.status}
          taskTitle={task.title}
          onToggle={() => onToggle(task)}
          testId="subtask-status"
          className="mt-[1px]"
        />
        <div
          className="min-w-0 flex-1 cursor-pointer"
          onClick={(event) => {
            event.stopPropagation();
            onOpen(task);
          }}
        >
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onOpen(task);
            }}
            className="block w-full truncate text-left text-[13px] leading-[19px] font-normal text-ink outline-none"
            data-testid="subtask-title"
          >
            {task.title}
          </button>
          {(hasDescription || nestedProgress.total > 0) && (
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs leading-4">
              {hasDescription && (
                <span className="inline-flex items-center text-faint" title="Has a description">
                  <AlignLeft size={12} aria-hidden="true" />
                  <span className="sr-only">Has a description</span>
                </span>
              )}
              {nestedProgress.total > 0 && (
                <span
                  className="inline-flex items-center gap-1 font-medium text-muted"
                  title={`${nestedProgress.completed} of ${nestedProgress.total} subtasks completed`}
                  data-testid="nested-subtask-progress"
                >
                  <ListTree size={12} aria-hidden="true" />
                  {nestedProgress.completed}/{nestedProgress.total}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {children.length > 0 && (
        <ul
          className="mt-1.5 space-y-1.5 border-l-2 border-line pl-3"
          aria-label={`Open subtasks for ${task.title}`}
        >
          {children.map((child) => (
            <SubtaskItem
              key={child.id}
              task={child}
              allTasks={allTasks}
              onOpen={onOpen}
              onToggle={onToggle}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function TaskRow({
  task,
  allTasks,
  lists,
  today,
  showList,
  onOpen,
  onAddSubtask,
  onToggle,
  onRequestDelete,
  onTagClick,
}: TaskRowProps) {
  const isDone = task.status === 'done';
  const overdue = !isDone && task.dueDate !== null && task.dueDate < today;
  const dueToday = !isDone && task.dueDate === today;
  const upcoming = !isDone && task.dueDate !== null && task.dueDate > today;

  const visibleTags = task.tags.slice(0, MAX_VISIBLE_TAGS);
  const hiddenTagCount = task.tags.length - visibleTags.length;
  const subtaskProgress = getSubtaskProgress(allTasks, task.id);
  const openSubtasks = isDone ? [] : getOpenSubtasks(allTasks, task.id);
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
      <TaskStatusButton
        status={task.status}
        taskTitle={task.title}
        onToggle={() => onToggle(task)}
        testId="task-status"
        className="mt-0.5"
      />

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
              <SubtaskItem
                key={subtask.id}
                task={subtask}
                allTasks={allTasks}
                onOpen={onOpen}
                onToggle={onToggle}
              />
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
