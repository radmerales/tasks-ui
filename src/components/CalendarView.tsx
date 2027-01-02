import { CalendarDays, Check, Plus, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { cn } from '../lib/cn';
import {
  addDays,
  daysBetween,
  formatDayNumber,
  formatFullDate,
  formatShortDate,
  formatWeekdayDate,
  getMonthGridDates,
  startOfMonth,
} from '../lib/dates';
import { isHabitTask } from '../lib/habits';
import { useTasks } from '../lib/store';
import {
  collectTagSuggestions,
  filterTagSuggestions,
  getActiveTagQuery,
} from '../lib/quick-add';
import { parseQuickAdd, tagColorIndex } from '../lib/tags';
import {
  statusActionLabel,
  statusLabel,
  statusPreviousActionLabel,
} from '../lib/task-status';
import type { AppData, Task, TaskDropPosition } from '../types';
import { useContextMenu, type ContextMenuEntry } from './ContextMenu';
import { useTaskContextMenu } from './TaskContextMenu';

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const BAR_TOP = 34;
const BAR_SLOT_HEIGHT = 24;
const BAR_HEIGHT = 22;
const DRAFT_TASK_ID = '__calendar_draft__';

interface CalendarViewProps {
  data: AppData;
  today: string;
  monthCursor: string;
  onMonthChange: (month: string) => void;
  onOpenTask: (task: Task) => void;
  onAddSubtask: (task: Task) => void;
  onToggleTask: (task: Task, reverse?: boolean) => void;
  onRequestDeleteTask: (task: Task) => void;
  onMoveTask: (taskId: string, targetId: string, position: TaskDropPosition) => void;
  onMoveTaskToDate: (
    taskId: string,
    dueDate: string | null,
    targetId?: string | null,
    position?: TaskDropPosition,
  ) => void;
}

type CalendarDropTarget =
  | { kind: 'task'; taskId: string; date: string; position: 'before' | 'after' }
  | { kind: 'day'; date: string }
  | null;

type ResizeEdge = 'start' | 'end';

interface ResizePreview {
  taskId: string;
  dueDate: string;
  endDate: string | null;
}

interface TaskSegment {
  task: Task;
  weekIndex: number;
  startCol: number;
  endCol: number;
  lane: number;
  continuesLeft: boolean;
  continuesRight: boolean;
}

function effectiveEndDate(task: Task): string | null {
  if (task.dueDate === null) return null;
  if (task.endDate === null || task.endDate < task.dueDate) return task.dueDate;
  return task.endDate;
}

/** Maps a dragged edge to the resulting inclusive start/end range. */
function rangeForResize(
  task: Task,
  edge: ResizeEdge,
  targetDate: string,
): { dueDate: string; endDate: string | null } {
  const start = task.dueDate as string;
  const end = effectiveEndDate(task) ?? start;

  if (edge === 'start') {
    if (targetDate >= end) {
      if (targetDate === end && task.endDate !== null && task.endDate > start) {
        return { dueDate: end, endDate: null };
      }
      return { dueDate: start, endDate: task.endDate };
    }
    if (targetDate === start) {
      return { dueDate: start, endDate: task.endDate };
    }
    if (task.endDate !== null && task.endDate > start) {
      return { dueDate: targetDate, endDate: task.endDate };
    }
    return { dueDate: targetDate, endDate: start };
  }

  if (targetDate <= start) {
    return { dueDate: start, endDate: null };
  }
  return { dueDate: start, endDate: targetDate };
}

interface CalendarTaskBarProps {
  task: Task;
  allTasks: Task[];
  today: string;
  colorIndex: number | null;
  draggedTaskId: string | null;
  activeDrop: 'before' | 'after' | null;
  isResizing: boolean;
  continuesLeft: boolean;
  continuesRight: boolean;
  showStartHandle: boolean;
  showEndHandle: boolean;
  onOpen: (task: Task) => void;
  onAddSubtask: (task: Task) => void;
  onToggle: (task: Task, reverse?: boolean) => void;
  onRequestDelete: (task: Task) => void;
  onDragStartBar: (event: DragEvent<HTMLElement>, task: Task) => void;
  onDragEndBar: () => void;
  onDragOverBar: (
    event: DragEvent<HTMLElement>,
    task: Task,
    position: 'before' | 'after',
  ) => void;
  onDragLeaveBar: (event: DragEvent<HTMLElement>, task: Task) => void;
  onDropBar: (
    event: DragEvent<HTMLElement>,
    task: Task,
    position: 'before' | 'after',
  ) => void;
  onResizeStart: (
    event: ReactPointerEvent<HTMLButtonElement>,
    task: Task,
    edge: ResizeEdge,
  ) => void;
  onResizeKey: (task: Task, edge: ResizeEdge, delta: number) => void;
}

function CalendarTaskBar({
  task,
  allTasks,
  today,
  colorIndex,
  draggedTaskId,
  activeDrop,
  isResizing,
  continuesLeft,
  continuesRight,
  showStartHandle,
  showEndHandle,
  onOpen,
  onAddSubtask,
  onToggle,
  onRequestDelete,
  onDragStartBar,
  onDragEndBar,
  onDragOverBar,
  onDragLeaveBar,
  onDropBar,
  onResizeStart,
  onResizeKey,
}: CalendarTaskBarProps) {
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
  const isDragging = draggedTaskId === task.id;
  const toneClass =
    colorIndex === null
      ? 'tag-tone-none cal-tone-none'
      : `tag-tone-${colorIndex} cal-tone-${colorIndex}`;
  const habit = isHabitTask(task, allTasks);
  const nextLabel = statusActionLabel(task.status, habit);
  const previousLabel = statusPreviousActionLabel(task.status, habit);

  function dropPosition(event: DragEvent<HTMLElement>): 'before' | 'after' {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
  }

  function handleEdgeKeyDown(
    event: ReactKeyboardEvent<HTMLButtonElement>,
    edge: ResizeEdge,
  ) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    onResizeKey(task, edge, event.key === 'ArrowLeft' ? -1 : 1);
  }

  return (
    <article
      draggable={!isDone}
      data-testid="calendar-task"
      data-task-id={task.id}
      data-date={task.dueDate ?? undefined}
      data-end-date={task.endDate ?? undefined}
      data-status={task.status}
      data-color-index={colorIndex ?? 'none'}
      data-continues-left={continuesLeft ? 'true' : undefined}
      data-continues-right={continuesRight ? 'true' : undefined}
      data-dragging={isDragging ? 'true' : undefined}
      data-resizing={isResizing ? 'true' : undefined}
      onDragStart={(event) => onDragStartBar(event, task)}
      onDragEnd={onDragEndBar}
      onDragOver={(event) => {
        if (!draggedTaskId) return;
        event.preventDefault();
        event.stopPropagation();
        if (draggedTaskId === task.id) {
          event.dataTransfer.dropEffect = 'none';
          return;
        }
        event.dataTransfer.dropEffect = 'move';
        onDragOverBar(event, task, dropPosition(event));
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        onDragLeaveBar(event, task);
      }}
      onDrop={(event) => {
        if (!draggedTaskId) return;
        event.preventDefault();
        event.stopPropagation();
        if (draggedTaskId === task.id) return;
        onDropBar(event, task, dropPosition(event));
      }}
      onClick={() => onOpen(task)}
      onContextMenu={onContextMenu}
      title={
        isDone
          ? task.title
          : `${task.title} — drag to move, or drag an edge to change the date range`
      }
      className={cn(
        'calendar-task group/chip pointer-events-auto relative flex h-full min-w-0 items-center gap-1 px-1.5 text-left transition-[opacity,box-shadow]',
        toneClass,
        !continuesLeft && 'rounded-l-md',
        !continuesRight && 'rounded-r-md',
        !isDone && 'cursor-grab active:cursor-grabbing',
        isDone && 'cursor-pointer',
        isDragging && 'opacity-45',
        activeDrop && 'shadow-soft',
        isResizing && 'shadow-soft ring-1 ring-[var(--cal-color)]',
      )}
    >
      {activeDrop === 'before' && (
        <span
          data-testid="calendar-drop-indicator"
          data-drop-position="before"
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -top-[2px] h-0.5 rounded-full bg-accent"
        />
      )}
      {activeDrop === 'after' && (
        <span
          data-testid="calendar-drop-indicator"
          data-drop-position="after"
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -bottom-[2px] h-0.5 rounded-full bg-accent"
        />
      )}

      {showStartHandle && (
        <button
          type="button"
          draggable={false}
          aria-label={`Adjust start date for "${task.title}"`}
          title="Drag to change start date (arrow keys nudge by one day)"
          data-testid="calendar-resize-start"
          onPointerDown={(event) => onResizeStart(event, task, 'start')}
          onKeyDown={(event) => handleEdgeKeyDown(event, 'start')}
          onClick={(event) => event.stopPropagation()}
          className="calendar-resize-handle absolute top-0 bottom-0 left-0 z-10 w-[7px] cursor-ew-resize bg-transparent opacity-0 outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        />
      )}

      <button
        type="button"
        aria-label={`Mark "${task.title}" as ${nextLabel}`}
        title={`${statusLabel(task.status, habit)} — click to mark as ${nextLabel}; Ctrl-click to mark as ${previousLabel}`}
        data-testid="calendar-task-status"
        data-status={task.status}
        onClick={(event) => {
          event.stopPropagation();
          onToggle(task, event.ctrlKey || event.metaKey);
        }}
        className="calendar-task-circle relative z-20 flex h-[13px] w-[13px] shrink-0 items-center justify-center rounded-full border transition-transform active:scale-90"
      >
        <Check
          size={9}
          strokeWidth={3.5}
          aria-hidden="true"
          className="calendar-task-check"
        />
      </button>

      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onOpen(task);
        }}
        data-testid="calendar-task-title"
        className="calendar-task-title min-w-0 flex-1 truncate text-left text-[11px] leading-none font-medium outline-none"
      >
        {task.title}
      </button>

      {menu}

      {showEndHandle && (
        <button
          type="button"
          draggable={false}
          aria-label={`Adjust end date for "${task.title}"`}
          title="Drag to change end date (arrow keys nudge by one day)"
          data-testid="calendar-resize-end"
          onPointerDown={(event) => onResizeStart(event, task, 'end')}
          onKeyDown={(event) => handleEdgeKeyDown(event, 'end')}
          onClick={(event) => event.stopPropagation()}
          className="calendar-resize-handle absolute top-0 right-0 bottom-0 z-10 w-[7px] cursor-ew-resize bg-transparent opacity-0 outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        />
      )}
    </article>
  );
}

