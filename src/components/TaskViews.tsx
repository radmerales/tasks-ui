import {
  BarChart3,
  Calendar,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Flame,
  Inbox,
  ListChecks,
  Plus,
  Tag as TagIcon,
} from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import {
  addMonths,
  formatHeaderDate,
  formatMonthYear,
  formatUpcomingHeading,
  formatWeekdayDate,
  startOfMonth,
} from '../lib/dates';
import { getHabitCompletionDates } from '../lib/habits';
import {
  getTasksForView,
  groupTasksByDate,
  splitTodayTasks,
} from '../lib/selectors';
import type { AppData, Task, TaskDropPosition, View } from '../types';
import { EmptyState } from './EmptyState';
import { Kbd } from './Kbd';
import { CalendarView } from './CalendarView';
import { HabitsView } from './HabitsView';
import { TaskRow, type TaskDropTarget } from './TaskRow';

interface ViewHeaderProps {
  data: AppData;
  view: View;
  today: string;
  calendarMonth?: string;
  onCalendarMonthChange?: (month: string) => void;
}

interface ViewInfo {
  title: string;
  subtitle: string;
  icon: ReactNode;
}

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function describeView(data: AppData, view: View, today: string): ViewInfo {
  const tasks = getTasksForView(data, view, today);
  const countLabel = pluralize(tasks.length, 'task');

  switch (view.kind) {
    case 'inbox':
      return {
        title: 'Inbox',
        subtitle: tasks.length === 0 ? 'No untagged tasks' : `${countLabel} untagged`,
        icon: <Inbox size={17} aria-hidden="true" />,
      };
    case 'all': {
      const openCount = tasks.filter((task) => task.status !== 'done').length;
      return {
        title: 'All tasks',
        subtitle:
          tasks.length === 0
            ? 'No tasks yet'
            : `${countLabel} · ${openCount} open`,
        icon: <ListChecks size={17} aria-hidden="true" />,
      };
    }
    case 'today': {
      const overdue = splitTodayTasks(tasks, today).overdue.length;
      return {
        title: 'Today',
        subtitle:
          tasks.length === 0
            ? 'Nothing due'
            : overdue > 0
              ? `${countLabel} · ${overdue} overdue`
              : countLabel,
        icon: <CalendarDays size={17} aria-hidden="true" />,
      };
    }
    case 'habits': {
      const doneToday = tasks.filter((task) =>
        getHabitCompletionDates(data, task.id).includes(today),
      ).length;
      return {
        title: 'Habits',
        subtitle:
          tasks.length === 0
            ? 'Build routines that stick'
            : `${pluralize(tasks.length, 'habit')} · ${doneToday} done today`,
        icon: <Flame size={17} aria-hidden="true" />,
      };
    }
    case 'calendar':
      return {
        title: 'Calendar',
        subtitle: tasks.length === 0 ? 'Nothing scheduled' : `${countLabel} scheduled`,
        icon: <Calendar size={17} aria-hidden="true" />,
      };
    case 'completed':
      return {
        title: 'Completed',
        subtitle: tasks.length === 0 ? 'No history yet' : `${tasks.length} completed`,
        icon: <CircleCheck size={17} aria-hidden="true" />,
      };
    case 'insights':
      return {
        title: 'Insights',
        subtitle: 'Focus time by task and tag',
        icon: <BarChart3 size={17} aria-hidden="true" />,
      };
    case 'tag':
      return {
        title: `#${view.tag}`,
        subtitle: tasks.length === 0 ? 'No open tasks' : `${countLabel} tagged`,
        icon: <TagIcon size={17} aria-hidden="true" />,
      };
  }
}

