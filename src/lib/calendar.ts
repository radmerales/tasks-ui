import { addDays } from './dates';
import { getListName } from './selectors';
import { isTaskOpen } from './task-status';
import type { Task, TaskList } from '../types';

/** Escapes a TEXT value per RFC 5545 section 3.3.11. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Folds a content line so no physical line exceeds 75 octets (UTF-8),
 * without splitting multi-byte characters. Continuation lines start with a space.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  const byteLength = (text: string) => encoder.encode(text).length;

  if (byteLength(line) <= 75) return line;

  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  let maxBytes = 75;

  for (const char of line) {
    const charBytes = byteLength(char);
    if (currentBytes + charBytes > maxBytes && current.length > 0) {
      chunks.push(current);
      current = char;
      currentBytes = charBytes;
      maxBytes = 74; // continuation lines include a leading space
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }
  if (current.length > 0) chunks.push(current);

  return chunks.map((chunk, index) => (index === 0 ? chunk : ` ${chunk}`)).join('\r\n');
}

function toIcsDate(date: string): string {
  return date.replaceAll('-', '');
}

function toUtcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function eventDescription(task: Task, listName: string): string {
  const parts: string[] = [];
  if (task.description.trim()) parts.push(task.description.trim());
  parts.push(`List: ${listName}`);
  if (task.tags.length > 0) parts.push(`Tags: ${task.tags.map((tag) => `#${tag}`).join(' ')}`);
  return parts.join('\n\n');
}

export interface IcsOptions {
  now?: Date;
  calendarName?: string;
}

/**
 * Builds an RFC 5545 calendar containing all open, dated tasks as all-day events.
 * Tasks without a due date or already completed are omitted.
 */
export function buildIcs(tasks: Task[], lists: TaskList[], options: IcsOptions = {}): string {
  const now = options.now ?? new Date();
  const stamp = toUtcStamp(now);
  const datetime = tasks
    .filter((task) => task.parentId === null && isTaskOpen(task) && task.dueDate)
    .sort((a, b) => {
      const due = (a.dueDate ?? '').localeCompare(b.dueDate ?? '');
      return due !== 0 ? due : b.order - a.order;
    });

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Tasks UI//Tasks Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(options.calendarName ?? 'Tasks UI')}`,
  ];

  for (const task of datetime) {
    const dueDate = task.dueDate as string;
    const listName = getListName(lists, task.listId);

    lines.push(
      'BEGIN:VEVENT',
      `UID:${escapeIcsText(task.id)}@tasks-ui`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${toIcsDate(dueDate)}`,
      `DTEND;VALUE=DATE:${toIcsDate(addDays(dueDate, 1))}`,
      `SUMMARY:${escapeIcsText(task.title)}`,
      `DESCRIPTION:${escapeIcsText(eventDescription(task, listName))}`,
    );

    if (task.tags.length > 0) {
      lines.push(`CATEGORIES:${task.tags.map((tag) => escapeIcsText(tag)).join(',')}`);
    }

    lines.push('STATUS:CONFIRMED', 'TRANSP:TRANSPARENT', 'END:VEVENT');
  }

  lines.push('END:VCALENDAR');

  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}

/**
 * Creates an official Google Calendar "add event" template link.
 * Nothing is sent until the user opens the link and saves the event in Google Calendar.
 */
export function buildGoogleCalendarUrl(task: Pick<Task, 'title' | 'description' | 'tags' | 'dueDate'>): string {
  if (!task.dueDate) throw new Error('A due date is required for a calendar link');

  const params = new URLSearchParams();
  params.set('action', 'TEMPLATE');
  params.set('text', task.title);
  params.set('dates', `${toIcsDate(task.dueDate)}/${toIcsDate(addDays(task.dueDate, 1))}`);

  const details: string[] = [];
  if (task.description.trim()) details.push(task.description.trim());
  if (task.tags.length > 0) details.push(task.tags.map((tag) => `#${tag}`).join(' '));
  if (details.length > 0) params.set('details', details.join('\n\n'));

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function calendarFilename(today: string): string {
  return `tasks-${today}.ics`;
}

export function backupFilename(today: string): string {
  return `tasks-backup-${today}.json`;
}

/** Readable, filesystem-safe filename for a single-task calendar export. */
export function taskIcsFilename(title: string, id: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return `task-${slug || id.slice(0, 8)}.ics`;
}
