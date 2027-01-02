import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import {
  AlignLeft,
  CalendarDays,
  Check,
  GripVertical,
  ListPlus,
  MoreHorizontal,
  Pencil,
  Play,
  Repeat,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import { cn } from '../lib/cn';
import { formatDateRangeLabel } from '../lib/dates';
import { isHabitTask } from '../lib/habits';
import { canMoveTask, getOpenSubtasks } from '../lib/hierarchy';
import { recurrenceDescription } from '../lib/recurrence';
import { useTasks } from '../lib/store';
import { statusMenuLabel } from '../lib/task-status';
import type { Task, TaskDropPosition } from '../types';
import { DatePickerContent } from './DatePickerContent';
import { SubtaskIcon } from './SubtaskIcon';
import { TagPill } from './TagPill';
import { useTaskContextMenu } from './TaskContextMenu';
import { TaskStatusButton } from './TaskStatusButton';

export interface TaskDropTarget {
  taskId: string;
  position: TaskDropPosition;
}

interface DragProps {
  draggedTaskId: string | null;
  dropTarget: TaskDropTarget | null;
  onDragStart: (taskId: string) => void;
  onDragEnd: () => void;
  onDragHover: (targetId: string, position: TaskDropPosition) => void;
  onDragCancel: () => void;
  onDropTask: (taskId: string, targetId: string, position: TaskDropPosition) => void;
}

interface TaskRowProps extends DragProps {
  task: Task;
  allTasks: Task[];
  today: string;
  onOpen: (task: Task) => void;
  onAddSubtask: (task: Task) => void;
  onToggle: (task: Task, reverse?: boolean) => void;
  onRequestDelete: (task: Task) => void;
  onQuickDelete: (task: Task) => void;
  onTagClick: (tag: string) => void;
}

interface SubtaskItemProps extends DragProps {
  task: Task;
  allTasks: Task[];
  today: string;
  onOpen: (task: Task) => void;
  onAddSubtask: (task: Task) => void;
  onToggle: (task: Task, reverse?: boolean) => void;
  onRequestDelete: (task: Task) => void;
  onQuickDelete: (task: Task) => void;
}

const MAX_VISIBLE_TAGS = 3;
const MOBILE_QUERY = '(max-width: 767px)';
const ROW_GAP = 8;
const TAG_GAP = 4;

let measureCanvas: HTMLCanvasElement | null = null;

function measureTitleWidth(element: HTMLElement, text: string): number {
  const style = getComputedStyle(element);
  if (!measureCanvas) measureCanvas = document.createElement('canvas');
  const context = measureCanvas.getContext('2d');
  if (!context) return element.scrollWidth;
  context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  const letterSpacing = Number.parseFloat(style.letterSpacing);
  const spacing = Number.isFinite(letterSpacing) ? letterSpacing * text.length : 0;
  return context.measureText(text).width + spacing;
}

function measureTagsWidth(container: HTMLElement): number {
  const children = Array.from(container.children).filter(
    (child): child is HTMLElement => child instanceof HTMLElement,
  );
  if (children.length === 0) return 0;
  const widths = children.map((child) => {
    const rect = child.getBoundingClientRect();
    return Math.max(rect.width, child.scrollWidth);
  });
  return widths.reduce((sum, width) => sum + width, 0) + TAG_GAP * (widths.length - 1);
}

function dropPositionFromEvent(event: DragEvent<HTMLElement>): TaskDropPosition {
  const rect = event.currentTarget.getBoundingClientRect();
  const offsetY = event.clientY - rect.top;
  const edge = Math.min(8, rect.height * 0.25);
  if (offsetY <= edge) return 'before';
  if (offsetY >= rect.height - edge) return 'after';
  return 'inside';
}

interface DragHandleProps {
  task: Task;
  small?: boolean;
  canDrag: boolean;
  hoverClass: string;
  onDragStart: (taskId: string) => void;
  onDragEnd: () => void;
}

/** Hover-revealed Todoist-style drag handle, tucked into the left gutter. */
function DragHandle({
  task,
  small = false,
  canDrag,
  hoverClass,
  onDragStart,
  onDragEnd,
}: DragHandleProps) {
  if (!canDrag) return null;
  return (
    <button
      type="button"
      draggable
      tabIndex={-1}
      aria-label={`Drag to move "${task.title}"`}
      title="Drag to move or nest"
      data-testid="drag-handle"
      data-task-id={task.id}
      onDragStart={(event) => {
        event.stopPropagation();
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', task.id);
        const row = event.currentTarget.closest('[data-drag-row]');
        if (row) event.dataTransfer.setDragImage(row, 24, 16);
        onDragStart(task.id);
      }}
      onDragEnd={onDragEnd}
      onClick={(event) => event.stopPropagation()}
      className={cn(
        'absolute -left-5 hidden w-5 cursor-grab items-center justify-center rounded border-0 bg-transparent p-0 text-faint opacity-0 transition-opacity hover:bg-hover hover:text-muted focus-visible:opacity-100 active:cursor-grabbing md:inline-flex',
        small ? 'top-1/2 h-[17px] -translate-y-1/2' : 'top-1/2 h-[19px] -translate-y-1/2',
        hoverClass,
      )}
    >
      <GripVertical size={small ? 13 : 15} aria-hidden="true" />
    </button>
  );
}

/** One nested task element; recurses into its own open subtasks. */
function SubtaskItem({
  task,
  allTasks,
  today,
  onOpen,
  onAddSubtask,
  onToggle,
  onRequestDelete,
  onQuickDelete,
  draggedTaskId,
  dropTarget,
  onDragStart,
  onDragEnd,
  onDragHover,
  onDragCancel,
  onDropTask,
}: SubtaskItemProps) {
  const { updateTask } = useTasks();
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const { onContextMenu, menu } = useTaskContextMenu({
    task,
    allTasks,
    today,
    onOpen,
    onAddSubtask,
    onToggle,
    onRequestDelete,
  });
  const children = getOpenSubtasks(allTasks, task.id);
  const hasDescription = task.description.trim().length > 0;
  const isDone = task.status === 'done';
  const effectiveEnd = task.endDate ?? task.dueDate;
  const overdue = !isDone && effectiveEnd !== null && effectiveEnd < today;
  const dueToday =
    !isDone &&
    task.dueDate !== null &&
    task.dueDate <= today &&
    effectiveEnd !== null &&
    effectiveEnd >= today;
  const upcoming = !isDone && task.dueDate !== null && task.dueDate > today;
  const dueLabel =
    task.dueDate !== null ? formatDateRangeLabel(task.dueDate, task.endDate, today) : '';
  const activeDrop = dropTarget?.taskId === task.id ? dropTarget.position : null;
  const isDragging = draggedTaskId === task.id;
  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!draggedTaskId) return;
    const position = dropPositionFromEvent(event);
    if (!canMoveTask(allTasks, draggedTaskId, task.id, position)) {
      event.dataTransfer.dropEffect = 'none';
      event.stopPropagation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    onDragHover(task.id, position);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    if (activeDrop) onDragCancel();
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!draggedTaskId) return;
    const position = dropPositionFromEvent(event);
    if (!canMoveTask(allTasks, draggedTaskId, task.id, position)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onDropTask(draggedTaskId, task.id, position);
  }

  return (
    <li
      data-testid="subtask-row"
      data-task-id={task.id}
      data-status={task.status}
      data-dragging={isDragging ? 'true' : undefined}
      onContextMenu={onContextMenu}
      className={cn(isDragging && 'opacity-50')}
    >
      {menu}
      <div
        data-drag-row
        data-testid="subtask-row-main"
        data-drop-position={activeDrop ?? undefined}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'group/subtask relative flex items-center gap-2.5 transition-colors',
          activeDrop === 'inside' && 'bg-accent-soft ring-2 ring-accent/40',
        )}
      >
        {activeDrop === 'before' && (
          <span
            data-testid="drop-indicator"
            data-drop-position="before"
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -top-1 h-0.5 rounded-full bg-accent"
          />
        )}
        {activeDrop === 'after' && (
          <span
            data-testid="drop-indicator"
            data-drop-position="after"
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -bottom-1 h-0.5 rounded-full bg-accent"
          />
        )}
        <DragHandle
          task={task}
          small
          canDrag={task.status !== 'done'}
          hoverClass="group-hover/subtask:opacity-100"
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
        />
        <TaskStatusButton
          small
          status={task.status}
          taskTitle={task.title}
          isHabit={isHabitTask(task, allTasks)}
          onToggle={(reverse) => onToggle(task, reverse)}
          testId="subtask-status"
        />
        {task.recurrence && (
          <span
            role="img"
            aria-label={recurrenceDescription(task.recurrence)}
            title={recurrenceDescription(task.recurrence)}
            data-testid="subtask-repeat-indicator"
            className={cn('inline-flex shrink-0 items-center', isDone ? 'text-faint' : 'text-muted')}
          >
            <Repeat size={11} aria-hidden="true" />
          </span>
        )}
        <div
          className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 md:items-center"
          onClick={(event) => {
            event.stopPropagation();
            onOpen(task);
          }}
        >
          {task.dueDate !== null && (
            <Popover.Root open={datePickerOpen} onOpenChange={setDatePickerOpen}>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  onClick={(event) => event.stopPropagation()}
                  className={cn(
                    'mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-sm border-0 bg-transparent p-0 text-[11px] leading-4 font-medium transition-colors hover:text-ink md:mt-0',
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
                  aria-label={`Due ${dueLabel}. Change due date`}
                  data-testid="subtask-due-date"
                >
                  <CalendarDays size={11} aria-hidden="true" />
                  {dueLabel}
                </button>
              </Popover.Trigger>
              <DatePickerContent
                key={datePickerOpen ? 'date-picker-open' : 'date-picker-closed'}
                value={task.dueDate}
                endValue={task.endDate}
                today={today}
                onRangeChange={(start, end) =>
                  updateTask(task.id, {
                    dueDate: start,
                    endDate: start && end && end > start ? end : null,
                  })
                }
                onCloseAfterSelect={() => setDatePickerOpen(false)}
              />
            </Popover.Root>
          )}
          <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-2 gap-y-1 md:contents">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onOpen(task);
              }}
              className={cn(
                'min-w-0 flex-1 basis-24 text-left text-[13px] leading-[19px] font-normal break-words whitespace-normal outline-none md:flex-initial md:basis-auto md:truncate',
                isDone ? 'text-faint line-through' : 'text-ink',
              )}
              data-testid="subtask-title"
            >
              {task.title}
            </button>
            {hasDescription && (
              <span className="inline-flex shrink-0 items-center text-faint" title="Has a description">
                <AlignLeft size={12} aria-hidden="true" />
                <span className="sr-only">Has a description</span>
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onQuickDelete(task);
          }}
          aria-label={`Quick delete subtask "${task.title}"`}
          title="Delete subtask"
          data-testid="quick-delete-subtask"
          data-task-id={task.id}
          className="icon-btn -mr-1 h-6 w-6 shrink-0 text-faint opacity-0 transition-opacity hover:bg-danger-soft hover:text-danger focus-visible:opacity-100 group-hover/subtask:opacity-100 max-md:opacity-100"
        >
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </div>

      {children.length > 0 && (
        <ul
          className="mt-1.5 ml-[27px] space-y-1.5"
          aria-label={`Open subtasks for ${task.title}`}
        >
          {children.map((child) => (
            <SubtaskItem
              key={child.id}
              task={child}
              allTasks={allTasks}
              today={today}
              onOpen={onOpen}
              onAddSubtask={onAddSubtask}
              onToggle={onToggle}
              onRequestDelete={onRequestDelete}
              onQuickDelete={onQuickDelete}
              draggedTaskId={draggedTaskId}
              dropTarget={dropTarget}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              onDragHover={onDragHover}
              onDragCancel={onDragCancel}
              onDropTask={onDropTask}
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
  today,
  onOpen,
  onAddSubtask,
  onToggle,
  onRequestDelete,
  onQuickDelete,
  onTagClick,
  draggedTaskId,
  dropTarget,
  onDragStart,
  onDragEnd,
  onDragHover,
  onDragCancel,
  onDropTask,
}: TaskRowProps) {
  const { updateTask } = useTasks();
  const { onContextMenu, menu } = useTaskContextMenu({
    task,
    allTasks,
    today,
    onOpen,
    onAddSubtask,
    onToggle,
    onRequestDelete,
  });
  const isDone = task.status === 'done';
  const effectiveEnd = task.endDate ?? task.dueDate;
  const overdue = !isDone && effectiveEnd !== null && effectiveEnd < today;
  const dueToday =
    !isDone &&
    task.dueDate !== null &&
    task.dueDate <= today &&
    effectiveEnd !== null &&
    effectiveEnd >= today;
  const upcoming = !isDone && task.dueDate !== null && task.dueDate > today;
  const dueLabel =
    task.dueDate !== null ? formatDateRangeLabel(task.dueDate, task.endDate, today) : '';

  const contentRef = useRef<HTMLDivElement>(null);
  const [overflowLayout, setOverflowLayout] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const visibleTags = task.tags.slice(0, MAX_VISIBLE_TAGS);
  const hiddenTagCount = task.tags.length - visibleTags.length;
  const openSubtasks = isDone ? [] : getOpenSubtasks(allTasks, task.id);
  const hasDescription = task.description.trim().length > 0;
  const activeDrop = dropTarget?.taskId === task.id ? dropTarget.position : null;
  const isDragging = draggedTaskId === task.id;

  const tagsKey = `${task.tags.join('\u0000')}:${hiddenTagCount}`;

  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const media = window.matchMedia(MOBILE_QUERY);

    const measure = () => {
      if (!media.matches) {
        setOverflowLayout((previous) => (previous ? false : previous));
        return;
      }

      const title = content.querySelector<HTMLElement>('[data-testid="task-title"]');
      if (!title) return;
      const items: number[] = [];
      const push = (width: number) => {
        if (width > 0.5) items.push(width);
      };

      const due = content.querySelector<HTMLElement>('[data-testid="task-due-date"]');
      if (due) push(due.getBoundingClientRect().width);
      const repeat = content.querySelector<HTMLElement>('[data-testid="task-repeat-indicator"]');
      if (repeat) push(repeat.getBoundingClientRect().width);
      const icon = content.querySelector<HTMLElement>('[data-testid="subtask-icon"]');
      if (icon) push(icon.getBoundingClientRect().width);
      push(measureTitleWidth(title, task.title));
      const tags = content.querySelector<HTMLElement>('[data-testid="task-tags"]');
      if (tags) push(measureTagsWidth(tags));
      const description = content.querySelector<HTMLElement>(
        '[data-testid="task-description-indicator"]',
      );
      if (description) push(description.getBoundingClientRect().width);

      const needed =
        items.reduce((sum, width) => sum + width, 0) + ROW_GAP * Math.max(0, items.length - 1);
      const overflow = needed > content.clientWidth + 0.5;
      setOverflowLayout((previous) => (previous === overflow ? previous : overflow));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    media.addEventListener('change', measure);
    void document.fonts?.ready.then(measure).catch(() => {});

    return () => {
      observer.disconnect();
      media.removeEventListener('change', measure);
    };
  }, [task.title, task.dueDate, task.description, task.parentId, task.recurrence, tagsKey]);

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!draggedTaskId) return;
    const position = dropPositionFromEvent(event);
    if (!canMoveTask(allTasks, draggedTaskId, task.id, position)) {
      event.dataTransfer.dropEffect = 'none';
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    onDragHover(task.id, position);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    if (activeDrop) onDragCancel();
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!draggedTaskId) return;
    const position = dropPositionFromEvent(event);
    if (!canMoveTask(allTasks, draggedTaskId, task.id, position)) return;
    event.preventDefault();
    event.stopPropagation();
    onDropTask(draggedTaskId, task.id, position);
  }

  return (
    <div
      className={cn(
        'relative -mx-2 border-b border-line px-2 py-2 transition-colors hover:bg-hover/70',
        isDragging && 'opacity-50',
      )}
      data-testid="task-row"
      data-task-id={task.id}
      data-status={task.status}
      data-completed={isDone ? 'true' : 'false'}
      data-dragging={isDragging ? 'true' : undefined}
      onContextMenu={onContextMenu}
    >
      {menu}
      <div
        data-drag-row
        data-testid="task-row-main"
        data-drop-position={activeDrop ?? undefined}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'group/row relative flex items-center gap-3 transition-colors',
          activeDrop === 'inside' && 'bg-accent-soft ring-2 ring-accent/40',
        )}
      >
        {activeDrop === 'before' && (
          <span
            data-testid="drop-indicator"
            data-drop-position="before"
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -top-2 h-0.5 rounded-full bg-accent"
          />
        )}
        {activeDrop === 'after' && (
          <span
            data-testid="drop-indicator"
            data-drop-position="after"
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -bottom-2 h-0.5 rounded-full bg-accent"
          />
        )}
        <DragHandle
          task={task}
          canDrag={!isDone}
          hoverClass="group-hover/row:opacity-100"
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
        />
        <TaskStatusButton
          status={task.status}
          taskTitle={task.title}
          isHabit={isHabitTask(task, allTasks)}
          onToggle={(reverse) => onToggle(task, reverse)}
          testId="task-status"
          className={overflowLayout ? 'mt-[1.5px] self-start' : undefined}
        />

        <div
          ref={contentRef}
          className={cn(
            'flex min-w-0 flex-1 cursor-pointer',
            overflowLayout ? 'flex-col gap-y-1' : 'items-start gap-2 md:items-center',
          )}
          data-overflow={overflowLayout ? 'true' : undefined}
          onClick={() => onOpen(task)}
          data-testid="task-content"
        >
          {(() => {
            const dateControl =
              task.dueDate !== null ? (
                <Popover.Root open={datePickerOpen} onOpenChange={setDatePickerOpen}>
                  <Popover.Trigger asChild>
                    <button
                      type="button"
                      onClick={(event) => event.stopPropagation()}
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1 rounded-sm border-0 bg-transparent p-0 text-xs leading-4 font-medium transition-colors hover:text-ink',
                        !overflowLayout && 'mt-[3px] md:mt-0',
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
                      aria-label={`Due ${dueLabel}. Change due date`}
                      data-testid="task-due-date"
                    >
                      <CalendarDays size={12} aria-hidden="true" />
                      {dueLabel}
                    </button>
                  </Popover.Trigger>
                  <DatePickerContent
                    key={datePickerOpen ? 'date-picker-open' : 'date-picker-closed'}
                    value={task.dueDate}
                    endValue={task.endDate}
                    today={today}
                    onRangeChange={(start, end) =>
                      updateTask(task.id, {
                        dueDate: start,
                        endDate: start && end && end > start ? end : null,
                      })
                    }
                    onCloseAfterSelect={() => setDatePickerOpen(false)}
                  />
                </Popover.Root>
              ) : null;

            const repeatControl = task.recurrence ? (
              <span
                role="img"
                aria-label={recurrenceDescription(task.recurrence)}
                title={recurrenceDescription(task.recurrence)}
                data-testid="task-repeat-indicator"
                className={cn(
                  'inline-flex shrink-0 items-center',
                  !overflowLayout && 'mt-[5px] md:mt-0',
                  isDone ? 'text-faint' : 'text-muted',
                )}
              >
                <Repeat size={12} aria-hidden="true" />
              </span>
            ) : null;

            const subtaskIcon = task.parentId !== null ? <SubtaskIcon /> : null;

            const titleControl = (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onOpen(task);
                }}
                className={cn(
                  'min-w-0 flex-initial text-left text-[14px] leading-[22px] font-normal break-words whitespace-normal outline-none md:flex-initial md:basis-auto md:truncate',
                  isDone ? 'text-faint line-through' : 'text-ink',
                )}
                data-testid="task-title"
              >
                {task.title}
              </button>
            );

            const tagsControl =
              visibleTags.length > 0 ? (
                <span
                  className="flex max-w-full min-w-0 flex-wrap items-center gap-1 md:max-w-[50%] md:flex-nowrap md:shrink md:overflow-hidden"
                  data-testid="task-tags"
                >
                  {visibleTags.map((tag) => (
                    <TagPill
                      key={tag}
                      tag={tag}
                      className="min-w-0"
                      onClick={isDone ? undefined : () => onTagClick(tag)}
                    />
                  ))}
                  {hiddenTagCount > 0 && (
                    <span
                      className="shrink-0 text-[11px] font-medium text-faint"
                      title={task.tags
                        .slice(MAX_VISIBLE_TAGS)
                        .map((tag) => `#${tag}`)
                        .join(' ')}
                    >
                      +{hiddenTagCount}
                    </span>
                  )}
                </span>
              ) : null;

            const descriptionControl = hasDescription ? (
              <span
                className={cn(
                  'inline-flex shrink-0 items-center text-faint',
                  !overflowLayout && 'mt-[5px] md:mt-0',
                )}
                title="Has a description"
                data-testid="task-description-indicator"
              >
                <AlignLeft size={12} aria-hidden="true" />
                <span className="sr-only">Has a description</span>
              </span>
            ) : null;

            if (overflowLayout) {
              const meta =
                dateControl || repeatControl || subtaskIcon || tagsControl || descriptionControl;
              return (
                <>
                  {titleControl}
                  {meta && (
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      {dateControl}
                      {repeatControl}
                      {subtaskIcon}
                      {tagsControl}
                      {descriptionControl}
                    </div>
                  )}
                </>
              );
            }

            return (
              <>
                {dateControl}
                {repeatControl}
                <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-2 gap-y-1 md:contents">
                  {subtaskIcon}
                  {titleControl}
                  {tagsControl}
                  {descriptionControl}
                </div>
              </>
            );
          })()}
        </div>

        <div className="-mr-1 flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={() => onQuickDelete(task)}
          aria-label={`Quick delete task "${task.title}"`}
          title="Delete task"
          data-testid="quick-delete-task"
          data-task-id={task.id}
          className="icon-btn h-7 w-7 text-faint opacity-0 transition-opacity hover:bg-danger-soft hover:text-danger focus-visible:opacity-100 group-hover/row:opacity-100 max-md:opacity-100"
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              className="icon-btn h-7 w-7 opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100"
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
              <DropdownMenu.Item className="menu-item" onSelect={() => onToggle(task)}>
                {task.status === 'done' ? (
                  <RotateCcw size={15} className="text-muted" aria-hidden="true" />
                ) : task.status === 'doing' ? (
                  <Check size={15} className="text-muted" aria-hidden="true" />
                ) : (
                  <Play size={15} className="text-muted" aria-hidden="true" />
                )}
                {statusMenuLabel(task.status, isHabitTask(task, allTasks))}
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
      </div>

      {openSubtasks.length > 0 && (
        <ul
          className="mt-2 ml-[31px] space-y-2"
          aria-label={`Open subtasks for ${task.title}`}
        >
          {openSubtasks.map((subtask) => (
            <SubtaskItem
              key={subtask.id}
              task={subtask}
              allTasks={allTasks}
              today={today}
              onOpen={onOpen}
              onAddSubtask={onAddSubtask}
              onToggle={onToggle}
              onRequestDelete={onRequestDelete}
              onQuickDelete={onQuickDelete}
              draggedTaskId={draggedTaskId}
              dropTarget={dropTarget}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              onDragHover={onDragHover}
              onDragCancel={onDragCancel}
              onDropTask={onDropTask}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