interface CalendarQuickAddAnchor {
  date: string;
  endDate: string | null;
  left: number;
  top: number;
}

interface CalendarDraft {
  dueDate: string;
  endDate: string | null;
  title: string;
  tags: string[];
}

interface CalendarQuickAddProps {
  anchor: CalendarQuickAddAnchor;
  tagColors: Record<string, number>;
  tasks: Task[];
  onPreviewChange: (title: string, tags: string[]) => void;
  onCreate: (draft: {
    title: string;
    tags: string[];
    dueDate: string;
    endDate: string | null;
  }) => void;
  onClose: () => void;
}

/** Finds a trailing #tag token anywhere in the single-line prompt input. */
function getTrailingTagContext(
  value: string,
): { query: string; tokenStart: number } | null {
  const match = /(^|\s)(\S*)$/u.exec(value);
  if (!match) return null;
  const token = match[2] ?? '';
  const query = getActiveTagQuery(token);
  if (query === null) return null;
  return { query, tokenStart: match.index + (match[1]?.length ?? 0) };
}

/** Small native-style task prompt anchored beside a clicked calendar day. */
function CalendarQuickAdd({
  anchor,
  tagColors,
  tasks,
  onPreviewChange,
  onCreate,
  onClose,
}: CalendarQuickAddProps) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);
  const parsed = useMemo(() => parseQuickAdd(value), [value]);
  const allTagSuggestions = useMemo(() => collectTagSuggestions(tasks), [tasks]);
  const tagContext = useMemo(() => getTrailingTagContext(value), [value]);
  const tagSuggestions = useMemo(
    () =>
      tagContext
        ? filterTagSuggestions(allTagSuggestions, tagContext.query)
        : [],
    [allTagSuggestions, tagContext],
  );
  const showSuggestions =
    tagContext !== null && !suggestionsDismissed && tagSuggestions.length > 0;
  const highlightedIndex = Math.min(
    activeIndex,
    Math.max(0, tagSuggestions.length - 1),
  );

  useEffect(() => {
    if (!showSuggestions) return;
    listboxRef.current
      ?.querySelector<HTMLElement>(`[data-suggestion-index="${highlightedIndex}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [highlightedIndex, showSuggestions]);

  function selectTag(tag: string) {
    if (!tagContext) return;
    const before = value.slice(0, tagContext.tokenStart);
    const nextValue = `${before}#${tag} `;
    setValue(nextValue);
    const preview = parseQuickAdd(nextValue);
    onPreviewChange(preview.title, preview.tags);
    setActiveIndex(0);
    setSuggestionsDismissed(false);
    setError(null);
    inputRef.current?.focus();
  }

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        onClose();
      }
    }
    function handleScroll() {
      onClose();
    }
    function handleResize() {
      onClose();
    }
    document.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [onClose]);

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;

    if (showSuggestions) {
      const count = tagSuggestions.length;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((highlightedIndex + 1) % count);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((highlightedIndex - 1 + count) % count);
        return;
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        setActiveIndex(
          event.shiftKey
            ? (highlightedIndex - 1 + count) % count
            : (highlightedIndex + 1) % count,
        );
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        const suggestion = tagSuggestions[highlightedIndex];
        if (suggestion) selectTag(suggestion.name);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setSuggestionsDismissed(true);
        return;
      }
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!parsed.title) {
      setError('Add a task title.');
      inputRef.current?.focus();
      return;
    }
    onCreate({
      title: parsed.title,
      tags: parsed.tags,
      dueDate: anchor.date,
      endDate: anchor.endDate,
    });
  }

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-label={
        anchor.endDate && anchor.endDate !== anchor.date
          ? `Add task from ${formatFullDate(anchor.date)} to ${formatFullDate(anchor.endDate)}`
          : `Add task on ${formatFullDate(anchor.date)}`
      }
      data-testid="calendar-quick-add"
      className="calendar-quick-add fixed z-[90] w-[286px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border border-line bg-canvas p-3 shadow-pop"
      style={{
        left: anchor.left,
        top: anchor.top,
        maxHeight: `calc(100dvh - ${anchor.top + 8}px)`,
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[11px] font-semibold tracking-[0.04em] text-faint uppercase">
          {anchor.endDate && anchor.endDate !== anchor.date
            ? `${formatShortDate(anchor.date, anchor.date)} – ${formatShortDate(anchor.endDate, anchor.date)}`
            : formatWeekdayDate(anchor.date)}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close task prompt"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-faint transition-colors hover:bg-hover hover:text-ink"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} noValidate>
        <input
          ref={inputRef}
          value={value}
          onChange={(event) => {
            const nextValue = event.target.value;
            setValue(nextValue);
            const preview = parseQuickAdd(nextValue);
            onPreviewChange(preview.title, preview.tags);
            setActiveIndex(0);
            setSuggestionsDismissed(false);
            if (error) setError(null);
          }}
          onKeyDown={handleInputKeyDown}
          placeholder="Add a task…"
          aria-label="Task title"
          aria-autocomplete="list"
          aria-expanded={showSuggestions}
          aria-controls={
            showSuggestions ? 'calendar-quick-add-tag-listbox' : undefined
          }
          aria-activedescendant={
            showSuggestions
              ? `calendar-quick-add-tag-option-${highlightedIndex}`
              : undefined
          }
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? 'calendar-quick-add-error' : undefined}
          autoComplete="off"
          className="text-field px-2.5 py-2 text-[13px]"
        />

        {showSuggestions && (
          <div
            ref={listboxRef}
            id="calendar-quick-add-tag-listbox"
            role="listbox"
            aria-label="Tag suggestions"
            data-testid="calendar-tag-suggestions"
            className="mt-1.5 max-h-[168px] overflow-y-auto rounded-lg border border-line bg-canvas p-1"
          >
            {tagSuggestions.map((tag, index) => {
              const highlighted = index === highlightedIndex;
              const colorIndex = tagColorIndex(tag.name, tagColors);
              return (
                <button
                  key={tag.name}
                  id={`calendar-quick-add-tag-option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={highlighted}
                  tabIndex={-1}
                  data-suggestion-index={index}
                  data-testid="calendar-tag-suggestion"
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectTag(tag.name)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors',
                    highlighted ? 'bg-accent-soft' : 'hover:bg-hover',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={`tag-tone-${colorIndex} inline-flex h-[20px] max-w-full items-center rounded-md px-1.5 text-[11px] leading-none font-medium`}
                    >
                      <span className="truncate">#{tag.name}</span>
                    </span>
                    <span className="shrink-0 text-[10.5px] text-faint">
                      {tag.openCount > 0 ? `${tag.openCount} open` : 'on done tasks'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {error && (
          <p
            id="calendar-quick-add-error"
            role="alert"
            className="mt-1.5 text-xs text-danger"
          >
            {error}
          </p>
        )}

        {parsed.tags.length > 0 && (
          <div
            className="mt-2 flex flex-wrap items-center gap-1"
            data-testid="calendar-quick-add-tags"
          >
            {parsed.tags.map((tag) => (
              <span
                key={tag}
                className={`tag-tone-${tagColorIndex(tag, tagColors)} inline-flex h-[20px] max-w-full items-center rounded-md px-1.5 text-[11px] leading-none font-medium`}
              >
                <span className="truncate">#{tag}</span>
              </span>
            ))}
          </div>
        )}

        <div className="mt-3 flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!parsed.title}
            data-testid="calendar-quick-add-submit"
            className="btn btn-primary h-8 px-3 text-xs"
          >
            Add task
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

export function CalendarView({
  data,
  today,
  monthCursor,
  onMonthChange,
  onOpenTask,
  onAddSubtask,
  onToggleTask,
  onRequestDeleteTask,
  onMoveTask,
  onMoveTaskToDate,
}: CalendarViewProps) {
  const { updateTask, addTask } = useTasks();
  const cellContextMenu = useContextMenu();
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<CalendarDropTarget>(null);
  const [resizePreview, setResizePreview] = useState<ResizePreview | null>(null);
  const [quickAddAnchor, setQuickAddAnchor] = useState<CalendarQuickAddAnchor | null>(
    null,
  );
  const [calendarDraft, setCalendarDraft] = useState<CalendarDraft | null>(null);
  const resizeSessionRef = useRef<{
    task: Task;
    edge: ResizeEdge;
    preview: ResizePreview;
  } | null>(null);
  const suppressOpenUntilRef = useRef(0);
  const weeksRef = useRef<HTMLDivElement>(null);
  const draftDragCleanupRef = useRef<(() => void) | null>(null);

  const gridDates = useMemo(() => getMonthGridDates(monthCursor), [monthCursor]);
  const monthKey = monthCursor.slice(0, 7);
  const weeks = useMemo(() => {
    const grouped: string[][] = [];
    for (let index = 0; index < gridDates.length; index += 7) {
      grouped.push(gridDates.slice(index, index + 7));
    }
    return grouped;
  }, [gridDates]);

  const effectiveTasks = useMemo(() => {
    let tasks = data.tasks;
    if (resizePreview) {
      tasks = tasks.map((task) =>
        task.id === resizePreview.taskId
          ? { ...task, dueDate: resizePreview.dueDate, endDate: resizePreview.endDate }
          : task,
      );
    }
    if (calendarDraft) {
      const now = new Date().toISOString();
      tasks = [
        ...tasks,
        {
          id: DRAFT_TASK_ID,
          title: calendarDraft.title || 'New task',
          description: '',
          tags: calendarDraft.tags,
          dueDate: calendarDraft.dueDate,
          endDate: calendarDraft.endDate,
          parentId: null,
          status: 'todo',
          completedAt: null,
          recurrence: null,
          createdAt: now,
          updatedAt: now,
          order: Number.MAX_SAFE_INTEGER,
        },
      ];
    }
    return tasks;
  }, [calendarDraft, data.tasks, resizePreview]);

  const segmentsByWeek = useMemo(() => {
    const result: TaskSegment[][] = weeks.map(() => []);
    const tasks = effectiveTasks.filter(
      (task): task is Task & { dueDate: string } =>
        task.parentId === null && task.dueDate !== null,
    );

    for (let weekIndex = 0; weekIndex < weeks.length; weekIndex += 1) {
      const week = weeks[weekIndex];
      const weekStart = week[0] as string;
      const weekEnd = week[6] as string;
      const segments: TaskSegment[] = [];

      for (const task of tasks) {
        const start = task.dueDate;
        const end = effectiveEndDate(task) ?? start;
        if (end < weekStart || start > weekEnd) continue;

        const segmentStart = start < weekStart ? weekStart : start;
        const segmentEnd = end > weekEnd ? weekEnd : end;
        const startCol = daysBetween(weekStart, segmentStart);
        const endCol = daysBetween(weekStart, segmentEnd);
        if (startCol < 0 || endCol > 6 || endCol < startCol) continue;

        segments.push({
          task,
          weekIndex,
          startCol,
          endCol,
          lane: 0,
          continuesLeft: start < segmentStart,
          continuesRight: end > segmentEnd,
        });
      }

      segments.sort(
        (a, b) =>
          a.startCol - b.startCol ||
          b.endCol - a.endCol ||
          b.task.order - a.task.order ||
          a.task.id.localeCompare(b.task.id),
      );

      const laneEnds: number[] = [];
      for (const segment of segments) {
        let lane = laneEnds.findIndex((endCol) => endCol < segment.startCol);
        if (lane === -1) {
          lane = laneEnds.length;
          laneEnds.push(segment.endCol);
        } else {
          laneEnds[lane] = segment.endCol;
        }
        segment.lane = lane;
      }
      result[weekIndex] = segments;
    }
    return result;
  }, [effectiveTasks, weeks]);

  const dateFromPoint = useCallback(
    (clientX: number, clientY: number): string | null => {
      const container = weeksRef.current;
      if (!container) return null;
      const weekEls = container.querySelectorAll<HTMLElement>(
        '[data-testid="calendar-week"]',
      );
      if (weekEls.length === 0) return null;

      let weekIndex = 0;
      let minDistance = Number.POSITIVE_INFINITY;
      for (let index = 0; index < weekEls.length; index += 1) {
        const rect = weekEls[index].getBoundingClientRect();
        if (clientY >= rect.top && clientY <= rect.bottom) {
          weekIndex = index;
          minDistance = 0;
          break;
        }
        const distance =
          clientY < rect.top ? rect.top - clientY : clientY - rect.bottom;
        if (distance < minDistance) {
          minDistance = distance;
          weekIndex = index;
        }
      }

      const rect = weekEls[weekIndex].getBoundingClientRect();
      if (rect.width <= 0) return null;
      const col = Math.min(
        6,
        Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * 7)),
      );
      return weeks[weekIndex]?.[col] ?? null;
    },
    [weeks],
  );

  const updateResizePreview = useCallback(
    (clientX: number, clientY: number) => {
      const session = resizeSessionRef.current;
      if (!session) return;
      const targetDate = dateFromPoint(clientX, clientY);
      if (!targetDate) return;

      const range = rangeForResize(session.task, session.edge, targetDate);
      const nextPreview: ResizePreview = {
        taskId: session.task.id,
        dueDate: range.dueDate,
        endDate: range.endDate,
      };
      session.preview = nextPreview;
      setResizePreview((current) =>
        current &&
        current.taskId === nextPreview.taskId &&
        current.dueDate === nextPreview.dueDate &&
        current.endDate === nextPreview.endDate
          ? current
          : nextPreview,
      );
    },
    [dateFromPoint],
  );

  const resizeCleanupRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      resizeCleanupRef.current?.();
      draftDragCleanupRef.current?.();
    },
    [],
  );

  useEffect(() => {
    setQuickAddAnchor(null);
    setCalendarDraft(null);
  }, [monthCursor]);

  const handleOpenTask = useCallback(
    (task: Task) => {
      // A resize can end over the bar and synthesize a click; don't open task details then.
      if (performance.now() < suppressOpenUntilRef.current) return;
      onOpenTask(task);
    },
    [onOpenTask],
  );

  function handleResizeStart(
    event: ReactPointerEvent<HTMLButtonElement>,
    task: Task,
    edge: ResizeEdge,
  ) {
    if (task.dueDate === null) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is a best-effort guard against the bar receiving the click.
    }
    resizeCleanupRef.current?.();

    const preview: ResizePreview = {
      taskId: task.id,
      dueDate: task.dueDate,
      endDate: task.endDate,
    };
    const session = { task, edge, preview };
    resizeSessionRef.current = session;
    setResizePreview(preview);

    const previousUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    let finished = false;

    function handlePointerMove(moveEvent: PointerEvent) {
      updateResizePreview(moveEvent.clientX, moveEvent.clientY);
    }

    function cleanup(commit: boolean) {
      if (finished) return;
      finished = true;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      document.body.style.userSelect = previousUserSelect;
      resizeCleanupRef.current = null;
      resizeSessionRef.current = null;
      suppressOpenUntilRef.current = performance.now() + 50;
      window.setTimeout(() => {
        suppressOpenUntilRef.current = 0;
      }, 0);
      setResizePreview(null);
      if (!commit) return;
      const next = session.preview;
      if (next.dueDate === session.task.dueDate && next.endDate === session.task.endDate) {
        return;
      }
      updateTask(session.task.id, {
        dueDate: next.dueDate,
        endDate: next.endDate,
      });
    }

    function handlePointerUp() {
      cleanup(true);
    }

    function handlePointerCancel() {
      cleanup(false);
    }

    resizeCleanupRef.current = () => cleanup(false);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
  }

  function handleResizeKey(task: Task, edge: ResizeEdge, delta: number) {
    if (task.dueDate === null) return;
    const currentEdgeDate =
      edge === 'start' ? task.dueDate : (effectiveEndDate(task) ?? task.dueDate);
    const range = rangeForResize(task, edge, addDays(currentEdgeDate, delta));
    if (range.dueDate === task.dueDate && range.endDate === task.endDate) return;
    updateTask(task.id, { dueDate: range.dueDate, endDate: range.endDate });
  }

  const handleDragStartBar = useCallback(
    (event: DragEvent<HTMLElement>, task: Task) => {
      if (task.status === 'done') return;
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', task.id);
      setDraggedTaskId(task.id);
      setDropTarget(null);
    },
    [],
  );

  const handleDragEndBar = useCallback(() => {
    setDraggedTaskId(null);
    setDropTarget(null);
    suppressOpenUntilRef.current = performance.now() + 50;
    window.setTimeout(() => {
      suppressOpenUntilRef.current = 0;
    }, 0);
  }, []);

  const handleDragOverBar = useCallback(
    (
      _event: DragEvent<HTMLElement>,
      task: Task,
      position: 'before' | 'after',
    ) => {
      if (!task.dueDate || draggedTaskId === task.id) return;
      if (task.status === 'done') {
        setDropTarget((current) =>
          current?.kind === 'day' && current.date === task.dueDate
            ? current
            : { kind: 'day', date: task.dueDate as string },
        );
        return;
      }
      setDropTarget((current) =>
        current?.kind === 'task' &&
        current.taskId === task.id &&
        current.position === position
          ? current
          : { kind: 'task', taskId: task.id, date: task.dueDate as string, position },
      );
    },
    [draggedTaskId],
  );

  const handleDragLeaveBar = useCallback(
    (event: DragEvent<HTMLElement>, task: Task) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      setDropTarget((current) =>
        current?.kind === 'task' && current.taskId === task.id ? null : current,
      );
    },
    [],
  );

  const handleDropBar = useCallback(
    (event: DragEvent<HTMLElement>, task: Task, position: 'before' | 'after') => {
      if (!draggedTaskId || draggedTaskId === task.id || !task.dueDate) return;
      event.preventDefault();
      event.stopPropagation();
      const taskId = draggedTaskId;
      const date = task.dueDate;
      setDraggedTaskId(null);
      setDropTarget(null);
      const source = data.tasks.find((entry) => entry.id === taskId);
      if (!source || source.status === 'done') return;

      if (task.status === 'done') {
        if (source.dueDate !== date) onMoveTaskToDate(taskId, date, null, 'after');
        return;
      }

      if (source.dueDate === date) {
        onMoveTask(taskId, task.id, position);
      } else {
        onMoveTaskToDate(taskId, date, task.id, position);
      }
    },
    [data.tasks, draggedTaskId, onMoveTask, onMoveTaskToDate],
  );

  function openQuickAddForDate(
    date: string,
    endDate: string | null,
    cell: HTMLElement,
  ) {
    if (performance.now() < suppressOpenUntilRef.current) return;
    const rect = cell.getBoundingClientRect();
    const popupWidth = Math.min(286, window.innerWidth - 16);
    // Leave room for the prompt plus an open tag-suggestion list.
    const popupMaxHeight = 320;
    let left = rect.left + 6;
    if (left + popupWidth > window.innerWidth - 8) {
      left = window.innerWidth - popupWidth - 8;
    }
    left = Math.max(8, left);
    const top = Math.max(
      8,
      Math.min(rect.top + 28, window.innerHeight - popupMaxHeight - 8),
    );
    setQuickAddAnchor({ date, endDate, left, top });
  }

  function closeQuickAdd() {
    setQuickAddAnchor(null);
    setCalendarDraft(null);
  }

  const handleDraftPreviewChange = useCallback((title: string, tags: string[]) => {
    setCalendarDraft((current) =>
      current ? { ...current, title, tags } : current,
    );
  }, []);

  function handleQuickAddCreate(draft: {
    title: string;
    tags: string[];
    dueDate: string;
    endDate: string | null;
  }) {
    const created = addTask(draft);
    if (created) {
      closeQuickAdd();
    }
  }

  function openQuickAddForEmptyDate(date: string, cell: HTMLElement) {
    setCalendarDraft({ dueDate: date, endDate: null, title: '', tags: [] });
    openQuickAddForDate(date, null, cell);
  }

  function handleCellPointerDown(
    event: ReactPointerEvent<HTMLDivElement>,
    date: string,
  ) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (performance.now() < suppressOpenUntilRef.current) return;
    event.preventDefault();
    draftDragCleanupRef.current?.();

    const startX = event.clientX;
    const startY = event.clientY;
    const startCell = event.currentTarget;
    let lastPointerDate = date;
    let currentDraft: CalendarDraft = {
      dueDate: date,
      endDate: null,
      title: '',
      tags: [],
    };
    setQuickAddAnchor(null);
    setCalendarDraft(currentDraft);

    const previousUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    let finished = false;

    function handlePointerMove(moveEvent: PointerEvent) {
      const targetDate = dateFromPoint(moveEvent.clientX, moveEvent.clientY);
      if (targetDate) lastPointerDate = targetDate;
      if (
        Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 3 &&
        (!targetDate || targetDate === date)
      ) {
        return;
      }
      if (!targetDate) return;
      const [rangeStart, rangeEnd] =
        date <= targetDate ? [date, targetDate] : [targetDate, date];
      currentDraft = {
        dueDate: rangeStart,
        endDate: rangeStart === rangeEnd ? null : rangeEnd,
        title: '',
        tags: [],
      };
      setCalendarDraft(currentDraft);
    }

    function cleanup(openPrompt: boolean) {
      if (finished) return;
      finished = true;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      document.body.style.userSelect = previousUserSelect;
      draftDragCleanupRef.current = null;
      if (!openPrompt) {
        setCalendarDraft(null);
        return;
      }
      setCalendarDraft(currentDraft);
      const anchorCell =
        document.querySelector<HTMLElement>(
          `[data-testid="calendar-cell"][data-date="${lastPointerDate}"]`,
        ) ?? startCell;
      openQuickAddForDate(currentDraft.dueDate, currentDraft.endDate, anchorCell);
    }

    function handlePointerUp() {
      cleanup(true);
    }

    function handlePointerCancel() {
      cleanup(false);
    }

    draftDragCleanupRef.current = () => cleanup(false);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
  }

  function handleCellDragOver(event: DragEvent<HTMLElement>, date: string) {
    if (!draggedTaskId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTarget((current) =>
      current?.kind === 'day' && current.date === date ? current : { kind: 'day', date },
    );
  }

  function handleCellDragLeave(event: DragEvent<HTMLElement>, date: string) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDropTarget((current) =>
      current?.kind === 'day' && current.date === date ? null : current,
    );
  }

  function handleCellDrop(event: DragEvent<HTMLElement>, date: string) {
    if (!draggedTaskId) return;
    event.preventDefault();
    const taskId = draggedTaskId;
    setDraggedTaskId(null);
    setDropTarget(null);
    const source = data.tasks.find((entry) => entry.id === taskId);
    if (!source || source.status === 'done') return;
    if (source.dueDate === date) return;
    onMoveTaskToDate(taskId, date, null, 'after');
  }

  return (
    <section aria-label="Calendar" data-testid="calendar-view">
      <div className="calendar-scroll overflow-x-auto pb-2">
        <div className="calendar-shell min-w-[720px] overflow-hidden rounded-xl border border-line bg-canvas shadow-soft">
          <div className="grid grid-cols-7 border-b border-line bg-sidebar/60">
            {WEEKDAY_LABELS.map((label) => (
              <div
                key={label}
                className="py-2 text-center text-[10.5px] font-semibold tracking-[0.06em] text-muted uppercase"
              >
                {label}
              </div>
            ))}
          </div>

          <div ref={weeksRef} className="calendar-weeks flex flex-1 flex-col">
            {weeks.map((weekDates, weekIndex) => {
              const segments = segmentsByWeek[weekIndex] ?? [];
              const laneCount = segments.reduce(
                (max, segment) => Math.max(max, segment.lane + 1),
                0,
              );
              const minHeight =
                laneCount > 0
                  ? BAR_TOP + laneCount * BAR_SLOT_HEIGHT + 4
                  : undefined;

              return (
                <div
                  key={weekDates[0]}
                  data-testid="calendar-week"
                  className="calendar-week relative flex flex-1 flex-col"
                  style={{ minHeight }}
                >
                  <div className="grid flex-1 grid-cols-7">
                    {weekDates.map((date) => {
                      const inMonth = date.slice(0, 7) === monthKey;
                      const isToday = date === today;
                      const cellDropActive = dropTarget?.date === date;

                      return (
                        <div
                          key={date}
                          data-testid="calendar-cell"
                          data-date={date}
                          data-in-month={inMonth ? 'true' : 'false'}
                          data-drop-active={cellDropActive ? 'true' : undefined}
                          onPointerDown={(event) => handleCellPointerDown(event, date)}
                          onContextMenu={(event) => {
                            const cell = event.currentTarget;
                            const items: ContextMenuEntry[] = [
                              {
                                id: 'add-task',
                                label: 'Add task',
                                icon: <Plus size={15} aria-hidden="true" />,
                                onSelect: () => openQuickAddForEmptyDate(date, cell),
                              },
                              { kind: 'separator' },
                              {
                                id: 'go-today',
                                label: 'Go to today',
                                icon: <CalendarDays size={15} aria-hidden="true" />,
                                disabled: monthKey === today.slice(0, 7),
                                onSelect: () => {
                                  closeQuickAdd();
                                  onMonthChange(startOfMonth(today));
                                },
                              },
                            ];
                            cellContextMenu.open(event, {
                              label: `Actions for ${formatFullDate(date)}`,
                              testId: 'calendar-cell-context-menu',
                              items,
                            });
                          }}
                          onDragOver={(event) => handleCellDragOver(event, date)}
                          onDragLeave={(event) => handleCellDragLeave(event, date)}
                          onDrop={(event) => handleCellDrop(event, date)}
                          className={cn(
                            'calendar-cell flex min-h-[116px] cursor-pointer flex-col gap-1.5 p-1 transition-colors',
                            !inMonth && 'bg-sidebar/30',
                            cellDropActive && 'bg-accent-soft/70 ring-2 ring-accent/35 ring-inset',
                          )}
                        >
                          <div className="flex justify-center">
                            <span
                              className={cn(
                                'flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1 text-[11.5px] font-medium tabular-nums',
                                isToday
                                  ? 'bg-accent font-semibold text-white'
                                  : inMonth
                                    ? 'text-ink'
                                    : 'text-faint',
                              )}
                            >
                              {Number(formatDayNumber(date))}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pointer-events-none absolute inset-0">
                    {segments.map((segment) => {
                      const { task } = segment;
                      const firstTag = task.tags[0];
                      const colorIndex = firstTag
                        ? tagColorIndex(firstTag, data.tagColors)
                        : null;
                      const activeDrop =
                        dropTarget?.kind === 'task' && dropTarget.taskId === task.id
                          ? dropTarget.position
                          : null;
                      const span = segment.endCol - segment.startCol + 1;
                      return (
                        <div
                          key={`${task.id}-${weekIndex}`}
                          className="pointer-events-none absolute px-[2px]"
                          style={{
                            left: `${(segment.startCol / 7) * 100}%`,
                            width: `${(span / 7) * 100}%`,
                            top: `${BAR_TOP + segment.lane * BAR_SLOT_HEIGHT}px`,
                            height: `${BAR_HEIGHT}px`,
                          }}
                        >
                          {task.id === DRAFT_TASK_ID ? (
                            <div
                              data-testid="calendar-draft-task"
                              data-date={task.dueDate ?? undefined}
                              data-end-date={task.endDate ?? undefined}
                              data-color-index={colorIndex ?? 'none'}
                              className={cn(
                                'calendar-task pointer-events-none relative flex h-full min-w-0 items-center gap-1 px-1.5 text-left opacity-85 shadow-soft ring-2 ring-[var(--cal-ink)]',
                                `tag-tone-${colorIndex ?? 'none'} cal-tone-${colorIndex ?? 'none'}`,
                                !segment.continuesLeft && 'rounded-l-md',
                                !segment.continuesRight && 'rounded-r-md',
                              )}
                            >
                              <span
                                aria-hidden="true"
                                className="calendar-task-circle flex h-[13px] w-[13px] shrink-0 items-center justify-center rounded-full border"
                              />
                              <span
                                data-testid="calendar-draft-title"
                                className={cn(
                                  'min-w-0 flex-1 truncate text-[11px] leading-none font-medium',
                                  !calendarDraft?.title && 'italic opacity-70',
                                )}
                              >
                                {task.title}
                              </span>
                            </div>
                          ) : (
                            <CalendarTaskBar
                              task={task}
                              allTasks={data.tasks}
                              today={today}
                              colorIndex={colorIndex}
                              draggedTaskId={draggedTaskId}
                              activeDrop={activeDrop}
                              isResizing={resizePreview?.taskId === task.id}
                              continuesLeft={segment.continuesLeft}
                              continuesRight={segment.continuesRight}
                              showStartHandle={!segment.continuesLeft}
                              showEndHandle={!segment.continuesRight}
                              onOpen={handleOpenTask}
                              onAddSubtask={onAddSubtask}
                              onToggle={onToggleTask}
                              onRequestDelete={onRequestDeleteTask}
                              onDragStartBar={handleDragStartBar}
                              onDragEndBar={handleDragEndBar}
                              onDragOverBar={handleDragOverBar}
                              onDragLeaveBar={handleDragLeaveBar}
                              onDropBar={handleDropBar}
                              onResizeStart={handleResizeStart}
                              onResizeKey={handleResizeKey}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {cellContextMenu.menu}

      {quickAddAnchor && (
        <CalendarQuickAdd
          key={`${quickAddAnchor.date}-${quickAddAnchor.endDate ?? ''}`}
          anchor={quickAddAnchor}
          tagColors={data.tagColors}
          tasks={data.tasks}
          onPreviewChange={handleDraftPreviewChange}
          onCreate={handleQuickAddCreate}
          onClose={closeQuickAdd}
        />
      )}
    </section>
  );
}