export function ViewHeader({
  data,
  view,
  today,
  calendarMonth,
  onCalendarMonthChange,
}: ViewHeaderProps) {
  const info = describeView(data, view, today);
  const showCalendarControls =
    view.kind === 'calendar' && calendarMonth !== undefined && onCalendarMonthChange;

  return (
    <header
      className={cn(
        'mb-5 flex items-end justify-between gap-4 md:mb-6',
        showCalendarControls && 'flex-wrap gap-y-2',
      )}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          <span className="hidden text-muted sm:inline-flex" aria-hidden="true">
            {info.icon}
          </span>
          <h1 className="truncate text-[25px] leading-tight font-bold tracking-[-0.025em] text-ink md:text-[28px]">
            {info.title}
          </h1>
        </div>
        <p className="mt-1 text-[13px] text-muted" data-testid="view-subtitle">
          {info.subtitle}
        </p>
      </div>

      {showCalendarControls ? (
        <div
          className="flex flex-wrap items-center gap-1.5 pb-0.5"
          data-testid="calendar-toolbar"
        >
          <button
            type="button"
            onClick={() => onCalendarMonthChange(addMonths(calendarMonth, -1))}
            aria-label="Previous month"
            data-testid="calendar-prev-month"
            className="icon-btn h-8 w-8 rounded-lg border border-line bg-canvas text-muted hover:border-line-strong hover:bg-hover hover:text-ink"
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onCalendarMonthChange(addMonths(calendarMonth, 1))}
            aria-label="Next month"
            data-testid="calendar-next-month"
            className="icon-btn h-8 w-8 rounded-lg border border-line bg-canvas text-muted hover:border-line-strong hover:bg-hover hover:text-ink"
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
          <h2
            aria-live="polite"
            data-testid="calendar-month-heading"
            className="mx-1 min-w-[132px] text-[15px] font-semibold tracking-[-0.01em] text-ink"
          >
            {formatMonthYear(calendarMonth)}
          </h2>
          <button
            type="button"
            onClick={() => onCalendarMonthChange(startOfMonth(today))}
            data-testid="calendar-today-button"
            className="btn btn-secondary h-8 px-3 text-xs"
          >
            Today
          </button>
        </div>
      ) : (
        <p className="hidden shrink-0 pb-1 text-[13px] font-medium text-faint sm:block">
          {formatHeaderDate(today)}
        </p>
      )}
    </header>
  );
}

interface AddTaskTriggerProps {
  onClick: () => void;
  label?: string;
}

export function AddTaskTrigger({ onClick, label = 'Add task' }: AddTaskTriggerProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group -mx-2 mb-2 flex w-[calc(100%+16px)] animate-quick-add-in items-center gap-3 rounded-lg px-2 py-2.5 text-left text-[13.5px] font-medium text-muted transition-colors hover:bg-hover/70 hover:text-accent"
      data-testid="add-task-trigger"
    >
      <span
        aria-hidden="true"
        className="flex h-[19px] w-[19px] items-center justify-center rounded-full text-accent transition-colors group-hover:bg-accent group-hover:text-white"
      >
        <Plus size={18} strokeWidth={2.2} />
      </span>
      <span>{label}</span>
      <Kbd className="ml-auto">T</Kbd>
    </button>
  );
}

interface SectionHeaderProps {
  label: string;
  count: number;
  tone?: 'default' | 'danger';
  collapsible?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  controlsId?: string;
}

function SectionHeader({
  label,
  count,
  tone = 'default',
  collapsible = false,
  expanded = false,
  onToggle,
  controlsId,
}: SectionHeaderProps) {
  const labelClass = cn(
    'text-xs font-semibold tracking-[0.02em]',
    tone === 'danger' ? 'text-danger' : 'text-muted',
  );
  const countClass = cn(
    'text-[11px] font-medium tabular-nums',
    tone === 'danger' ? 'text-danger' : 'text-faint',
  );

  if (collapsible) {
    return (
      <h2 className="px-2 pt-4 pb-1.5 first:pt-1">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          aria-controls={controlsId}
          data-testid="no-date-toggle"
          className="group -mx-1.5 flex w-[calc(100%+12px)] items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left transition-colors hover:bg-hover/70"
        >
          <ChevronRight
            size={13}
            aria-hidden="true"
            className={cn(
              'shrink-0 text-faint transition-transform duration-150',
              expanded && 'rotate-90',
            )}
          />
          <span className={labelClass}>{label}</span>
          <span className={countClass}>{count}</span>
        </button>
      </h2>
    );
  }

  return (
    <div className="flex items-baseline gap-2 px-2 pt-4 pb-1.5 first:pt-1">
      <h2 className={labelClass}>{label}</h2>
      <span className={countClass}>{count}</span>
    </div>
  );
}

interface TaskDragProps {
  draggedTaskId: string | null;
  dropTarget: TaskDropTarget | null;
  onDragStartTask: (taskId: string) => void;
  onDragEndTask: () => void;
  onDragHoverTask: (targetId: string, position: TaskDropPosition) => void;
  onDragCancelTask: () => void;
  onDropTask: (taskId: string, targetId: string, position: TaskDropPosition) => void;
}

interface TaskRowsProps extends TaskDragProps {
  tasks: Task[];
  allTasks: Task[];
  today: string;
  onOpenTask: (task: Task) => void;
  onAddSubtask: (task: Task) => void;
  onToggleTask: (task: Task, reverse?: boolean) => void;
  onRequestDeleteTask: (task: Task) => void;
  onQuickDeleteTask: (task: Task) => void;
  onTagClick: (tag: string) => void;
}

