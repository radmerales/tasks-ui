import * as Popover from '@radix-ui/react-popover';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Fragment, useState } from 'react';
import { cn } from '../lib/cn';
import {
  addDays,
  addMonths,
  formatFullDate,
  isValidDateString,
  openNativeDatePicker,
} from '../lib/dates';

interface DatePickerContentProps {
  value: string | null;
  /** Optional end of a selected range; enables range selection when onRangeChange is set. */
  endValue?: string | null;
  today: string;
  onChange?: (value: string | null) => void;
  /** Range mode: first click picks the start date, second click picks the end date. */
  onRangeChange?: (start: string | null, end: string | null) => void;
  /** Called once a complete range is chosen (or cleared), so controlled popovers can close. */
  onCloseAfterSelect?: () => void;
  /** Marks the content so quick add treats clicks inside it as inside the panel. */
  quickAdd?: boolean;
}

function monthHeading(monthStart: string): string {
  const [year, month] = monthStart.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1)));
}

/** Weeks of dates starting from the Sunday on or before the month's first day. */
function calendarCells(monthStart: string): string[] {
  const firstWeekday = new Date(`${monthStart}T00:00:00Z`).getUTCDay();
  const start = addDays(monthStart, -firstWeekday);
  const [year, month] = monthStart.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const total = firstWeekday + daysInMonth <= 35 ? 35 : 42;
  return Array.from({ length: total }, (_, index) => addDays(start, index));
}

