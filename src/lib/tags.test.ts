import { describe, expect, it } from 'vitest';
import { createSampleData } from './sample-data';
import {
  formatTags,
  normalizeTagName,
  parseQuickAdd,
  parseTagInput,
  summarizeTags,
  sanitizeTagColors,
  tagColorIndex,
  TAG_COLOR_COUNT,
} from './tags';

describe('tags', () => {
  it('normalizes valid tag names', () => {
    expect(normalizeTagName('Work')).toBe('work');
    expect(normalizeTagName('  Deep_Focus ')).toBe('deep_focus');
    expect(normalizeTagName('café')).toBe('café');
    expect(normalizeTagName('spring-2026')).toBe('spring-2026');
    expect(normalizeTagName('Work/Client')).toBe('work/client');
    expect(normalizeTagName('work/client/urgent-1')).toBe('work/client/urgent-1');
    expect(normalizeTagName('')).toBeNull();
    expect(normalizeTagName('123')).toBeNull();
    expect(normalizeTagName('two words')).toBeNull();
    expect(normalizeTagName('bad!')).toBeNull();
    expect(normalizeTagName('/work')).toBeNull();
    expect(normalizeTagName('work/')).toBeNull();
    expect(normalizeTagName('work//client')).toBeNull();
    expect(normalizeTagName('work/123')).toBeNull();
    expect(normalizeTagName('a'.repeat(33))).toBeNull();
  });

  it('splits quick-add input into a clean title and tags', () => {
    expect(parseQuickAdd('Email Sam about launch #Work #urgent #work')).toEqual({
      title: 'Email Sam about launch',
      tags: ['work', 'urgent'],
    });
    expect(parseQuickAdd('#home Buy milk')).toEqual({ title: 'Buy milk', tags: ['home'] });
    expect(parseQuickAdd('Read #1 bestseller')).toEqual({
      title: 'Read #1 bestseller',
      tags: [],
    });
    expect(parseQuickAdd('Fix C# parser')).toEqual({ title: 'Fix C# parser', tags: [] });
    expect(parseQuickAdd('Write #hashtag, then #review.')).toEqual({
      title: 'Write #hashtag, then #review.',
      tags: [],
    });
    expect(parseQuickAdd('  Plan   trip   #travel  ')).toEqual({
      title: 'Plan trip',
      tags: ['travel'],
    });
    expect(parseQuickAdd('Ship client work #Work/Client #work/client')).toEqual({
      title: 'Ship client work',
      tags: ['work/client'],
    });
    expect(parseQuickAdd('#onlytag')).toEqual({ title: '', tags: ['onlytag'] });
    expect(parseQuickAdd('')).toEqual({ title: '', tags: [] });
  });

  it('parses strict tag fields and reports invalid tokens', () => {
    expect(parseTagInput('#Work #urgent, #work')).toEqual({ tags: ['work', 'urgent'], invalid: [] });
    expect(parseTagInput('')).toEqual({ tags: [], invalid: [] });
    expect(parseTagInput('work #ok')).toEqual({ tags: ['ok'], invalid: ['work'] });
    expect(parseTagInput('#123 # #fine')).toEqual({ tags: ['fine'], invalid: ['#123', '#'] });
    expect(parseTagInput('#work,#home')).toEqual({ tags: ['work', 'home'], invalid: [] });
    expect(parseTagInput('#has,comma')).toEqual({ tags: ['has'], invalid: ['comma'] });
    expect(parseTagInput('#Work/Client #work/client #bad//tag')).toEqual({
      tags: ['work/client'],
      invalid: ['#bad//tag'],
    });
  });

  it('formats tags and summarizes open counts', () => {
    const today = '2026-12-27';
    const data = createSampleData(today);
    const summaries = summarizeTags(data.tasks);
    const names = summaries.map((entry) => entry.name);

    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    expect(summaries.find((entry) => entry.name === 'work')).toEqual({
      name: 'work',
      openCount: 3,
      totalCount: 3,
    });
    expect(summaries.find((entry) => entry.name === 'personal')).toEqual({
      name: 'personal',
      openCount: 2,
      totalCount: 3,
    });
    expect(formatTags(['work', 'urgent'])).toBe('#work #urgent');
  });

  it('assigns deterministic tag colors within the palette', () => {
    for (const tag of ['work', 'home', 'café', 'x']) {
      const index = tagColorIndex(tag);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(TAG_COLOR_COUNT);
      expect(tagColorIndex(tag)).toBe(index);
    }
  });

  it('uses explicit tag colors and inherits them from parent tags', () => {
    expect(tagColorIndex('work', { work: 4 })).toBe(4);
    expect(tagColorIndex('work/client', { work: 4 })).toBe(4);
    expect(tagColorIndex('work/client', { work: 4, 'work/client': 2 })).toBe(2);
    expect(tagColorIndex('work/client', { work: 99 })).toBe(tagColorIndex('work/client'));
  });

  it('sanitizes stored tag colors', () => {
    expect(
      sanitizeTagColors({
        Work: 2,
        home: 7,
        invalid: 8,
        'bad tag': 1,
        negative: -1,
        fractional: 1.5,
      }),
    ).toEqual({ work: 2, home: 7 });
    expect(sanitizeTagColors(null)).toEqual({});
    expect(sanitizeTagColors([])).toEqual({});
  });
});