function TaskRows({
  tasks,
  allTasks,
  today,
  onOpenTask,
  onAddSubtask,
  onToggleTask,
  onRequestDeleteTask,
  onQuickDeleteTask,
  onTagClick,
  draggedTaskId,
  dropTarget,
  onDragStartTask,
  onDragEndTask,
  onDragHoverTask,
  onDragCancelTask,
  onDropTask,
}: TaskRowsProps) {
  return (
    <div className="border-t border-line">
      {tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          allTasks={allTasks}
          today={today}
          onOpen={onOpenTask}
          onAddSubtask={onAddSubtask}
          onToggle={onToggleTask}
          onRequestDelete={onRequestDeleteTask}
          onQuickDelete={onQuickDeleteTask}
          onTagClick={onTagClick}
          draggedTaskId={draggedTaskId}
          dropTarget={dropTarget}
          onDragStart={onDragStartTask}
          onDragEnd={onDragEndTask}
          onDragHover={onDragHoverTask}
          onDragCancel={onDragCancelTask}
          onDropTask={onDropTask}
        />
      ))}
    </div>
  );
}

interface TaskViewContentProps {
  data: AppData;
  view: View;
  today: string;
  calendarMonth: string;
  onOpenTask: (task: Task) => void;
  onAddSubtask: (task: Task) => void;
  onToggleTask: (task: Task, reverse?: boolean) => void;
  onToggleHabitDay: (
    task: Task,
    date: string,
    origin?: { x: number; y: number },
  ) => void;
  onRequestDeleteTask: (task: Task) => void;
  onQuickDeleteTask: (task: Task) => void;
  onTagClick: (tag: string) => void;
  onOpenQuickAdd: () => void;
  onMoveTask: (taskId: string, targetId: string, position: TaskDropPosition) => void;
  onMoveTaskToDate: (
    taskId: string,
    dueDate: string | null,
    targetId?: string | null,
    position?: TaskDropPosition,
  ) => void;
  onCalendarMonthChange: (month: string) => void;
}

