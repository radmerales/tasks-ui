import * as Dialog from '@radix-ui/react-dialog';
import {
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  ListTree,
  Plus,
  Tag as TagIcon,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { buildGoogleCalendarUrl } from '../lib/calendar';
import { LIMITS, MAX_SUBTASK_DEPTH } from '../lib/constants';
import { isValidDateString } from '../lib/dates';
import {
  getDirectChildren,
  getRootTask,
  getSubtaskProgress,
  getTaskDepth,
} from '../lib/hierarchy';
import { useTasks } from '../lib/store';
import { parseTagInput } from '../lib/tags';
import type { Task, TaskList } from '../types';
import { TagPill } from './TagPill';
import { TaskStatusButton } from './TaskStatusButton';

interface TaskDetailProps {
  task: Task;
  /** All tasks, used to render nested child tasks and their progress. */
  tasks: Task[];
  lists: TaskList[];
  /** Which field receives focus when the pop-up opens. */
  initialFocus?: 'title' | 'subtask';
  onClose: () => void;
  /** Switches the pop-up to another task (used when opening a subtask from its parent). */
  onOpenTask: (task: Task) => void;
  /** Cycles a child task's status from the subtask list. */
  onToggleTask: (task: Task) => void;
  onRequestDelete: (task: Task) => void;
}

export function TaskDetail({
  task,
  tasks,
  lists,
  initialFocus = 'title',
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
  const childProgress = getSubtaskProgress(tasks, task.id);
  const taskDepth = getTaskDepth(tasks, task.id);
  const canAddNested = !isDone && taskDepth < MAX_SUBTASK_DEPTH;

  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [dueDate, setDueDate] = useState(task.dueDate ?? '');
  const [listId, setListId] = useState(task.listId);
  const [tagInput, setTagInput] = useState(task.tags.map((tag) => `#${tag}`).join(' '));
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [tagError, setTagError] = useState<string | null>(null);
  const [subtaskError, setSubtaskError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const dueInputRef = useRef<HTMLInputElement>(null);
  const newSubtaskRef = useRef<HTMLInputElement>(null);

  const parsedTags = useMemo(() => parseTagInput(tagInput), [tagInput]);
  const hasValidDueDate = isValidDateString(dueDate);
  const dialogTitle = isSubtask ? 'Subtask details' : 'Task details';

  useEffect(() => {
    if (initialFocus === 'subtask' && canAddNested) {
      newSubtaskRef.current?.focus();
    }
  }, [canAddNested, initialFocus]);

  /**
   * Adds a subtask under the current task. With `inMainTask` (Ctrl/Cmd+Enter), the new
   * subtask is attached to the top-level main task instead. When the current task is
   * itself a subtask, the pop-up then moves into that new sibling instead of creating
   * a nested subtask of the current one.
   */
  function handleAddSubtask(inMainTask = false) {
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

    const mainTask = getRootTask(tasks, task.id);
    const targetParentId = inMainTask ? (mainTask?.id ?? task.id) : task.id;

    // Subtasks are real task elements and are saved immediately; no need to press Save changes.
    const created = addSubtask(targetParentId, cleanSubtaskTitle);
    if (!created) {
      setSubtaskError("Couldn't add that subtask right now. Try again.");
      return;
    }

    setNewSubtaskTitle('');
    setSubtaskError(null);

    if (created.parentId !== task.id) {
      // Ctrl/Cmd+Enter from inside a subtask: move into the new sibling in the main task.
      onOpenTask(created);
      return;
    }

    newSubtaskRef.current?.focus();
  }

  function handleNewSubtaskKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      const inMainTask = !event.altKey && (event.ctrlKey || event.metaKey);
      handleAddSubtask(inMainTask);
    }
  }

  const previewTask = {
    ...task,
    title: title.trim() || task.title,
    description,
    tags: parsedTags.tags,
    dueDate: hasValidDueDate ? dueDate : null,
    listId: lists.some((list) => list.id === listId) ? listId : task.listId,
  };

  const googleCalendarUrl =
    !isSubtask && hasValidDueDate ? buildGoogleCalendarUrl(previewTask) : null;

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
        setTagError('Tags must start with # and use letters, numbers, hyphens or underscores.');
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

    const updated = updateTask(
      task.id,
      isSubtask
        ? { title: cleanTitle, description }
        : {
            title: cleanTitle,
            description,
            tags: tagResult.tags,
            dueDate: hasValidDueDate ? dueDate : null,
            listId,
          },
    );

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
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="dialog-content task-detail-dialog"
          aria-describedby="task-detail-description"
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
              ? 'Edit the title, description, and nested subtasks for this subtask.'
              : 'Edit the title, description, due date, list, tags, and subtasks for this task.'}
          </Dialog.Description>

          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col" noValidate>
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

              {!isSubtask && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="detail-due" className="field-label">
                      Due date
                    </label>
                    <div className="relative">
                      <input
                        ref={dueInputRef}
                        id="detail-due"
                        type="date"
                        value={dueDate}
                        onChange={(event) => setDueDate(event.target.value)}
                        className="text-field w-full pr-14"
                      />
                      {dueDate && (
                        <button
                          type="button"
                          onClick={() => {
                            setDueDate('');
                            dueInputRef.current?.focus();
                          }}
                          className="absolute top-1/2 right-9 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-ink focus-visible:bg-hover"
                          aria-label="Clear due date"
                          title="Clear due date"
                          data-testid="clear-due-date"
                        >
                          <X size={14} strokeWidth={2.2} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="detail-list" className="field-label">
                      List
                    </label>
                    <div className="relative">
                      <select
                        id="detail-list"
                        value={lists.some((list) => list.id === listId) ? listId : task.listId}
                        onChange={(event) => setListId(event.target.value)}
                        className="text-field appearance-none pr-9"
                      >
                        {lists.map((list) => (
                          <option key={list.id} value={list.id}>
                            {list.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        size={16}
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-faint"
                      />
                    </div>
                  </div>
                </div>
              )}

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
                  {parsedTags.tags.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Tag preview">
                      {parsedTags.tags.map((tag) => (
                        <TagPill key={tag} tag={tag} />
                      ))}
                    </div>
                  )}
                </div>
              )}

              <section aria-labelledby="subtasks-heading">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h3 id="subtasks-heading" className="text-xs font-semibold text-muted">
                    Subtasks
                  </h3>
                  {childProgress.total > 0 && (
                    <span
                      className="text-xs font-medium text-faint tabular-nums"
                      data-testid="detail-subtask-progress"
                    >
                      {childProgress.completed}/{childProgress.total} done
                    </span>
                  )}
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
                    {childTasks.map((child) => {
                      const childNested = getSubtaskProgress(tasks, child.id);
                      return (
                        <li
                          key={child.id}
                          className="group/detail-subtask flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-hover/70"
                          data-testid="detail-subtask-row"
                          data-task-id={child.id}
                          data-status={child.status}
                        >
                          <TaskStatusButton
                            small
                            status={child.status}
                            taskTitle={child.title}
                            onToggle={() => onToggleTask(child)}
                            disabled={isDone}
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
                          {childNested.total > 0 && (
                            <span
                              className="shrink-0 text-[11px] font-medium text-faint tabular-nums"
                              title={`${childNested.completed} of ${childNested.total} nested subtasks completed`}
                              data-testid="detail-nested-progress"
                            >
                              {childNested.completed}/{childNested.total}
                            </span>
                          )}
                          <ChevronRight
                            size={14}
                            className="shrink-0 text-faint opacity-70"
                            aria-hidden="true"
                          />
                        </li>
                      );
                    })}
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
                      onClick={() => handleAddSubtask(false)}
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

              {googleCalendarUrl && (
                <section
                  aria-labelledby="calendar-section-title"
                  className="rounded-xl border border-line bg-sidebar p-4"
                >
                  <h3
                    id="calendar-section-title"
                    className="text-[11px] font-semibold tracking-wide text-faint uppercase"
                  >
                    Calendar
                  </h3>
                  <p className="mt-1.5 text-xs leading-5 text-muted">
                    Open Google Calendar with this task prefilled as an all-day event.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <a
                      href={googleCalendarUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary px-3 py-2 text-xs"
                      data-testid="google-calendar-link"
                    >
                      <CalendarPlus size={14} className="text-accent" aria-hidden="true" />
                      Add to Google Calendar
                      <ExternalLink size={12} className="text-faint" aria-hidden="true" />
                    </a>
                  </div>
                  <p className="mt-2.5 text-[11px] leading-4 text-faint">
                    This link is one-way. Editing or deleting the event later won't change this
                    task.
                  </p>
                </section>
              )}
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
