const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

interface DateParts {
  year: number;
  month: number;
  day: number;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function parseDateParts(value: string): DateParts | null {
  const match = DATE_RE.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));

  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

/** Opens the browser's native date picker when the input is available. */
export function openNativeDatePicker(input: HTMLInputElement) {
  if (typeof input.showPicker !== 'function') return;
  try {
    input.showPicker();
  } catch {
    // Ignore picker failures (unsupported context, already open, etc.).
  }
}

/** Returns a local calendar date in YYYY-MM-DD form. */
export function formatLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function todayString(now: Date = new Date()): string {
  return formatLocalDate(now);
}

export function isValidDateString(value: unknown): value is string {
  return typeof value === 'string' && parseDateParts(value) !== null;
}

/** Adds days using calendar arithmetic, independent of DST and timezone. */
export function addDays(date: string, days: number): string {
  const parts = parseDateParts(date);
  if (!parts) throw new Error(`Invalid date: ${date}`);

  const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(
    shifted.getUTCDate(),
  )}`;
}

/** Adds calendar months, clamping the day to the target month's last day. */
export function addMonths(date: string, months: number): string {
  const parts = parseDateParts(date);
  if (!parts) throw new Error(`Invalid date: ${date}`);

  const targetFirst = new Date(Date.UTC(parts.year, parts.month - 1 + months, 1));
  const targetYear = targetFirst.getUTCFullYear();
  const targetMonth = targetFirst.getUTCMonth();
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return `${targetYear}-${pad2(targetMonth + 1)}-${pad2(Math.min(parts.day, lastDay))}`;
}

/** Upcoming Saturday, or today when the date already falls on a weekend day. */
export function upcomingWeekendDate(date: string): string {
  const parts = parseDateParts(date);
  if (!parts) throw new Error(`Invalid date: ${date}`);

  const dayOfWeek = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  if (dayOfWeek === 0 || dayOfWeek === 6) return date;
  return addDays(date, 6 - dayOfWeek);
}

/** Number of calendar days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const a = parseDateParts(from);
  const b = parseDateParts(to);
  if (!a || !b) throw new Error('Invalid date comparison');

  const fromUtc = Date.UTC(a.year, a.month - 1, a.day);
  const toUtc = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((toUtc - fromUtc) / DAY_MS);
}

function asUtcDate(value: string): Date {
  const parts = parseDateParts(value);
  if (!parts) throw new Error(`Invalid date: ${value}`);
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
}

export function formatShortDate(date: string, today: string): string {
  const sameYear = parseDateParts(date)?.year === parseDateParts(today)?.year;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(asUtcDate(date));
}

export function formatWeekdayDate(date: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(asUtcDate(date));
}

/** Short weekday label used in compact calendars and the week board. */
export function formatWeekdayShort(date: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(asUtcDate(date));
}

/** Day of the month for a YYYY-MM-DD date. */
export function formatDayNumber(date: string): string {
  const parts = parseDateParts(date);
  if (!parts) throw new Error(`Invalid date: ${date}`);
  return String(parts.day);
}

/** A forward-looking range of calendar dates starting at `date` (inclusive). */
export function getNextDays(date: string, count: number): string[] {
  if (!Number.isInteger(count) || count < 1) throw new Error('Invalid day count');
  return Array.from({ length: count }, (_, index) => addDays(date, index));
}

/** The seven calendar dates (Sunday through Saturday) of the week containing `date`. */
export function getWeekDates(date: string): string[] {
  const parts = parseDateParts(date);
  if (!parts) throw new Error(`Invalid date: ${date}`);
  const weekday = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day),
  ).getUTCDay();
  const start = addDays(date, -weekday);
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

/** Compact range label for the week containing `date`, such as "Dec 28 – Jan 3". */
export function formatWeekRange(date: string): string {
  const week = getWeekDates(date);
  const start = week[0] as string;
  const end = week[6] as string;
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const startLabel = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(asUtcDate(start));
  const endLabel = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(asUtcDate(end));
  return `${startLabel} – ${endLabel}`;
}

export function formatFullDate(date: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(asUtcDate(date));
}

export function formatHeaderDate(date: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(asUtcDate(date));
}

/** Human-friendly due label used on task rows. */
export function formatDueLabel(date: string, today: string): string {
  const diff = daysBetween(today, date);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff <= 6) {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      timeZone: 'UTC',
    }).format(asUtcDate(date));
  }
  return formatShortDate(date, today);
}

/** Heading used when grouping upcoming tasks by day. */
export function formatUpcomingHeading(date: string, today: string): string {
  const diff = daysBetween(today, date);
  if (diff === 1) return `Tomorrow · ${formatWeekdayDate(date)}`;
  return formatWeekdayDate(date);
}

export function millisecondsUntilNextLocalMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1, 0);
  return Math.max(1_000, next.getTime() - now.getTime());
}
