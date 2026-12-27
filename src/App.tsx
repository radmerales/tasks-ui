import * as Dialog from '@radix-ui/react-dialog';
import {
  CalendarDays,
  CalendarRange,
  CircleCheck,
  Download,
  Inbox,
  Keyboard,
  List as ListIcon,
  Plus,
  Sparkles,
  Tag as TagIcon,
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
import { CommandPanel, type CommandItem } from './components/CommandPanel';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ListDialog } from './components/ListDialog';
import { Logo } from './components/Logo';
import { MobileHeader } from './components/MobileHeader';
import { QuickAdd } from './components/QuickAdd';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { SidebarContent } from './components/Sidebar';
import { TaskDetail } from './components/TaskDetail';
import {
  AddTaskTrigger,
  TaskViewContent,
  ViewHeader,
} from './components/TaskViews';
import { backupFilename, buildIcs, calendarFilename } from './lib/calendar';
import { createBackup, parseBackupFile } from './lib/backup';
import { LIMITS } from './lib/constants';
import { downloadFile } from './lib/download';
import { parseHash, viewToHash } from './lib/router';
import { getSubtreeTasks } from './lib/hierarchy';
import { getListName, taskMatchesView } from './lib/selectors';
import { useTasks } from './lib/store';
import { summarizeTags } from './lib/tags';
import { isTaskOpen, nextTaskStatus } from './lib/task-status';
import { useToast } from './lib/toast';
import { useToday } from './lib/useToday';
import type { AppData, Task, TaskList, View } from './types';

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

