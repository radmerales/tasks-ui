import { CalendarDays, GripVertical } from 'lucide-react';
import { useCallback, useMemo, useState, type DragEvent } from 'react';
import { cn } from '../lib/cn';
import {
  formatDayNumber,
  formatDueLabel,
  formatWeekdayDate,
  formatWeekdayShort,
  getNextDays,
} from '../lib/dates';
import { getOpenSubtasks } from '../lib/hierarchy';
import { getBacklogTasks, getTasksForView } from '../lib/selectors';
import type { AppData, Task, TaskDropPosition } from '../types';
import { SubtaskIcon } from './SubtaskIcon';
import { TagPill } from './TagPill';
import { TaskStatusButton } from './TaskStatusButton';

interface WeekBoardProps {
  data: AppData;
  today: string;
  onOpenTask: (task: Task) => void;
  onToggleTask: (task: Task, reverse?: boolean) => void;
  onTagClick: (tag: string) => void;
  onMoveTask: (taskId: string, targetId: string, position: TaskDropPosition) => void;
  onMoveTaskToDate: (
    taskId: string,
    dueDate: string | null,
    targetId?: string | null,
    position?: TaskDropPosition,
  ) => void;
}

type WeekDropTarget =
  | { kind: 'card'; taskId: string; position: 'before' | 'after' }
  | { kind: 'column'; date: string | null }
  | null;

const MAX_VISIBLE_TAGS = 3;

interface WeekSubtaskItemProps {
  task: Task;
  allTasks: Task[];
  today: string;
  onOpen: (task: Task) => void;
  onToggle: (task: Task, reverse?: boolean) => void;
}

