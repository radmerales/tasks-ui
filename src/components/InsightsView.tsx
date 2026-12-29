import { BarChart3, ChevronDown, Play } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/cn';
import {
  buildFocusChartData,
  buildTagBreakdown,
  buildTaskBreakdown,
  formatAxisDuration,
  formatFocusDuration,
  resolveFocusEntries,
  type FocusChartData,
  type FocusSubtaskSlice,
  type FocusTaskRow,
  type InsightsRange,
  type InsightsTab,
} from '../lib/focus';
import { useFocus } from '../lib/focus-store';
import { tagColorIndex } from '../lib/tags';
import type { AppData } from '../types';

interface InsightsViewProps {
  data: AppData;
  today: string;
  onStartFocus: () => void;
}

interface ChartHover {
  bucketKey: string;
  segmentId: string;
  name: string;
  seconds: number;
  sessions: number;
  colorStrong: string;
  clientX: number;
  clientY: number;
}

const RANGES: Array<{ value: InsightsRange; label: string; caption: string; subtitle: string; chartTitle: string }> = [
  { value: 'today', label: 'Today', caption: 'Today', subtitle: 'Today · hover a segment for stats', chartTitle: 'Focus by hour' },
  { value: 'week', label: 'Week', caption: 'This week', subtitle: 'This week · hover a segment for stats', chartTitle: 'Focus by day' },
  { value: 'months', label: '3 months', caption: 'Last 3 months', subtitle: 'Last 3 months · hover a segment for stats', chartTitle: 'Focus by week' },
];

function tooltipPlacement(clientX: number, clientY: number): CSSProperties {
  const width = 230;
  const height = 64;
  let left = clientX + 18;
  if (left + width > window.innerWidth - 8) left = clientX - width - 18;
  let top = clientY + 14;
  if (top + height > window.innerHeight - 8) top = clientY - height - 14;
  return { left: Math.max(8, left), top: Math.max(8, top) };
}

function polar(cx: number, cy: number, r: number, pct: number): [number, number] {
  const angle = ((pct * 3.6 - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)];
}

