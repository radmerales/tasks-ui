import { describe, expect, it } from 'vitest';
import type { View } from '../types';
import {
  SWIPE_DOWN_THRESHOLD,
  SWIPE_HORIZONTAL_THRESHOLD,
  cyclePrimaryView,
  resolveCarouselCommit,
  resolveSwipe,
} from './swipe';

describe('resolveSwipe', () => {
  it('resolves horizontal swipes only when they are dominant and past threshold', () => {
    expect(resolveSwipe(-SWIPE_HORIZONTAL_THRESHOLD, 0)).toBe('left');
    expect(resolveSwipe(SWIPE_HORIZONTAL_THRESHOLD, 0)).toBe('right');
    expect(resolveSwipe(-SWIPE_HORIZONTAL_THRESHOLD - 20, 10)).toBe('left');
    expect(resolveSwipe(SWIPE_HORIZONTAL_THRESHOLD - 1, 0)).toBeNull();
    expect(resolveSwipe(SWIPE_HORIZONTAL_THRESHOLD, SWIPE_HORIZONTAL_THRESHOLD)).toBeNull();
  });

  it('resolves downward swipes only when they are dominant and past threshold', () => {
    expect(resolveSwipe(0, SWIPE_DOWN_THRESHOLD)).toBe('down');
    expect(resolveSwipe(10, SWIPE_DOWN_THRESHOLD + 30)).toBe('down');
    expect(resolveSwipe(0, SWIPE_DOWN_THRESHOLD - 1)).toBeNull();
    expect(resolveSwipe(0, -SWIPE_DOWN_THRESHOLD - 30)).toBeNull();
    expect(resolveSwipe(SWIPE_DOWN_THRESHOLD, SWIPE_DOWN_THRESHOLD)).toBeNull();
  });

  it('recognizes fast flicks with a lower travel threshold', () => {
    expect(resolveSwipe(-36, 0, 50)).toBe('left');
    expect(resolveSwipe(44, 0, 50)).toBe('right');
    expect(resolveSwipe(0, 44, 50)).toBe('down');
    expect(resolveSwipe(-35, 0, 50)).toBeNull();
    expect(resolveSwipe(0, 43, 50)).toBeNull();
    expect(resolveSwipe(-40, 0, 300)).toBeNull();
  });
});

describe('resolveCarouselCommit', () => {
  it('anchors past the distance threshold', () => {
    expect(resolveCarouselCommit(-90, 600, 390)).toBe('next');
    expect(resolveCarouselCommit(90, 600, 390)).toBe('prev');
    expect(resolveCarouselCommit(-70, 600, 390)).toBeNull();
  });

  it('recognizes quick flicks after a minimum travel distance', () => {
    expect(resolveCarouselCommit(-60, 80, 390)).toBe('next');
    expect(resolveCarouselCommit(60, 80, 390)).toBe('prev');
    expect(resolveCarouselCommit(-30, 20, 390)).toBeNull();
    expect(resolveCarouselCommit(-60, 400, 390)).toBeNull();
  });

  it('ignores invalid widths', () => {
    expect(resolveCarouselCommit(-200, 100, 0)).toBeNull();
  });
});

describe('cyclePrimaryView', () => {
  it('cycles through primary tabs in both directions with wraparound', () => {
    const expectedNext: View[] = [
      { kind: 'all' },
      { kind: 'today' },
      { kind: 'calendar' },
      { kind: 'completed' },
      { kind: 'insights' },
      { kind: 'inbox' },
    ];

    let view: View = { kind: 'inbox' };
    for (const next of expectedNext) {
      view = cyclePrimaryView(view, 'next');
      expect(view).toEqual(next);
    }

    view = { kind: 'inbox' };
    expect(cyclePrimaryView(view, 'prev')).toEqual({ kind: 'insights' });
    expect(cyclePrimaryView({ kind: 'calendar' }, 'prev')).toEqual({ kind: 'today' });
    expect(cyclePrimaryView({ kind: 'all' }, 'prev')).toEqual({ kind: 'inbox' });
  });

  it('starts and ends at the primary tabs from a tag view', () => {
    expect(cyclePrimaryView({ kind: 'tag', tag: 'work' }, 'next')).toEqual({ kind: 'inbox' });
    expect(cyclePrimaryView({ kind: 'tag', tag: 'work' }, 'prev')).toEqual({ kind: 'insights' });
  });
});
