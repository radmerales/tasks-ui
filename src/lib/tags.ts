import { LIMITS } from './constants';
import { isTaskOpen } from './task-status';
import type { Task } from '../types';

const TAG_SEGMENT_SOURCE = String.raw`[\p{L}][\p{L}\p{N}_-]*`;
const TAG_NAME_RE = new RegExp(
  String.raw`^${TAG_SEGMENT_SOURCE}(?:/${TAG_SEGMENT_SOURCE})*$`,
  'u',
);

export interface QuickAddParts {
  title: string;
  tags: string[];
}

export interface TagInputParts {
  tags: string[];
  invalid: string[];
}

export interface TagSummary {
  name: string;
  openCount: number;
  totalCount: number;
}

/**
 * Normalizes a tag name (without the leading #) to lowercase NFKC.
 * Slashes nest tags, e.g. `work/client`; every segment must be a valid name.
 * Returns null when the name is not valid.
 */
export function normalizeTagName(raw: string): string | null {
  const normalized = raw.normalize('NFKC').trim().toLowerCase();
  if (
    normalized.length === 0 ||
    normalized.length > LIMITS.tagLength ||
    !TAG_NAME_RE.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

function uniqueTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const normalized = normalizeTagName(tag);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}

/**
 * Splits quick-add text into a clean title and #tags.
 * A tag is a whitespace-delimited token starting with # followed by a letter.
 */
export function parseQuickAdd(input: string): QuickAddParts {
  const titleWords: string[] = [];
  const tags: string[] = [];

  for (const token of input.trim().split(/\s+/)) {
    if (!token) continue;

    if (token.startsWith('#') && token.length > 1) {
      const normalized = normalizeTagName(token.slice(1));
      if (normalized) {
        tags.push(normalized);
        continue;
      }
    }

    titleWords.push(token);
  }

  return {
    title: titleWords.join(' ').trim(),
    tags: uniqueTags(tags),
  };
}

/**
 * Parses the dedicated tag field. Every token must be a #hashtag.
 * Invalid tokens are reported so the UI can explain what went wrong.
 */
export function parseTagInput(input: string): TagInputParts {
  const tags: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();

  for (const token of input.split(/[\s,]+/)) {
    if (!token) continue;

    if (!token.startsWith('#') || token.length === 1) {
      invalid.push(token);
      continue;
    }

    const normalized = normalizeTagName(token.slice(1));
    if (!normalized) {
      invalid.push(token);
      continue;
    }

    if (!seen.has(normalized)) {
      seen.add(normalized);
      tags.push(normalized);
    }
  }

  return { tags, invalid };
}

export function formatTags(tags: string[]): string {
  return tags.map((tag) => `#${tag}`).join(' ');
}

/** Open tags first, sorted alphabetically, with open task counts. */
export function summarizeTags(tasks: Task[]): TagSummary[] {
  const counts = new Map<string, TagSummary>();

  for (const task of tasks) {
    if (task.parentId !== null) continue;
    for (const tag of uniqueTags(task.tags)) {
      const entry = counts.get(tag) ?? { name: tag, openCount: 0, totalCount: 0 };
      entry.totalCount += 1;
      if (isTaskOpen(task)) entry.openCount += 1;
      counts.set(tag, entry);
    }
  }

  return [...counts.values()]
    .filter((entry) => entry.openCount > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const TAG_COLOR_COUNT = 8;

/** Human-readable names for each palette tone, used as accessible labels. */
export const TAG_COLOR_NAMES = [
  'Red',
  'Orange',
  'Green',
  'Teal',
  'Blue',
  'Purple',
  'Pink',
  'Gray',
] as const;

function isValidTagColor(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < TAG_COLOR_COUNT
  );
}

/** Keeps only valid tag names and palette indexes from stored or imported colors. */
export function sanitizeTagColors(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const colors: Record<string, number> = {};
  let count = 0;
  for (const [rawTag, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 1000) break;
    const tag = normalizeTagName(rawTag);
    if (!tag || !isValidTagColor(value)) continue;
    colors[tag] = value;
    count += 1;
  }
  return colors;
}

/**
 * Resolves a tag's palette color, preferring an explicit override and then
 * inheriting from a parent tag such as `work` for `work/client`.
 */
export function tagColorIndex(
  tag: string,
  overrides?: Record<string, number>,
): number {
  if (overrides) {
    let path = tag;
    while (path) {
      const override = overrides[path];
      if (isValidTagColor(override)) return override;
      const slash = path.lastIndexOf('/');
      if (slash < 0) break;
      path = path.slice(0, slash);
    }
  }

  let hash = 0;
  for (let i = 0; i < tag.length; i += 1) {
    hash = (hash * 31 + tag.charCodeAt(i)) >>> 0;
  }
  return hash % TAG_COLOR_COUNT;
}