/** Native-looking calendar pop-up content shared by quick add, task rows, and task details. */
export function DatePickerContent({
  value,
  endValue = null,
  today,
  onChange,
  onRangeChange,
  onCloseAfterSelect,
  quickAdd = false,
}: DatePickerContentProps) {
  const rangeMode = onRangeChange !== undefined;
  const [calendarMonth, setCalendarMonth] = useState(
    () => `${(value ?? today).slice(0, 7)}-01`,
  );
  const [rangeStage, setRangeStage] = useState<'start' | 'end'>('start');
  const [hoverDate, setHoverDate] = useState<string | null>(null);

  const previewEnd = rangeMode
    ? rangeStage === 'end'
      ? (hoverDate ?? endValue ?? null)
      : (endValue ?? null)
    : null;

  let orderedStart = value;
  let orderedEnd = previewEnd;
  if (orderedStart && orderedEnd && orderedStart > orderedEnd) {
    [orderedStart, orderedEnd] = [orderedEnd, orderedStart];
  }
  const hasRange = Boolean(orderedStart && orderedEnd && orderedStart !== orderedEnd);

  function handleSelectDate(date: string) {
    if (!rangeMode) {
      onChange?.(date);
      return;
    }
    if (rangeStage === 'start') {
      setRangeStage('end');
      setHoverDate(null);
      onRangeChange(date, null);
      return;
    }
    setRangeStage('start');
    setHoverDate(null);
    if (value && date < value) {
      onRangeChange(date, value);
    } else if (value && date === value) {
      onRangeChange(value, null);
    } else {
      onRangeChange(value, date);
    }
    onCloseAfterSelect?.();
  }

  function handleClear() {
    if (rangeMode) {
      setRangeStage('start');
      setHoverDate(null);
      onRangeChange(null, null);
      onCloseAfterSelect?.();
      return;
    }
    onChange?.(null);
  }

  const quickOptions = [
    ['Today', today],
    ['Tomorrow', addDays(today, 1)],
    ['Next week', addDays(today, 7)],
  ] as const;

  return (
    <Popover.Portal>
      <Popover.Content
        className="date-popover w-[296px]"
        data-quick-add-popover={quickAdd ? 'true' : undefined}
        data-range-picker={rangeMode ? 'true' : undefined}
        sideOffset={6}
        align="start"
        collisionPadding={12}
        onClick={(event) => {
          // The popover is portaled but still bubbles through the React tree.
          // Keep calendar interaction from activating the parent task row.
          event.stopPropagation();
        }}
      >
        {rangeMode && (
          <p
            className="mb-2 text-[11px] leading-4 font-medium text-muted"
            data-testid="date-range-hint"
          >
            {rangeStage === 'start'
              ? 'Select a start date, then an end date.'
              : 'Select the end date.'}
          </p>
        )}

        <div className="mb-2 grid grid-cols-3 gap-1.5">
          {quickOptions.map(([label, date]) => {
            const selected = value === date || (orderedEnd !== null && orderedEnd === date);
            const button = (
              <button
                type="button"
                onClick={() => handleSelectDate(date)}
                className={cn(
                  'rounded-md px-1.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors',
                  selected
                    ? 'bg-accent-soft text-accent'
                    : 'bg-hover/70 text-ink hover:bg-hover',
                )}
              >
                {label}
              </button>
            );
            return rangeMode ? (
              <Fragment key={label}>{button}</Fragment>
            ) : (
              <Popover.Close asChild key={label}>
                {button}
              </Popover.Close>
            );
          })}
        </div>

        <div className="date-calendar">
          <div className="mb-1.5 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setCalendarMonth((month) => addMonths(month, -1))}
              className="icon-btn h-7 w-7"
              aria-label="Previous month"
            >
              <ChevronLeft size={15} aria-hidden="true" />
            </button>
            <span className="text-[13px] font-semibold text-ink" aria-live="polite">
              {monthHeading(calendarMonth)}
            </span>
            <button
              type="button"
              onClick={() => setCalendarMonth((month) => addMonths(month, 1))}
              className="icon-btn h-7 w-7"
              aria-label="Next month"
            >
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-7 text-center text-[11px] font-medium text-faint">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((weekday) => (
              <span key={weekday} className="py-1">
                {weekday}
              </span>
            ))}
          </div>
          <div
            className="grid grid-cols-7 gap-y-0.5"
            onMouseLeave={() => {
              if (rangeMode) setHoverDate(null);
            }}
          >
            {calendarCells(calendarMonth).map((date) => {
              const inMonth = date.slice(0, 7) === calendarMonth.slice(0, 7);
              const isStartEndpoint = orderedStart === date;
              const isEndEndpoint = orderedEnd !== null && orderedEnd === date;
              const isEndpoint = isStartEndpoint || isEndEndpoint;
              const inRange =
                orderedStart !== null &&
                orderedEnd !== null &&
                date > orderedStart &&
                date < orderedEnd;
              const isToday = date === today;
              const band =
                hasRange &&
                orderedStart !== null &&
                orderedEnd !== null &&
                date >= orderedStart &&
                date <= orderedEnd;

              const button = (
                <button
                  type="button"
                  onClick={() => handleSelectDate(date)}
                  onMouseEnter={
                    rangeMode && rangeStage === 'end'
                      ? () => setHoverDate(date)
                      : undefined
                  }
                  aria-label={formatFullDate(date)}
                  aria-pressed={isEndpoint}
                  className={cn(
                    'flex h-8 w-8 items-center justify-center rounded-full text-[12px] tabular-nums transition-colors',
                    isEndpoint
                      ? 'bg-accent font-semibold text-white'
                      : inRange
                        ? 'text-accent hover:bg-accent/15'
                        : inMonth
                          ? 'text-ink hover:bg-hover'
                          : 'text-faint/50 hover:bg-hover',
                    !isEndpoint && !inRange && isToday && 'font-semibold text-accent',
                  )}
                >
                  {Number(date.slice(8, 10))}
                </button>
              );

              return (
                <div
                  key={date}
                  className={cn(
                    'flex h-8 items-center justify-center',
                    band && 'bg-accent-soft',
                    band && isStartEndpoint && 'rounded-l-full',
                    band && isEndEndpoint && 'rounded-r-full',
                  )}
                >
                  {rangeMode ? (
                    button
                  ) : (
                    <Popover.Close asChild>{button}</Popover.Close>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="date-native-field mt-2.5">
          <input
            type="date"
            aria-label="Pick a date"
            value={value ?? ''}
            onChange={(event) => {
              const next = event.target.value;
              if (rangeMode) {
                if (isValidDateString(next)) handleSelectDate(next);
                else {
                  onRangeChange(null, null);
                  onCloseAfterSelect?.();
                }
                return;
              }
              onChange?.(isValidDateString(next) ? next : null);
            }}
            onClick={(event) => openNativeDatePicker(event.currentTarget)}
            className="text-field date-field px-2.5 py-1.5 text-[13px]"
          />
        </div>
        {value && (
          rangeMode ? (
            <button
              type="button"
              onClick={handleClear}
              className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <X size={13} aria-hidden="true" />
              Clear dates
            </button>
          ) : (
            <Popover.Close asChild>
              <button
                type="button"
                onClick={handleClear}
                className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
              >
                <X size={13} aria-hidden="true" />
                Clear due date
              </button>
            </Popover.Close>
          )
        )}
      </Popover.Content>
    </Popover.Portal>
  );
}
