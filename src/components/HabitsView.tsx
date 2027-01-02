import {
  CalendarCheck,
  CalendarDays,
  CalendarFold,
  CalendarRange,
  Check,
  Flame,
  Grid3X3,
  Plus,
  Volume2,
  VolumeX,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState, type CSSProperties, type MouseEvent } from 'react';
import { cn } from '../lib/cn';
import {
  isCelebrationSoundMuted,
  setCelebrationSoundMuted,
} from '../lib/celebrate';
import { formatDayNumber, formatFullDate } from '../lib/dates';
import {
  getHabitCompletionDates,
  getHabitPeriodGrid,
  getHabitTasks,
  getHabitWeekDates,
  HABIT_MODE_LABELS,
  HABIT_MODES,
  type HabitMode,
} from '../lib/habits';
import type { Task, TaskStatus } from '../types';
import { EmptyState } from './EmptyState';
import { TaskStatusButton } from './TaskStatusButton';

interface HabitsViewProps {
  tasks: Task[];
  completions: Record<string, string[]>;
  today: string;
  onOpenTask: (task: Task) => void;
  onToggleHabitDay: (
    task: Task,
    date: string,
    origin?: { x: number; y: number },
  ) => void;
  onOpenQuickAdd: () => void;
}

interface HabitColor {
  solid: string;
  soft: string;
  ink: string;
  ring: string;
}

const HABIT_COLORS: HabitColor[] = [
  { solid: '#E05278', soft: '#FCE7EE', ink: '#B02B52', ring: '#F4B8CB' },
  { solid: '#8457EA', soft: '#EEE9FE', ink: '#5E37BE', ring: '#D2C5FA' },
  { solid: '#D98A00', soft: '#FFF3D6', ink: '#8E5A00', ring: '#F5D488' },
  { solid: '#E56F24', soft: '#FFF0E3', ink: '#A9480B', ring: '#F7C29B' },
  { solid: '#0898B8', soft: '#E2F6FB', ink: '#066B82', ring: '#A2DFEC' },
  { solid: '#9A63E8', soft: '#F2EAFE', ink: '#6938B5', ring: '#D7C3FA' },
  { solid: '#E35E52', soft: '#FDECE9', ink: '#A53329', ring: '#F6BDB7' },
  { solid: '#16916C', soft: '#E2F6EF', ink: '#0B6A4E', ring: '#A6DFCD' },
];

const MODE_ICONS: Record<HabitMode, LucideIcon> = {
  today: CalendarDays,
  weekly: CalendarRange,
  monthly: Grid3X3,
  quarterly: CalendarFold,
  yearly: CalendarCheck,
};

const MODE_CAPTIONS: Record<HabitMode, string> = {
  today: 'Today',
  weekly: 'This week',
  monthly: 'This month',
  quarterly: 'This quarter',
  yearly: 'This year',
};

const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

type HabitVars = CSSProperties & {
  '--habit-color': string;
  '--habit-soft': string;
  '--habit-ink': string;
  '--habit-ring': string;
};

