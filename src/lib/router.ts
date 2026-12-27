import type { View } from '../types';

export function viewToHash(view: View): string {
  switch (view.kind) {
    case 'inbox':
      return '#/inbox';
    case 'today':
      return '#/today';
    case 'upcoming':
      return '#/upcoming';
    case 'completed':
      return '#/completed';
    case 'list':
      return `#/list/${encodeURIComponent(view.listId)}`;
    case 'tag':
      return `#/tag/${encodeURIComponent(view.tag)}`;
  }
}

export function parseHash(hash: string): View {
  const path = hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  const [segment, ...rest] = path.split('/');
  const value = rest.join('/');

  switch (segment) {
    case 'today':
      return value ? { kind: 'inbox' } : { kind: 'today' };
    case 'upcoming':
      return value ? { kind: 'inbox' } : { kind: 'upcoming' };
    case 'completed':
      return value ? { kind: 'inbox' } : { kind: 'completed' };
    case 'list': {
      let listId: string;
      try {
        listId = decodeURIComponent(value);
      } catch {
        return { kind: 'inbox' };
      }
      return listId ? { kind: 'list', listId } : { kind: 'inbox' };
    }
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
    case 'list':
      return `list:${view.listId}`;
    case 'tag':
      return `tag:${view.tag}`;
    default:
      return view.kind;
  }
}

export function isViewActive(current: View, target: View): boolean {
  return viewKey(current) === viewKey(target);
}
