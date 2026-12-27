import { isTaskOpen } from './task-status';
import { normalizeTagName } from './tags';
import type { Task } from '../types';

/** Inline editor pieces: plain title text and already-formatted tag pills. */
export type QuickAddSegment =
  | { kind: 'text'; value: string }
  | { kind: 'tag'; tag: string };

export interface TagSuggestion {
  name: string;
  openCount: number;
  totalCount: number;
}

export interface ConsumedValue {
  segments: QuickAddSegment[];
  /** The uncommitted trailing word currently being typed. */
  pending: string;
}

export interface FinalizedQuickAdd {
  segments: QuickAddSegment[];
  title: string;
  tags: string[];
}

function normalizeTextSegments(segments: QuickAddSegment[]): QuickAddSegment[] {
  const merged: QuickAddSegment[] = [];
  for (const segment of segments) {
    if (segment.kind === 'text') {
      if (!segment.value) continue;
      const previous = merged[merged.length - 1];
      if (previous?.kind === 'text') {
        merged[merged.length - 1] = { kind: 'text', value: previous.value + segment.value };
      } else {
        merged.push(segment);
      }
    } else {
      merged.push(segment);
    }
  }
  return merged;
}

/** Adds plain text, merging it into the previous text segment when possible. */
export function appendText(segments: QuickAddSegment[], text: string): QuickAddSegment[] {
  if (!text) return segments;
  return normalizeTextSegments([...segments, { kind: 'text', value: text }]);
}

/**
 * Commits a complete word. Valid #hashtags become tag pills; duplicates are ignored;
 * everything else becomes plain title text.
 */
export function appendWord(segments: QuickAddSegment[], word: string): QuickAddSegment[] {
  if (!word) return segments;

  if (word.startsWith('#') && word.length > 1) {
    const tag = normalizeTagName(word.slice(1));
    if (tag) {
      const exists = segments.some((segment) => segment.kind === 'tag' && segment.tag === tag);
      if (exists) return segments;
      return [...segments, { kind: 'tag', tag }];
    }
  }

  return appendText(segments, word);
}

/**
 * Consumes a raw input value, committing every word that ends with whitespace as either
 * a tag pill or title text. A trailing word without whitespace stays pending in the input.
 */
export function consumeQuickAddValue(
  segments: QuickAddSegment[],
  value: string,
): ConsumedValue {
  let next = segments;
  let pending = '';
  let index = 0;

  while (index < value.length) {
    const rest = value.slice(index);
    const whitespace = /^\s+/.exec(rest);
    if (whitespace) {
      if (pending) {
        next = appendWord(next, pending);
        pending = '';
      }
      next = appendText(next, whitespace[0]);
      index += whitespace[0].length;
      continue;
    }

    const word = /^\S+/.exec(rest);
    if (!word) break;
    pending = word[0];
    index += word[0].length;
  }

  return { segments: next, pending };
}

/** Produces the final title/tags for a task, committing any pending input word. */
export function finalizeQuickAdd(
  segments: QuickAddSegment[],
  pending: string,
): FinalizedQuickAdd {
  const trimmedPending = pending.trim();
  const finished = trimmedPending ? appendWord(segments, trimmedPending) : segments;

  const title = finished
    .filter((segment): segment is { kind: 'text'; value: string } => segment.kind === 'text')
    .map((segment) => segment.value)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

  const tags: string[] = [];
  for (const segment of finished) {
    if (segment.kind === 'tag' && !tags.includes(segment.tag)) tags.push(segment.tag);
  }

  return { segments: finished, title, tags };
}

/** Backspace at an empty editor: remove one text character or the whole trailing tag pill. */
export function removeLastCharacter(segments: QuickAddSegment[]): QuickAddSegment[] {
  const last = segments[segments.length - 1];
  if (!last) return segments;
  if (last.kind === 'tag') return segments.slice(0, -1);

  const trimmed = last.value.slice(0, -1);
  if (!trimmed) return segments.slice(0, -1);
  return [...segments.slice(0, -1), { kind: 'text', value: trimmed }];
}

export function removeTagAt(segments: QuickAddSegment[], index: number): QuickAddSegment[] {
  if (segments[index]?.kind !== 'tag') return segments;
  return segments.filter((_, segmentIndex) => segmentIndex !== index);
}

/**
 * When the pending input is a hashtag token (including a lone "#"), returns the query
 * typed after the hash. Returns null for ordinary title text or invalid tag characters.
 */
export function getActiveTagQuery(input: string): string | null {
  const match = /^#([\p{L}\p{N}_-]*)$/u.exec(input);
  return match ? (match[1] ?? '') : null;
}

/** Every tag ever used in the workspace, ordered by open usage then alphabetically. */
export function collectTagSuggestions(tasks: Task[]): TagSuggestion[] {
  const counts = new Map<string, TagSuggestion>();

  for (const task of tasks) {
    if (task.parentId !== null) continue;
    const seen = new Set<string>();
    for (const rawTag of task.tags) {
      const tag = normalizeTagName(rawTag);
      if (!tag || seen.has(tag)) continue;
      seen.add(tag);
      const entry = counts.get(tag) ?? { name: tag, openCount: 0, totalCount: 0 };
      entry.totalCount += 1;
      if (isTaskOpen(task)) entry.openCount += 1;
      counts.set(tag, entry);
    }
  }

  return [...counts.values()].sort(
    (a, b) => b.openCount - a.openCount || a.name.localeCompare(b.name),
  );
}

/** Prefix matches first, then substring matches; an empty query shows every tag. */
export function filterTagSuggestions(
  all: TagSuggestion[],
  query: string,
): TagSuggestion[] {
  const normalized = query.normalize('NFKC').trim().toLowerCase();
  if (!normalized) return all;

  const prefix = all.filter((tag) => tag.name.startsWith(normalized));
  const contains = all.filter(
    (tag) => !tag.name.startsWith(normalized) && tag.name.includes(normalized),
  );
  return [...prefix, ...contains];
}