function hashString(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function shortMonth(date: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`));
}

function completionAriaLabel(
  taskTitle: string,
  date: string,
  done: boolean,
  isToday: boolean,
): string {
  const when = formatFullDate(date);
  return `${done ? 'Uncheck' : 'Check in'} "${taskTitle}" for ${when}${isToday ? ' (today)' : ''}`;
}

function dayButtonStyle(
  color: HabitColor,
  done: boolean,
  future: boolean,
  isToday: boolean,
): CSSProperties {
  const style: CSSProperties = {
    borderColor: done ? color.solid : future ? '#eee9e3' : color.ring,
    backgroundColor: done ? color.solid : future ? '#faf8f5' : color.soft,
    color: done ? '#ffffff' : future ? '#bdb5ad' : color.ink,
  };
  if (isToday) {
    style.outline = `2px solid ${done ? color.ink : color.solid}`;
    style.outlineOffset = '2px';
    style.zIndex = 1;
  }
  return style;
}

function heatCellStyle(
  color: HabitColor,
  done: boolean,
  future: boolean,
  isToday: boolean,
): CSSProperties {
  const style: CSSProperties = {
    backgroundColor: done ? color.solid : future ? '#f7f4f0' : color.soft,
  };
  if (isToday) {
    style.outline = `2px solid ${done ? color.ink : color.solid}`;
    style.outlineOffset = '1px';
  }
  return style;
}

function MonthMarkers({
  grid,
  weeks,
  start,
  end,
  gapClass,
}: {
  grid: string[];
  weeks: number;
  start: string;
  end: string;
  gapClass: string;
}) {
  const markers: Array<{ column: number; label: string }> = [];
  let lastLabel = '';
  let lastColumn = -10;
  for (let column = 0; column < weeks; column += 1) {
    let date: string | undefined;
    for (let row = 0; row < 7; row += 1) {
      const candidate = grid[column * 7 + row];
      if (candidate && candidate >= start && candidate <= end) {
        date = candidate;
        break;
      }
    }
    if (!date) continue;
    const label = shortMonth(date);
    if (label !== lastLabel && column - lastColumn >= 3) {
      markers.push({ column: column + 1, label });
      lastLabel = label;
      lastColumn = column;
    }
  }

  return (
    <div
      className={cn(
        'mb-1.5 grid min-w-0 flex-1 text-[9px] leading-none font-semibold tracking-[0.05em] text-faint uppercase',
        gapClass,
      )}
      style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))` }}
      aria-hidden="true"
    >
      {markers.map((marker) => (
        <span
          key={`${marker.column}-${marker.label}`}
          style={{ gridColumnStart: marker.column }}
          className="whitespace-nowrap"
        >
          {marker.label}
        </span>
      ))}
    </div>
  );
}

