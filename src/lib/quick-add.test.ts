import { describe, expect, it } from 'vitest';
import {
  appendText,
  appendWord,
  collectTagSuggestions,
  consumeQuickAddValue,
  filterTagSuggestions,
  finalizeQuickAdd,
  getActiveTagQuery,
  removeLastCharacter,
  removeTagAt,
  type QuickAddSegment,
} from './quick-add';
import { createSampleData } from './sample-data';

const TODAY = '2026-12-27';
const NOW = new Date('2026-12-27T12:00:00.000Z');

describe('quick add segments', () => {
  it('appends text while merging adjacent text segments', () => {
    const first = appendText([], 'Email ');
    expect(first).toEqual([{ kind: 'text', value: 'Email ' }]);
    expect(appendText(first, 'Sam ')).toEqual([{ kind: 'text', value: 'Email Sam ' }]);
    expect(appendText([...first, { kind: 'tag', tag: 'work' }], ' ')).toEqual([
      { kind: 'text', value: 'Email ' },
      { kind: 'tag', tag: 'work' },
      { kind: 'text', value: ' ' },
    ]);
  });

  it('turns valid hashtags into normalized tag pills and ignores duplicates', () => {
    const one = appendWord([], '#Work');
    expect(one).toEqual([{ kind: 'tag', tag: 'work' }]);
    expect(appendWord(one, '#work')).toEqual(one);
    expect(appendWord([], '#Café')).toEqual([{ kind: 'tag', tag: 'café' }]);

    // Invalid tag tokens stay as plain text.
    expect(appendWord([], '#123')).toEqual([{ kind: 'text', value: '#123' }]);
    expect(appendWord([], '#')).toEqual([{ kind: 'text', value: '#' }]);
    expect(appendWord([], 'Email')).toEqual([{ kind: 'text', value: 'Email' }]);
  });

  it('commits words on whitespace and keeps the trailing word pending', () => {
    const consumed = consumeQuickAddValue([], 'Email Sam about launch #Work #urgent #work ');

    expect(consumed.pending).toBe('');
    expect(consumed.segments).toEqual([
      { kind: 'text', value: 'Email Sam about launch ' },
      { kind: 'tag', tag: 'work' },
      { kind: 'text', value: ' ' },
      { kind: 'tag', tag: 'urgent' },
      { kind: 'text', value: '  ' },
    ]);

    const midWord = consumeQuickAddValue([], 'Buy milk');
    expect(midWord).toEqual({
      segments: [{ kind: 'text', value: 'Buy ' }],
      pending: 'milk',
    });

    const tagPending = consumeQuickAddValue([], 'Prep notes #wo');
    expect(tagPending).toEqual({
      segments: [{ kind: 'text', value: 'Prep notes ' }],
      pending: '#wo',
    });
  });

  it('ends a tag suggestion on space by committing the typed hashtag and adding a space', () => {
    const consumed = consumeQuickAddValue([], 'Prep #per ');
    expect(consumed).toEqual({
      segments: [
        { kind: 'text', value: 'Prep ' },
        { kind: 'tag', tag: 'per' },
        { kind: 'text', value: ' ' },
      ],
      pending: '',
    });

    // Continuing to type after the space starts a new title word.
    const continued = consumeQuickAddValue(consumed.segments, 'follow up');
    expect(continued.pending).toBe('up');
    expect(finalizeQuickAdd(continued.segments, continued.pending)).toMatchObject({
      title: 'Prep follow up',
      tags: ['per'],
    });
  });

  it('handles leading and repeated whitespace while keeping pending text intact', () => {
    expect(consumeQuickAddValue([], '   ')).toEqual({
      segments: [{ kind: 'text', value: '   ' }],
      pending: '',
    });
    expect(consumeQuickAddValue([], '  Buy  milk')).toEqual({
      segments: [{ kind: 'text', value: '  Buy  ' }],
      pending: 'milk',
    });
    expect(consumeQuickAddValue([], '')).toEqual({ segments: [], pending: '' });
  });

  it('finalizes titles and tags from pills, committed text, and pending input', () => {
    const segments: QuickAddSegment[] = [
      { kind: 'text', value: 'Draft proposal ' },
      { kind: 'tag', tag: 'client' },
      { kind: 'text', value: ' ' },
    ];

    expect(finalizeQuickAdd(segments, '#FollowUp')).toEqual({
      segments: [
        { kind: 'text', value: 'Draft proposal ' },
        { kind: 'tag', tag: 'client' },
        { kind: 'text', value: ' ' },
        { kind: 'tag', tag: 'followup' },
      ],
      title: 'Draft proposal',
      tags: ['client', 'followup'],
    });

    expect(finalizeQuickAdd([{ kind: 'text', value: 'Buy ' }], 'milk')).toMatchObject({
      title: 'Buy milk',
      tags: [],
    });

    expect(finalizeQuickAdd([{ kind: 'tag', tag: 'only' }], '')).toMatchObject({
      title: '',
      tags: ['only'],
    });
  });

  it('removes one character or a whole pill when backspacing at the start of the input', () => {
    const textAfterPill: QuickAddSegment[] = [
      { kind: 'text', value: 'Email ' },
      { kind: 'tag', tag: 'work' },
      { kind: 'text', value: ' ' },
    ];
    expect(removeLastCharacter(textAfterPill)).toEqual([
      { kind: 'text', value: 'Email ' },
      { kind: 'tag', tag: 'work' },
    ]);
    expect(removeLastCharacter([{ kind: 'text', value: 'Email ' }, { kind: 'tag', tag: 'work' }])).toEqual([
      { kind: 'text', value: 'Email ' },
    ]);
    expect(removeLastCharacter([{ kind: 'text', value: 'Email ' }])).toEqual([
      { kind: 'text', value: 'Email' },
    ]);
    expect(removeLastCharacter([{ kind: 'text', value: 'E' }])).toEqual([]);
    expect(removeLastCharacter([])).toEqual([]);
  });

  it('removes a tag pill at a specific index only', () => {
    const segments: QuickAddSegment[] = [
      { kind: 'tag', tag: 'one' },
      { kind: 'text', value: 'Title ' },
      { kind: 'tag', tag: 'two' },
    ];
    expect(removeTagAt(segments, 0)).toEqual([
      { kind: 'text', value: 'Title ' },
      { kind: 'tag', tag: 'two' },
    ]);
    expect(removeTagAt(segments, 1)).toBe(segments);
  });
});