export function TaskViewContent({
  data,
  view,
  today,
  calendarMonth,
  onOpenTask,
  onAddSubtask,
  onToggleTask,
  onToggleHabitDay,
  onRequestDeleteTask,
  onQuickDeleteTask,
  onTagClick,
  onOpenQuickAdd,
  onMoveTask,
  onMoveTaskToDate,
  onCalendarMonthChange,
}: TaskViewContentProps) {
  const tasks = getTasksForView(data, view, today);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<TaskDropTarget | null>(null);
  const [undatedExpanded, setUndatedExpanded] = useState(false);

  const handleDragStartTask = useCallback((taskId: string) => {
    setDraggedTaskId(taskId);
    setDropTarget(null);
  }, []);

  const handleDragEndTask = useCallback(() => {
    setDraggedTaskId(null);
    setDropTarget(null);
  }, []);

  const handleDragHoverTask = useCallback(
    (targetId: string, position: TaskDropPosition) => {
      setDropTarget((current) =>
        current?.taskId === targetId && current.position === position
          ? current
          : { taskId: targetId, position },
      );
    },
    [],
  );

  const handleDragCancelTask = useCallback(() => {
    setDropTarget(null);
  }, []);

  const handleDropTask = useCallback(
    (taskId: string, targetId: string, position: TaskDropPosition) => {
      setDraggedTaskId(null);
      setDropTarget(null);
      onMoveTask(taskId, targetId, position);
    },
    [onMoveTask],
  );

  if (view.kind === 'habits') {
    return (
      <HabitsView
        tasks={data.tasks}
        completions={data.habitCompletions ?? {}}
        today={today}
        onOpenTask={onOpenTask}
        onToggleHabitDay={onToggleHabitDay}
        onOpenQuickAdd={onOpenQuickAdd}
      />
    );
  }

  if (view.kind === 'calendar') {
    return (
      <CalendarView
        data={data}
        today={today}
        monthCursor={calendarMonth}
        onMonthChange={onCalendarMonthChange}
        onOpenTask={onOpenTask}
        onAddSubtask={onAddSubtask}
        onToggleTask={onToggleTask}
        onRequestDeleteTask={onRequestDeleteTask}
        onMoveTask={onMoveTask}
        onMoveTaskToDate={onMoveTaskToDate}
      />
    );
  }

  const rowProps = {
    allTasks: data.tasks,
    today,
    onOpenTask,
    onAddSubtask,
    onToggleTask,
    onRequestDeleteTask,
    onQuickDeleteTask,
    onTagClick,
    draggedTaskId,
    dropTarget,
    onDragStartTask: handleDragStartTask,
    onDragEndTask: handleDragEndTask,
    onDragHoverTask: handleDragHoverTask,
    onDragCancelTask: handleDragCancelTask,
    onDropTask: handleDropTask,
  };

  function AddButton() {
    return (
      <button type="button" className="btn btn-primary" onClick={onOpenQuickAdd}>
        <Plus size={15} strokeWidth={2.5} aria-hidden="true" />
        Add task
      </button>
    );
  }

  if (tasks.length === 0) {
    switch (view.kind) {
      case 'inbox': {
        const isBrandNew = data.tasks.length === 0;
        return (
          <EmptyState
            icon={<Inbox size={27} strokeWidth={1.6} />}
            title={isBrandNew ? 'A calmer way to get things done' : 'Inbox zero'}
            description={
              isBrandNew
                ? 'Capture your first task, tag it with #, and plan your day. Everything stays in this browser.'
                : 'Untagged tasks land here. Tagged tasks are available under All tasks or their tags.'
            }
          >
            <AddButton />
          </EmptyState>
        );
      }
      case 'all':
        return (
          <EmptyState
            icon={<ListChecks size={27} strokeWidth={1.6} />}
            title="No tasks yet"
            description="Add a task to get started. It will appear here along with every tagged and completed task."
          >
            <AddButton />
          </EmptyState>
        );
      case 'today':
        return (
          <EmptyState
            icon={<CalendarDays size={27} strokeWidth={1.6} />}
            title="Nothing due today"
            description="Tasks due today and any overdue tasks will show up here. Add one for today, or give a task a due date from its details."
          >
            <AddButton />
          </EmptyState>
        );
      case 'completed':
        return (
          <EmptyState
            icon={<CircleCheck size={27} strokeWidth={1.6} />}
            title="Nothing completed yet"
            description="Check off a task and it will land here, ready to revisit or restore."
          />
        );
      case 'tag':
        return (
          <EmptyState
            icon={<TagIcon size={27} strokeWidth={1.6} />}
            title={`No open tasks tagged #${view.tag}`}
            description="Add this tag to a task from its details, or create one now — it will be tagged automatically."
          >
            <AddButton />
          </EmptyState>
        );
    }
  }

  switch (view.kind) {
    case 'inbox':
    case 'tag':
    case 'insights':
      return <TaskRows {...rowProps} tasks={tasks} />;

    case 'all': {
      const groups = groupTasksByDate(tasks);
      const undated = tasks.filter((task) => task.dueDate === null);
      return (
        <div className="space-y-5">
          {groups.map((group) => (
            <section key={group.date} aria-label={`Tasks due ${formatWeekdayDate(group.date)}`}>
              <SectionHeader
                label={formatUpcomingHeading(group.date, today)}
                count={group.tasks.length}
              />
              <TaskRows {...rowProps} tasks={group.tasks} />
            </section>
          ))}
          {undated.length > 0 && (
            <section aria-label="Tasks with no date">
              <SectionHeader
                label="No date"
                count={undated.length}
                collapsible
                expanded={undatedExpanded}
                onToggle={() => setUndatedExpanded((current) => !current)}
                controlsId="undated-tasks"
              />
              {undatedExpanded && (
                <div id="undated-tasks" data-testid="no-date-tasks">
                  <TaskRows {...rowProps} tasks={undated} />
                </div>
              )}
            </section>
          )}
        </div>
      );
    }

    case 'completed':
      return <TaskRows {...rowProps} tasks={tasks} />;

    case 'today': {
      const { overdue, today: dueToday } = splitTodayTasks(tasks, today);
      if (overdue.length === 0) {
        return <TaskRows {...rowProps} tasks={dueToday} />;
      }
      return (
        <>
          <section aria-labelledby="overdue-heading">
            <div id="overdue-heading">
              <SectionHeader label="Overdue" count={overdue.length} tone="danger" />
            </div>
            <TaskRows {...rowProps} tasks={overdue} />
          </section>
          {dueToday.length > 0 && (
            <section aria-labelledby="today-heading" className="mt-5">
              <div id="today-heading">
                <SectionHeader label="Today" count={dueToday.length} />
              </div>
              <TaskRows {...rowProps} tasks={dueToday} />
            </section>
          )}
        </>
      );
    }

  }
}