function wedgePath(cx: number, cy: number, r: number, startPct: number, endPct: number): string {
  const [x1, y1] = polar(cx, cy, r, startPct);
  const [x2, y2] = polar(cx, cy, r, endPct);
  const large = endPct - startPct > 50 ? 1 : 0;
  return `M${cx} ${cy} L${x1.toFixed(2)} ${y1.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

function truncateLabel(value: string, max = 24): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

interface PieItem {
  slice: FocusSubtaskSlice;
  index: number;
  startPct: number;
  endPct: number;
  cos: number;
  sin: number;
  side: 'left' | 'right';
  labelY: number;
}

function SubtaskPie({ row }: { row: FocusTaskRow }) {
  const width = 456;
  let acc = 0;
  const items: PieItem[] = row.slices.map((slice, index) => {
    const startPct = acc;
    acc += slice.percent;
    const endPct = acc;
    const midPct = (startPct + endPct) / 2;
    const angle = ((midPct * 3.6 - 90) * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return {
      slice,
      index,
      startPct,
      endPct,
      cos,
      sin,
      side: cos >= 0 ? 'right' : 'left',
      labelY: 0,
    };
  });
  const maxPerSide = Math.max(
    items.filter((item) => item.side === 'left').length,
    items.filter((item) => item.side === 'right').length,
    1,
  );
  const height = Math.max(248, 100 + maxPerSide * 42);
  const cx = 228;
  const cy = height / 2;
  const r = 56;
  for (const side of ['left', 'right'] as const) {
    const list = items
      .filter((item) => item.side === side)
      .sort((a, b) => a.sin - b.sin);
    list.forEach((item, idx) => {
      if (list.length === 1) item.labelY = cy;
      else if (list.length === 2) item.labelY = idx === 0 ? 54 : height - 54;
      else {
        const top = 44;
        const bottom = height - 44;
        item.labelY = top + (idx * (bottom - top)) / (list.length - 1);
      }
    });
  }

  return (
    <svg
      className="block h-auto w-full overflow-visible"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Subtasks for ${row.title}`}
    >
      {items.map((item) => {
        const { slice } = item;
        const [dotX, dotY] = polar(cx, cy, r * 0.74, (item.startPct + item.endPct) / 2);
        const [pctX, pctY] = polar(cx, cy, r * 0.5, (item.startPct + item.endPct) / 2);
        const isRight = item.side === 'right';
        const underlineY = item.labelY + 12;
        const elbowX = isRight ? 300 : 156;
        const endX = isRight ? 444 : 12;
        const labelX = isRight ? 312 : 28;
        const markerX = isRight ? 304 : 20;
        const diamond = `M${markerX} ${item.labelY - 4} L${markerX + 4} ${item.labelY} L${markerX} ${item.labelY + 4} L${markerX - 4} ${item.labelY} Z`;
        return (
          <g key={`${slice.id}-${item.index}`}>
            {item.endPct - item.startPct >= 99.99 ? (
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill={slice.color.faded}
                stroke={slice.color.strong}
                strokeWidth="1"
              />
            ) : (
              <path
                d={wedgePath(cx, cy, r, item.startPct, item.endPct)}
                fill={slice.color.faded}
                stroke={slice.color.strong}
                strokeWidth="1"
              />
            )}
            <text
              x={pctX}
              y={pctY + 3}
              textAnchor="middle"
              fontSize="9"
              fontWeight="700"
              fill={slice.color.strong}
            >
              {slice.percent}%
            </text>
            <polyline
              points={`${dotX.toFixed(1)},${dotY.toFixed(1)} ${elbowX},${underlineY} ${endX},${underlineY}`}
              fill="none"
              stroke={slice.color.strong}
              strokeWidth="1"
            />
            <line
              x1={isRight ? 300 : 16}
              y1={underlineY}
              x2={isRight ? 444 : 154}
              y2={underlineY}
              stroke={slice.color.strong}
              strokeWidth="1.2"
            />
            <circle cx={dotX.toFixed(1)} cy={dotY.toFixed(1)} r="2.4" fill={slice.color.strong} />
            <path d={diamond} fill={slice.color.faded} stroke={slice.color.strong} strokeWidth="1" />
            <text x={labelX} y={item.labelY + 3.5} fontSize="10" textAnchor="start">
              <tspan fontWeight="600" fill="var(--color-ink)">
                {truncateLabel(slice.name)}
              </tspan>
              <tspan fontWeight="400" fill="var(--color-faint)">
                {' · '}
                {formatFocusDuration(slice.seconds)}
              </tspan>
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function InsightsView({ data, today, onStartFocus }: InsightsViewProps) {
  const { focusData } = useFocus();
  const [range, setRange] = useState<InsightsRange>('week');
  const [tab, setTab] = useState<InsightsTab>('task');
  const [chartHover, setChartHover] = useState<ChartHover | null>(null);
  const [taskCardId, setTaskCardId] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const cardAnchorRef = useRef<{ left: number; top: number; bottom: number } | null>(null);
  const [cardPos, setCardPos] = useState<{ left: number; top: number } | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const resolved = useMemo(
    () => resolveFocusEntries(data.tasks, focusData.log),
    [data.tasks, focusData.log],
  );
  const chartData: FocusChartData = useMemo(
    () => buildFocusChartData(resolved, range, today, tab),
    [resolved, range, today, tab],
  );
  const taskRows = useMemo(
    () => buildTaskBreakdown(resolved, range, today),
    [resolved, range, today],
  );
  const tagRows = useMemo(
    () => buildTagBreakdown(resolved, range, today),
    [resolved, range, today],
  );
  const rangeMeta = RANGES.find((item) => item.value === range) ?? RANGES[1]!;
  const hasEntries = tab === 'task' ? taskRows.length > 0 : tagRows.length > 0;
  const taskCardRow = taskCardId ? taskRows.find((row) => row.id === taskCardId) ?? null : null;

  useEffect(() => {
    setChartHover(null);
  }, [range, tab]);

  useEffect(
    () => () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    },
    [],
  );

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHideTaskCard = useCallback(() => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => setTaskCardId(null), 180);
  }, [clearHideTimer]);

  const openTaskCard = useCallback(
    (row: FocusTaskRow, element: HTMLElement) => {
      if (!row.slices.some((slice) => !slice.direct)) return;
      clearHideTimer();
      const rect = element.getBoundingClientRect();
      cardAnchorRef.current = { left: rect.left, top: rect.top, bottom: rect.bottom };
      setCardPos(null);
      setTaskCardId(row.id);
    },
    [clearHideTimer],
  );

  useLayoutEffect(() => {
    if (!taskCardId || !cardRef.current || !cardAnchorRef.current) return;
    const width = cardRef.current.offsetWidth;
    const height = cardRef.current.offsetHeight;
    const anchor = cardAnchorRef.current;
    const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8));
    let top = anchor.bottom + 8;
    if (top + height > window.innerHeight - 8) {
      top = Math.max(8, anchor.top - height - 8);
    }
    setCardPos({ left, top });
  }, [taskCardId, taskCardRow]);

  function handleSegmentEnter(
    bucketKey: string,
    segment: { id: string; name: string; seconds: number; sessions: number },
    colorStrong: string,
    event: ReactMouseEvent<HTMLDivElement>,
  ) {
    setChartHover({
      bucketKey,
      segmentId: segment.id,
      name: segment.name,
      seconds: segment.seconds,
      sessions: segment.sessions,
      colorStrong,
      clientX: event.clientX,
      clientY: event.clientY,
    });
  }

  const tagPillClass = (tag: string) =>
    `tag-tone-${tagColorIndex(tag, data.tagColors)} inline-flex items-center rounded-full px-2 py-[3px] text-[10px] leading-[1.4] font-medium whitespace-nowrap`;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4 md:mb-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="hidden text-muted sm:inline-flex" aria-hidden="true">
              <BarChart3 size={17} />
            </span>
            <h1 className="truncate text-[25px] leading-tight font-bold tracking-[-0.025em] text-ink md:text-[28px]">
              Insights
            </h1>
          </div>
          <p className="mt-1 text-[13px] text-muted">
            Time by {tab === 'task' ? 'task' : 'tag'} · rest excluded
          </p>
        </div>
        <div
          role="group"
          aria-label="Insights range"
          className="inline-flex gap-0.5 rounded-full border border-line bg-[#f4f1ee] p-0.5"
        >
          {RANGES.map((option) => {
            const active = option.value === range;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setRange(option.value)}
                aria-pressed={active}
                data-testid={`insights-range-${option.value}`}
                className={cn(
                  'rounded-full px-3 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors',
                  active
                    ? 'bg-canvas text-ink shadow-soft'
                    : 'text-muted hover:text-ink',
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex gap-5 border-b border-[#f3f0ec]">
        {(['task', 'tag'] as const).map((value) => {
          const active = value === tab;
          return (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              aria-pressed={active}
              data-testid={`insights-tab-${value}`}
              className={cn(
                'border-b-[1.5px] pb-2.5 text-[12px] font-medium whitespace-nowrap transition-colors',
                active
                  ? 'border-accent font-semibold text-ink'
                  : 'border-transparent text-faint hover:text-ink',
              )}
            >
              {value === 'task' ? 'By task' : 'By tag'}
            </button>
          );
        })}
      </div>

      <div className="border-b border-[#f3f0ec] pt-4 pb-3.5">
        <div className="mb-2.5 flex items-baseline justify-between gap-3">
          <h2 className="text-[12.5px] font-semibold text-ink">{rangeMeta.chartTitle}</h2>
          <span className="text-[10.5px] text-faint">{rangeMeta.subtitle}</span>
        </div>
        <div className="grid grid-cols-[40px_minmax(0,1fr)]">
          <div className="flex h-[224px] flex-col justify-between pr-2 text-right text-[9.5px] whitespace-nowrap text-faint tabular-nums">
            <span>{formatAxisDuration(chartData.topSeconds)}</span>
            <span>{formatAxisDuration(chartData.midSeconds)}</span>
            <span>0</span>
          </div>
          <div
            className={cn('insight-plot', chartHover && 'has-active')}
            onMouseLeave={() => setChartHover(null)}
          >
            <div className="insight-gridlines" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <div className="insight-cols">
              {chartData.buckets.map((bucket) => {
                const heightPct =
                  chartData.topSeconds > 0
                    ? (bucket.totalSeconds / chartData.topSeconds) * 100
                    : 0;
                return (
                  <div className="insight-col" key={bucket.key}>
                    <div className="insight-bar-box">
                      {bucket.segments.length === 0 ? (
                        <span className="insight-empty" aria-hidden="true" />
                      ) : (
                        <div
                          className="insight-stack"
                          style={{ height: `${Math.max(2, Math.min(100, heightPct))}%` }}
                        >
                          {bucket.segments.map((segment) => {
                            const active =
                              chartHover?.bucketKey === bucket.key &&
                              chartHover.segmentId === segment.id;
                            return (
                              <div
                                key={segment.id}
                                className={cn('insight-seg', active && 'active')}
                                style={
                                  {
                                    flexGrow: segment.seconds,
                                    '--seg-color': segment.color.strong,
                                    '--seg-faded': segment.color.faded,
                                  } as CSSProperties
                                }
                                onMouseEnter={(event) =>
                                  handleSegmentEnter(
                                    bucket.key,
                                    segment,
                                    segment.color.strong,
                                    event,
                                  )
                                }
                                onMouseMove={(event) => {
                                  setChartHover((previous) =>
                                    previous &&
                                    previous.bucketKey === bucket.key &&
                                    previous.segmentId === segment.id
                                      ? { ...previous, clientX: event.clientX, clientY: event.clientY }
                                      : previous,
                                  );
                                }}
                                onMouseLeave={() => {
                                  setChartHover((previous) =>
                                    previous &&
                                    previous.bucketKey === bucket.key &&
                                    previous.segmentId === segment.id
                                      ? null
                                      : previous,
                                  );
                                }}
                                onClick={(event) =>
                                  handleSegmentEnter(
                                    bucket.key,
                                    segment,
                                    segment.color.strong,
                                    event,
                                  )
                                }
                                data-testid={`insights-segment-${bucket.key}-${segment.id}`}
                              />
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <div
                      className={cn(
                        'insight-xlabel',
                        !bucket.label && 'text-transparent',
                      )}
                    >
                      {bucket.label || '·'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-baseline justify-between gap-3 pt-4 pb-2">
        <h2 className="text-[12.5px] font-semibold text-ink">
          {tab === 'task' ? 'Time by task' : 'Time by tag'}
        </h2>
        <span className="text-[10.5px] text-faint">
          {tab === 'task'
            ? 'Hover a task to see its subtasks'
            : 'Nested tags roll into their parent and stay labeled'}
        </span>
      </div>

      {!hasEntries ? (
        <div className="rounded-xl border border-[#f3f0ec] bg-sidebar px-4 py-6 text-center">
          <p className="text-[12.5px] font-medium text-ink">No focus time in this range</p>
          <p className="mt-1 text-[11.5px] text-muted">
            Start a session to see your focus time and tag breakdown here.
          </p>
          <button
            type="button"
            onClick={onStartFocus}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            <Play size={10} fill="currentColor" aria-hidden="true" />
            Start a focus session
          </button>
        </div>
      ) : tab === 'task' ? (
        <>
          <div>
            {taskRows.map((row) => {
              const hasSubtasks = row.slices.some((slice) => !slice.direct);
              return (
                <div
                  key={row.id}
                  tabIndex={hasSubtasks ? 0 : undefined}
                  onMouseEnter={(event) => openTaskCard(row, event.currentTarget)}
                  onMouseLeave={scheduleHideTaskCard}
                  onFocus={(event) => openTaskCard(row, event.currentTarget)}
                  onBlur={scheduleHideTaskCard}
                  onClick={(event) => openTaskCard(row, event.currentTarget)}
                  className="border-b border-[#f3f0ec] py-3 outline-none last:border-0"
                  data-testid={`insights-task-${row.id}`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full border-[1.5px]"
                      style={{ background: row.color.faded, borderColor: row.color.strong }}
                    />
                    <span className="text-[12.5px] font-semibold tracking-[-0.01em] text-ink">
                      {row.title}
                    </span>
                    {row.tags.map((tag) => (
                      <span key={tag} className={tagPillClass(tag)}>
                        #{tag}
                      </span>
                    ))}
                  </div>
                  <div className="mt-2 flex items-center text-[10.5px] text-faint tabular-nums">
                    <span className="text-[12px] font-semibold tracking-[-0.01em] text-ink">
                      {formatFocusDuration(row.seconds)}
                    </span>
                    <span className="mx-1.5 text-[#d4cfc8]">·</span>
                    <span>
                      {row.sessions} {row.sessions === 1 ? 'session' : 'sessions'}
                    </span>
                    <span className="mx-1.5 text-[#d4cfc8]">·</span>
                    <span>{row.percent}%</span>
                  </div>
                </div>
              );
            })}
          </div>
          <p className="pt-3.5 text-[10.5px] leading-6 text-faint">
            <span className="font-medium text-muted">Subtask time is included in its parent task;</span>{' '}
            hover a task to see its subtasks. Rest is never included.
          </p>
        </>
      ) : (
        <>
          <div>
            {tagRows.map((row) => (
              <div key={row.tag} className="border-b border-[#f3f0ec] last:border-0">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-3">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <ChevronDown
                      size={13}
                      className={cn('shrink-0 text-faint', row.nested.length === 0 && 'invisible')}
                      aria-hidden="true"
                    />
                    <span className={tagPillClass(row.tag)}>#{row.tag}</span>
                  </div>
                  <div className="text-right whitespace-nowrap">
                    <div className="text-[12px] font-semibold tracking-[-0.01em] text-ink tabular-nums">
                      {formatFocusDuration(row.seconds)}
                    </div>
                    <div className="mt-0.5 text-[10px] text-faint tabular-nums">
                      {row.sessions} {row.sessions === 1 ? 'session' : 'sessions'} ·{' '}
                      <span className="font-medium text-muted">{row.percent}%</span>
                    </div>
                  </div>
                </div>
                {row.nested.map((nested) => (
                  <div
                    key={nested.tag}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-t border-dashed border-[#f0eeeb] bg-[#fbfaf9] py-2.5"
                    style={{ paddingLeft: 28 + Math.max(0, nested.depth - 1) * 16 }}
                  >
                    <div className="min-w-0">
                      <span className={tagPillClass(nested.tag)}>#{nested.tag}</span>
                    </div>
                    <div className="pr-0 text-right whitespace-nowrap">
                      <div className="text-[11.5px] font-medium text-ink tabular-nums">
                        {formatFocusDuration(nested.seconds)}
                      </div>
                      <div className="mt-0.5 text-[10px] text-faint tabular-nums">
                        {nested.sessions} {nested.sessions === 1 ? 'session' : 'sessions'} ·{' '}
                        <span className="font-medium text-muted">
                          {nested.percentOfParent}%
                        </span>{' '}
                        of #{row.tag}
                      </div>
                    </div>
                  </div>
                ))}
                {row.rollup && (
                  <div className="border-t border-[#f3f0ec] bg-[#fbfaf9] py-2 pl-7 text-[10px] text-faint tabular-nums">
                    {row.rollup}
                  </div>
                )}
              </div>
            ))}
          </div>
          <p className="pt-3.5 text-[10.5px] leading-6 text-faint">
            <span className="font-medium text-muted">Nested tags roll into their parent</span> and stay
            labeled. Tasks with multiple tags count toward each tag. Rest is never included.
          </p>
        </>
      )}

      {chartHover &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[140] min-w-[156px] max-w-[236px] rounded-[10px] border border-line bg-canvas px-3 py-2.5 text-left shadow-pop"
            style={tooltipPlacement(chartHover.clientX, chartHover.clientY)}
            data-testid="insights-tooltip"
          >
            <div className="flex items-center gap-2 text-[11.5px] font-semibold text-ink">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full border-[0.75px]"
                style={{
                  background: chartHover.colorStrong,
                  borderColor: chartHover.colorStrong,
                }}
              />
              <span className="min-w-0 truncate">{chartHover.name}</span>
            </div>
            <div className="mt-1 pl-[15px] text-[10.5px] text-faint tabular-nums">
              {chartHover.sessions} {chartHover.sessions === 1 ? 'session' : 'sessions'} ·{' '}
              {formatFocusDuration(chartHover.seconds)}
            </div>
          </div>,
          document.body,
        )}

      {taskCardRow &&
        createPortal(
          <div
            ref={cardRef}
            onMouseEnter={clearHideTimer}
            onMouseLeave={scheduleHideTaskCard}
            style={
              cardPos
                ? { left: cardPos.left, top: cardPos.top }
                : { left: -9999, top: -9999, visibility: 'hidden' }
            }
            className="fixed z-[130] w-[488px] max-w-[calc(100vw-16px)] rounded-xl border border-line bg-canvas px-4 pt-3 pb-3 shadow-pop"
            data-testid="insights-task-card"
          >
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[11.5px] font-semibold text-ink">{taskCardRow.title}</span>
              <span className="text-[10px] whitespace-nowrap text-faint tabular-nums">
                {formatFocusDuration(taskCardRow.seconds)} · {taskCardRow.sessions}{' '}
                {taskCardRow.sessions === 1 ? 'session' : 'sessions'}
              </span>
            </div>
            <div className="pt-1 pb-0.5">
              <SubtaskPie row={taskCardRow} />
            </div>
            {taskCardRow.rollup && (
              <div className="mt-1 border-t border-[#f3f0ec] pt-1.5 text-[9.5px] text-faint tabular-nums">
                {taskCardRow.rollup}
              </div>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
