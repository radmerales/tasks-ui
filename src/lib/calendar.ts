import { addDays } from './dates';
import type { Task } from '../types';

function toGoogleDate(date: string): string {
  return date.replaceAll('-', '');
}

/**
 * Creates an official Google Calendar "add event" template link.
 * Nothing is sent until the user opens the link and saves the event in Google Calendar.
 */
export function buildGoogleCalendarUrl(
  task: Pick<Task, 'title' | 'description' | 'tags' | 'dueDate'>,
): string {
  if (!task.dueDate) throw new Error('A due date is required for a calendar link');

  const params = new URLSearchParams();
  params.set('action', 'TEMPLATE');
  params.set('text', task.title);
  params.set('dates', `${toGoogleDate(task.dueDate)}/${toGoogleDate(addDays(task.dueDate, 1))}`);

  const details: string[] = [];
  if (task.description.trim()) details.push(task.description.trim());
  if (task.tags.length > 0) details.push(task.tags.map((tag) => `#${tag}`).join(' '));
  if (details.length > 0) params.set('details', details.join('\n\n'));

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
