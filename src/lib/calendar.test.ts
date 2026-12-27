import { describe, expect, it } from 'vitest';
import {
  backupFilename,
  buildGoogleCalendarUrl,
  buildIcs,
  calendarFilename,
  escapeIcsText,
  foldIcsLine,
  taskIcsFilename,
} from './calendar';
import { createSampleData } from './sample-data';
import type { Task } from '../types';

const TODAY = '2026-12-27';
const NOW = new Date('2026-12-27T09:30:45.000Z');

function encode(text: string): number {
  return new TextEncoder().encode(text).length;
}

describe('ICS helpers', () => {
  it('escapes special characters in text values', () => {
    expect(escapeIcsText('Plan; review, and ship\\go')).toBe('Plan\\; review\\, and ship\\\\go');
    expect(escapeIcsText('Line one\nLine two\r\nLine three')).toBe(
      'Line one\\nLine two\\nLine three',
    );
  });

  it('folds lines at 75 UTF-8 octets without splitting characters', () => {
    const short = 'SUMMARY:Short';
    expect(foldIcsLine(short)).toBe(short);

    const longAscii = `DESCRIPTION:${'a'.repeat(100)}`;
    const folded = foldIcsLine(longAscii);
    const lines = folded.split('\r\n');
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(encode(line)).toBeLessThanOrEqual(75);
    }
    expect(folded.replace(/\r\n /g, '')).toBe(longAscii);

    const unicode = `SUMMARY:${'🎉'.repeat(30)}`;
    const foldedUnicode = foldIcsLine(unicode);
    const unicodeLines = foldedUnicode.split('\r\n');
    for (const line of unicodeLines) {
      expect(encode(line)).toBeLessThanOrEqual(75);
    }
    expect(foldedUnicode.replace(/\r\n /g, '')).toBe(unicode);
    expect(foldedUnicode).not.toContain('\uFFFD');
  });
});

describe('calendar export', () => {
  it('exports only open, dated tasks as all-day events', () => {
    const data = createSampleData(TODAY, NOW);
    const ics = buildIcs(data.tasks, data.lists, { now: NOW });

    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics).toContain('PRODID:-//Tasks UI//Tasks Calendar//EN');
    expect(ics).toContain('X-WR-CALNAME:Tasks UI');
    expect(ics).toContain('DTSTAMP:20261227T093045Z');

    // 6 open tasks have due dates; both undated tasks and the completed one are omitted.
    expect((ics.match(/BEGIN:VEVENT/g) ?? []).length).toBe(6);
    expect(ics).not.toContain('UID:sample-dentist@tasks-ui');
    expect(ics).not.toContain('UID:sample-water-plants@tasks-ui');
    expect(ics).not.toContain('UID:sample-portfolio@tasks-ui');

    // All-day events use exclusive DTEND = due date + 1 day.
    expect(ics).toContain('DTSTART;VALUE=DATE:20261227');
    expect(ics).toContain('DTEND;VALUE=DATE:20261228');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261231');
    expect(ics).toContain('DTEND;VALUE=DATE:20270101');
    expect(ics).toContain('UID:sample-review-brief@tasks-ui');
    // Doing tasks are still open and belong in the calendar export.
    expect(ics).toContain('UID:sample-demo@tasks-ui');
    expect(ics).toContain('SUMMARY:Review project brief');
    expect(ics).toContain('CATEGORIES:work,focus');
    expect(ics).toContain('List: Inbox');
    expect(ics).toContain('Tags: #work #focus');

    // Every physical line respects the RFC 5545 75-octet limit.
    for (const line of ics.split('\r\n')) {
      expect(encode(line)).toBeLessThanOrEqual(75);
    }
  });

  it('supports custom calendar names and empty task collections', () => {
    const data = createSampleData(TODAY, NOW);
    const single = buildIcs([data.tasks[0] as Task], data.lists, {
      now: NOW,
      calendarName: 'Review; brief, notes',
    });

    expect(single).toContain('X-WR-CALNAME:Review\\; brief\\, notes');
    expect(single).not.toContain('sample-dentist');

    const empty = buildIcs([], data.lists, { now: NOW });
    expect(empty).not.toContain('BEGIN:VEVENT');
    expect(empty).toContain('END:VCALENDAR');
  });

  it('builds a safe Google Calendar template link', () => {
    const url = buildGoogleCalendarUrl({
      title: 'Plan & review; ship',
      description: 'Line one\nLine two',
      tags: ['work', 'focus'],
      dueDate: '2026-12-31',
    });

    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://calendar.google.com');
    expect(parsed.pathname).toBe('/calendar/render');
    expect(parsed.searchParams.get('action')).toBe('TEMPLATE');
    expect(parsed.searchParams.get('text')).toBe('Plan & review; ship');
    expect(parsed.searchParams.get('dates')).toBe('20261231/20270101');
    expect(parsed.searchParams.get('details')).toBe('Line one\nLine two\n\n#work #focus');

    const noDetails = new URL(
      buildGoogleCalendarUrl({
        title: 'Simple task',
        description: '  ',
        tags: [],
        dueDate: '2026-12-28',
      }),
    );
    expect(noDetails.searchParams.get('dates')).toBe('20261228/20261229');
    expect(noDetails.searchParams.has('details')).toBe(false);
  });

  it('rejects calendar links for undated tasks', () => {
    expect(() =>
      buildGoogleCalendarUrl({ title: 'No date', description: '', tags: [], dueDate: null }),
    ).toThrow();
  });

  it('names exported files by local date', () => {
    expect(calendarFilename(TODAY)).toBe('tasks-2026-12-27.ics');
    expect(backupFilename(TODAY)).toBe('tasks-backup-2026-12-27.json');
    expect(taskIcsFilename('Buy weekly groceries!', 'sample-groceries')).toBe(
      'task-buy-weekly-groceries.ics',
    );
    expect(taskIcsFilename('Café planning / review', 'id-12345678')).toBe(
      'task-cafe-planning-review.ics',
    );
    expect(taskIcsFilename('🎉🎉', 'abcdefgh-1234')).toBe('task-abcdefgh.ics');
    expect(taskIcsFilename('   ', 'id-1')).toBe('task-id-1.ics');
  });
});
