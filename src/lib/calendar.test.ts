import { describe, expect, it } from 'vitest';
import { buildGoogleCalendarUrl } from './calendar';

describe('Google Calendar links', () => {
  it('builds a safe template link with all-day dates and details', () => {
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
  });

  it('omits empty descriptions and tags but keeps the due date', () => {
    const parsed = new URL(
      buildGoogleCalendarUrl({
        title: 'Simple task',
        description: '  ',
        tags: [],
        dueDate: '2026-12-28',
      }),
    );

    expect(parsed.searchParams.get('text')).toBe('Simple task');
    expect(parsed.searchParams.get('dates')).toBe('20261228/20261229');
    expect(parsed.searchParams.has('details')).toBe(false);
  });

  it('rejects calendar links for undated tasks', () => {
    expect(() =>
      buildGoogleCalendarUrl({ title: 'No date', description: '', tags: [], dueDate: null }),
    ).toThrow();
  });
});