describe('tag suggestions', () => {
  it('detects an active hashtag query, including a lone hash', () => {
    expect(getActiveTagQuery('')).toBeNull();
    expect(getActiveTagQuery('word')).toBeNull();
    expect(getActiveTagQuery('word#tag')).toBeNull();
    expect(getActiveTagQuery('#bad!')).toBeNull();
    expect(getActiveTagQuery('#')).toBe('');
    expect(getActiveTagQuery('#wo')).toBe('wo');
    expect(getActiveTagQuery('#Deep_Work-2')).toBe('Deep_Work-2');
    expect(getActiveTagQuery('#café')).toBe('café');
  });

  it('collects all known tags ordered by open usage then name', () => {
    const data = createSampleData(TODAY, NOW);
    const tags = collectTagSuggestions(data.tasks);

    expect(tags.map((tag) => tag.name)).toEqual([
      'work',
      'focus',
      'personal',
      'errands',
      'health',
      'home',
      'weekend',
    ]);
    expect(tags.find((tag) => tag.name === 'work')).toEqual({
      name: 'work',
      openCount: 3,
      totalCount: 3,
    });
    // Tags from done tasks remain available for autocomplete.
    expect(tags.find((tag) => tag.name === 'personal')).toEqual({
      name: 'personal',
      openCount: 2,
      totalCount: 3,
    });
  });

  it('filters suggestions with prefix matches first, then substring matches', () => {
    const data = createSampleData(TODAY, NOW);
    const tags = collectTagSuggestions(data.tasks);

    expect(filterTagSuggestions(tags, '').map((tag) => tag.name)).toEqual(
      tags.map((tag) => tag.name),
    );
    expect(filterTagSuggestions(tags, 'w').map((tag) => tag.name)).toEqual(['work', 'weekend']);
    expect(filterTagSuggestions(tags, 'W').map((tag) => tag.name)).toEqual(['work', 'weekend']);
    expect(filterTagSuggestions(tags, 'per').map((tag) => tag.name)).toEqual(['personal']);
    expect(filterTagSuggestions(tags, 'or').map((tag) => tag.name)).toEqual(['work']);
    expect(filterTagSuggestions(tags, 'zzz')).toEqual([]);

    const custom = [
      { name: 'alpha', openCount: 1, totalCount: 1 },
      { name: 'beta', openCount: 1, totalCount: 1 },
      { name: 'alphabet', openCount: 1, totalCount: 1 },
    ];
    expect(filterTagSuggestions(custom, 'alp').map((tag) => tag.name)).toEqual([
      'alpha',
      'alphabet',
    ]);
    expect(filterTagSuggestions(custom, 'ha').map((tag) => tag.name)).toEqual([
      'alpha',
      'alphabet',
    ]);
  });
});