function backupScopeLabel(tasks: Task[], listCount: number): string {
  const subtasks = tasks.filter((task) => task.parentId !== null).length;
  const rootTasks = tasks.length - subtasks;
  return `${pluralize(rootTasks, 'task')}${subtasks > 0 ? `, ${pluralize(subtasks, 'subtask')}` : ''}, ${pluralize(listCount, 'list')}`;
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
    deleteTask,
    restoreTasks,
    addList,
    renameList,
    deleteList,
    replaceData,
    seedSample,
  } = useTasks();
  const { toast } = useToast();
  const today = useToday();

  const [view, setView] = useState<View>(() => parseHash(window.location.hash));
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddFocusToken, setQuickAddFocusToken] = useState(0);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [detailFocus, setDetailFocus] = useState<'title' | 'subtask'>('title');
  const [commandOpen, setCommandOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [deleteTaskTarget, setDeleteTaskTarget] = useState<Task | null>(null);
  const [deleteListTarget, setDeleteListTarget] = useState<TaskList | null>(null);
  const [listDialog, setListDialog] = useState<
    { mode: 'create' } | { mode: 'edit'; list: TaskList } | null
  >(null);
  const [pendingImport, setPendingImport] = useState<AppData | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  // If a list disappears (deleted or replaced by an import), fall back to Inbox.
  useEffect(() => {
    if (!ready) return;
    if (view.kind === 'list' && !data.lists.some((list) => list.id === view.listId)) {
      navigate({ kind: 'inbox' });
    }
  }, [data.lists, navigate, ready, view]);

  const openQuickAdd = useCallback(() => {
    if (view.kind === 'completed') {
      navigate({ kind: 'inbox' });
    }
    setQuickAddOpen(true);
    setQuickAddFocusToken((token) => token + 1);
  }, [navigate, view.kind]);

  const detailTask = detailTaskId
    ? (data.tasks.find((task) => task.id === detailTaskId) ?? null)
    : null;
  const modalOpen =
    commandOpen ||
    shortcutsOpen ||
    mobileNavOpen ||
    detailTask !== null ||
    deleteTaskTarget !== null ||
    deleteListTarget !== null ||
    listDialog !== null ||
    pendingImport !== null;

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
      if (!taskMatchesView(task, view, today)) {
        toast({
          message: `Task added to ${getListName(data.lists, task.listId)}. It isn't visible in this view.`,
        });
      }
    },
    [data.lists, toast, today, view],
  );

  const handleOpenTask = useCallback((task: Task) => {
    setDetailFocus('title');
    setDetailTaskId(task.id);
  }, []);

  const handleAddSubtask = useCallback((task: Task) => {
    setDetailFocus('subtask');
    setDetailTaskId(task.id);
  }, []);

  const handleToggleTask = useCallback(
    (task: Task) => {
      // Snapshot the whole affected subtree so Undo restores exact statuses at every level.
      const snapshot = getSubtreeTasks(data.tasks, task.id);
      const nextStatus = nextTaskStatus(task.status);
      const updated = setTaskStatus(task.id, nextStatus);

      if (nextStatus === 'done' && updated) {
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
      }
    },
    [data.tasks, restoreTaskStatuses, setTaskStatus, toast],
  );

  const handleRequestDeleteTask = useCallback((task: Task) => {
    setDetailTaskId(null);
    setDeleteTaskTarget(task);
  }, []);

  const handleConfirmDeleteTask = useCallback(() => {
    if (!deleteTaskTarget) return;
    const target = deleteTaskTarget;
    setDeleteTaskTarget(null);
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
  }, [deleteTask, deleteTaskTarget, restoreTasks, toast]);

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

  const handleExportIcs = useCallback(() => {
    const datedOpenTasks = data.tasks.filter(
      (task) => task.parentId === null && isTaskOpen(task) && task.dueDate,
    );
    if (datedOpenTasks.length === 0) {
      toast({ message: 'Add a due date to a task before exporting a calendar.' });
      return;
    }
    downloadFile(
      calendarFilename(today),
      buildIcs(datedOpenTasks, data.lists),
      'text/calendar;charset=utf-8',
    );
    toast({ message: 'Calendar file downloaded' });
  }, [data.lists, data.tasks, toast, today]);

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
      } catch {
        toast({ message: "Couldn't read that file. Try exporting a fresh backup and importing it." });
      }
    },
    [toast],
  );

  const handleConfirmImport = useCallback(() => {
    if (!pendingImport) return;
    const restored = pendingImport;
    replaceData(restored);
    setPendingImport(null);
    setDetailTaskId(null);
    setQuickAddOpen(false);
    navigate({ kind: 'inbox' });
    const subtaskCount = restored.tasks.filter((task) => task.parentId !== null).length;
    const rootCount = restored.tasks.length - subtaskCount;
    toast({
      message: `Backup restored with ${pluralize(rootCount, 'task')}${subtaskCount > 0 ? ` and ${pluralize(subtaskCount, 'subtask')}` : ''}`,
    });
  }, [navigate, pendingImport, replaceData, toast]);

  const handleListDialogSubmit = useCallback(
    (name: string): string | null => {
      if (!listDialog) return null;
      if (listDialog.mode === 'create') {
        const result = addList(name);
        if (!result.ok) return result.error;
        setListDialog(null);
        toast({ message: `List "${result.list.name}" created` });
        return null;
      }
      const result = renameList(listDialog.list.id, name);
      if (!result.ok) return result.error;
      setListDialog(null);
      toast({ message: 'List renamed' });
      return null;
    },
    [addList, listDialog, renameList, toast],
  );

  const handleConfirmDeleteList = useCallback(() => {
    if (!deleteListTarget) return;
    const target = deleteListTarget;
    setDeleteListTarget(null);
    if (deleteList(target.id)) {
      navigate({ kind: 'inbox' });
      toast({
        message: `List "${target.name}" deleted. Its tasks were moved to Inbox.`,
      });
    }
  }, [deleteList, deleteListTarget, navigate, toast]);

  const handleLoadSamples = useCallback(() => {
    const seeded = seedSample();
    if (seeded) {
      toast({ message: 'Sample tasks added. Explore the views — delete them anytime.' });
    } else {
      toast({ message: 'Sample tasks can only be added when you have no tasks.' });
    }
  }, [seedSample, toast]);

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
        description: 'Open your default list',
        keywords: 'home open navigate',
        icon: <Inbox size={17} />,
        onSelect: () => navigate({ kind: 'inbox' }),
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
        id: 'go-upcoming',
        group: 'Go to',
        label: 'Upcoming',
        description: 'Future tasks grouped by day',
        keywords: 'open navigate schedule future',
        icon: <CalendarRange size={17} />,
        onSelect: () => navigate({ kind: 'upcoming' }),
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
    ];

    const customLists = data.lists.filter((entry) => entry.id !== 'inbox');
    for (const entry of customLists) {
      list.push({
        id: `go-list-${entry.id}`,
        group: 'Go to',
        label: `List: ${entry.name}`,
        description: 'Open this list',
        keywords: 'go navigate project list',
        icon: <ListIcon size={17} />,
        onSelect: () => navigate({ kind: 'list', listId: entry.id }),
      });
    }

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
        group: 'Backup & calendar',
        label: 'Export backup (.json)',
        description: 'Download all tasks and lists',
        keywords: 'download save json backup data',
        icon: <Download size={17} />,
        onSelect: handleExportBackup,
      },
      {
        id: 'import-backup',
        group: 'Backup & calendar',
        label: 'Import backup…',
        description: 'Restore tasks and lists from a JSON file',
        keywords: 'upload restore json backup data',
        icon: <Upload size={17} />,
        onSelect: requestImport,
      },
      {
        id: 'export-ics',
        group: 'Backup & calendar',
        label: 'Export calendar (.ics)',
        description: 'Open, dated tasks as all-day events',
        keywords: 'calendar ics download google apple outlook',
        icon: <CalendarDays size={17} />,
        onSelect: handleExportIcs,
      },
    );

    if (data.tasks.length === 0) {
      list.push({
        id: 'load-samples',
        group: 'Backup & calendar',
        label: 'Load sample tasks',
        description: 'Try the app with a few example tasks and lists',
        keywords: 'demo example sample starter seed',
        icon: <Sparkles size={17} />,
        onSelect: handleLoadSamples,
      });
    }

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
  }, [
    data.lists,
    data.tasks,
    handleExportBackup,
    handleExportIcs,
    handleLoadSamples,
    navigate,
    openQuickAdd,
    requestImport,
  ]);

  const listDialogInitialName = listDialog?.mode === 'edit' ? listDialog.list.name : '';
  const deleteListTaskCount = deleteListTarget
    ? data.tasks.filter(
        (task) => task.parentId === null && task.listId === deleteListTarget.id,
      ).length
    : 0;
  const deleteTaskDescendantCount = deleteTaskTarget
    ? Math.max(0, getSubtreeTasks(data.tasks, deleteTaskTarget.id).length - 1)
    : 0;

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
      onOpenCreateList={sidebarAction(() => setListDialog({ mode: 'create' }))}
      onOpenEditList={(list) => {
        setMobileNavOpen(false);
        setListDialog({ mode: 'edit', list });
      }}
      onRequestDeleteList={(list) => {
        setMobileNavOpen(false);
        setDeleteListTarget(list);
      }}
      onExportBackup={sidebarAction(handleExportBackup)}
      onRequestImport={sidebarAction(requestImport)}
      onExportIcs={sidebarAction(handleExportIcs)}
      onOpenShortcuts={sidebarAction(() => setShortcutsOpen(true))}
      onLoadSamples={sidebarAction(handleLoadSamples)}
      onCloseMobile={inDrawer ? () => setMobileNavOpen(false) : undefined}
    />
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

      <div className="flex min-w-0 flex-1 flex-col">
        <MobileHeader
          onOpenNav={() => setMobileNavOpen(true)}
          onOpenQuickAdd={openQuickAdd}
          onOpenCommands={() => setCommandOpen(true)}
        />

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
          tabIndex={-1}
          className="min-h-0 flex-1 overflow-y-auto outline-none"
        >
          <div className="mx-auto w-full max-w-[840px] px-4 pt-6 pb-28 sm:px-6 md:px-10 md:pt-10">
            <ViewHeader data={data} view={view} today={today} />

            {quickAddOpen && view.kind !== 'completed' ? (
              <QuickAdd
                view={view}
                today={today}
                lists={data.lists}
                focusToken={quickAddFocusToken}
                onClose={() => setQuickAddOpen(false)}
                onCreated={handleQuickAddCreated}
              />
            ) : view.kind !== 'completed' ? (
              <AddTaskTrigger onClick={openQuickAdd} />
            ) : null}

            <TaskViewContent
              data={data}
              view={view}
              today={today}
              onOpenTask={handleOpenTask}
              onAddSubtask={handleAddSubtask}
              onToggleTask={handleToggleTask}
              onRequestDeleteTask={handleRequestDeleteTask}
              onTagClick={handleTagClick}
              onOpenQuickAdd={openQuickAdd}
              onLoadSamples={handleLoadSamples}
            />
          </div>
        </main>
      </div>

      <Dialog.Root open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay md:hidden" />
          <Dialog.Content className="drawer-content md:hidden" aria-describedby="mobile-nav-description">
            <Dialog.Title className="sr-only">Navigation</Dialog.Title>
            <Dialog.Description id="mobile-nav-description" className="sr-only">
              Navigate between views, lists, and tags.
            </Dialog.Description>
            {renderSidebar(true)}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {commandOpen && (
        <CommandPanel commands={commands} onClose={() => setCommandOpen(false)} />
      )}

      {detailTask && (
        <TaskDetail
          key={detailTask.id}
          task={detailTask}
          tasks={data.tasks}
          lists={data.lists}
          initialFocus={detailFocus}
          onClose={() => setDetailTaskId(null)}
          onOpenTask={handleOpenTask}
          onToggleTask={handleToggleTask}
          onRequestDelete={handleRequestDeleteTask}
        />
      )}

      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}

      {listDialog && (
        <ListDialog
          mode={listDialog.mode}
          initialName={listDialogInitialName}
          onSubmit={handleListDialogSubmit}
          onClose={() => setListDialog(null)}
        />
      )}

      {deleteTaskTarget && (
        <ConfirmDialog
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
          onClose={() => setDeleteTaskTarget(null)}
        />
      )}

      {deleteListTarget && (
        <ConfirmDialog
          title={`Delete list “${deleteListTarget.name}”?`}
          description={
            deleteListTaskCount > 0
              ? `${pluralize(deleteListTaskCount, 'task')} in this list will be moved to Inbox. No tasks will be deleted.`
              : 'This list is empty. No tasks will be deleted.'
          }
          confirmLabel="Delete list"
          onConfirm={handleConfirmDeleteList}
          onClose={() => setDeleteListTarget(null)}
        />
      )}

      {pendingImport && (
        <ConfirmDialog
          title="Replace your current data?"
          description={
            <>
              Importing this backup replaces your current data (
              <span className="font-medium text-ink">
                {backupScopeLabel(data.tasks, data.lists.length)}
              </span>
              ) with the backup (
              <span className="font-medium text-ink">
                {backupScopeLabel(pendingImport.tasks, pendingImport.lists.length)}
              </span>
              ). Export a backup first if you want to keep the current data.
            </>
          }
          confirmLabel="Replace data"
          onConfirm={handleConfirmImport}
          onClose={() => setPendingImport(null)}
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
