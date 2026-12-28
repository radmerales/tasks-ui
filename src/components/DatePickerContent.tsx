import * as Popover from '@radix-ui/react-popover';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useState } from 'react';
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
  today: string;
  onChange: (value: string | null) => void;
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

/** Native-looking calendar pop-up content shared by quick add and task rows. */
export function DatePickerContent({
  value,
  today,
  onChange,
  quickAdd = false,
}: DatePickerContentProps) {
  const [calendarMonth, setCalendarMonth] = useState(
    () => `${(value ?? today).slice(0, 7)}-01`,
  );

  return (
    <Popover.Portal>
      <Popover.Content
        className="date-popover w-[296px]"
        data-quick-add-popover={quickAdd ? 'true' : undefined}
        sideOffset={6}
        align="start"
        collisionPadding={12}
        onClick={(event) => {
          // The popover is portaled but still bubbles through the React tree.
          // Keep calendar interaction from activating the parent task row.
          event.stopPropagation();
        }}
      >
        <div className="mb-2 grid grid-cols-3 gap-1.5">
          {(
            [
              ['Today', today],
              ['Tomorrow', addDays(today, 1)],
              ['Next week', addDays(today, 7)],
            ] as const
          ).map(([label, date]) => (
            <Popover.Close asChild key={label}>
              <button
                type="button"
                onClick={() => onChange(date)}
                className={cn(
                  'rounded-md px-1.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors',
                  value === date
                    ? 'bg-accent-soft text-accent'
                    : 'bg-hover/70 text-ink hover:bg-hover',
                )}
              >
                {label}
              </button>
            </Popover.Close>
          ))}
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
          <div className="grid grid-cols-7 gap-y-0.5">
            {calendarCells(calendarMonth).map((date) => {
              const inMonth = date.slice(0, 7) === calendarMonth.slice(0, 7);
              const selected = value === date;
              const isToday = date === today;
              return (
                <Popover.Close asChild key={date}>
                  <button
                    type="button"
                    onClick={() => onChange(date)}
                    aria-label={formatFullDate(date)}
                    aria-pressed={selected}
                    className={cn(
                      'mx-auto flex h-8 w-8 items-center justify-center rounded-full text-[12px] tabular-nums transition-colors',
                      selected
                        ? 'bg-accent font-semibold text-white'
                        : inMonth
                          ? 'text-ink hover:bg-hover'
                          : 'text-faint/50 hover:bg-hover',
                      !selected && isToday && 'font-semibold text-accent',
                    )}
                  >
                    {Number(date.slice(8, 10))}
                  </button>
                </Popover.Close>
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
              onChange(isValidDateString(next) ? next : null);
            }}
            onClick={(event) => openNativeDatePicker(event.currentTarget)}
            className="text-field date-field px-2.5 py-1.5 text-[13px]"
          />
        </div>
        {value && (
          <Popover.Close asChild>
            <button
              type="button"
              onClick={() => onChange(null)}
              className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <X size={13} aria-hidden="true" />
              Clear due date
            </button>
          </Popover.Close>
        )}
      </Popover.Content>
    </Popover.Portal>
  );
}
