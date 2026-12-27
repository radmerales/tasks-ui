import { describe, expect, it } from 'vitest';
import { parseHash, viewKey, viewToHash } from './router';
import type { View } from '../types';

describe('hash routing', () => {
  const views: View[] = [
    { kind: 'inbox' },
    { kind: 'today' },
    { kind: 'upcoming' },
    { kind: 'completed' },
    { kind: 'list', listId: 'list-work' },
    { kind: 'tag', tag: 'deep work' },
    { kind: 'tag', tag: 'café' },
  ];

  it('round-trips every view through the URL hash', () => {
    for (const view of views) {
      expect(parseHash(viewToHash(view))).toEqual(view);
    }
  });

  it('falls back to Inbox for unknown or malformed hashes', () => {
    expect(parseHash('')).toEqual({ kind: 'inbox' });
    expect(parseHash('#/')).toEqual({ kind: 'inbox' });
    expect(parseHash('#/nonsense')).toEqual({ kind: 'inbox' });
    expect(parseHash('#/list/')).toEqual({ kind: 'inbox' });
    expect(parseHash('#/tag/%E0%A4%A')).toEqual({ kind: 'inbox' });
    expect(parseHash('#/today/extra')).toEqual({ kind: 'inbox' });
  });

  it('produces stable view keys', () => {
    expect(viewKey({ kind: 'inbox' })).toBe('inbox');
    expect(viewKey({ kind: 'list', listId: 'abc' })).toBe('list:abc');
    expect(viewKey({ kind: 'tag', tag: 'work' })).toBe('tag:work');
  });
});
