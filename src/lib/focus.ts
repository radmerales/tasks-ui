import { addDays, formatLocalDate, formatShortDate, formatWeekdayDate, formatWeekdayShort } from './dates';
import type { Task } from '../types';

export const FOCUS_STORAGE_KEY = 'tasks-ui-focus-data';
export const FOCUS_DEFAULT_WORK_MINUTES = 25;
export const FOCUS_DEFAULT_BREAK_MINUTES = 5;
export const FOCUS_WORK_MIN = 10;
export const FOCUS_WORK_MAX = 90;
export const FOCUS_BREAK_MIN = 5;
export const FOCUS_BREAK_MAX = 60;
export const FOCUS_STEP = 5;
const MAX_LOG_ENTRIES = 20_000;

export interface FocusSettings {
  workMinutes: number;
  breakMinutes: number;
}

export interface FocusLogEntry {
  id: string;
  /** The task that was selected while focusing (root task or a subtask). */
  taskId: string;
  taskTitle: string;
  parentId: string | null;
  /** Root task tags captured when the block was logged. */
  tags: string[];
  startedAt: string;
  endedAt: string;
  /** Active work seconds, excluding pauses and breaks. */
  seconds: number;
}

export interface FocusData {
  settings: FocusSettings;
  log: FocusLogEntry[];
}

export function createDefaultFocusData(): FocusData {
  return {
    settings: {
      workMinutes: FOCUS_DEFAULT_WORK_MINUTES,
      breakMinutes: FOCUS_DEFAULT_BREAK_MINUTES,
    },
    log: [],
  };
}

export function normalizeFocusMinutes(
  value: unknown,
  kind: 'work' | 'break',
): number {
  const min = kind === 'work' ? FOCUS_WORK_MIN : FOCUS_BREAK_MIN;
  const max = kind === 'work' ? FOCUS_WORK_MAX : FOCUS_BREAK_MAX;
  const fallback = kind === 'work' ? FOCUS_DEFAULT_WORK_MINUTES : FOCUS_DEFAULT_BREAK_MINUTES;
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const stepped = Math.round(value / FOCUS_STEP) * FOCUS_STEP;
  return Math.max(min, Math.min(max, stepped));
}

export function sanitizeFocusData(raw: unknown): FocusData {
  const fallback = createDefaultFocusData();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fallback;
  const record = raw as Record<string, unknown>;
  const settingsRecord =
    record.settings && typeof record.settings === 'object' && !Array.isArray(record.settings)
      ? (record.settings as Record<string, unknown>)
      : {};
  const settings: FocusSettings = {
    workMinutes: normalizeFocusMinutes(settingsRecord.workMinutes, 'work'),
    breakMinutes: normalizeFocusMinutes(settingsRecord.breakMinutes, 'break'),
  };

  const log: FocusLogEntry[] = [];
  if (Array.isArray(record.log)) {
    for (const item of record.log) {
      if (log.length >= MAX_LOG_ENTRIES) break;
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const entry = item as Record<string, unknown>;
      if (typeof entry.id !== 'string' || !entry.id) continue;
      if (typeof entry.taskId !== 'string' || !entry.taskId) continue;
      if (typeof entry.taskTitle !== 'string') continue;
      if (entry.parentId !== null && typeof entry.parentId !== 'string') continue;
      if (typeof entry.startedAt !== 'string' || Number.isNaN(Date.parse(entry.startedAt))) continue;
      if (typeof entry.endedAt !== 'string' || Number.isNaN(Date.parse(entry.endedAt))) continue;
      if (typeof entry.seconds !== 'number' || !Number.isFinite(entry.seconds) || entry.seconds <= 0) {
        continue;
      }
      const tags = Array.isArray(entry.tags)
        ? entry.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 20)
        : [];
      log.push({
        id: entry.id,
        taskId: entry.taskId,
        taskTitle: entry.taskTitle.slice(0, 500),
        parentId: entry.parentId,
        tags,
        startedAt: entry.startedAt,
        endedAt: entry.endedAt,
        seconds: Math.min(Math.max(1, Math.round(entry.seconds)), 24 * 60 * 60),
      });
    }
  }
  return { settings, log };
}