function HabitHeatmap({
  task,
  dates,
  today,
  mode,
  color,
  onToggleDay,
}: {
  task: Task;
  dates: string[];
  today: string;
  mode: HabitMode;
  color: HabitColor;
  onToggleDay: HabitsViewProps['onToggleHabitDay'];
}) {
  const period = useMemo(() => getHabitPeriodGrid(today, mode), [today, mode]);
  const { weeks, dates: grid } = period;
  const completed = useMemo(() => new Set(dates), [dates]);

  function handleDayClick(event: MouseEvent<HTMLButtonElement>, date: string) {
    const rect = event.currentTarget.getBoundingClientRect();
    onToggleDay(task, date, {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    });
  }

  if (mode === 'weekly') {
    const week = getHabitWeekDates(today);
    return (
      <div className="mt-4" data-testid="habit-timeline-weekly">
        <div className="mb-1.5 grid grid-cols-7 gap-1.5 text-center" aria-hidden="true">
          {week.map((date) => (
            <span
              key={date}
              className={cn(
                'text-[10px] leading-none font-semibold tracking-[0.05em] uppercase',
                date === today ? 'text-ink' : 'text-faint',
              )}
            >
              {WEEKDAY_LABELS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1.5" role="group" aria-label={`This week check-in history for ${task.title}`}>
          {grid.map((date) => {
            const done = completed.has(date);
            const future = date > today;
            const isToday = date === today;
            return (
              <button
                key={date}
                type="button"
                disabled={future}
                aria-pressed={done}
                aria-label={completionAriaLabel(task.title, date, done, isToday)}
                title={`${formatFullDate(date)}${done ? ' · Completed' : future ? '' : ' · Tap to check in'}`}
                data-testid="habit-day"
                data-date={date}
                data-completed={done ? 'true' : 'false'}
                data-today={isToday ? 'true' : undefined}
                onClick={(event) => handleDayClick(event, date)}
                className={cn(
                  'flex aspect-square w-full items-center justify-center rounded-[10px] border-[1.5px] text-[12px] font-semibold transition-all',
                  future
                    ? 'cursor-not-allowed'
                    : 'hover:-translate-y-0.5 active:translate-y-0 active:scale-95',
                )}
                style={dayButtonStyle(color, done, future, isToday)}
              >
                {done ? (
                  <Check size={13} strokeWidth={3.2} aria-hidden="true" />
                ) : (
                  <span>{formatDayNumber(date)}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (mode === 'monthly') {
    const rows = Array.from({ length: weeks }, (_, week) =>
      Array.from({ length: 7 }, (_, weekday) => grid[week * 7 + weekday] as string),
    ).flat();
    return (
      <div
        className="mt-4 overflow-x-auto p-1 [scrollbar-width:thin]"
        data-testid="habit-timeline-monthly"
      >
        <div className="mx-auto max-w-[360px]">
          <div
            className="mb-1.5 grid grid-cols-7 gap-1.5 text-center sm:gap-2"
            aria-hidden="true"
          >
            {WEEKDAY_LABELS.map((label) => (
              <span
                key={label}
                className="text-[9px] leading-none font-semibold tracking-[0.05em] text-faint uppercase sm:text-[10px]"
              >
                {label}
              </span>
            ))}
          </div>
          <div
            className="grid grid-cols-7 gap-1.5 sm:gap-2"
            role="group"
            aria-label={`This month check-in heatmap for ${task.title}, view only`}
          >
            {rows.map((date) => {
              if (date < period.start || date > period.end) {
                return (
                  <span key={date} aria-hidden="true" className="aspect-square w-full" />
                );
              }
              const done = completed.has(date);
              const future = date > today;
              const isToday = date === today;
              return (
                <span
                  key={date}
                  role="img"
                  aria-label={`${done ? 'Completed' : future ? 'Upcoming' : isToday ? 'Not completed yet' : 'Not completed'} — ${formatFullDate(date)}`}
                  title={`${formatFullDate(date)} · ${done ? 'Completed' : future ? 'Upcoming' : 'Not completed'}`}
                  data-testid="habit-heatmap-cell"
                  data-date={date}
                  data-completed={done ? 'true' : 'false'}
                  data-readonly="true"
                  className="aspect-square w-full rounded-[4px] sm:rounded-[5px]"
                  style={heatCellStyle(color, done, future, isToday)}
                />
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Quarterly and yearly are read-only calendar heatmaps; the header checkbox logs today.
  const monthMarkers = mode === 'quarterly' || mode === 'yearly';
  const minWidthClass =
    mode === 'yearly' ? 'min-w-[720px]' : mode === 'quarterly' ? 'min-w-[420px]' : '';
  const gridGapClass =
    mode === 'yearly'
      ? 'gap-[2px] sm:gap-[3px]'
      : mode === 'quarterly'
        ? 'gap-[3px] sm:gap-1'
        : 'gap-1 sm:gap-1.5';

  return (
    <div
      className="mt-4 overflow-x-auto p-1 [scrollbar-width:thin]"
      data-testid={`habit-timeline-${mode}`}
    >
      <div className={minWidthClass}>
        {monthMarkers && (
          <div className="mb-1.5 flex gap-1.5 sm:gap-2">
            <span className="w-6 shrink-0" aria-hidden="true" />
            <MonthMarkers
              grid={grid}
              weeks={weeks}
              start={period.start}
              end={period.end}
              gapClass={gridGapClass}
            />
          </div>
        )}
        <div className="flex gap-1.5 sm:gap-2">
          <div
            className="grid w-6 shrink-0 text-[8.5px] leading-none font-medium text-faint sm:text-[9px]"
            style={{ gridTemplateRows: 'repeat(7, minmax(0, 1fr))' }}
            aria-hidden="true"
          >
            {WEEKDAY_INITIALS.map((label, index) => (
              <span key={`${label}-${index}`} className="flex items-center">
                {index % 2 === 0 ? WEEKDAY_LABELS[index] : ''}
              </span>
            ))}
          </div>
          <div
            className={cn('grid min-w-0 flex-1', gridGapClass)}
            style={{
              gridTemplateColumns: `repeat(${weeks}, minmax(0, 1fr))`,
              gridTemplateRows: 'repeat(7, auto)',
              gridAutoFlow: 'column',
            }}
            role="group"
            aria-label={`${MODE_CAPTIONS[mode]} check-in heatmap for ${task.title}, view only`}
          >
            {grid.map((date) => {
              if (date < period.start || date > period.end) {
                return (
                  <span
                    key={date}
                    aria-hidden="true"
                    className="aspect-square w-full"
                  />
                );
              }
              const done = completed.has(date);
              const future = date > today;
              const isToday = date === today;
              return (
                <span
                  key={date}
                  role="img"
                  aria-label={`${done ? 'Completed' : future ? 'Upcoming' : isToday ? 'Not completed yet' : 'Not completed'} — ${formatFullDate(date)}`}
                  title={`${formatFullDate(date)} · ${done ? 'Completed' : future ? 'Upcoming' : 'Not completed'}`}
                  data-testid="habit-heatmap-cell"
                  data-date={date}
                  data-completed={done ? 'true' : 'false'}
                  data-readonly="true"
                  className="aspect-square w-full rounded-[4px] sm:rounded-[5px]"
                  style={heatCellStyle(color, done, future, isToday)}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function HabitCheckbox({
  task,
  today,
  checked,
  color,
  onToggleDay,
}: {
  task: Task;
  today: string;
  checked: boolean;
  color: HabitColor;
  onToggleDay: HabitsViewProps['onToggleHabitDay'];
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={
        checked
          ? `Mark "${task.title}" as not done today`
          : `Mark "${task.title}" as done today`
      }
      title={checked ? 'Done today — click to undo' : 'Mark done for today'}
      data-testid="habit-checkbox"
      data-completed={checked ? 'true' : 'false'}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        event.stopPropagation();
        const rect = event.currentTarget.getBoundingClientRect();
        onToggleDay(task, today, {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        });
      }}
      className="group/checkbox flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border-[1.75px] outline-none transition-[transform,background-color,border-color] duration-150 hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-95"
      style={{
        backgroundColor: checked ? color.solid : '#ffffff',
        borderColor: checked ? color.solid : color.ring,
        color: checked ? '#ffffff' : color.solid,
        outlineColor: color.solid,
      }}
    >
      <Check
        size={13}
        strokeWidth={3.2}
        aria-hidden="true"
        className={cn(
          'transition-opacity',
          checked ? 'opacity-100' : 'opacity-0 group-hover/checkbox:opacity-100',
        )}
      />
    </button>
  );
}

function HabitCard({
  task,
  dates,
  today,
  mode,
  color,
  onOpenTask,
  onToggleHabitDay,
}: {
  task: Task;
  dates: string[];
  today: string;
  mode: HabitMode;
  color: HabitColor;
  onOpenTask: HabitsViewProps['onOpenTask'];
  onToggleHabitDay: HabitsViewProps['onToggleHabitDay'];
}) {
  const completed = new Set(dates);
  const todayDone = completed.has(today);

  const vars: HabitVars = {
    '--habit-color': color.solid,
    '--habit-soft': color.soft,
    '--habit-ink': color.ink,
    '--habit-ring': color.ring,
  };

  if (mode === 'today') {
    const status: TaskStatus = todayDone ? 'done' : completed.size > 0 ? 'doing' : 'todo';
    return (
      <article
        data-testid="habit-card"
        data-habit-id={task.id}
        data-mode={mode}
        style={vars}
        className="relative min-w-0 rounded-2xl border border-[#ece6df] bg-white px-4 py-3.5 transition-colors duration-200 hover:border-[var(--habit-ring)] sm:px-5"
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onOpenTask(task)}
            data-testid="habit-title"
            className="min-w-0 flex-1 truncate text-left text-[15px] leading-5 font-semibold tracking-[-0.01em] text-ink transition-colors outline-none hover:text-[var(--habit-ink)] focus-visible:text-[var(--habit-ink)]"
            title={task.title}
          >
            {task.title}
          </button>
          <TaskStatusButton
            status={status}
            taskTitle={task.title}
            isHabit
            ariaLabel={
              todayDone
                ? `Mark "${task.title}" as not done today`
                : `Mark "${task.title}" as done today`
            }
            title={todayDone ? 'Done today — click to undo' : 'Check in for today'}
            onToggle={(_reverse, origin) => onToggleHabitDay(task, today, origin)}
            testId="habit-toggle-today"
          />
        </div>
      </article>
    );
  }

  return (
    <article
      data-testid="habit-card"
      data-habit-id={task.id}
      data-mode={mode}
      style={vars}
      className="relative min-w-0 rounded-2xl border border-[#ece6df] bg-white p-4 transition-colors duration-200 hover:border-[var(--habit-ring)] sm:p-5"
    >
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => onOpenTask(task)}
          data-testid="habit-title"
          className="min-w-0 flex-1 truncate text-left text-[15px] leading-5 font-semibold tracking-[-0.01em] text-ink transition-colors outline-none hover:text-[var(--habit-ink)] focus-visible:text-[var(--habit-ink)]"
          title={task.title}
        >
          {task.title}
        </button>
        <HabitCheckbox
          task={task}
          today={today}
          checked={todayDone}
          color={color}
          onToggleDay={onToggleHabitDay}
        />
      </div>

      <HabitHeatmap
        task={task}
        dates={dates}
        today={today}
        mode={mode}
        color={color}
        onToggleDay={onToggleHabitDay}
      />
    </article>
  );
}

export function HabitsView({
  tasks,
  completions,
  today,
  onOpenTask,
  onToggleHabitDay,
  onOpenQuickAdd,
}: HabitsViewProps) {
  const [mode, setMode] = useState<HabitMode>('today');
  const [soundMuted, setSoundMuted] = useState(() => isCelebrationSoundMuted());
  const habits = useMemo(() => getHabitTasks(tasks), [tasks]);

  // Guarantee neighboring cards get distinct colors even if two ids hash to the same tone.
  const colors = useMemo(() => {
    const used = new Set<number>();
    const map = new Map<string, HabitColor>();
    for (const habit of habits) {
      let index = hashString(habit.id) % HABIT_COLORS.length;
      while (used.has(index) && used.size < HABIT_COLORS.length) {
        index = (index + 1) % HABIT_COLORS.length;
      }
      used.add(index);
      map.set(habit.id, HABIT_COLORS[index] as HabitColor);
    }
    return map;
  }, [habits]);

  if (habits.length === 0) {
    return (
      <EmptyState
        icon={<Flame size={27} strokeWidth={1.7} />}
        title="Build a routine that sticks"
        description="Tag any task with #habits and it will appear here. Check in each day to grow your streak and see your consistency over time."
      >
        <button
          type="button"
          className="btn btn-primary"
          onClick={onOpenQuickAdd}
          data-testid="habit-empty-add"
        >
          <Plus size={15} strokeWidth={2.5} aria-hidden="true" />
          Add a habit
        </button>
      </EmptyState>
    );
  }

  function toggleSound() {
    setSoundMuted((current) => {
      const next = !current;
      setCelebrationSoundMuted(next);
      return next;
    });
  }

  return (
    <div data-testid="habits-view">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="Habit timeline"
          className="inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-xl border border-line bg-sidebar p-1"
        >
          {HABIT_MODES.map((entry) => {
            const Icon = MODE_ICONS[entry];
            const active = entry === mode;
            return (
              <button
                key={entry}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls="habit-cards"
                data-testid={`habit-tab-${entry}`}
                onClick={() => setMode(entry)}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition-all outline-none sm:px-3',
                  active
                    ? 'border border-line bg-canvas text-ink'
                    : 'text-muted hover:bg-white/60 hover:text-ink',
                )}
              >
                <Icon
                  size={14}
                  strokeWidth={2.2}
                  aria-hidden="true"
                  className={active ? 'text-accent' : 'text-faint'}
                />
                {HABIT_MODE_LABELS[entry]}
              </button>
            );
          })}
        </div>

        <div className="flex items-center">
          <button
            type="button"
            onClick={toggleSound}
            aria-pressed={!soundMuted}
            aria-label={soundMuted ? 'Turn celebration sound on' : 'Mute celebration sound'}
            title={soundMuted ? 'Celebration sound is off' : 'Celebration sound is on'}
            data-testid="habit-sound-toggle"
            className="icon-btn h-8 w-8 rounded-lg border border-line bg-canvas text-muted hover:border-line-strong hover:bg-hover hover:text-ink"
          >
            {soundMuted ? (
              <VolumeX size={15} aria-hidden="true" />
            ) : (
              <Volume2 size={15} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      <div
        id="habit-cards"
        role="tabpanel"
        aria-label={`${HABIT_MODE_LABELS[mode]} habits`}
        className={cn(
          'mx-auto',
          mode === 'today'
            ? 'max-w-[460px] space-y-3'
            : mode === 'yearly'
              ? 'max-w-[1080px] space-y-3'
              : mode === 'monthly'
                ? 'grid max-w-[408px] grid-cols-1 gap-3 lg:max-w-[828px] lg:grid-cols-2'
                : 'grid max-w-[1080px] grid-cols-1 gap-3 lg:grid-cols-2',
        )}
      >
        {habits.map((habit) => (
          <HabitCard
            key={habit.id}
            task={habit}
            dates={getHabitCompletionDates({ habitCompletions: completions }, habit.id)}
            today={today}
            mode={mode}
            color={colors.get(habit.id) as HabitColor}
            onOpenTask={onOpenTask}
            onToggleHabitDay={onToggleHabitDay}
          />
        ))}
      </div>
    </div>
  );
}