function WeekSubtaskItem({
  task,
  allTasks,
  today,
  onOpen,
  onToggle,
}: WeekSubtaskItemProps) {
  const children = getOpenSubtasks(allTasks, task.id);
  const dueDate = task.dueDate;
  const dateTone =
    dueDate !== null && dueDate < today
      ? 'text-danger'
      : dueDate === today
        ? 'text-today'
        : 'text-upcoming';

  return (
    <li data-testid="subtask-row" data-task-id={task.id} data-status={task.status}>
      <div className="flex items-start gap-1.5">
        <TaskStatusButton
          small
          status={task.status}
          taskTitle={task.title}
          onToggle={(reverse) => onToggle(task, reverse)}
          testId="subtask-status"
          className="mt-px"
        />
        <SubtaskIcon size={10} className="mt-[3px]" />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onOpen(task);
            }}
            title={task.title}
            className={cn(
              'line-clamp-2 block w-full text-left text-[11px] leading-[15px] font-normal break-words outline-none',
              task.status === 'done' ? 'text-faint line-through' : 'text-muted hover:text-ink',
            )}
            data-testid="subtask-title"
          >
            {task.title}
          </button>
          {dueDate !== null && (
            <span
              className={cn(
                'mt-0.5 inline-flex items-center gap-1 text-[10px] leading-4 font-medium',
                task.status === 'done' ? 'text-faint' : dateTone,
              )}
              title={`Due ${formatDueLabel(dueDate, today)}`}
              data-testid="subtask-due-date"
              data-due-date={dueDate}
            >
              <CalendarDays size={10} aria-hidden="true" />
              {formatDueLabel(dueDate, today)}
            </span>
          )}
        </div>
      </div>
      {children.length > 0 && (
        <ul
          className="mt-1 ml-2.5 space-y-1"
          aria-label={`Open subtasks for ${task.title}`}
        >
          {children.map((child) => (
            <WeekSubtaskItem
              key={child.id}
              task={child}
              allTasks={allTasks}
              today={today}
              onOpen={onOpen}
              onToggle={onToggle}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

interface WeekTaskCardProps {
  task: Task;
  allTasks: Task[];
  today: string;
  columnDate: string | null;
  draggedTaskId: string | null;
  activeDrop: 'before' | 'after' | null;
  onOpen: (task: Task) => void;
  onToggle: (task: Task, reverse?: boolean) => void;
  onTagClick: (tag: string) => void;
  onDragStartCard: (taskId: string) => void;
  onDragEndCard: () => void;
  onDragOverCard: (
    event: DragEvent<HTMLElement>,
    task: Task,
    position: 'before' | 'after',
  ) => void;
  onDragLeaveCard: (event: DragEvent<HTMLElement>, taskId: string) => void;
  onDropCard: (
    event: DragEvent<HTMLElement>,
    task: Task,
    position: 'before' | 'after',
  ) => void;
}

function WeekTaskCard({
  task,
  allTasks,
  today,
  columnDate,
  draggedTaskId,
  activeDrop,
  onOpen,
  onToggle,
  onTagClick,
  onDragStartCard,
  onDragEndCard,
  onDragOverCard,
  onDragLeaveCard,
  onDropCard,
}: WeekTaskCardProps) {
  const openSubtasks = getOpenSubtasks(allTasks, task.id);
  const visibleTags = task.tags.slice(0, MAX_VISIBLE_TAGS);
  const hiddenTagCount = task.tags.length - visibleTags.length;
  const isDragging = draggedTaskId === task.id;

  function handleDragStart(event: DragEvent<HTMLElement>) {
    event.stopPropagation();
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', task.id);
    const card = event.currentTarget.closest('[data-drag-row]');
    if (card) event.dataTransfer.setDragImage(card, 20, 16);
    onDragStartCard(task.id);
  }

  function dropPosition(event: DragEvent<HTMLElement>): 'before' | 'after' {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
  }

  function handleDragOver(event: DragEvent<HTMLElement>) {
    if (!draggedTaskId) return;
    event.preventDefault();
    event.stopPropagation();
    if (draggedTaskId === task.id) {
      event.dataTransfer.dropEffect = 'none';
      return;
    }
    event.dataTransfer.dropEffect = 'move';
    onDragOverCard(event, task, dropPosition(event));
  }

  function handleDragLeave(event: DragEvent<HTMLElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    onDragLeaveCard(event, task.id);
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    if (!draggedTaskId) return;
    event.preventDefault();
    event.stopPropagation();
    if (draggedTaskId === task.id) return;
    onDropCard(event, task, dropPosition(event));
  }

  return (
    <article
      draggable
      data-testid="week-task-card"
      data-task-id={task.id}
      data-due-date={columnDate ?? undefined}
      data-status={task.status}
      data-completed="false"
      data-dragging={isDragging ? 'true' : undefined}
      data-drag-row
      onDragStart={handleDragStart}
      onDragEnd={onDragEndCard}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onClick={() => onOpen(task)}
      className={cn(
        'group/card relative cursor-pointer rounded-lg border border-line bg-canvas p-1.5 shadow-soft transition-[border-color,box-shadow,opacity] hover:border-line-strong hover:shadow-card',
        isDragging && 'opacity-45',
        activeDrop && 'border-accent/40',
      )}
    >
      {activeDrop === 'before' && (
        <span
          data-testid="drop-indicator"
          data-drop-position="before"
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -top-1.5 h-0.5 rounded-full bg-accent"
        />
      )}
      {activeDrop === 'after' && (
        <span
          data-testid="drop-indicator"
          data-drop-position="after"
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -bottom-1.5 h-0.5 rounded-full bg-accent"
        />
      )}

      <div className="flex items-start gap-1.5">
        <TaskStatusButton
          small
          status={task.status}
          taskTitle={task.title}
          onToggle={(reverse) => onToggle(task, reverse)}
        />
        {task.parentId !== null && <SubtaskIcon size={11} className="mt-[2px]" />}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onOpen(task);
          }}
          title={task.title}
          className={cn(
            'line-clamp-2 min-w-0 flex-1 text-left text-[12px] leading-[16px] font-medium break-words outline-none',
            task.status === 'done' ? 'text-faint line-through' : 'text-ink',
          )}
          data-testid="task-title"
        >
          {task.title}
        </button>
      </div>

      <button
        type="button"
        draggable
        tabIndex={-1}
        aria-label={`Drag to move "${task.title}"`}
        title="Drag to move between days or backlog"
        data-testid="drag-handle"
        data-task-id={task.id}
        onDragStart={handleDragStart}
        onDragEnd={onDragEndCard}
        onClick={(event) => event.stopPropagation()}
        className="absolute top-1 right-1 hidden h-5 w-5 cursor-grab items-center justify-center rounded border-0 bg-canvas/95 p-0 text-faint opacity-0 shadow-soft transition-opacity hover:bg-hover hover:text-muted focus-visible:opacity-100 active:cursor-grabbing group-hover/card:opacity-100 md:inline-flex max-md:opacity-100"
      >
        <GripVertical size={13} aria-hidden="true" />
      </button>

      {visibleTags.length > 0 && (
        <div
          className="mt-1.5 ml-[23px] flex flex-wrap items-center gap-1"
          data-testid="task-tags"
        >
          {visibleTags.map((tag) => (
            <TagPill key={tag} tag={tag} onClick={() => onTagClick(tag)} />
          ))}
          {hiddenTagCount > 0 && (
            <span
              className="text-[10px] font-medium text-faint"
              title={task.tags
                .slice(MAX_VISIBLE_TAGS)
                .map((tag) => `#${tag}`)
                .join(' ')}
            >
              +{hiddenTagCount}
            </span>
          )}
        </div>
      )}

      {openSubtasks.length > 0 && (
        <ul
          className="mt-2 ml-[23px] space-y-1"
          aria-label={`Open subtasks for ${task.title}`}
        >
          {openSubtasks.map((subtask) => (
            <WeekSubtaskItem
              key={subtask.id}
              task={subtask}
              allTasks={allTasks}
              today={today}
              onOpen={onOpen}
              onToggle={onToggle}
            />
          ))}
        </ul>
      )}
    </article>
  );
}

export function WeekBoard({
  data,
  today,
  onOpenTask,
  onToggleTask,
  onTagClick,
  onMoveTask,
  onMoveTaskToDate,
}: WeekBoardProps) {
  const weekDates = useMemo(() => getNextDays(today, 3), [today]);
  const weekTasks = useMemo(
    () => getTasksForView(data, { kind: 'week' }, today),
    [data, today],
  );
  const backlogTasks = useMemo(() => getBacklogTasks(data), [data]);
  const tasksByDate = useMemo(() => {
    const grouped = new Map<string, Task[]>(weekDates.map((date) => [date, []]));
    for (const task of weekTasks) {
      if (!task.dueDate) continue;
      grouped.get(task.dueDate)?.push(task);
    }
    return grouped;
  }, [weekDates, weekTasks]);

  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<WeekDropTarget>(null);

  const handleDragStartCard = useCallback((taskId: string) => {
    setDraggedTaskId(taskId);
    setDropTarget(null);
  }, []);

  const handleDragEndCard = useCallback(() => {
    setDraggedTaskId(null);
    setDropTarget(null);
  }, []);

  const handleDragOverCard = useCallback(
    (_event: DragEvent<HTMLElement>, task: Task, position: 'before' | 'after') => {
      if (draggedTaskId === task.id) return;
      setDropTarget((current) =>
        current?.kind === 'card' &&
        current.taskId === task.id &&
        current.position === position
          ? current
          : { kind: 'card', taskId: task.id, position },
      );
    },
    [draggedTaskId],
  );

  const handleDragLeaveCard = useCallback(
    (event: DragEvent<HTMLElement>, taskId: string) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      setDropTarget((current) =>
        current?.kind === 'card' && current.taskId === taskId ? null : current,
      );
    },
    [],
  );

  const handleDropCard = useCallback(
    (event: DragEvent<HTMLElement>, task: Task, position: 'before' | 'after') => {
      if (!draggedTaskId || draggedTaskId === task.id) return;
      event.preventDefault();
      event.stopPropagation();
      setDraggedTaskId(null);
      setDropTarget(null);
      const source = data.tasks.find((entry) => entry.id === draggedTaskId);
      if (!source || source.status === 'done') return;
      const columnDate = task.dueDate;
      if (source.parentId !== null) {
        onMoveTaskToDate(draggedTaskId, columnDate, null, 'after');
      } else if (source.dueDate === columnDate) {
        onMoveTask(draggedTaskId, task.id, position);
      } else {
        onMoveTaskToDate(
          draggedTaskId,
          columnDate,
          task.parentId === null ? task.id : null,
          position,
        );
      }
    },
    [data.tasks, draggedTaskId, onMoveTask, onMoveTaskToDate],
  );

  function handleColumnDragOver(event: DragEvent<HTMLElement>, date: string | null) {
    if (!draggedTaskId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTarget((current) =>
      current?.kind === 'column' && current.date === date
        ? current
        : { kind: 'column', date },
    );
  }

  function handleColumnDragLeave(event: DragEvent<HTMLElement>, date: string | null) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDropTarget((current) =>
      current?.kind === 'column' && current.date === date ? null : current,
    );
  }

  function handleColumnDrop(event: DragEvent<HTMLElement>, date: string | null) {
    if (!draggedTaskId) return;
    event.preventDefault();
    const taskId = draggedTaskId;
    setDraggedTaskId(null);
    setDropTarget(null);
    const source = data.tasks.find((entry) => entry.id === taskId);
    if (!source || source.status === 'done') return;
    onMoveTaskToDate(taskId, date, null, 'after');
  }

  const columns = [
    {
      key: 'backlog',
      kind: 'backlog' as const,
      date: null as string | null,
      tasks: backlogTasks,
      isToday: false,
    },
    ...weekDates.map((date) => ({
      key: date,
      kind: 'day' as const,
      date: date as string | null,
      tasks: tasksByDate.get(date) ?? [],
      isToday: date === today,
    })),
  ];

  return (
    <div
      className="week-board-scroll snap-x snap-mandatory overflow-x-auto overscroll-x-contain pb-2"
      data-testid="week-view"
    >
      <div className="week-board-track">
        {columns.map((column) => {
          const isToday = column.isToday;
          const isColumnDrop =
            dropTarget?.kind === 'column' && dropTarget.date === column.date;
          const columnLabel =
            column.kind === 'backlog'
              ? 'Backlog tasks'
              : formatWeekdayDate(column.date as string);

          return (
            <section
              key={column.key}
              aria-label={columnLabel}
              data-testid={
                column.kind === 'backlog' ? 'week-backlog-column' : 'week-day-column'
              }
              data-date={column.date ?? undefined}
              data-today={isToday ? 'true' : undefined}
              onDragOver={(event) => handleColumnDragOver(event, column.date)}
              onDragLeave={(event) => handleColumnDragLeave(event, column.date)}
              onDrop={(event) => handleColumnDrop(event, column.date)}
              className={cn(
                'week-board-column flex min-h-[440px] flex-col rounded-xl border p-1 transition-colors',
                isToday
                  ? 'border-accent/25 bg-accent-softer/70'
                  : 'border-line bg-sidebar/70',
                isColumnDrop && 'border-accent/50 bg-accent-soft ring-2 ring-accent/25',
              )}
            >
              <header className="mb-2 flex items-center justify-between gap-1 px-0.5 pt-0.5">
                {column.kind === 'backlog' ? (
                  <>
                    <h2 className="min-w-0 truncate text-[12px] font-semibold text-muted">
                      Backlog tasks
                    </h2>
                    <span className="shrink-0 text-[10.5px] font-medium tabular-nums text-faint">
                      {column.tasks.length}
                    </span>
                  </>
                ) : (
                  <>
                    <h2
                      className={cn(
                        'flex min-w-0 items-center gap-1 text-[12px] font-semibold',
                        isToday ? 'text-accent' : 'text-muted',
                      )}
                    >
                      <span className="sr-only">{columnLabel}</span>
                      <span
                        aria-hidden="true"
                        className="text-[10.5px] font-semibold tracking-[0.04em] uppercase"
                      >
                        {formatWeekdayShort(column.date as string)}
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          'flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1 text-[12px] font-semibold tabular-nums',
                          isToday ? 'bg-accent text-white' : 'text-ink',
                        )}
                      >
                        {formatDayNumber(column.date as string)}
                      </span>
                    </h2>
                    {isToday && (
                      <span className="shrink-0 text-[9.5px] font-semibold tracking-[0.04em] text-accent uppercase">
                        Today
                      </span>
                    )}
                  </>
                )}
              </header>

              <div className="flex min-h-0 flex-1 flex-col gap-1.5">
                {column.tasks.map((task) => {
                  const activeDrop =
                    dropTarget?.kind === 'card' && dropTarget.taskId === task.id
                      ? dropTarget.position
                      : null;
                  return (
                    <WeekTaskCard
                      key={task.id}
                      task={task}
                      allTasks={data.tasks}
                      today={today}
                      columnDate={column.date}
                      draggedTaskId={draggedTaskId}
                      activeDrop={activeDrop}
                      onOpen={onOpenTask}
                      onToggle={onToggleTask}
                      onTagClick={onTagClick}
                      onDragStartCard={handleDragStartCard}
                      onDragEndCard={handleDragEndCard}
                      onDragOverCard={handleDragOverCard}
                      onDragLeaveCard={handleDragLeaveCard}
                      onDropCard={handleDropCard}
                    />
                  );
                })}
                {column.tasks.length === 0 && draggedTaskId && (
                  <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-line-strong px-1 text-center text-[10.5px] leading-4 text-faint">
                    Drop here
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