export function loadFocusData(): FocusData {
  if (typeof window === 'undefined') return createDefaultFocusData();
  try {
    const raw = window.localStorage.getItem(FOCUS_STORAGE_KEY);
    if (!raw) return createDefaultFocusData();
    return sanitizeFocusData(JSON.parse(raw));
  } catch {
    return createDefaultFocusData();
  }
}

export function saveFocusData(data: FocusData): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FOCUS_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Storage can be unavailable; the in-memory store still works for the session.
  }
}

/** Active focus seconds as a short human label: 45s, 55m, 1h 15m. */
export function formatFocusDuration(seconds: number): string {
  const rounded = Math.max(0, Math.round(seconds));
  if (rounded === 0) return '0m';
  if (rounded < 60) return `${rounded}s`;
  const totalMinutes = Math.floor(rounded / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${String(minutes).padStart(2, '0')}m` : `${hours}h`;
  }
  return `${minutes}m`;
}

/** Compact clock for the focus timer: 25:00. */
export function formatTimerClock(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

export function formatAxisDuration(seconds: number): string {
  const rounded = Math.max(0, Math.round(seconds));
  if (rounded === 0) return '0';
  const totalMinutes = Math.round(rounded / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    if (minutes === 0) return `${hours}h`;
    if (minutes === 30) return `${hours}.5h`;
    return `${hours}h${minutes}m`;
  }
  return `${totalMinutes}m`;
}

export type InsightsRange = 'today' | 'week' | 'months';
export type InsightsTab = 'task' | 'tag';

/** Bar colors from the approved chart palette. */
export const FOCUS_PALETTE = [
  '#c0392b',
  '#d97b73',
  '#dda04e',
  '#84a394',
  '#9c80d0',
  '#6f9bb5',
  '#c98a5b',
  '#8f9f6b',
] as const;

const DIRECT_COLOR = '#8d867f';

export interface FocusColor {
  strong: string;
  faded: string;
}

function parseHex(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  return [
    Number.parseInt(full.slice(0, 2), 16) || 0,
    Number.parseInt(full.slice(2, 4), 16) || 0,
    Number.parseInt(full.slice(4, 6), 16) || 0,
  ];
}

export function mixWithWhite(hex: string, whiteAmount = 0.78): string {
  const [r, g, b] = parseHex(hex);
  const mix = (channel: number) =>
    Math.round(channel * (1 - whiteAmount) + 255 * whiteAmount);
  const toHex = (channel: number) => channel.toString(16).padStart(2, '0');
  return `#${toHex(mix(r))}${toHex(mix(g))}${toHex(mix(b))}`;
}

export function focusColor(hex: string): FocusColor {
  return { strong: hex, faded: mixWithWhite(hex) };
}

export function focusPalette(keysByTotal: Array<{ key: string; total: number }>): Map<string, FocusColor> {
  const sorted = [...keysByTotal].sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    return a.key.localeCompare(b.key);
  });
  const map = new Map<string, FocusColor>();
  sorted.forEach((item, index) => {
    const hex =
      item.key === '__direct__'
        ? DIRECT_COLOR
        : FOCUS_PALETTE[index % FOCUS_PALETTE.length];
    map.set(item.key, focusColor(hex));
  });
  return map;
}

export interface ResolvedFocusEntry {
  entry: FocusLogEntry;
  date: string;
  hour: number;
  timestamp: number;
  rootId: string;
  rootTitle: string;
  focusedTaskId: string;
  focusedTitle: string;
  tags: string[];
}

/** Resolves every log entry to its root task using current tasks, falling back to snapshots. */
export function resolveFocusEntries(tasks: Task[], log: FocusLogEntry[]): ResolvedFocusEntry[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const resolved: ResolvedFocusEntry[] = [];

  for (const entry of log) {
    const parsed = new Date(entry.startedAt);
    if (Number.isNaN(parsed.getTime())) continue;
    const focused = byId.get(entry.taskId) ?? null;
    let root: Task | null = focused;
    const seen = new Set<string>();
    while (root && root.parentId && byId.has(root.parentId)) {
      if (seen.has(root.id)) break;
      seen.add(root.id);
      root = byId.get(root.parentId) ?? null;
    }
    resolved.push({
      entry,
      date: formatLocalDate(parsed),
      hour: parsed.getHours(),
      timestamp: parsed.getTime(),
      rootId: root?.id ?? entry.taskId,
      rootTitle: root?.title ?? entry.taskTitle,
      focusedTaskId: entry.taskId,
      focusedTitle: focused?.title ?? entry.taskTitle,
      tags: root ? root.tags : entry.tags,
    });
  }
  return resolved;
}

