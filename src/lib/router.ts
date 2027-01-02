import type { View } from '../types';

export function viewToHash(view: View): string {
  switch (view.kind) {
    case 'inbox':
      return '#/inbox';
    case 'all':
      return '#/all';
    case 'today':
      return '#/today';
    case 'habits':
      return '#/habits';
    case 'calendar':
      return '#/calendar';
    case 'completed':
      return '#/completed';
    case 'insights':
      return '#/insights';
    case 'tag':
      return `#/tag/${encodeURIComponent(view.tag)}`;
  }
}

export function parseHash(hash: string): View {
  const path = hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  const [segment, ...rest] = path.split('/');
  const value = rest.join('/');

  switch (segment) {
    case 'all':
      return value ? { kind: 'inbox' } : { kind: 'all' };
    case 'today':
      return value ? { kind: 'inbox' } : { kind: 'today' };
    case 'habits':
      return value ? { kind: 'inbox' } : { kind: 'habits' };
    case 'upcoming':
      return value ? { kind: 'inbox' } : { kind: 'all' };
    case 'calendar':
      return value ? { kind: 'inbox' } : { kind: 'calendar' };
    case 'completed':
      return value ? { kind: 'inbox' } : { kind: 'completed' };
    case 'insights':
      return value ? { kind: 'inbox' } : { kind: 'insights' };
    case 'tag': {
      let tag: string;
      try {
        tag = decodeURIComponent(value);
      } catch {
        return { kind: 'inbox' };
      }
      return tag ? { kind: 'tag', tag } : { kind: 'inbox' };
    }
    default:
      return { kind: 'inbox' };
  }
}

export function viewKey(view: View): string {
  switch (view.kind) {
    case 'tag':
      return `tag:${view.tag}`;
    default:
      return view.kind;
  }
}

export function isViewActive(current: View, target: View): boolean {
  return viewKey(current) === viewKey(target);
}
