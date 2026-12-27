import * as Dialog from '@radix-ui/react-dialog';
import {
  CalendarPlus,
  ChevronDown,
  Download,
  ExternalLink,
  Tag as TagIcon,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { buildGoogleCalendarUrl, buildIcs, taskIcsFilename } from '../lib/calendar';
import { LIMITS } from '../lib/constants';
import { isValidDateString } from '../lib/dates';
import { downloadFile } from '../lib/download';
import { useTasks } from '../lib/store';
import { parseTagInput } from '../lib/tags';
import { useToast } from '../lib/toast';
import type { Task, TaskList } from '../types';
import { TagPill } from './TagPill';

interface TaskDetailProps {
  task: Task;
  lists: TaskList[];
  onClose: () => void;
  onRequestDelete: (task: Task) => void;
}

export function TaskDetail({ task, lists, onClose, onRequestDelete }: TaskDetailProps) {
  const { updateTask } = useTasks();
  const { toast } = useToast();

  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [dueDate, setDueDate] = useState(task.dueDate ?? '');
  const [listId, setListId] = useState(task.listId);
  const [tagInput, setTagInput] = useState(task.tags.map((tag) => `#${tag}`).join(' '));
  const [titleError, setTitleError] = useState<string | null>(null);
  const [tagError, setTagError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  const parsedTags = useMemo(() => parseTagInput(tagInput), [tagInput]);
  const hasValidDueDate = isValidDateString(dueDate);

  const previewTask = {
    ...task,
    title: title.trim() || task.title,
    description,
    tags: parsedTags.tags,
    dueDate: hasValidDueDate ? dueDate : null,
    listId: lists.some((list) => list.id === listId) ? listId : task.listId,
  };

  const googleCalendarUrl = hasValidDueDate ? buildGoogleCalendarUrl(previewTask) : null;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanTitle = title.trim();
    const tagResult = parseTagInput(tagInput);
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
    });

    if (!updated) {
      setTitleError("Couldn't save this task. Check the title and try again.");
      return;
    }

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
        <Dialog.Content className="sheet-content" aria-describedby="task-detail-description">
          <div className="flex items-center justify-between border-b border-line px-2 py-2">
            <Dialog.Title className="pl-3 text-[13px] font-semibold text-muted">
              Task details
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="icon-btn" aria-label="Close task details">
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description id="task-detail-description" className="sr-only">
            Edit the title, description, due date, list, and tags for this task.
          </Dialog.Description>

          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col" noValidate>
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <div>
                <label htmlFor="detail-title" className="field-label">
                  Title
                </label>
                <input
                  ref={titleRef}
                  id="detail-title"
                  autoFocus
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

            <div className="flex items-center justify-between gap-3 border-t border-line px-6 py-4">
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