function startOfWeekLocal(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  const weekday = utc.getUTCDay(); // 0 = Sunday
  const offset = (weekday + 6) % 7; // Monday = 0
  return addDays(date, -offset);
}

function hourLabel(hour: number): string {
  if (hour === 0) return '12a';
  if (hour === 12) return '12p';
  return hour < 12 ? `${hour}a` : `${hour - 12}p`;
}

interface RawBucket {
  key: string;
  label: string;
  fullLabel: string;
}

export interface BucketEntry {
  resolved: ResolvedFocusEntry;
  bucketKey: string;
}

function bucketKeyFor(range: InsightsRange, entry: ResolvedFocusEntry): string {
  if (range === 'today') return `h:${entry.hour}`;
  if (range === 'week') return `d:${entry.date}`;
  return `w:${startOfWeekLocal(entry.date)}`;
}

function buildBuckets(
  range: InsightsRange,
  today: string,
  resolved: ResolvedFocusEntry[],
): { buckets: RawBucket[]; entries: BucketEntry[] } {
  if (range === 'today') {
    const todayEntries = resolved.filter((entry) => entry.date === today);
    let minHour = 8;
    let maxHour = 17;
    for (const entry of todayEntries) {
      if (entry.hour < minHour) minHour = entry.hour;
      if (entry.hour > maxHour) maxHour = entry.hour;
    }
    const buckets: RawBucket[] = [];
    for (let hour = minHour; hour <= maxHour; hour += 1) {
      buckets.push({
        key: `h:${hour}`,
        label: hourLabel(hour),
        fullLabel: `${hourLabel(hour)} – ${hourLabel((hour + 1) % 24)}`,
      });
    }
    return {
      buckets,
      entries: todayEntries.map((entry) => ({ resolved: entry, bucketKey: bucketKeyFor(range, entry) })),
    };
  }

  if (range === 'week') {
    const monday = startOfWeekLocal(today);
    const buckets: RawBucket[] = [];
    const keySet = new Set<string>();
    for (let index = 0; index < 7; index += 1) {
      const date = addDays(monday, index);
      const key = `d:${date}`;
      keySet.add(key);
      buckets.push({
        key,
        label: formatWeekdayShort(date),
        fullLabel: formatWeekdayDate(date),
      });
    }
    const entries = resolved
      .filter((entry) => keySet.has(bucketKeyFor('week', entry)))
      .map((entry) => ({ resolved: entry, bucketKey: bucketKeyFor('week', entry) }));
    return { buckets, entries };
  }

  const currentWeek = startOfWeekLocal(today);
  const firstWeek = addDays(currentWeek, -12 * 7);
  const buckets: RawBucket[] = [];
  const keySet = new Set<string>();
  for (let index = 0; index < 13; index += 1) {
    const date = addDays(firstWeek, index * 7);
    const key = `w:${date}`;
    keySet.add(key);
    buckets.push({
      key,
      label: index % 2 === 0 ? formatShortDate(date, today) : '',
      fullLabel: `Week of ${formatShortDate(date, today)}`,
    });
  }
  const entries = resolved
    .filter((entry) => keySet.has(bucketKeyFor('months', entry)))
    .map((entry) => ({ resolved: entry, bucketKey: bucketKeyFor('months', entry) }));
  return { buckets, entries };
}

export function getRangeBuckets(
  range: InsightsRange,
  today: string,
  resolved: ResolvedFocusEntry[],
): { buckets: RawBucket[]; entries: BucketEntry[] } {
  return buildBuckets(range, today, resolved);
}

export function filterResolvedForRange(
  range: InsightsRange,
  today: string,
  resolved: ResolvedFocusEntry[],
): BucketEntry[] {
  return buildBuckets(range, today, resolved).entries;
}

