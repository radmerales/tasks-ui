import * as Dialog from '@radix-ui/react-dialog';
import {
  Check,
  ChevronDown,
  Minus,
  Pause,
  Play,
  Plus,
  SkipForward,
  Square,
  Timer,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../lib/cn';
import {
  FOCUS_BREAK_MAX,
  FOCUS_BREAK_MIN,
  FOCUS_STEP,
  FOCUS_WORK_MAX,
  FOCUS_WORK_MIN,
  formatFocusDuration,
  formatTimerClock,
  normalizeFocusMinutes,
  type FocusSettings,
  type FocusLogEntry,
} from '../lib/focus';
import { useFocus } from '../lib/focus-store';
import { createId } from '../lib/ids';
import { isTaskOpen } from '../lib/task-status';
import { useTasks } from '../lib/store';
import { useToast } from '../lib/toast';
import type { Task } from '../types';
import { Kbd } from './Kbd';

interface FocusDialogProps {
  open: boolean;
  onClose: () => void;
}

interface TaskOption {
  task: Task;
  depth: number;
}

interface ActiveSession {
  taskId: string;
  taskTitle: string;
  parentId: string | null;
  tags: string[];
  phase: 'work' | 'break' | 'ready';
  running: boolean;
  workTotal: number;
  breakTotal: number;
  workRemaining: number;
  breakRemaining: number;
  blockStartedAt: string | null;
  blockSeconds: number;
  loggedSeconds: number;
  breakSeconds: number;
}

function sortRoots(a: Task, b: Task): number {
  if (b.order !== a.order) return b.order - a.order;
  const created = b.createdAt.localeCompare(a.createdAt);
  if (created !== 0) return created;
  return a.id.localeCompare(b.id);
}

function sortChildren(a: Task, b: Task): number {
  if (a.order !== b.order) return a.order - b.order;
  const created = a.createdAt.localeCompare(b.createdAt);
  if (created !== 0) return created;
  return a.id.localeCompare(b.id);
}

/** Open tasks flattened depth-first: roots first, subtasks indented below their parents. */
function collectOpenTasks(tasks: Task[]): TaskOption[] {
  const byParent = new Map<string | null, Task[]>();
  for (const task of tasks) {
    if (!isTaskOpen(task)) continue;
    const siblings = byParent.get(task.parentId) ?? [];
    siblings.push(task);
    byParent.set(task.parentId, siblings);
  }
  const roots = (byParent.get(null) ?? []).sort(sortRoots);
  const result: TaskOption[] = [];
  const seen = new Set<string>();

  function visit(task: Task, depth: number) {
    if (seen.has(task.id)) return;
    seen.add(task.id);
    result.push({ task, depth });
    const children = (byParent.get(task.id) ?? []).sort(sortChildren);
    for (const child of children) visit(child, depth + 1);
  }

  for (const root of roots) visit(root, 0);
  return result;
}

function rootTagsFor(task: Task, tasks: Task[]): string[] {
  const byId = new Map(tasks.map((entry) => [entry.id, entry]));
  let current: Task | undefined = task;
  const seen = new Set<string>();
  while (current && current.parentId && byId.has(current.parentId)) {
    if (seen.has(current.id)) break;
    seen.add(current.id);
    current = byId.get(current.parentId);
  }
  return current ? [...current.tags] : [...task.tags];
}

const RING_RADIUS = 166;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function FocusDialog({ open, onClose }: FocusDialogProps) {
  const { data } = useTasks();
  const { focusData, saveSettings, logFocusBlock } = useFocus();
  const { toast } = useToast();

  const openTasks = useMemo(() => collectOpenTasks(data.tasks), [data.tasks]);
  const openTasksRef = useRef(openTasks);
  openTasksRef.current = openTasks;
  const settingsRef = useRef(focusData.settings);
  settingsRef.current = focusData.settings;

  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [workMinutes, setWorkMinutes] = useState<number>(focusData.settings.workMinutes);
  const [breakMinutes, setBreakMinutes] = useState<number>(focusData.settings.breakMinutes);
  const [session, setSession] = useState<ActiveSession | null>(null);
  const sessionRef = useRef<ActiveSession | null>(null);
  const lastTickRef = useRef<number>(Date.now());

  const commitSession = useCallback((next: ActiveSession | null) => {
    sessionRef.current = next;
    setSession(next);
  }, []);

  // Reset to the pre-session screen whenever the dialog opens.
  useEffect(() => {
    if (!open) return;
    const options = openTasksRef.current;
    setSelectedTaskId((current) =>
      current && options.some((option) => option.task.id === current)
        ? current
        : (options[0]?.task.id ?? null),
    );
    setWorkMinutes(settingsRef.current.workMinutes);
    setBreakMinutes(settingsRef.current.breakMinutes);
    setPickerOpen(false);
    commitSession(null);
    lastTickRef.current = Date.now();
  }, [open, commitSession]);

  // Close the task picker on outside click.
  useEffect(() => {
    if (!pickerOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (!pickerRef.current?.contains(event.target as Node)) setPickerOpen(false);
    }
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [pickerOpen]);

  // Escape closes the task picker first.
  useEffect(() => {
    if (!pickerOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setPickerOpen(false);
    }
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [pickerOpen]);

  const makeEntry = useCallback(
    (active: ActiveSession, seconds: number, startedAt: string | null, endedAt: string): FocusLogEntry => ({
      id: createId('focus'),
      taskId: active.taskId,
      taskTitle: active.taskTitle,
      parentId: active.parentId,
      tags: active.tags,
      startedAt: startedAt ?? endedAt,
      endedAt,
      seconds: Math.max(1, Math.round(seconds)),
    }),
    [],
  );

  const tick = useCallback(
    (now: number) => {
      let active: ActiveSession | null = sessionRef.current;
      if (!active || !active.running || active.phase === 'ready') return;
      const delta = (now - lastTickRef.current) / 1000;
      lastTickRef.current = now;
      if (delta <= 0) return;

      let remainingDelta = Math.min(delta, 24 * 60 * 60);
      let cursorMs = now - delta * 1000;

      while (remainingDelta > 0 && active && active.running) {
        if (active.phase === 'work') {
          const take = Math.min(remainingDelta, active.workRemaining);
          const blockSeconds: number = active.blockSeconds + take;
          const remaining: number = active.workRemaining - take;
          const startedAt: string =
            active.blockStartedAt ?? new Date(cursorMs).toISOString();
          cursorMs += take * 1000;
          remainingDelta -= take;
          if (remaining <= 0.05) {
            const endedAt = new Date(cursorMs).toISOString();
            if (blockSeconds >= 1) {
              logFocusBlock(makeEntry(active, blockSeconds, startedAt, endedAt));
            }
            active = {
              ...active,
              phase: 'break',
              running: true,
              workRemaining: 0,
              breakRemaining: active.breakTotal,
              blockSeconds: 0,
              blockStartedAt: null,
              loggedSeconds: active.loggedSeconds + blockSeconds,
            };
            if (active.breakTotal <= 0) {
              active = { ...active, phase: 'ready', running: false };
            }
          } else {
            active = {
              ...active,
              workRemaining: remaining,
              blockSeconds,
              blockStartedAt: startedAt,
            };
          }
        } else if (active.phase === 'break') {
          const take = Math.min(remainingDelta, active.breakRemaining);
          const remaining: number = active.breakRemaining - take;
          cursorMs += take * 1000;
          remainingDelta -= take;
          const breakSeconds: number = active.breakSeconds + take;
          if (remaining <= 0.05) {
            active = {
              ...active,
              phase: 'ready',
              running: false,
              breakRemaining: 0,
              breakSeconds,
            };
            break;
          } else {
            active = {
              ...active,
              breakRemaining: remaining,
              breakSeconds,
            };
          }
        } else {
          break;
        }
      }

      if (active) commitSession(active);
    },
    [commitSession, logFocusBlock, makeEntry],
  );
  const tickRef = useRef(tick);
  tickRef.current = tick;

  useEffect(() => {
    if (!open) return;
    const interval = window.setInterval(() => {
      tickRef.current(Date.now());
    }, 250);
    return () => window.clearInterval(interval);
  }, [open]);

  const selectedOption = openTasks.find((option) => option.task.id === selectedTaskId) ?? null;

  function startSession() {
    const option = selectedOption;
    if (!option) return;
    const work = normalizeFocusMinutes(workMinutes, 'work');
    const brk = normalizeFocusMinutes(breakMinutes, 'break');
    const settings: FocusSettings = { workMinutes: work, breakMinutes: brk };
    saveSettings(settings);
    const now = Date.now();
    const next: ActiveSession = {
      taskId: option.task.id,
      taskTitle: option.task.title,
      parentId: option.task.parentId,
      tags: rootTagsFor(option.task, data.tasks),
      phase: 'work',
      running: true,
      workTotal: work * 60,
      breakTotal: brk * 60,
      workRemaining: work * 60,
      breakRemaining: brk * 60,
      blockStartedAt: null,
      blockSeconds: 0,
      loggedSeconds: 0,
      breakSeconds: 0,
    };
    lastTickRef.current = now;
    commitSession(next);
  }

  function pauseWork() {
    const active = sessionRef.current;
    if (!active || active.phase !== 'work') return;
    tickRef.current(Date.now());
    const latest = sessionRef.current;
    if (!latest) return;
    commitSession({ ...latest, running: false });
  }

  function resumeWork() {
    const active = sessionRef.current;
    if (!active || active.phase !== 'work') return;
    lastTickRef.current = Date.now();
    commitSession({ ...active, running: true });
  }

  function skipBreak() {
    const active = sessionRef.current;
    if (!active || active.phase !== 'break') return;
    tickRef.current(Date.now());
    const latest = sessionRef.current;
    if (!latest) return;
    commitSession({ ...latest, phase: 'ready', running: false, breakRemaining: 0 });
  }

  function startNextWorkSession() {
    const active = sessionRef.current;
    if (!active || active.phase !== 'ready') return;
    lastTickRef.current = Date.now();
    commitSession({
      ...active,
      phase: 'work',
      running: true,
      workRemaining: active.workTotal,
      blockSeconds: 0,
      blockStartedAt: null,
    });
  }

  const endSession = useCallback(() => {
    const now = Date.now();
    tickRef.current(now);
    const active = sessionRef.current;
    let totalFocusSeconds = 0;
    if (active) {
      let focus = active.loggedSeconds;
      if (active.phase === 'work') {
        if (active.blockSeconds >= 1) {
          logFocusBlock(
            makeEntry(
              active,
              active.blockSeconds,
              active.blockStartedAt,
              new Date(now).toISOString(),
            ),
          );
        }
        focus += active.blockSeconds;
      }
      totalFocusSeconds = focus;
    }
    commitSession(null);
    onClose();
    if (totalFocusSeconds >= 1) {
      toast({ message: `Focus saved · ${formatFocusDuration(totalFocusSeconds)}` });
    }
  }, [commitSession, logFocusBlock, makeEntry, onClose, toast]);

  function requestClose() {
    if (sessionRef.current) endSession();
    else onClose();
  }

  function stepDuration(kind: 'work' | 'break', delta: number) {
    if (kind === 'work') {
      setWorkMinutes((value) =>
        Math.max(FOCUS_WORK_MIN, Math.min(FOCUS_WORK_MAX, value + delta)),
      );
    } else {
      setBreakMinutes((value) =>
        Math.max(FOCUS_BREAK_MIN, Math.min(FOCUS_BREAK_MAX, value + delta)),
      );
    }
  }

  const isSetup = session === null;
  const phase = session?.phase ?? 'work';
  const ringColor = phase === 'break' ? '#058527' : 'var(--color-accent)';
  let ringProgress = 0;
  let displayTime = '';
  if (session) {
    if (session.phase === 'work') {
      ringProgress = 1 - session.workRemaining / session.workTotal;
      displayTime = formatTimerClock(session.workRemaining);
    } else if (session.phase === 'break') {
      ringProgress = 1 - session.breakRemaining / session.breakTotal;
      displayTime = formatTimerClock(session.breakRemaining);
    } else {
      ringProgress = 1;
      displayTime = '00:00';
    }
    ringProgress = Math.max(0, Math.min(1, ringProgress));
  }
  const ringOffset = RING_CIRCUMFERENCE * (1 - ringProgress);
  const sessionFocusSeconds = session
    ? session.loggedSeconds + (session.phase === 'work' ? session.blockSeconds : 0)
    : 0;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) requestClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby="focus-dialog-description"
          className="fixed inset-0 z-[100] flex flex-col overflow-hidden bg-canvas text-ink outline-none data-[state=open]:animate-fade-in"
          data-testid="focus-dialog"
        >
          <Dialog.Title className="sr-only">Focus timer</Dialog.Title>
          <Dialog.Description id="focus-dialog-description" className="sr-only">
            Choose a task and session durations, then focus with a work and break timer.
          </Dialog.Description>

          <div className="flex h-[46px] shrink-0 items-center gap-2 px-[18px] text-[11.5px] text-faint">
            <span className="flex items-center gap-1.5 font-semibold text-ink">
              <Timer size={15} className="text-accent" aria-hidden="true" />
              Focus
            </span>
            <span className="flex-1" />
            <span className="inline-flex items-center gap-1.5">
              <Kbd>Esc</Kbd>
              <button
                type="button"
                onClick={requestClose}
                aria-label="Close focus timer"
                className="flex h-6 w-6 items-center justify-center rounded-md text-faint transition-colors hover:bg-hover hover:text-ink"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </span>
          </div>

          <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-5 pt-3 pb-14 text-center">
            {isSetup ? (
              <>
                <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-ink">
                  Start a focus session
                </h2>
                <p className="mt-1 text-[12.5px] text-muted">
                  Choose a task and set how long you want to work.
                </p>

                <div className="mt-7 text-[11px] font-semibold tracking-[0.04em] text-faint uppercase">
                  Task
                </div>
                <div className="relative mt-2" ref={pickerRef}>
                  {openTasks.length === 0 ? (
                    <p className="text-[12.5px] text-faint">
                      Add an open task first to start a focus session.
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPickerOpen((value) => !value)}
                      aria-haspopup="listbox"
                      aria-expanded={pickerOpen}
                      data-testid="focus-task-button"
                      className="inline-flex max-w-[min(360px,calc(100vw-48px))] items-center gap-2 rounded-full border border-line bg-transparent px-3.5 py-2 text-ink transition-colors hover:bg-hover"
                    >
                      <span
                        aria-hidden="true"
                        className="h-[9px] w-[9px] shrink-0 rounded-full border-[1.7px] border-accent"
                      />
                      <span className="truncate text-[13px] font-semibold tracking-[-0.01em]">
                        {selectedOption?.task.title ?? 'Select a task'}
                      </span>
                      <ChevronDown size={14} className="shrink-0 text-faint" aria-hidden="true" />
                    </button>
                  )}
                  {pickerOpen && openTasks.length > 0 && (
                    <div
                      role="listbox"
                      aria-label="Choose a task"
                      data-testid="focus-task-menu"
                      className="absolute top-full left-1/2 z-20 mt-2 max-h-64 w-[min(320px,calc(100vw-32px))] -translate-x-1/2 overflow-y-auto rounded-xl border border-line bg-canvas p-1.5 text-left shadow-pop"
                    >
                      {openTasks.map(({ task, depth }) => {
                        const selected = task.id === selectedTaskId;
                        return (
                          <button
                            key={task.id}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onClick={() => {
                              setSelectedTaskId(task.id);
                              setPickerOpen(false);
                            }}
                            style={{ paddingLeft: 12 + Math.min(depth, 5) * 14 }}
                            className={cn(
                              'flex w-full items-center gap-2 rounded-lg py-2 pr-3 text-left text-[12.5px] transition-colors',
                              selected
                                ? 'bg-accent-soft font-medium text-accent'
                                : 'text-ink hover:bg-hover',
                            )}
                          >
                            <span className="min-w-0 flex-1 truncate">{task.title}</span>
                            {selected && <Check size={14} aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="mt-6 flex gap-2.5">
                  <div className="w-[152px] rounded-xl border border-line bg-[#fcfbfa] px-3 pt-2.5 pb-2.5">
                    <div className="text-left text-[11px] font-semibold tracking-[0.05em] text-faint uppercase">
                      Work
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => stepDuration('work', -FOCUS_STEP)}
                        disabled={workMinutes <= FOCUS_WORK_MIN}
                        aria-label="Decrease work time"
                        data-testid="focus-work-minus"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-canvas text-muted transition-colors hover:bg-hover hover:text-ink disabled:cursor-default disabled:opacity-30"
                      >
                        <Minus size={12} strokeWidth={2.4} aria-hidden="true" />
                      </button>
                      <div className="text-[20px] font-semibold tracking-[-0.02em] whitespace-nowrap text-ink tabular-nums">
                        {workMinutes}
                        <span className="ml-0.5 text-[11px] font-medium tracking-normal text-faint">
                          min
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => stepDuration('work', FOCUS_STEP)}
                        disabled={workMinutes >= FOCUS_WORK_MAX}
                        aria-label="Increase work time"
                        data-testid="focus-work-plus"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-canvas text-muted transition-colors hover:bg-hover hover:text-ink disabled:cursor-default disabled:opacity-30"
                      >
                        <Plus size={12} strokeWidth={2.4} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="w-[152px] rounded-xl border border-line bg-[#fcfbfa] px-3 pt-2.5 pb-2.5">
                    <div className="text-left text-[11px] font-semibold tracking-[0.05em] text-faint uppercase">
                      Break
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => stepDuration('break', -FOCUS_STEP)}
                        disabled={breakMinutes <= FOCUS_BREAK_MIN}
                        aria-label="Decrease break time"
                        data-testid="focus-break-minus"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-canvas text-muted transition-colors hover:bg-hover hover:text-ink disabled:cursor-default disabled:opacity-30"
                      >
                        <Minus size={12} strokeWidth={2.4} aria-hidden="true" />
                      </button>
                      <div className="text-[20px] font-semibold tracking-[-0.02em] whitespace-nowrap text-ink tabular-nums">
                        {breakMinutes}
                        <span className="ml-0.5 text-[11px] font-medium tracking-normal text-faint">
                          min
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => stepDuration('break', FOCUS_STEP)}
                        disabled={breakMinutes >= FOCUS_BREAK_MAX}
                        aria-label="Increase break time"
                        data-testid="focus-break-plus"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-canvas text-muted transition-colors hover:bg-hover hover:text-ink disabled:cursor-default disabled:opacity-30"
                      >
                        <Plus size={12} strokeWidth={2.4} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="mt-7">
                  <button
                    type="button"
                    onClick={startSession}
                    disabled={!selectedOption}
                    data-testid="focus-start"
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-accent px-6 py-3 text-[13px] font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-default disabled:opacity-40"
                  >
                    <Play size={11} fill="currentColor" aria-hidden="true" />
                    Start session
                  </button>
                </div>

                <div className="mt-4 flex flex-col gap-1 text-[11px] leading-5 text-faint">
                  <span>
                    Work and break can only be changed <span className="font-medium text-muted">before</span> the
                    session starts.
                  </span>
                  <span>Break time is never counted toward task time.</span>
                </div>
              </>
            ) : (
              <>
                <div
                  className="relative aspect-square w-full max-w-[348px]"
                  data-testid="focus-timer"
                >
                  <svg
                    viewBox="0 0 348 348"
                    className="h-full w-full -rotate-90"
                    aria-hidden="true"
                  >
                    <circle
                      cx="174"
                      cy="174"
                      r={RING_RADIUS}
                      fill="none"
                      stroke="#f1eeea"
                      strokeWidth="5"
                    />
                    <circle
                      cx="174"
                      cy="174"
                      r={RING_RADIUS}
                      fill="none"
                      stroke={ringColor}
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={RING_CIRCUMFERENCE}
                      strokeDashoffset={ringOffset}
                      data-testid="focus-ring-progress"
                      style={{ transition: 'stroke-dashoffset 250ms linear' }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    {session.phase === 'ready' ? (
                      <div className="text-[30px] leading-none font-medium tracking-[-0.02em] text-ink">
                        Ready
                      </div>
                    ) : (
                      <div
                        className="text-[86px] leading-none font-light tracking-[-0.055em] text-ink tabular-nums max-sm:text-[68px]"
                        data-testid="focus-time"
                      >
                        {displayTime}
                      </div>
                    )}
                    <div className="mt-4 inline-flex max-w-full items-center gap-2 rounded-full border border-line bg-transparent px-2.5 py-1.5">
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 shrink-0 rounded-full border-[1.7px] border-accent"
                      />
                      <span className="truncate text-[12px] font-semibold tracking-[-0.01em] text-ink">
                        {session.taskTitle}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                  {session.phase === 'work' && session.running && (
                    <button
                      type="button"
                      onClick={pauseWork}
                      data-testid="focus-pause"
                      className="inline-flex items-center justify-center gap-1.5 rounded-full bg-accent px-5 py-2.5 text-[12.5px] font-semibold text-white transition-colors hover:bg-accent-hover"
                    >
                      <Pause size={11} fill="currentColor" aria-hidden="true" />
                      Pause
                    </button>
                  )}
                  {session.phase === 'work' && !session.running && (
                    <button
                      type="button"
                      onClick={resumeWork}
                      data-testid="focus-resume"
                      className="inline-flex items-center justify-center gap-1.5 rounded-full bg-accent px-5 py-2.5 text-[12.5px] font-semibold text-white transition-colors hover:bg-accent-hover"
                    >
                      <Play size={11} fill="currentColor" aria-hidden="true" />
                      Resume
                    </button>
                  )}
                  {session.phase === 'break' && (
                    <button
                      type="button"
                      onClick={skipBreak}
                      data-testid="focus-skip-break"
                      className="inline-flex items-center justify-center gap-1.5 rounded-full bg-accent px-5 py-2.5 text-[12.5px] font-semibold text-white transition-colors hover:bg-accent-hover"
                    >
                      <SkipForward size={11} aria-hidden="true" />
                      Skip break
                    </button>
                  )}
                  {session.phase === 'ready' && (
                    <button
                      type="button"
                      onClick={startNextWorkSession}
                      data-testid="focus-start-next"
                      className="inline-flex items-center justify-center gap-1.5 rounded-full bg-accent px-5 py-2.5 text-[12.5px] font-semibold text-white transition-colors hover:bg-accent-hover"
                    >
                      <Play size={11} fill="currentColor" aria-hidden="true" />
                      Start next work session
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={requestClose}
                    data-testid="focus-end"
                    className="inline-flex items-center justify-center gap-1.5 rounded-full border border-line bg-canvas px-4 py-2.5 text-[12.5px] font-semibold text-muted transition-colors hover:bg-hover hover:text-ink"
                  >
                    <Square size={10} fill="currentColor" aria-hidden="true" />
                    End session
                  </button>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-[11px] text-faint tabular-nums">
                  <span>
                    Focus{' '}
                    <span className="font-medium text-muted">
                      {formatFocusDuration(sessionFocusSeconds)}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-[3px] w-[3px] rounded-full bg-[#d8d2cc]"
                  />
                  <span>
                    Break{' '}
                    <span className="font-medium text-muted">
                      {formatFocusDuration(session.breakSeconds)}
                    </span>{' '}
                    excluded
                  </span>
                </div>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
