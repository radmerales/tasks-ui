import { addDays, addMonths, upcomingWeekendDate } from './dates';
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

export interface DateSuggestion {
  id: 'today' | 'tomorrow' | 'weekend' | 'next-week' | 'next-month';
  label: string;
  /** Resolved local date in YYYY-MM-DD form. */
  date: string;
  /** Compact tokens accepted directly, e.g. `@today` or `@nextweek`. */
  tokens: string[];
}

export interface ConsumedValue {
  segments: QuickAddSegment[];
  /** The uncommitted trailing word currently being typed. */
  pending: string;
  /** Set when a committed `@date` token resolved to a due date. */
  dueDate?: string;
}

export interface FinalizedQuickAdd {
  segments: QuickAddSegment[];
  title: string;
  tags: string[];
  /** Set when a pending `@date` token resolved to a due date. */
  dueDate?: string;
}

export interface QuickAddParseOptions {
  /** Enables `@date` token resolution against local dates. */
  today?: string;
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
  options: QuickAddParseOptions = {},
): ConsumedValue {
  let next = segments;
  let pending = '';
  let dueDate: string | undefined;
  let index = 0;

  while (index < value.length) {
    const rest = value.slice(index);
    const whitespace = /^\s+/.exec(rest);
    if (whitespace) {
      if (pending) {
        const resolvedDate = options.today ? resolveDateToken(pending, options.today) : null;
        if (resolvedDate) {
          dueDate = resolvedDate;
        } else {
          next = appendWord(next, pending);
        }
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

  const consumed: ConsumedValue = { segments: next, pending };
  if (dueDate) consumed.dueDate = dueDate;
  return consumed;
}

/** Produces the final title/tags for a task, committing any pending input word. */
export function finalizeQuickAdd(
  segments: QuickAddSegment[],
  pending: string,
  options: QuickAddParseOptions = {},
): FinalizedQuickAdd {
  const trimmedPending = pending.trim();
  const resolvedDate =
    trimmedPending && options.today ? resolveDateToken(trimmedPending, options.today) : null;
  const finished =
    trimmedPending && !resolvedDate ? appendWord(segments, trimmedPending) : segments;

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

  const finalized: FinalizedQuickAdd = { segments: finished, title, tags };
  if (resolvedDate) finalized.dueDate = resolvedDate;
  return finalized;
}

/** Consumes subtask input as plain title text, without tag or date parsing. */
export function consumePlainTextValue(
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
        next = appendText(next, pending);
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

/** Final plain-text subtask title from committed segments and the pending input. */
export function finalizePlainTextTitle(segments: QuickAddSegment[], pending: string): string {
  const trimmedPending = pending.trim();
  const finished = trimmedPending ? appendText(segments, trimmedPending) : segments;
  return finished
    .filter((segment): segment is { kind: 'text'; value: string } => segment.kind === 'text')
    .map((segment) => segment.value)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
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
  const match = /^#([\p{L}\p{N}_/-]*)$/u.exec(input);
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

/** When the pending input is an @date token (including a lone "@"), returns the query. */
export function getActiveDateQuery(input: string): string | null {
  const match = /^@([\p{L}\p{N}_-]*)$/u.exec(input);
  return match ? (match[1] ?? '') : null;
}

function normalizeDateKey(value: string): string {
  return value
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

/** Date shortcuts offered from the quick-add `@` menu, relative to `today`. */
export function getDateSuggestions(today: string): DateSuggestion[] {
  return [
    { id: 'today', label: 'Today', date: today, tokens: ['today'] },
    {
      id: 'tomorrow',
      label: 'Tomorrow',
      date: addDays(today, 1),
      tokens: ['tomorrow'],
    },
    {
      id: 'weekend',
      label: 'This weekend',
      date: upcomingWeekendDate(today),
      tokens: ['weekend', 'thisweekend'],
    },
    {
      id: 'next-week',
      label: 'Next week',
      date: addDays(today, 7),
      tokens: ['nextweek'],
    },
    {
      id: 'next-month',
      label: 'Next month',
      date: addMonths(today, 1),
      tokens: ['nextmonth'],
    },
  ];
}

/** Prefix matches first, then substring matches against labels and compact tokens. */
export function filterDateSuggestions(
  all: DateSuggestion[],
  query: string,
): DateSuggestion[] {
  const key = normalizeDateKey(query);
  if (!key) return all;

  const keysFor = (suggestion: DateSuggestion) => [
    normalizeDateKey(suggestion.label),
    ...suggestion.tokens,
  ];
  const prefix = all.filter((suggestion) =>
    keysFor(suggestion).some((value) => value.startsWith(key)),
  );
  const contains = all.filter(
    (suggestion) =>
      !prefix.includes(suggestion) &&
      keysFor(suggestion).some((value) => value.includes(key)),
  );
  return [...prefix, ...contains];
}

/** Resolves an exact `@today` / `@tomorrow` / `@nextweek`-style token. */
export function resolveDateToken(token: string, today: string): string | null {
  if (!token.startsWith('@')) return null;
  const key = normalizeDateKey(token.slice(1));
  if (!key) return null;
  const match = getDateSuggestions(today).find(
    (suggestion) =>
      normalizeDateKey(suggestion.label) === key || suggestion.tokens.includes(key),
  );
  return match?.date ?? null;
}