export interface ChartSegment {
  id: string;
  name: string;
  seconds: number;
  sessions: number;
  color: FocusColor;
}

export interface ChartBucket {
  key: string;
  label: string;
  fullLabel: string;
  totalSeconds: number;
  segments: ChartSegment[];
}

export interface FocusChartData {
  buckets: ChartBucket[];
  maxSeconds: number;
  topSeconds: number;
  midSeconds: number;
  colors: Map<string, FocusColor>;
}

function topLevelTag(tag: string): string {
  const slash = tag.indexOf('/');
  return slash < 0 ? tag : tag.slice(0, slash);
}

function computeAxis(maxSeconds: number): { topSeconds: number; midSeconds: number } {
  if (maxSeconds <= 0) return { topSeconds: 7200, midSeconds: 3600 };
  const steps = [1800, 3600, 7200, 10800, 14400, 21600, 28800, 43200, 86400];
  const step = steps.find((candidate) => maxSeconds <= candidate * 3) ?? 108000;
  const top = Math.max(step, Math.ceil(maxSeconds / step) * step);
  return { topSeconds: top, midSeconds: top / 2 };
}

export function buildFocusChartData(
  resolved: ResolvedFocusEntry[],
  range: InsightsRange,
  today: string,
  tab: InsightsTab,
): FocusChartData {
  const { buckets, entries } = buildBuckets(range, today, resolved);
  const totals = new Map<string, { name: string; seconds: number }>();
  const bucketSeries = new Map<string, Map<string, { seconds: number; sessions: number }>>();

  const add = (seriesKey: string, seriesName: string, bucketKey: string, seconds: number) => {
    const existing = totals.get(seriesKey);
    if (existing) existing.seconds += seconds;
    else totals.set(seriesKey, { name: seriesName, seconds });
    let perBucket = bucketSeries.get(bucketKey);
    if (!perBucket) {
      perBucket = new Map();
      bucketSeries.set(bucketKey, perBucket);
    }
    const entry = perBucket.get(seriesKey);
    if (entry) {
      entry.seconds += seconds;
      entry.sessions += 1;
    } else {
      perBucket.set(seriesKey, { seconds, sessions: 1 });
    }
  };

  for (const { resolved: entry, bucketKey } of entries) {
    if (tab === 'task') {
      add(entry.rootId, entry.rootTitle, bucketKey, entry.entry.seconds);
    } else {
      const uniqueTopTags = new Set(entry.tags.map(topLevelTag).filter(Boolean));
      for (const tag of uniqueTopTags) {
        add(tag, `#${tag}`, bucketKey, entry.entry.seconds);
      }
    }
  }

  const paletteSource = Array.from(totals.entries()).map(([key, value]) => ({
    key,
    total: value.seconds,
  }));
  const colors = focusPalette(paletteSource);
  const sortedSeries = Array.from(totals.entries())
    .sort((a, b) => {
      if (b[1].seconds !== a[1].seconds) return b[1].seconds - a[1].seconds;
      return a[0].localeCompare(b[0]);
    })
    .map(([key]) => key);

  const chartBuckets: ChartBucket[] = buckets.map((bucket) => {
    const perBucket = bucketSeries.get(bucket.key) ?? new Map();
    const segments: ChartSegment[] = [];
    for (const seriesKey of sortedSeries) {
      const entry = perBucket.get(seriesKey);
      if (!entry || entry.seconds <= 0) continue;
      const seriesInfo = totals.get(seriesKey);
      const color = colors.get(seriesKey) ?? focusColor(FOCUS_PALETTE[0]);
      segments.push({
        id: seriesKey,
        name: seriesInfo?.name ?? seriesKey,
        seconds: entry.seconds,
        sessions: entry.sessions,
        color,
      });
    }
    return {
      key: bucket.key,
      label: bucket.label,
      fullLabel: bucket.fullLabel,
      totalSeconds: segments.reduce((sum, segment) => sum + segment.seconds, 0),
      segments,
    };
  });

  const maxSeconds = chartBuckets.reduce((max, bucket) => Math.max(max, bucket.totalSeconds), 0);
  const axis = computeAxis(maxSeconds);
  return { buckets: chartBuckets, maxSeconds, ...axis, colors };
}

