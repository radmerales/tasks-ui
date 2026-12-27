import * as Dialog from '@radix-ui/react-dialog';
import {
  CalendarPlus,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Plus,
  Tag as TagIcon,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { buildGoogleCalendarUrl, buildIcs, taskIcsFilename } from '../lib/calendar';
import { cn } from '../lib/cn';
import { LIMITS } from '../lib/constants';
import { isValidDateString } from '../lib/dates';
import { downloadFile } from '../lib/download';
import { createId } from '../lib/ids';
import { useTasks } from '../lib/store';
import { getSubtaskProgress } from '../lib/subtasks';
import { parseTagInput } from '../lib/tags';
import { useToast } from '../lib/toast';
import type { Subtask, Task, TaskList } from '../types';
import { TagPill } from './TagPill';

interface TaskDetailProps {
  task: Task;
  lists: TaskList[];
  /** Which field receives focus when the pop-up opens. */
  initialFocus?: 'title' | 'subtask';
  onClose: () => void;
  onRequestDelete: (task: Task) => void;
}

export function TaskDetail({
  task,
  lists,
  initialFocus = 'title',
  onClose,
  onRequestDelete,
}: TaskDetailProps) {
  const { updateTask, flushPersistence } = useTasks();
  const { toast } = useToast();

  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [dueDate, setDueDate] = useState(task.dueDate ?? '');
  const [listId, setListId] = useState(task.listId);
  const [tagInput, setTagInput] = useState(task.tags.map((tag) => `#${tag}`).join(' '));
  const [subtasks, setSubtasks] = useState<Subtask[]>(() =>
    task.subtasks.map((subtask) => ({ ...subtask })),
  );
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [tagError, setTagError] = useState<string | null>(null);
  const [subtaskError, setSubtaskError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const newSubtaskRef = useRef<HTMLInputElement>(null);

  const parsedTags = useMemo(() => parseTagInput(tagInput), [tagInput]);
  const hasValidDueDate = isValidDateString(dueDate);
  const subtaskProgress = getSubtaskProgress(subtasks);

  useEffect(() => {
    if (initialFocus === 'subtask' && task.status !== 'done') {
      newSubtaskRef.current?.focus();
    }
  }, [initialFocus, task.status]);

  function handleAddSubtask() {
    const cleanTitle = newSubtaskTitle.trim();
    if (!cleanTitle) {
      setSubtaskError('Give the subtask a title first.');
      newSubtaskRef.current?.focus();
      return;
    }
    if (cleanTitle.length > LIMITS.subtaskTitle) {
      setSubtaskError(`Subtask titles can be up to ${LIMITS.subtaskTitle} characters.`);
      return;
    }
    if (subtasks.length >= LIMITS.subtasksPerTask) {
      setSubtaskError(`A task can have up to ${LIMITS.subtasksPerTask} subtasks.`);
      return;
    }

    const now = new Date().toISOString();
    setSubtasks((current) => [
      ...current,
      {
        id: createId('subtask'),
        title: cleanTitle,
        completed: false,
        completedAt: null,
        createdAt: now,
      },
    ]);
    setNewSubtaskTitle('');
    setSubtaskError(null);
    newSubtaskRef.current?.focus();
  }

  function handleNewSubtaskKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleAddSubtask();
    }
  }

  function handleToggleDraftSubtask(id: string) {
    if (task.status === 'done') return;
    const now = new Date().toISOString();
    setSubtasks((current) =>
      current.map((subtask) =>
        subtask.id === id
          ? {
              ...subtask,
              completed: !subtask.completed,
              completedAt: subtask.completed ? null : now,
            }
          : subtask,
      ),
    );
    if (subtaskError) setSubtaskError(null);
  }

  function handleRenameDraftSubtask(id: string, nextTitle: string) {
    setSubtasks((current) =>
      current.map((subtask) => (subtask.id === id ? { ...subtask, title: nextTitle } : subtask)),
    );
    if (subtaskError) setSubtaskError(null);
  }

  function handleDeleteDraftSubtask(id: string) {
    setSubtasks((current) => current.filter((subtask) => subtask.id !== id));
    if (subtaskError) setSubtaskError(null);
  }

  const previewTask = {
    ...task,
    title: title.trim() || task.title,
    description,
    tags: parsedTags.tags,
    dueDate: hasValidDueDate ? dueDate : null,
    listId: lists.some((list) => list.id === listId) ? listId : task.listId,
  };

  const googleCalendarUrl = hasValidDueDate ? buildGoogleCalendarUrl(previewTask) : null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanTitle = title.trim();
    const tagResult = parseTagInput(tagInput);
    const cleanedSubtasks = subtasks.map((subtask) => ({
      ...subtask,
      title: subtask.title.trim(),
    }));
    let hasError = false;

    if (!cleanTitle) {
      setTitleError('Add a title for your task.');
      hasError = true;
    } else {
      setTitleError(null);
    }

    if (tagResult.invalid.length > 0) {
      setTagError('Tags must start with # and use letters, numbers, hyphens or underscores.');
      hasError = true;
    } else if (tagResult.tags.length > LIMITS.tagsPerTask) {
      setTagError(`A task can have up to ${LIMITS.tagsPerTask} tags.`);
      hasError = true;
    } else {
      setTagError(null);
    }

    if (cleanedSubtasks.some((subtask) => subtask.title.length === 0)) {
      setSubtaskError("Subtask titles can't be empty. Fill it in or delete that step.");
      hasError = true;
    } else {
      setSubtaskError(null);
    }

    if (hasError) {
      if (!cleanTitle) titleRef.current?.focus();
      return;
    }

    const updated = updateTask(task.id, {
      title: cleanTitle,
      description,
      tags: tagResult.tags,
      dueDate: hasValidDueDate ? dueDate : null,
      listId,
      subtasks: cleanedSubtasks,
    });

    if (!updated) {
      setTitleError("Couldn't save this task. Check the title and try again.");
      return;
    }

    // Wait for IndexedDB so closing the pop-up or reloading right away never drops edits.
    await flushPersistence();
    onClose();
  }

  function handleDownloadIcs() {
    if (!hasValidDueDate) return;
    const ics = buildIcs([previewTask], lists, {
      now: new Date(),
      calendarName: previewTask.title,
    });
    downloadFile(taskIcsFilename(previewTask.title, task.id), ics, 'text/calendar;charset=utf-8');
    toast({ message: 'Calendar file downloaded' });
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
              Task details
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="icon-btn -mr-1" aria-label="Close task details">
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description id="task-detail-description" className="sr-only">
            Edit the title, description, due date, list, tags, and subtasks for this task.
          </Dialog.Description>

          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col" noValidate>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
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
                  placeholder="What needs to be done?"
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
                  rows={5}
                  placeholder="Add notes, links, or context…"
                  className="text-field resize-y leading-6"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="detail-due" className="field-label">
                    Due date
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="detail-due"
                      type="date"
                      value={dueDate}
                      onChange={(event) => setDueDate(event.target.value)}
                      className="text-field min-w-0 flex-1"
                    />
                    {dueDate && (
                      <button
                        type="button"
                        onClick={() => setDueDate('')}
                        className="btn btn-ghost shrink-0 px-2.5 py-2 text-xs"
                      >
                        Clear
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

              <section aria-labelledby="subtasks-heading">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h3 id="subtasks-heading" className="field-label mb-0">
                    Subtasks
                  </h3>
                  {subtaskProgress.total > 0 && (
                    <span
                      className="text-xs font-medium text-faint tabular-nums"
                      data-testid="detail-subtask-progress"
                    >
                      {subtaskProgress.completed}/{subtaskProgress.total} done
                    </span>
                  )}
                </div>

                {subtasks.length === 0 && task.status !== 'done' && (
                  <p className="mb-2.5 text-xs leading-5 text-faint">
                    Break this task into smaller steps.
                  </p>
                )}

                {subtasks.length > 0 && (
                  <ul className="mb-2.5 space-y-0.5" aria-label="Subtasks">
                    {subtasks.map((subtask, index) => (
                      <li
                        key={subtask.id}
                        className="group/subtask flex items-center gap-2 rounded-lg px-1.5 py-1 transition-colors hover:bg-hover/70"
                        data-testid="detail-subtask-row"
                      >
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={subtask.completed}
                          aria-label={
                            subtask.completed
                              ? `Mark subtask "${subtask.title}" as not completed`
                              : `Complete subtask "${subtask.title}"`
                          }
                          disabled={task.status === 'done'}
                          onClick={() => handleToggleDraftSubtask(subtask.id)}
                          className={cn(
                            'flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors disabled:cursor-not-allowed disabled:opacity-60',
                            subtask.completed
                              ? 'border-accent bg-accent text-white'
                              : 'border-[#bbb6b2] bg-canvas text-accent hover:border-accent hover:bg-accent-soft',
                          )}
                        >
                          <Check
                            size={10}
                            strokeWidth={3}
                            aria-hidden="true"
                            className={cn(
                              'transition-opacity',
                              subtask.completed
                                ? 'opacity-100'
                                : 'opacity-0 group-hover/subtask:opacity-100',
                            )}
                          />
                        </button>
                        <input
                          value={subtask.title}
                          onChange={(event) =>
                            handleRenameDraftSubtask(subtask.id, event.target.value)
                          }
                          maxLength={LIMITS.subtaskTitle}
                          aria-label={`Subtask title ${index + 1}`}
                          className={cn(
                            'min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 py-1 text-[13px] leading-5 outline-none transition-colors hover:border-line focus:border-accent/60 focus:bg-canvas focus:ring-2 focus:ring-accent/10',
                            subtask.completed ? 'text-faint line-through' : 'text-ink',
                          )}
                          autoComplete="off"
                          spellCheck={false}
                        />
                        <button
                          type="button"
                          onClick={() => handleDeleteDraftSubtask(subtask.id)}
                          aria-label={`Delete subtask "${subtask.title}"`}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-faint opacity-0 transition-all hover:bg-hover hover:text-danger focus-visible:opacity-100 group-hover/subtask:opacity-100 max-md:opacity-100"
                        >
                          <X size={14} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                {task.status !== 'done' ? (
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
                      maxLength={LIMITS.subtaskTitle}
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
                ) : (
                  <p className="text-xs leading-5 text-faint">
                    Reopen this task to check off or add subtasks.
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
                    Add this task as an all-day event, or download it for another calendar app.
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
                    <button
                      type="button"
                      onClick={handleDownloadIcs}
                      className="btn btn-secondary px-3 py-2 text-xs"
                    >
                      <Download size={14} className="text-muted" aria-hidden="true" />
                      Download .ics
                    </button>
                  </div>
                  <p className="mt-2.5 text-[11px] leading-4 text-faint">
                    Calendar exports are one-way. Editing or deleting the event later won't change
                    this task.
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
