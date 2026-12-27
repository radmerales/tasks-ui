import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import {
  CalendarDays,
  Check,
  ChevronDown,
  List as ListIcon,
  Plus,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { LIMITS } from '../lib/constants';
import { addDays, formatDueLabel, isValidDateString } from '../lib/dates';
import { cn } from '../lib/cn';
import { useTasks } from '../lib/store';
import { normalizeTagName, parseQuickAdd } from '../lib/tags';
import type { Task, TaskList, View } from '../types';
import { INBOX_ID } from '../types';
import { Kbd } from './Kbd';
import { TagPill } from './TagPill';

interface QuickAddProps {
  view: View;
  today: string;
  lists: TaskList[];
  focusToken: number;
  onClose: () => void;
  onCreated: (task: Task) => void;
}

function initialContext(view: View, today: string, lists: TaskList[]) {
  switch (view.kind) {
    case 'today':
      return { listId: INBOX_ID as string, dueDate: today as string | null, tag: null as string | null };
    case 'upcoming':
      return {
        listId: INBOX_ID as string,
        dueDate: addDays(today, 1) as string | null,
        tag: null as string | null,
      };
    case 'tag':
      return { listId: INBOX_ID as string, dueDate: null as string | null, tag: view.tag as string | null };
    case 'list':
      return {
        listId: lists.some((list) => list.id === view.listId) ? view.listId : INBOX_ID,
        dueDate: null as string | null,
        tag: null as string | null,
      };
    default:
      return { listId: INBOX_ID as string, dueDate: null as string | null, tag: null as string | null };
  }
}

function stripTagFromInput(text: string, tag: string): string {
  return text
    .trim()
    .split(/\s+/)
    .filter((token) => {
      if (!token.startsWith('#')) return true;
      return normalizeTagName(token.slice(1)) !== tag;
    })
    .join(' ')
    .trim();
}

export function QuickAdd({ view, today, lists, focusToken, onClose, onCreated }: QuickAddProps) {
  const { addTask } = useTasks();
  const initial = useMemo(() => initialContext(view, today, lists), [lists, today, view]);

  const [input, setInput] = useState('');
  const [listId, setListId] = useState(initial.listId);
  const [dueDate, setDueDate] = useState<string | null>(initial.dueDate);
  const [contextTag, setContextTag] = useState<string | null>(initial.tag);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, [focusToken]);

  const parsed = useMemo(() => parseQuickAdd(input), [input]);
  const tags = useMemo(() => {
    const combined = [...parsed.tags];
    if (contextTag && !combined.includes(contextTag)) combined.push(contextTag);
    return combined;
  }, [contextTag, parsed.tags]);

  const selectedList = lists.find((list) => list.id === listId);
  const dueLabel = dueDate ? formatDueLabel(dueDate, today) : 'Due date';

  function removeTag(tag: string) {
    setInput((current) => stripTagFromInput(current, tag));
    if (contextTag === tag) setContextTag(null);
    // Keep typing flow intact even though the remove button disappears.
    inputRef.current?.focus();
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const fresh = parseQuickAdd(input);

    if (!fresh.title) {
      setError('Add a title for your task.');
      inputRef.current?.focus();
      return;
    }
    if (fresh.title.length > LIMITS.taskTitle) {
      setError(`Titles can be up to ${LIMITS.taskTitle} characters.`);
      inputRef.current?.focus();
      return;
    }

    const combined = [...fresh.tags];
    if (contextTag && !combined.includes(contextTag)) combined.push(contextTag);
    if (combined.length > LIMITS.tagsPerTask) {
      setError(`A task can have up to ${LIMITS.tagsPerTask} tags.`);
      inputRef.current?.focus();
      return;
    }

    const task = addTask({
      title: fresh.title,
      tags: combined,
      dueDate,
      listId,
    });

    if (!task) {
      setError("Couldn't add that task right now. Try again.");
      return;
    }

    setInput('');
    setError(null);
    onCreated(task);
    inputRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      onClose();
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
      aria-label="Quick add task"
      className="mb-3 rounded-xl border border-line-strong bg-canvas shadow-card transition-[border-color,box-shadow] focus-within:border-accent/50 focus-within:shadow-[0_3px_16px_rgb(0_0_0/0.08),0_0_0_3px_rgb(220_76_62/0.08)]"
      data-testid="quick-add"
    >
      <div className="flex items-center gap-2 px-3.5 pt-3 pb-1">
        <label htmlFor="quick-add-input" className="sr-only">
          Task title
        </label>
        <input
          ref={inputRef}
          id="quick-add-input"
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            if (error) setError(null);
          }}
          maxLength={800}
          placeholder='Add a task, e.g. "Email Sam #work"'
          className="min-w-0 flex-1 bg-transparent text-[14px] leading-6 text-ink outline-none placeholder:text-faint"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={error ? 'quick-add-error' : 'quick-add-hint'}
        />
        <button
          type="button"
          onClick={onClose}
          className="icon-btn -mr-1.5 h-7 w-7"
          aria-label="Close quick add"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5 pb-3">
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              className="inline-flex h-7 max-w-[170px] items-center gap-1.5 rounded-md px-1.5 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink data-[state=open]:bg-hover"
              aria-label={`List: ${selectedList?.name ?? 'Inbox'}`}
            >
              <ListIcon size={14} className="shrink-0 text-faint" aria-hidden="true" />
              <span className="truncate">{selectedList?.name ?? 'Inbox'}</span>
              <ChevronDown size={12} className="shrink-0 text-faint" aria-hidden="true" />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              className="menu-content"
              sideOffset={6}
              align="start"
              collisionPadding={12}
            >
              <DropdownMenu.Label className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-faint uppercase">
                List
              </DropdownMenu.Label>
              {lists.map((list) => (
                <DropdownMenu.Item
                  key={list.id}
                  className="menu-item"
                  onSelect={() => setListId(list.id)}
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center text-accent">
                    {list.id === listId && <Check size={14} strokeWidth={2.5} />}
                  </span>
                  <span className="truncate">{list.name}</span>
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>

        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium transition-colors hover:bg-hover data-[state=open]:bg-hover',
                dueDate
                  ? dueDate < today
                    ? 'text-danger'
                    : 'text-today'
                  : 'text-muted hover:text-ink',
              )}
              aria-label={dueDate ? `Due ${dueLabel}. Change due date` : 'Set a due date'}
            >
              <CalendarDays size={14} className="shrink-0" aria-hidden="true" />
              <span>{dueLabel}</span>
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              className="popover-content w-[272px]"
              sideOffset={6}
              align="start"
              collisionPadding={12}
            >
              <p className="mb-2 px-0.5 text-[11px] font-semibold tracking-wide text-faint uppercase">
                Due date
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['Today', today],
                    ['Tomorrow', addDays(today, 1)],
                    ['Next week', addDays(today, 7)],
                  ] as const
                ).map(([label, value]) => (
                  <Popover.Close asChild key={label}>
                    <button
                      type="button"
                      onClick={() => setDueDate(value)}
                      className={cn(
                        'rounded-lg border px-1.5 py-2 text-xs font-medium whitespace-nowrap transition-colors',
                        dueDate === value
                          ? 'border-accent/40 bg-accent-softer text-accent'
                          : 'border-line bg-canvas text-ink hover:bg-hover',
                      )}
                    >
                      {label}
                    </button>
                  </Popover.Close>
                ))}
              </div>
              <label className="mt-3 block">
                <span className="mb-1 block text-[11px] font-medium text-muted">Pick a date</span>
                <input
                  type="date"
                  value={dueDate ?? ''}
                  onChange={(event) => {
                    const value = event.target.value;
                    setDueDate(isValidDateString(value) ? value : null);
                  }}
                  className="text-field px-2.5 py-1.5 text-[13px]"
                />
              </label>
              {dueDate && (
                <Popover.Close asChild>
                  <button
                    type="button"
                    onClick={() => setDueDate(null)}
                    className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
                  >
                    <X size={13} aria-hidden="true" />
                    Clear due date
                  </button>
                </Popover.Close>
              )}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>

        {tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1" aria-label="Tags for this task">
            {tags.map((tag) => (
              <TagPill key={tag} tag={tag} onRemove={() => removeTag(tag)} />
            ))}
          </div>
        )}

        <div className="ml-auto flex items-center gap-2">
          <span className="hidden items-center gap-1 sm:inline-flex" aria-hidden="true">
            <Kbd>Enter</Kbd>
          </span>
          <button type="submit" className="btn btn-primary h-8 rounded-lg px-3 py-1 text-[13px]">
            <Plus size={15} strokeWidth={2.5} aria-hidden="true" />
            Add task
          </button>
        </div>
      </div>

      {error ? (
        <p
          id="quick-add-error"
          role="alert"
          className="border-t border-line px-3.5 py-2 text-xs text-danger"
        >
          {error}
        </p>
      ) : (
        <p id="quick-add-hint" className="sr-only">
          Type a task title. Add tags with the hash symbol. Press Enter to add the task and keep
          this field open, or Escape to close it.
        </p>
      )}
    </form>
  );
}