function allocatePercents(parts: number[]): number[] {
  const total = parts.reduce((sum, part) => sum + part, 0);
  if (total <= 0) return parts.map(() => 0);
  const raw = parts.map((part) => (part / total) * 100);
  const floors = raw.map(Math.floor);
  let remainder = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, frac: value - Math.floor(value) }))
    .sort((a, b) => b.frac - a.frac);
  for (const item of order) {
    if (remainder <= 0) break;
    floors[item.index] = (floors[item.index] ?? 0) + 1;
    remainder -= 1;
  }
  return floors;
}

export interface FocusSubtaskSlice {
  id: string;
  name: string;
  direct: boolean;
  seconds: number;
  sessions: number;
  percent: number;
  color: FocusColor;
}

export interface FocusTaskRow {
  id: string;
  title: string;
  tags: string[];
  seconds: number;
  sessions: number;
  percent: number;
  color: FocusColor;
  slices: FocusSubtaskSlice[];
  rollup: string | null;
}

export function buildTaskBreakdown(
  resolved: ResolvedFocusEntry[],
  range: InsightsRange,
  today: string,
): FocusTaskRow[] {
  const { entries } = buildBuckets(range, today, resolved);
  interface Accumulator {
    id: string;
    title: string;
    tags: string[];
    seconds: number;
    sessions: number;
    directSeconds: number;
    directSessions: number;
    subtasks: Map<string, { id: string; name: string; seconds: number; sessions: number }>;
  }
  const roots = new Map<string, Accumulator>();
  for (const { resolved: entry } of entries) {
    let acc = roots.get(entry.rootId);
    if (!acc) {
      acc = {
        id: entry.rootId,
        title: entry.rootTitle,
        tags: entry.tags,
        seconds: 0,
        sessions: 0,
        directSeconds: 0,
        directSessions: 0,
        subtasks: new Map(),
      };
      roots.set(entry.rootId, acc);
    }
    acc.seconds += entry.entry.seconds;
    acc.sessions += 1;
    if (entry.focusedTaskId === entry.rootId) {
      acc.directSeconds += entry.entry.seconds;
      acc.directSessions += 1;
    } else {
      const existing = acc.subtasks.get(entry.focusedTaskId);
      if (existing) {
        existing.seconds += entry.entry.seconds;
        existing.sessions += 1;
      } else {
        acc.subtasks.set(entry.focusedTaskId, {
          id: entry.focusedTaskId,
          name: entry.focusedTitle,
          seconds: entry.entry.seconds,
          sessions: 1,
        });
      }
    }
  }

  const rows = Array.from(roots.values()).sort((a, b) => {
    if (b.seconds !== a.seconds) return b.seconds - a.seconds;
    return a.title.localeCompare(b.title);
  });
  const rowPercents = allocatePercents(rows.map((row) => row.seconds));
  const colorsByTotal = focusPalette(rows.map((row) => ({ key: row.id, total: row.seconds })));

  return rows.map((row, rowIndex) => {
    const subtasks = Array.from(row.subtasks.values()).sort((a, b) => {
      if (b.seconds !== a.seconds) return b.seconds - a.seconds;
      return a.name.localeCompare(b.name);
    });
    const sliceParts: Array<{
      id: string;
      name: string;
      direct: boolean;
      seconds: number;
      sessions: number;
    }> = [
      ...subtasks.map((subtask) => ({
        id: subtask.id,
        name: subtask.name,
        direct: false,
        seconds: subtask.seconds,
        sessions: subtask.sessions,
      })),
    ];
    if (row.directSeconds > 0) {
      sliceParts.push({
        id: `${row.id}::direct`,
        name: 'Direct on parent',
        direct: true,
        seconds: row.directSeconds,
        sessions: row.directSessions,
      });
    }
    const slicePercents = allocatePercents(sliceParts.map((slice) => slice.seconds));
    const slices: FocusSubtaskSlice[] = sliceParts.map((slice, index) => ({
      ...slice,
      percent: slicePercents[index] ?? 0,
      color: slice.direct
        ? focusColor(DIRECT_COLOR)
        : focusColor(FOCUS_PALETTE[index % FOCUS_PALETTE.length]),
    }));
    const hasSubtasks = slices.some((slice) => !slice.direct);
    const rollup =
      hasSubtasks && slices.length > 1
        ? `Subtask roll-up: ${slices
            .map((slice) => formatFocusDuration(slice.seconds))
            .join(' + ')} = ${formatFocusDuration(row.seconds)} parent total`
        : null;
    return {
      id: row.id,
      title: row.title,
      tags: row.tags,
      seconds: row.seconds,
      sessions: row.sessions,
      percent: rowPercents[rowIndex] ?? 0,
      color: colorsByTotal.get(row.id) ?? focusColor(FOCUS_PALETTE[rowIndex % FOCUS_PALETTE.length]),
      slices,
      rollup,
    };
  });
}

