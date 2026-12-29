import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  ListTree,
  Plus,
  Repeat,
  Tag as TagIcon,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { cn } from '../lib/cn';
import { LIMITS, MAX_SUBTASK_DEPTH } from '../lib/constants';
import { formatDateRangeLabel, isValidDateString } from '../lib/dates';
import { getDirectChildren, getTaskDepth } from '../lib/hierarchy';
import { RECURRENCE_LABELS, normalizeRecurrence } from '../lib/recurrence';
import { useTasks } from '../lib/store';
import { parseTagInput } from '../lib/tags';
import { RECURRENCE_OPTIONS, type Recurrence, type Task } from '../types';
import { DatePickerContent } from './DatePickerContent';
import { TagPill } from './TagPill';
import { useTaskContextMenu } from './TaskContextMenu';
import { TaskStatusButton } from './TaskStatusButton';

interface TaskDetailProps {
  open: boolean;
  task: Task;
  /** All tasks, used to render nested child tasks. */
  tasks: Task[];
  /** Which field receives focus when the pop-up opens. */
  initialFocus?: 'title' | 'subtask';
  /** Today's local date, used by the due date calendar. */
  today: string;
  onClose: () => void;
  /** Switches the pop-up to another task (used when opening a subtask from its parent). */
  onOpenTask: (task: Task) => void;
  /** Cycles a child task's status from the subtask list. */
  onToggleTask: (task: Task, reverse?: boolean) => void;
  onRequestDelete: (task: Task) => void;
}

interface DetailSubtaskRowProps {
  child: Task;
  parentDone: boolean;
  tasks: Task[];
  today: string;
  onOpenTask: (task: Task) => void;
  onToggleTask: (task: Task, reverse?: boolean) => void;
  onRequestDelete: (task: Task) => void;
}

function DetailSubtaskRow({
  child,
  parentDone,
  tasks,
  today,
  onOpenTask,
  onToggleTask,
  onRequestDelete,
}: DetailSubtaskRowProps) {
  const { onContextMenu, menu } = useTaskContextMenu({
    task: child,
    allTasks: tasks,
    today,
    onOpen: onOpenTask,
    onToggle: onToggleTask,
    onRequestDelete,
    canChangeStatus: !parentDone,
  });

  return (
    <li
      className="group/detail-subtask flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-hover/70"
      data-testid="detail-subtask-row"
      data-task-id={child.id}
      data-status={child.status}
      onContextMenu={onContextMenu}
    >
      {menu}
      <TaskStatusButton
        small
        status={child.status}
        taskTitle={child.title}
        onToggle={(reverse) => onToggleTask(child, reverse)}
        disabled={parentDone}
        testId="detail-subtask-status"
      />
      <button
        type="button"
        onClick={() => onOpenTask(child)}
        className="min-w-0 flex-1 truncate rounded-md px-1.5 py-1 text-left text-[13px] leading-5 text-ink outline-none transition-colors hover:text-accent"
        aria-label={`Edit subtask "${child.title}"`}
      >
        {child.title}
      </button>
      <ChevronRight
        size={14}
        className="shrink-0 text-faint opacity-70"
        aria-hidden="true"
      />
    </li>
  );
}

