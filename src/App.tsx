import * as Dialog from '@radix-ui/react-dialog';
import {
  BarChart3,
  Calendar,
  CalendarDays,
  CircleCheck,
  Download,
  Flame,
  Inbox,
  Keyboard,
  ListChecks,
  Plus,
  Tag as TagIcon,
  Timer,
  TriangleAlert,
  Upload,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { CommandPanel, type CommandItem } from './components/CommandPanel';
import { ConfirmDialog } from './components/ConfirmDialog';
import { FocusDialog } from './components/FocusDialog';
import { InsightsView } from './components/InsightsView';
import { Logo } from './components/Logo';
import { MobileHeader } from './components/MobileHeader';
import { QuickAdd } from './components/QuickAdd';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { SidebarContent } from './components/Sidebar';
import { TaskDetail } from './components/TaskDetail';
import { AddTaskTrigger, TaskViewContent, ViewHeader } from './components/TaskViews';
import { backupFilename, createBackup, parseBackupFile } from './lib/backup';
import { celebrateHabit } from './lib/celebrate';
import { LIMITS } from './lib/constants';
import { formatDueLabel, formatWeekdayDate, startOfMonth } from './lib/dates';
import { downloadFile } from './lib/download';
import { parseHash, viewToHash } from './lib/router';
import { cyclePrimaryView, useSwipeActions } from './lib/swipe';
import { getHabitCompletionDates, isHabitTask } from './lib/habits';
import { getSubtreeTasks } from './lib/hierarchy';
import { taskMatchesView } from './lib/selectors';
import { useTasks } from './lib/store';
import { summarizeTags } from './lib/tags';
import { nextTaskStatus, previousTaskStatus } from './lib/task-status';
import { useToast } from './lib/toast';
import { useToday } from './lib/useToday';
import type { AppData, Task, TaskDropPosition, View } from './types';

const HIDDEN_SIDEBAR_CLASS = 'hidden md:block';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function pluralize(count: number, singular: string): string {
  return `${count} ${count === 1 ? singular : `${singular}s`}`;
}

function backupScopeLabel(tasks: Task[]): string {
  const subtasks = tasks.filter((task) => task.parentId !== null).length;
  const rootTasks = tasks.length - subtasks;
  return `${pluralize(rootTasks, 'task')}${subtasks > 0 ? `, ${pluralize(subtasks, 'subtask')}` : ''}`;
}

export default function App() {
  const {
    data,
    ready,
    storageWarning,
    dismissedStorageWarning,
    dismissStorageWarning,
    setTaskStatus,
    restoreTaskStatuses,
    toggleHabitCompletion,
    restoreHabitCompletions,
    deleteTask,
    restoreTasks,
    moveTask,
    moveTaskToDate,
    restoreTaskPlacements,
    replaceData,
  } = useTasks();
  const { toast } = useToast();
  const today = useToday();

  const [view, setView] = useState<View>(() => parseHash(window.location.hash));
  const [calendarMonth, setCalendarMonth] = useState(() => startOfMonth(today));
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddFocusToken, setQuickAddFocusToken] = useState(0);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [detailSession, setDetailSession] = useState(0);
  const [detailFocus, setDetailFocus] = useState<'title' | 'subtask'>('title');
  const [commandOpen, setCommandOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [carouselActive, setCarouselActive] = useState(false);
  const [deleteTaskTarget, setDeleteTaskTarget] = useState<Task | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteTaskDescendantCount, setDeleteTaskDescendantCount] = useState(0);
  const [pendingImport, setPendingImport] = useState<AppData | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importExistingScope, setImportExistingScope] = useState('');
  const lastDetailTaskRef = useRef<Task | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingAddedTaskId = useRef<string | null>(null);

  // Keep state in sync with the URL hash (back/forward buttons, direct links).
  useEffect(() => {
    if (!window.location.hash) {
      window.history.replaceState(null, '', viewToHash({ kind: 'inbox' }));
    }
    const sync = () => setView(parseHash(window.location.hash));
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const navigate = useCallback((next: View) => {
    setView(next);
    setQuickAddOpen(false);
    setMobileNavOpen(false);
    const hash = viewToHash(next);
    if (window.location.hash !== hash) {
      window.location.hash = hash;
    }
  }, []);

  const openQuickAdd = useCallback(() => {
    if (view.kind === 'completed' || view.kind === 'insights') {
      navigate({ kind: 'inbox' });
    }
    setQuickAddOpen(true);
    setQuickAddFocusToken((token) => token + 1);
  }, [navigate, view.kind]);

  const detailTask = detailTaskId
    ? (data.tasks.find((task) => task.id === detailTaskId) ?? null)
    : null;
  if (detailTask) lastDetailTaskRef.current = detailTask;
  // Keep rendering the last task while its dialog plays the closing animation.
  const renderedDetailTask = detailTask ?? lastDetailTaskRef.current;
  const detailOpen = detailTask !== null;
  const modalOpen =
    commandOpen ||
    shortcutsOpen ||
    focusOpen ||
    mobileNavOpen ||
    detailOpen ||
    deleteDialogOpen ||
    importDialogOpen;

  const startCarousel = useCallback(() => {
    // Neighbor pages must mount synchronously so the first drag frame has content.
    flushSync(() => setCarouselActive(true));
  }, []);
  const endCarousel = useCallback(() => setCarouselActive(false), []);

  const mainRef = useSwipeActions<HTMLElement>({
    enabled: ready && !modalOpen,
    onNavigate: (direction) =>
      navigate(cyclePrimaryView(view, direction === 'next' ? 'next' : 'prev')),
    onSwipeDown: openQuickAdd,
    onCarouselStart: startCarousel,
    onCarouselEnd: endCarousel,
  });

  // Global shortcuts: t for quick add, / for the command panel.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.isComposing
      ) {
        return;
      }
      if (isEditableTarget(event.target) || modalOpen) return;

      if (event.key.toLowerCase() === 't' && !event.shiftKey) {
        event.preventDefault();
        openQuickAdd();
      } else if (event.key.toLowerCase() === 'f' && !event.shiftKey) {
        event.preventDefault();
        setFocusOpen(true);
      } else if (event.key === '/') {
        event.preventDefault();
        setCommandOpen(true);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [modalOpen, openQuickAdd]);

  const handleQuickAddCreated = useCallback(
    (task: Task) => {
      pendingAddedTaskId.current = task.id;
      if (!taskMatchesView(task, view, today)) {
        toast({ message: "Task added. It isn't visible in this view." });
      }
    },
    [toast, today, view],
  );

  // Give a newly created task row a short, subtle entrance animation.
  useEffect(() => {
    const taskId = pendingAddedTaskId.current;
    if (!taskId) return;
    pendingAddedTaskId.current = null;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const frame = requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(
        `[data-task-id="${CSS.escape(taskId)}"]`,
      );
      row?.animate(
        [
          { opacity: 0.65, transform: 'translateY(-3px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 160, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [data.tasks]);

  const handleOpenTask = useCallback((task: Task) => {
    setDetailFocus('title');
    setDetailSession((session) => session + 1);
    setDetailTaskId(task.id);
  }, []);

  const handleAddSubtask = useCallback((task: Task) => {
    setDetailFocus('subtask');
    setDetailSession((session) => session + 1);
    setDetailTaskId(task.id);
  }, []);

  const handleToggleTask = useCallback(
    (task: Task, reverse = false) => {
      // Snapshot the whole affected subtree so Undo restores exact statuses at every level.
      const snapshot = getSubtreeTasks(data.tasks, task.id);
      const isHabit = task.parentId === null && isHabitTask(task);
      const habitDatesBefore = isHabit ? getHabitCompletionDates(data, task.id) : null;
      const nextStatus = reverse ? previousTaskStatus(task.status) : nextTaskStatus(task.status);
      const updated = setTaskStatus(task.id, nextStatus);

      const undo = () => {
        restoreTaskStatuses(snapshot);
        if (habitDatesBefore !== null) {
          restoreHabitCompletions(task.id, habitDatesBefore);
        }
      };

      if (nextStatus === 'done' && updated) {
        if (isHabit) {
          celebrateHabit({ big: false });
          toast({
            message: `Habit "${task.title}" checked in`,
            action: { label: 'Undo', onClick: undo },
          });
          return;
        }
        if (updated.recurrence && updated.status !== 'done') {
          const nextLabel = updated.dueDate
            ? formatDueLabel(updated.dueDate, today)
            : 'its next date';
          toast({
            message: `Recurring task moved to ${nextLabel}`,
            action: {
              label: 'Undo',
              onClick: () => {
                restoreTaskStatuses(snapshot);
              },
            },
          });
          return;
        }
        const isSubtask = task.parentId !== null;
        const hasSubtasks = snapshot.length > 1;
        const message = hasSubtasks
          ? `${isSubtask ? 'Subtask' : 'Task'} completed with its subtasks`
          : isSubtask
            ? 'Subtask completed'
            : 'Task completed';

        toast({
          message,
          action: {
            label: 'Undo',
            onClick: () => {
              restoreTaskStatuses(snapshot);
            },
          },
        });
      } else if (
        isHabit &&
        habitDatesBefore !== null &&
        habitDatesBefore.includes(today) &&
        nextStatus !== 'done'
      ) {
        toast({
          message: `Habit "${task.title}" check-in removed`,
          action: { label: 'Undo', onClick: undo },
        });
      }
    },
    [
      data,
      restoreHabitCompletions,
      restoreTaskStatuses,
      setTaskStatus,
      toast,
      today,
    ],
  );

  const handleToggleHabitDay = useCallback(
    (task: Task, date: string, origin?: { x: number; y: number }) => {
      if (date > today) return;
      const snapshot = getSubtreeTasks(data.tasks, task.id);
      const habitDatesBefore = getHabitCompletionDates(data, task.id);
      const result = toggleHabitCompletion(task.id, date);
      if (!result) return;

      const undo = () => {
        restoreTaskStatuses(snapshot);
        restoreHabitCompletions(task.id, habitDatesBefore);
      };

      if (result.completed) {
        const isBig = result.allDoneToday || result.streak === 7;
        celebrateHabit({
          x: origin?.x,
          y: origin?.y,
          big: isBig,
        });
        const message = result.allDoneToday
          ? 'All habits complete today — beautiful consistency!'
          : result.streak > 1
            ? `Habit checked in · ${result.streak}-day streak`
            : `Habit "${task.title}" checked in`;
        toast({
          message,
          action: { label: 'Undo', onClick: undo },
        });
      } else {
        toast({
          message: `Check-in removed for "${task.title}"`,
          action: { label: 'Undo', onClick: undo },
        });
      }
    },
    [
      data,
      restoreHabitCompletions,
      restoreTaskStatuses,
      toast,
      today,
      toggleHabitCompletion,
    ],
  );

  const deleteTaskWithUndo = useCallback(
    (target: Task) => {
      const removed = deleteTask(target.id);
      if (removed && removed.length > 0) {
        toast({
          message: target.parentId !== null ? 'Subtask deleted' : 'Task deleted',
          action: {
            label: 'Undo',
            onClick: () => {
              restoreTasks(removed);
            },
          },
        });
      }
    },
    [deleteTask, restoreTasks, toast],
  );

  const handleRequestDeleteTask = useCallback(
    (task: Task) => {
      setDetailTaskId(null);
      setDeleteTaskTarget(task);
      setDeleteTaskDescendantCount(
        Math.max(0, getSubtreeTasks(data.tasks, task.id).length - 1),
      );
      setDeleteDialogOpen(true);
    },
    [data.tasks],
  );

  const handleQuickDeleteTask = useCallback(
    (task: Task) => {
      deleteTaskWithUndo(task);
    },
    [deleteTaskWithUndo],
  );

  const handleConfirmDeleteTask = useCallback(() => {
    if (!deleteTaskTarget) return;
    const target = deleteTaskTarget;
    setDeleteDialogOpen(false);
    deleteTaskWithUndo(target);
  }, [deleteTaskTarget, deleteTaskWithUndo]);

  const handleMoveTask = useCallback(
    (taskId: string, targetId: string, position: TaskDropPosition) => {
      const task = data.tasks.find((entry) => entry.id === taskId);
      const target = data.tasks.find((entry) => entry.id === targetId);
      if (!task || !target) return;
      const snapshot = moveTask(taskId, targetId, position);
      if (!snapshot) return;

      const destinationParentId = position === 'inside' ? targetId : target.parentId;
      const destinationParent = destinationParentId
        ? data.tasks.find((entry) => entry.id === destinationParentId)
        : null;
      let message: string;
      if (destinationParentId === null) {
        message = task.parentId === null ? 'Task reordered' : 'Moved to top level';
      } else {
        message = `Moved under "${destinationParent?.title ?? 'task'}"`;
        if (task.parentId === null && task.tags.length > 0) {
          message += ' — tags cleared';
        }
      }
      toast({
        message,
        action: {
          label: 'Undo',
          onClick: () => {
            restoreTaskPlacements(snapshot);
          },
        },
      });
    },
    [data.tasks, moveTask, restoreTaskPlacements, toast],
  );

  const handleMoveTaskToDate = useCallback(
    (
      taskId: string,
      dueDate: string | null,
      targetId: string | null = null,
      position: TaskDropPosition = 'after',
    ) => {
      const task = data.tasks.find((entry) => entry.id === taskId);
      if (!task || task.status === 'done') return;
      const snapshot = moveTaskToDate(taskId, dueDate, targetId, position);
      if (!snapshot) return;
      toast({
        message: dueDate === null ? 'Moved to Backlog tasks' : `Moved to ${formatWeekdayDate(dueDate)}`,
        action: {
          label: 'Undo',
          onClick: () => {
            restoreTaskPlacements(snapshot);
          },
        },
      });
    },
    [data.tasks, moveTaskToDate, restoreTaskPlacements, toast],
  );

  const handleTagClick = useCallback(
    (tag: string) => navigate({ kind: 'tag', tag }),
    [navigate],
  );

  const handleExportBackup = useCallback(() => {
    const backup = createBackup(data);
    downloadFile(
      backupFilename(today),
      JSON.stringify(backup, null, 2),
      'application/json;charset=utf-8',
    );
    toast({ message: 'Backup downloaded' });
  }, [data, toast, today]);

  const requestImport = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;

      if (file.size > LIMITS.backupBytes) {
        toast({ message: 'That backup file is too large (maximum 5 MB).' });
        return;
      }

      try {
        const text = await file.text();
        const parsed = parseBackupFile(text);
        if (!parsed.ok) {
          toast({ message: parsed.error });
          return;
        }
        setPendingImport(parsed.data);
        setImportExistingScope(backupScopeLabel(data.tasks));
        setImportDialogOpen(true);
      } catch {
        toast({ message: "Couldn't read that file. Try exporting a fresh backup and importing it." });
      }
    },
    [data.tasks, toast],
  );

  const handleConfirmImport = useCallback(() => {
    if (!pendingImport) return;
    const restored = pendingImport;
    setImportDialogOpen(false);
    replaceData(restored);
    setDetailTaskId(null);
    setQuickAddOpen(false);
    navigate({ kind: 'all' });
    const subtaskCount = restored.tasks.filter((task) => task.parentId !== null).length;
    const rootCount = restored.tasks.length - subtaskCount;
    toast({
      message: `Backup restored with ${pluralize(rootCount, 'task')}${subtaskCount > 0 ? ` and ${pluralize(subtaskCount, 'subtask')}` : ''}`,
    });
  }, [navigate, pendingImport, replaceData, toast]);

  const commands = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [
      {
        id: 'new-task',
        group: 'Create',
        label: 'Add a new task',
        description: 'Open quick add for this view',
        keywords: 'new create quick add todo t',
        icon: <Plus size={17} />,
        onSelect: openQuickAdd,
      },
      {
        id: 'go-inbox',
        group: 'Go to',
        label: 'Inbox',
        description: 'Open untagged tasks',
        keywords: 'home open navigate untagged',
        icon: <Inbox size={17} />,
        onSelect: () => navigate({ kind: 'inbox' }),
      },
      {
        id: 'go-all',
        group: 'Go to',
        label: 'All tasks',
        description: 'Open every task across tags and statuses',
        keywords: 'all everything tasks tagged open navigate',
        icon: <ListChecks size={17} />,
        onSelect: () => navigate({ kind: 'all' }),
      },
      {
        id: 'go-today',
        group: 'Go to',
        label: 'Today',
        description: 'Tasks due today and overdue',
        keywords: 'open navigate due',
        icon: <CalendarDays size={17} />,
        onSelect: () => navigate({ kind: 'today' }),
      },
      {
        id: 'go-habits',
        group: 'Go to',
        label: 'Habits',
        description: 'Daily routines tagged #habits',
        keywords: 'open navigate streak routine check-in recurring',
        icon: <Flame size={17} />,
        onSelect: () => navigate({ kind: 'habits' }),
      },
      {
        id: 'go-calendar',
        group: 'Go to',
        label: 'Calendar',
        description: 'Month view of scheduled tasks',
        keywords: 'open navigate month schedule due',
        icon: <Calendar size={17} />,
        onSelect: () => navigate({ kind: 'calendar' }),
      },
      {
        id: 'go-completed',
        group: 'Go to',
        label: 'Completed',
        description: 'Review finished tasks',
        keywords: 'open navigate done history',
        icon: <CircleCheck size={17} />,
        onSelect: () => navigate({ kind: 'completed' }),
      },
      {
        id: 'go-insights',
        group: 'Go to',
        label: 'Insights',
        description: 'Focus time by task and tag',
        keywords: 'open navigate stats charts focus time',
        icon: <BarChart3 size={17} />,
        onSelect: () => navigate({ kind: 'insights' }),
      },
      {
        id: 'start-focus',
        group: 'Focus',
        label: 'Start a focus session',
        description: 'Open the focus timer (F)',
        keywords: 'focus pomodoro timer work break f',
        icon: <Timer size={17} />,
        onSelect: () => setFocusOpen(true),
      },
    ];

    for (const tag of summarizeTags(data.tasks)) {
      list.push({
        id: `go-tag-${tag.name}`,
        group: 'Filter by tag',
        label: `#${tag.name}`,
        description: `${pluralize(tag.openCount, 'open task')}`,
        keywords: 'tag filter label go navigate',
        icon: <TagIcon size={17} />,
        onSelect: () => navigate({ kind: 'tag', tag: tag.name }),
      });
    }

    list.push(
      {
        id: 'export-backup',
        group: 'Backup',
        label: 'Export backup (.json)',
        description: 'Download all tasks',
        keywords: 'download save json backup data',
        icon: <Download size={17} />,
        onSelect: handleExportBackup,
      },
      {
        id: 'import-backup',
        group: 'Backup',
        label: 'Import backup…',
        description: 'Restore tasks from a JSON file',
        keywords: 'upload restore json backup data',
        icon: <Upload size={17} />,
        onSelect: requestImport,
      },
    );

    list.push({
      id: 'shortcuts',
      group: 'Help',
      label: 'Keyboard shortcuts',
      description: 'See every shortcut',
      keywords: 'help keys t slash',
      icon: <Keyboard size={17} />,
      onSelect: () => setShortcutsOpen(true),
    });

    return list;
  }, [data.tasks, handleExportBackup, navigate, openQuickAdd, requestImport]);

  const prevCarouselView = cyclePrimaryView(view, 'prev');
  const nextCarouselView = cyclePrimaryView(view, 'next');
  const sidebarAction = (action: () => void) => () => {
    setMobileNavOpen(false);
    action();
  };

  // The sidebar on desktop and inside the mobile drawer share all callbacks.
  const renderSidebar = (inDrawer = false) => (
    <SidebarContent
      data={data}
      view={view}
      today={today}
      onNavigate={navigate}
      onOpenQuickAdd={sidebarAction(openQuickAdd)}
      onOpenCommands={sidebarAction(() => setCommandOpen(true))}
      onOpenFocus={sidebarAction(() => setFocusOpen(true))}
      onExportBackup={sidebarAction(handleExportBackup)}
      onRequestImport={sidebarAction(requestImport)}
      onOpenShortcuts={sidebarAction(() => setShortcutsOpen(true))}
      onCloseMobile={inDrawer ? () => setMobileNavOpen(false) : undefined}
    />
  );

  const renderViewPanel = (panelView: View, isActive: boolean) => (
    <div
      className={
        panelView.kind === 'calendar'
          ? 'mx-auto w-full max-w-[1440px] px-4 pt-6 pb-28 sm:px-6 md:px-8 md:pt-10'
          : panelView.kind === 'habits'
            ? 'mx-auto w-full max-w-[1180px] px-4 pt-6 pb-28 sm:px-6 md:px-8 md:pt-10'
            : 'mx-auto w-full max-w-[840px] px-4 pt-6 pb-28 sm:px-6 md:px-10 md:pt-10'
      }
    >
      {panelView.kind === 'insights' ? (
        <InsightsView data={data} today={today} onStartFocus={() => setFocusOpen(true)} />
      ) : (
        <>
      <ViewHeader
        data={data}
        view={panelView}
        today={today}
        calendarMonth={calendarMonth}
        onCalendarMonthChange={setCalendarMonth}
      />

      {isActive && quickAddOpen && panelView.kind !== 'completed' ? (
        <QuickAdd
          view={panelView}
          today={today}
          focusToken={quickAddFocusToken}
          onClose={() => setQuickAddOpen(false)}
          onCreated={handleQuickAddCreated}
        />
      ) : panelView.kind !== 'completed' && panelView.kind !== 'calendar' ? (
        <AddTaskTrigger
          onClick={openQuickAdd}
          label={panelView.kind === 'habits' ? 'Add habit' : undefined}
        />
      ) : null}

      <TaskViewContent
        data={data}
        view={panelView}
        today={today}
        calendarMonth={calendarMonth}
        onCalendarMonthChange={setCalendarMonth}
        onOpenTask={handleOpenTask}
        onAddSubtask={handleAddSubtask}
        onToggleTask={handleToggleTask}
        onToggleHabitDay={handleToggleHabitDay}
        onRequestDeleteTask={handleRequestDeleteTask}
        onQuickDeleteTask={handleQuickDeleteTask}
        onTagClick={handleTagClick}
        onOpenQuickAdd={openQuickAdd}
        onMoveTask={handleMoveTask}
        onMoveTaskToDate={handleMoveTaskToDate}
      />
        </>
      )}
    </div>
  );

  if (!ready) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas">
        <div className="flex flex-col items-center gap-4">
          <Logo />
          <div className="h-1 w-24 overflow-hidden rounded-full bg-line" aria-hidden="true">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-accent" />
          </div>
          <span className="sr-only" role="status">
            Loading tasks…
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-canvas text-ink">
      <a
        href="#main-content"
        onClick={(event) => {
          // Hash routing owns the URL fragment, so focus the landmark instead of navigating.
          event.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[120] focus:rounded-lg focus:bg-ink focus:px-3 focus:py-2 focus:text-sm focus:text-white"
      >
        Skip to content
      </a>

      <aside
        aria-label="Sidebar"
        className={`${HIDDEN_SIDEBAR_CLASS} w-[272px] shrink-0 border-r border-line`}
      >
        {renderSidebar()}
      </aside>

      <div data-swipe-root className="relative flex min-w-0 flex-1 flex-col">
        <MobileHeader
          onOpenNav={() => setMobileNavOpen(true)}
          onOpenQuickAdd={openQuickAdd}
          onOpenCommands={() => setCommandOpen(true)}
        />

        <div className="swipe-cue-layer" aria-hidden="true">
          <div className="swipe-cue" data-swipe-cue="down">
            <Plus size={15} strokeWidth={2.5} />
            <span className="swipe-cue-idle">Pull down to add task</span>
            <span className="swipe-cue-ready-text">Release to add task</span>
          </div>
        </div>

        {storageWarning && !dismissedStorageWarning && (
          <div
            role="alert"
            className="flex items-start gap-2.5 border-b border-[#f1dcb9] bg-[#fff8e9] px-4 py-2.5 text-xs leading-5 text-[#76520a] md:px-6"
          >
            <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p className="flex-1">{storageWarning}</p>
            <button
              type="button"
              onClick={dismissStorageWarning}
              aria-label="Dismiss storage warning"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-black/5"
            >
              <X size={14} />
            </button>
          </div>
        )}

        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          className="min-h-0 flex-1 touch-pan-y overflow-x-hidden overflow-y-auto outline-none"
        >
          <div data-carousel-track className="carousel-track flex w-full items-start">
            <section
              data-carousel-slide="prev"
              className="carousel-slide"
              aria-hidden={carouselActive ? true : undefined}
              inert={carouselActive}
            >
              {carouselActive ? renderViewPanel(prevCarouselView, false) : null}
            </section>
            <section data-carousel-slide="current" data-swipe-surface className="carousel-slide">
              {renderViewPanel(view, true)}
            </section>
            <section
              data-carousel-slide="next"
              className="carousel-slide"
              aria-hidden={carouselActive ? true : undefined}
              inert={carouselActive}
            >
              {carouselActive ? renderViewPanel(nextCarouselView, false) : null}
            </section>
          </div>
        </main>
      </div>

      <Dialog.Root open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay md:hidden" />
          <Dialog.Content className="drawer-content md:hidden" aria-describedby="mobile-nav-description">
            <Dialog.Title className="sr-only">Navigation</Dialog.Title>
            <Dialog.Description id="mobile-nav-description" className="sr-only">
              Navigate between views and nested tags.
            </Dialog.Description>
            {renderSidebar(true)}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <CommandPanel
        open={commandOpen}
        commands={commands}
        onClose={() => setCommandOpen(false)}
      />

      {renderedDetailTask && (
        <TaskDetail
          key={`${renderedDetailTask.id}-${detailSession}`}
          open={detailOpen}
          task={renderedDetailTask}
          tasks={data.tasks}
          initialFocus={detailFocus}
          today={today}
          onClose={() => setDetailTaskId(null)}
          onOpenTask={handleOpenTask}
          onToggleTask={handleToggleTask}
          onRequestDelete={handleRequestDeleteTask}
        />
      )}

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <FocusDialog open={focusOpen} onClose={() => setFocusOpen(false)} />

      {deleteTaskTarget && (
        <ConfirmDialog
          open={deleteDialogOpen}
          title={deleteTaskTarget.parentId !== null ? 'Delete subtask?' : 'Delete task?'}
          description={
            <>
              <span className="font-medium text-ink">“{deleteTaskTarget.title}”</span> will be
              removed from this browser
              {deleteTaskDescendantCount > 0 &&
                `, along with its ${pluralize(deleteTaskDescendantCount, 'subtask')}`}
              . You can undo right after.
            </>
          }
          confirmLabel={deleteTaskTarget.parentId !== null ? 'Delete subtask' : 'Delete task'}
          onConfirm={handleConfirmDeleteTask}
          onClose={() => setDeleteDialogOpen(false)}
        />
      )}

      {pendingImport && (
        <ConfirmDialog
          open={importDialogOpen}
          title="Replace your current data?"
          description={
            <>
              Importing this backup replaces your current data (
              <span className="font-medium text-ink">
                {importExistingScope}
              </span>
              ) with the backup (
              <span className="font-medium text-ink">
                {backupScopeLabel(pendingImport.tasks)}
              </span>
              ). Export a backup first if you want to keep the current data.
            </>
          }
          confirmLabel="Replace data"
          onConfirm={handleConfirmImport}
          onClose={() => setImportDialogOpen(false)}
        />
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleFileChange}
        data-testid="import-file-input"
      />
    </div>
  );
}