export interface FocusNestedTagRow {
  tag: string;
  depth: number;
  seconds: number;
  sessions: number;
  percentOfParent: number;
}

export interface FocusTagRow {
  tag: string;
  seconds: number;
  sessions: number;
  percent: number;
  nested: FocusNestedTagRow[];
  rollup: string | null;
}

export function buildTagBreakdown(
  resolved: ResolvedFocusEntry[],
  range: InsightsRange,
  today: string,
): FocusTagRow[] {
  const { entries } = buildBuckets(range, today, resolved);
  const totalSecondsAll = entries.reduce((sum, { resolved: entry }) => sum + entry.entry.seconds, 0);
  const topTags = new Map<string, { seconds: number; sessions: number }>();

  for (const { resolved: entry } of entries) {
    const uniqueTop = new Set(entry.tags.map(topLevelTag).filter(Boolean));
    for (const tag of uniqueTop) {
      const current = topTags.get(tag);
      if (current) {
        current.seconds += entry.entry.seconds;
        current.sessions += 1;
      } else {
        topTags.set(tag, { seconds: entry.entry.seconds, sessions: 1 });
      }
    }
  }

  const sortedTop = Array.from(topTags.entries()).sort((a, b) => {
    if (b[1].seconds !== a[1].seconds) return b[1].seconds - a[1].seconds;
    return a[0].localeCompare(b[0]);
  });

  return sortedTop.map(([top, stat]) => {
    const nestedPaths = new Set<string>();
    for (const { resolved: entry } of entries) {
      for (const tag of entry.tags) {
        if (tag.startsWith(`${top}/`)) nestedPaths.add(tag);
      }
    }
    const nested: FocusNestedTagRow[] = Array.from(nestedPaths)
      .sort((a, b) => a.localeCompare(b))
      .map((path) => {
        let seconds = 0;
        let sessions = 0;
        for (const { resolved: entry } of entries) {
          if (entry.tags.some((tag) => tag === path || tag.startsWith(`${path}/`))) {
            seconds += entry.entry.seconds;
            sessions += 1;
          }
        }
        return {
          tag: path,
          depth: Math.max(1, path.split('/').length - 1),
          seconds,
          sessions,
          percentOfParent: stat.seconds > 0 ? Math.round((seconds / stat.seconds) * 100) : 0,
        };
      })
      .filter((row) => row.seconds > 0);

    let rollup: string | null = null;
    if (nested.length > 0) {
      const firstLevel = nested.filter((row) => row.depth === 1);
      const childTotal = firstLevel.reduce((sum, row) => sum + row.seconds, 0);
      const direct = stat.seconds - childTotal;
      if (firstLevel.length > 0 && direct >= 0) {
        const parts = firstLevel.map((row) => formatFocusDuration(row.seconds));
        if (direct > 0) parts.push(formatFocusDuration(direct));
        rollup = `${parts.join(' + ')} = ${formatFocusDuration(stat.seconds)} #${top} total`;
      }
    }

    return {
      tag: top,
      seconds: stat.seconds,
      sessions: stat.sessions,
      percent: totalSecondsAll > 0 ? Math.round((stat.seconds / totalSecondsAll) * 100) : 0,
      nested,
      rollup,
    };
  });
}