export function TaskDetail({
  open,
  task,
  tasks,
  initialFocus = 'title',
  today,
  onClose,
  onOpenTask,
  onToggleTask,
  onRequestDelete,
}: TaskDetailProps) {
  const { updateTask, addSubtask, flushPersistence } = useTasks();

  const isSubtask = task.parentId !== null;
  const isDone = task.status === 'done';
  const parentTask = task.parentId ? (tasks.find((entry) => entry.id === task.parentId) ?? null) : null;
  const childTasks = getDirectChildren(tasks, task.id);
  const taskDepth = getTaskDepth(tasks, task.id);
  const canAddNested = !isDone && taskDepth < MAX_SUBTASK_DEPTH;

  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [dueDate, setDueDate] = useState(task.dueDate ?? '');
  const [endDate, setEndDate] = useState(task.endDate ?? '');
  const [recurrence, setRecurrence] = useState<Recurrence | null>(
    normalizeRecurrence(task.recurrence),
  );
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [tagInput, setTagInput] = useState(task.tags.map((tag) => `#${tag}`).join(' '));
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [tagError, setTagError] = useState<string | null>(null);
  const [subtaskError, setSubtaskError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const dueTriggerRef = useRef<HTMLButtonElement>(null);
  const newSubtaskRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const parsedTags = useMemo(() => parseTagInput(tagInput), [tagInput]);
  const hasValidDueDate = isValidDateString(dueDate);
  const hasValidEndDate = isValidDateString(endDate);
  const dialogTitle = isSubtask ? 'Subtask details' : 'Task details';
  const dateLabel =
    hasValidDueDate && dueDate
      ? formatDateRangeLabel(dueDate, hasValidEndDate ? endDate : null, today)
      : '';

  useEffect(() => {
    if (initialFocus === 'subtask' && canAddNested) {
      newSubtaskRef.current?.focus();
    }
  }, [canAddNested, initialFocus]);

  /** Adds a nested subtask under the task currently open in this pop-up. */
  function handleAddSubtask() {
    if (isDone) return;
    const cleanSubtaskTitle = newSubtaskTitle.trim();
    if (!cleanSubtaskTitle) {
      setSubtaskError('Give the subtask a title first.');
      newSubtaskRef.current?.focus();
      return;
    }
    if (cleanSubtaskTitle.length > LIMITS.taskTitle) {
      setSubtaskError(`Subtask titles can be up to ${LIMITS.taskTitle} characters.`);
      return;
    }
    if (!canAddNested) {
      setSubtaskError('Maximum subtask depth reached.');
      return;
    }

    // Subtasks are real task elements and are saved immediately; no need to press Save changes.
    const created = addSubtask(task.id, cleanSubtaskTitle);
    if (!created) {
      setSubtaskError("Couldn't add that subtask right now. Try again.");
      return;
    }

    setNewSubtaskTitle('');
    setSubtaskError(null);
    newSubtaskRef.current?.focus();
  }

  function handleNewSubtaskKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      handleAddSubtask();
    }
  }

  /**
   * Enter confirms the pop-up's primary action (Save changes). The subtask composer
   * handles Enter itself to add a subtask, and Shift+Enter still inserts a newline in
   * the description textarea.
   */
  function handleDialogKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.defaultPrevented) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    if (target.closest('button, a')) return;
    if (target instanceof HTMLTextAreaElement && event.shiftKey) return;
    event.preventDefault();
    formRef.current?.requestSubmit();
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanTitle = title.trim();
    const tagResult = isSubtask ? { tags: [], invalid: [] } : parseTagInput(tagInput);
    let hasError = false;

    if (!cleanTitle) {
      setTitleError('Add a title for your task.');
      hasError = true;
    } else {
      setTitleError(null);
    }

    if (!isSubtask) {
      if (tagResult.invalid.length > 0) {
        setTagError('Tags must start with # and use letters, numbers, hyphens, underscores, or / for nesting.');
        hasError = true;
      } else if (tagResult.tags.length > LIMITS.tagsPerTask) {
        setTagError(`A task can have up to ${LIMITS.tagsPerTask} tags.`);
        hasError = true;
      } else {
        setTagError(null);
      }
    } else {
      setTagError(null);
    }

    if (hasError) {
      if (!cleanTitle) titleRef.current?.focus();
      return;
    }

    const nextDueDate = hasValidDueDate ? dueDate : null;
    let nextEndDate = nextDueDate !== null && hasValidEndDate ? endDate : null;
    if (nextDueDate !== null && nextEndDate !== null && nextEndDate < nextDueDate) {
      nextEndDate = nextDueDate;
    }
    const updated = updateTask(task.id, {
      title: cleanTitle,
      description,
      ...(isSubtask ? {} : { tags: tagResult.tags }),
      dueDate: nextDueDate,
      endDate: nextEndDate,
      recurrence,
    });

    if (!updated) {
      setTitleError("Couldn't save this task. Check the title and try again.");
      return;
    }

    // Wait for IndexedDB so closing the pop-up or reloading right away never drops edits.
    await flushPersistence();
    onClose();
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="dialog-content task-detail-dialog"
          aria-describedby="task-detail-description"
          onKeyDown={handleDialogKeyDown}
        >
          <div className="flex shrink-0 items-center justify-between gap-4 border-b border-line py-4 pr-4 pl-6">
            <Dialog.Title className="text-[17px] font-semibold tracking-[-0.01em] text-ink">
              {dialogTitle}
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="icon-btn -mr-1" aria-label="Close task details">
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description id="task-detail-description" className="sr-only">
            {isSubtask
              ? 'Edit the title, description, due dates, and nested subtasks for this subtask.'
              : 'Edit the title, description, due dates, tags, and subtasks for this task.'}
          </Dialog.Description>

          <form
            ref={formRef}
            onSubmit={handleSubmit}
            className="flex min-h-0 flex-1 flex-col"
            noValidate
          >
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
              {isSubtask && (
                <div
                  className="flex items-center gap-2 rounded-lg bg-sidebar px-3 py-2 text-xs leading-5 text-muted"
                  data-testid="subtask-parent-context"
                >
                  <ListTree size={14} className="shrink-0 text-faint" aria-hidden="true" />
                  <span className="min-w-0 truncate">
                    Subtask of{' '}
                    <span className="font-medium text-ink">
                      {parentTask?.title ?? 'parent task'}
                    </span>
                  </span>
                </div>
              )}

              <div>
                <label htmlFor="detail-title" className="field-label">
                  Title
                </label>
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <input
                      ref={titleRef}
                      id="detail-title"
                      autoFocus={initialFocus === 'title'}
                      value={title}
                      onChange={(event) => {
                        setTitle(event.target.value);
                        if (titleError) setTitleError(null);
                      }}
                      maxLength={LIMITS.taskTitle}
                      className="text-field text-[15px] font-medium"
                      placeholder={isSubtask ? 'What needs to be done for this step?' : 'What needs to be done?'}
                      aria-invalid={titleError ? 'true' : undefined}
                      aria-describedby={titleError ? 'detail-title-error' : undefined}
                      autoComplete="off"
                    />
                    {titleError && (
                      <p id="detail-title-error" role="alert" className="mt-1.5 text-xs text-danger">
                        {titleError}
                      </p>
                    )}
                  </div>
                  {!isSubtask && parsedTags.tags.length > 0 && (
                    <div
                      className="flex max-w-[45%] flex-wrap items-center gap-1.5 pt-2"
                      aria-label="Tag preview"
                    >
                      {parsedTags.tags.map((tag) => (
                        <TagPill key={tag} tag={tag} />
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="detail-description" className="field-label">
                  Description
                </label>
                <textarea
                  id="detail-description"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  maxLength={LIMITS.taskDescription}
                  rows={4}
                  placeholder={
                    isSubtask
                      ? 'Add notes or context for this subtask…'
                      : 'Add notes, links, or context…'
                  }
                  className="text-field resize-y leading-6"
                />
              </div>

              <div>
                <label htmlFor="detail-due" className="field-label">
                  Due date
                </label>
                <div className="relative">
                  <Popover.Root open={datePickerOpen} onOpenChange={setDatePickerOpen}>
                    <Popover.Trigger asChild>
                      <button
                        ref={dueTriggerRef}
                        id="detail-due"
                        type="button"
                        className={cn(
                          'text-field date-field flex w-full items-center gap-2 pr-10 text-left',
                          !dateLabel && 'text-faint',
                        )}
                      >
                        <CalendarDays
                          size={15}
                          className="shrink-0 text-faint"
                          aria-hidden="true"
                        />
                        <span className={cn('min-w-0 truncate', dateLabel && 'text-ink')}>
                          {dateLabel || 'Set a due date'}
                        </span>
                      </button>
                    </Popover.Trigger>
                    <DatePickerContent
                      key={datePickerOpen ? 'date-picker-open' : 'date-picker-closed'}
                      value={hasValidDueDate ? dueDate : null}
                      endValue={hasValidEndDate ? endDate : null}
                      today={today}
                      onRangeChange={(start, end) => {
                        const nextStart = start && isValidDateString(start) ? start : '';
                        const nextEnd =
                          nextStart &&
                          end &&
                          isValidDateString(end) &&
                          end > nextStart
                            ? end
                            : '';
                        setDueDate(nextStart);
                        setEndDate(nextEnd);
                      }}
                      onCloseAfterSelect={() => setDatePickerOpen(false)}
                    />
                  </Popover.Root>
                  {dueDate && (
                    <button
                      type="button"
                      onClick={() => {
                        setDueDate('');
                        setEndDate('');
                        dueTriggerRef.current?.focus();
                      }}
                      className="absolute top-1/2 right-2.5 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-ink focus-visible:bg-hover"
                      aria-label="Clear dates"
                      title="Clear dates"
                      data-testid="clear-due-date"
                    >
                      <X size={14} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <p className="mt-1.5 text-xs leading-5 text-faint">
                  Pick a start date, then pick an end date to create a range.
                </p>
              </div>

              <div>
                <span className="field-label">Repeat</span>
                <DropdownMenu.Root modal={false}>
                  <DropdownMenu.Trigger asChild>
                    <button
                      type="button"
                      id="detail-repeat"
                      data-testid="detail-repeat-trigger"
                      aria-label={
                        recurrence
                          ? `Repeat: ${RECURRENCE_LABELS[recurrence]}. Change repeat`
                          : 'Does not repeat. Set repeat'
                      }
                      className={cn(
                        'text-field flex w-full items-center gap-2 text-left',
                        recurrence ? 'text-ink' : 'text-faint',
                      )}
                    >
                      <Repeat
                        size={15}
                        className={cn('shrink-0', recurrence ? 'text-accent' : 'text-faint')}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {recurrence ? RECURRENCE_LABELS[recurrence] : 'Does not repeat'}
                      </span>
                      <ChevronDown size={14} className="shrink-0 text-faint" aria-hidden="true" />
                    </button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      className="menu-content"
                      align="start"
                      sideOffset={4}
                      collisionPadding={12}
                      style={{ width: 'var(--radix-dropdown-menu-trigger-width)' }}
                    >
                      <DropdownMenu.RadioGroup
                        value={recurrence ?? 'none'}
                        onValueChange={(value) => {
                          const next = value === 'none' ? null : normalizeRecurrence(value);
                          setRecurrence(next);
                          if (next !== null && !hasValidDueDate) setDueDate(today);
                        }}
                      >
                        <DropdownMenu.RadioItem
                          value="none"
                          className="menu-item"
                          data-testid="repeat-option-none"
                        >
                          <X size={15} className="text-muted" aria-hidden="true" />
                          <span className="flex-1">Does not repeat</span>
                          <DropdownMenu.ItemIndicator>
                            <Check size={14} className="text-accent" aria-hidden="true" />
                          </DropdownMenu.ItemIndicator>
                        </DropdownMenu.RadioItem>
                        <DropdownMenu.Separator className="menu-separator" />
                        {RECURRENCE_OPTIONS.map((option) => (
                          <DropdownMenu.RadioItem
                            key={option}
                            value={option}
                            className="menu-item"
                            data-testid={`repeat-option-${option}`}
                          >
                            <Repeat size={15} className="text-muted" aria-hidden="true" />
                            <span className="flex-1">{RECURRENCE_LABELS[option]}</span>
                            <DropdownMenu.ItemIndicator>
                              <Check size={14} className="text-accent" aria-hidden="true" />
                            </DropdownMenu.ItemIndicator>
                          </DropdownMenu.RadioItem>
                        ))}
                      </DropdownMenu.RadioGroup>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
                <p className="mt-1.5 text-xs leading-5 text-faint">
                  Repeating tasks move to their next date when completed. The schedule applies to
                  this task only.
                </p>
              </div>

              {!isSubtask && (
                <div>
                  <label htmlFor="detail-tags" className="field-label">
                    Tags
                  </label>
                  <div className="relative">
                    <TagIcon
                      size={14}
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint"
                    />
                    <input
                      id="detail-tags"
                      value={tagInput}
                      onChange={(event) => {
                        setTagInput(event.target.value);
                        if (tagError) setTagError(null);
                      }}
                      placeholder="#work #urgent"
                      className="text-field pl-9"
                      aria-invalid={tagError ? 'true' : undefined}
                      aria-describedby={tagError ? 'detail-tags-error' : 'detail-tags-hint'}
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </div>
                  {tagError ? (
                    <p id="detail-tags-error" role="alert" className="mt-1.5 text-xs text-danger">
                      {tagError}
                    </p>
                  ) : (
                    <p id="detail-tags-hint" className="mt-1.5 text-xs leading-5 text-muted">
                      Separate tags with spaces. Typing{' '}
                      <code className="rounded bg-hover px-1 font-sans text-[11px]">#work</code>{' '}
                      creates the tag <span className="font-medium text-ink">#work</span>.
                    </p>
                  )}
                </div>
              )}

              <section aria-labelledby="subtasks-heading">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h3 id="subtasks-heading" className="text-xs font-semibold text-muted">
                    Subtasks
                  </h3>
                </div>

                {childTasks.length === 0 && !isDone && (
                  <p className="mb-2.5 text-xs leading-5 text-faint">
                    {isSubtask
                      ? 'Break this subtask into smaller steps.'
                      : 'Break this task into smaller steps.'}
                  </p>
                )}

                {childTasks.length > 0 && (
                  <ul className="mb-2.5 space-y-0.5" aria-label="Subtasks">
                    {childTasks.map((child) => (
                      <DetailSubtaskRow
                        key={child.id}
                        child={child}
                        parentDone={isDone}
                        tasks={tasks}
                        today={today}
                        onOpenTask={onOpenTask}
                        onToggleTask={onToggleTask}
                        onRequestDelete={onRequestDelete}
                      />
                    ))}
                  </ul>
                )}

                {canAddNested ? (
                  <div className="flex items-center gap-1.5 rounded-lg border border-dashed border-line-strong bg-canvas px-2.5 py-1.5 transition-colors focus-within:border-accent/60">
                    <Plus size={15} className="shrink-0 text-faint" aria-hidden="true" />
                    <input
                      ref={newSubtaskRef}
                      id="new-subtask"
                      value={newSubtaskTitle}
                      onChange={(event) => {
                        setNewSubtaskTitle(event.target.value);
                        if (subtaskError) setSubtaskError(null);
                      }}
                      onKeyDown={handleNewSubtaskKeyDown}
                      maxLength={LIMITS.taskTitle}
                      placeholder="Add a subtask…"
                      aria-label="Add a subtask"
                      aria-invalid={subtaskError ? 'true' : undefined}
                      aria-describedby={subtaskError ? 'subtask-error' : undefined}
                      className="min-w-0 flex-1 bg-transparent py-1 text-[13px] text-ink outline-none placeholder:text-faint"
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      onClick={handleAddSubtask}
                      disabled={!newSubtaskTitle.trim()}
                      className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-accent transition-colors hover:bg-accent-soft disabled:opacity-50"
                    >
                      Add
                    </button>
                  </div>
                ) : isDone ? (
                  <p className="text-xs leading-5 text-faint">
                    {isSubtask
                      ? 'Reopen this subtask from its parent to add nested subtasks.'
                      : 'Reopen this task to check off or add subtasks.'}
                  </p>
                ) : (
                  <p className="text-xs leading-5 text-faint">
                    Maximum subtask depth reached. Add subtasks to a different task or edit an
                    existing one.
                  </p>
                )}

                {subtaskError && (
                  <p id="subtask-error" role="alert" className="mt-1.5 text-xs text-danger">
                    {subtaskError}
                  </p>
                )}
              </section>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-line px-6 py-4">
              <button
                type="button"
                onClick={() => onRequestDelete(task)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-[13px] font-medium text-danger transition-colors hover:bg-danger-soft"
              >
                <Trash2 size={15} aria-hidden="true" />
                Delete
              </button>
              <div className="flex items-center gap-2">
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Save changes
                </button>
              </div>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
