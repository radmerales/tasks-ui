import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import {
  CalendarDays,
  Check,
  ChevronDown,
  CornerDownLeft,
  List as ListIcon,
  Plus,
  X,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { cn } from '../lib/cn';
import { LIMITS } from '../lib/constants';
import { addDays, formatDueLabel, isValidDateString } from '../lib/dates';
import {
  collectTagSuggestions,
  consumeQuickAddValue,
  filterTagSuggestions,
  finalizeQuickAdd,
  getActiveTagQuery,
  removeLastCharacter,
  removeTagAt,
  type QuickAddSegment,
} from '../lib/quick-add';
import { useTasks } from '../lib/store';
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
  /** Opens the task details pop-up focused on its "Add a subtask" input. */
  onOpenSubtasks: (task: Task) => void;
}

function initialContext(view: View, today: string, lists: TaskList[]) {
  switch (view.kind) {
    case 'today':
      return {
        listId: INBOX_ID as string,
        dueDate: today as string | null,
        tag: null as string | null,
      };
    case 'upcoming':
      return {
        listId: INBOX_ID as string,
        dueDate: addDays(today, 1) as string | null,
        tag: null as string | null,
      };
    case 'tag':
      return {
        listId: INBOX_ID as string,
        dueDate: null as string | null,
        tag: view.tag as string | null,
      };
    case 'list':
      return {
        listId: lists.some((list) => list.id === view.listId) ? view.listId : INBOX_ID,
        dueDate: null as string | null,
        tag: null as string | null,
      };
    default:
      return {
        listId: INBOX_ID as string,
        dueDate: null as string | null,
        tag: null as string | null,
      };
  }
}

function contextSegments(tag: string | null): QuickAddSegment[] {
  return tag ? [{ kind: 'tag', tag }] : [];
}

export function QuickAdd({
  view,
  today,
  lists,
  focusToken,
  onClose,
  onCreated,
  onOpenSubtasks,
}: QuickAddProps) {
  const { data, addTask } = useTasks();
  const initial = useMemo(() => initialContext(view, today, lists), [lists, today, view]);

  const [segments, setSegments] = useState<QuickAddSegment[]>(() =>
    contextSegments(initial.tag),
  );
  const [contextTag, setContextTag] = useState<string | null>(initial.tag);
  const [input, setInput] = useState('');
  const [listId, setListId] = useState(initial.listId);
  const [dueDate, setDueDate] = useState<string | null>(initial.dueDate);
  const [activeIndex, setActiveIndex] = useState(0);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);

  const allSuggestions = useMemo(() => collectTagSuggestions(data.tasks), [data.tasks]);
  const activeQuery = getActiveTagQuery(input);
  const suggestions = useMemo(
    () => (activeQuery !== null ? filterTagSuggestions(allSuggestions, activeQuery) : []),
    [activeQuery, allSuggestions],
  );
  const showSuggestions =
    focused && activeQuery !== null && !suggestionsDismissed && suggestions.length > 0;
  const highlightedIndex = Math.min(activeIndex, Math.max(0, suggestions.length - 1));
  const activeSuggestion = showSuggestions ? suggestions[highlightedIndex] : undefined;

  useEffect(() => {
    inputRef.current?.focus();
  }, [focusToken]);

  useEffect(() => {
    if (!showSuggestions) return;
    const active = listboxRef.current?.querySelector<HTMLElement>(
      `[data-suggestion-index="${highlightedIndex}"]`,
    );
    active?.scrollIntoView?.({ block: 'nearest' });
  }, [highlightedIndex, showSuggestions]);

  const selectedList = lists.find((list) => list.id === listId);
  const dueLabel = dueDate ? formatDueLabel(dueDate, today) : 'Due date';

  function focusInput() {
    inputRef.current?.focus();
  }

  function selectTag(tag: string) {
    setSegments((current) =>
      current.some((segment) => segment.kind === 'tag' && segment.tag === tag)
        ? current
        : [...current, { kind: 'tag', tag }],
    );
    setInput('');
    setActiveIndex(0);
    setSuggestionsDismissed(false);
    setError(null);
    focusInput();
  }

  function handleRemoveTag(index: number) {
    const segment = segments[index];
    if (!segment || segment.kind !== 'tag') return;
    setSegments((current) => removeTagAt(current, index));
    if (contextTag === segment.tag) setContextTag(null);
    setError(null);
    focusInput();
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;
    setSuggestionsDismissed(false);
    setActiveIndex(0);
    if (error) setError(null);

    // Whitespace commits the preceding word as a pill/text and ends any open suggestion.
    if (!/\s/.test(value)) {
      setInput(value);
      return;
    }

    const consumed = consumeQuickAddValue(segments, value);
    setSegments(consumed.segments);
    setInput(consumed.pending);
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;

    // Ctrl/Cmd+Enter adds the task and opens its subtask composer right away.
    if (event.key === 'Enter' && !event.altKey && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      submitQuickAdd(true);
      return;
    }

    if (showSuggestions) {
      const count = suggestions.length;

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((highlightedIndex + 1) % count);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((highlightedIndex - 1 + count) % count);
        return;
      }
      if (event.key === 'Tab') {
        event.preventDefault();
        setActiveIndex(
          event.shiftKey
            ? (highlightedIndex - 1 + count) % count
            : (highlightedIndex + 1) % count,
        );
        return;
      }
      if (event.key === 'Enter') {
        // Select the highlighted tag pill; never submit the task from this branch.
        event.preventDefault();
        const suggestion = suggestions[highlightedIndex];
        if (suggestion) selectTag(suggestion.name);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setSuggestionsDismissed(true);
        return;
      }
    }

    if (event.key === 'Backspace' && input === '' && segments.length > 0) {
      event.preventDefault();
      const next = removeLastCharacter(segments);
      setSegments(next);
      if (
        contextTag &&
        !next.some((segment) => segment.kind === 'tag' && segment.tag === contextTag)
      ) {
        setContextTag(null);
      }
      if (error) setError(null);
    }
  }

  function handleFormSubmit(event: FormEvent) {
    event.preventDefault();
    submitQuickAdd(false);
  }

  function submitQuickAdd(openSubtasks: boolean) {
    const finalized = finalizeQuickAdd(segments, input);

    if (!finalized.title) {
      setError('Add a title for your task.');
      focusInput();
      return;
    }
    if (finalized.title.length > LIMITS.taskTitle) {
      setError(`Titles can be up to ${LIMITS.taskTitle} characters.`);
      focusInput();
      return;
    }
    if (finalized.tags.length > LIMITS.tagsPerTask) {
      setError(`A task can have up to ${LIMITS.tagsPerTask} tags.`);
      focusInput();
      return;
    }

    const task = addTask({
      title: finalized.title,
      tags: finalized.tags,
      dueDate,
      listId,
    });

    if (!task) {
      setError("Couldn't add that task right now. Try again.");
      return;
    }

    setSegments(contextSegments(contextTag));
    setInput('');
    setActiveIndex(0);
    setSuggestionsDismissed(false);
    setError(null);
    onCreated(task);

    if (openSubtasks) {
      onOpenSubtasks(task);
    } else {
      focusInput();
    }
  }

  function handleFormKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      onClose();
    }
  }

  return (
    <div className="relative mb-3">
      <form
        onSubmit={handleFormSubmit}
        onKeyDown={handleFormKeyDown}
        aria-label="Quick add task"
        className="rounded-xl border border-line-strong bg-canvas shadow-card transition-[border-color,box-shadow] focus-within:border-accent/50 focus-within:shadow-[0_3px_16px_rgb(0_0_0/0.08),0_0_0_3px_rgb(220_76_62/0.08)]"
        data-testid="quick-add"
      >
        <div className="flex items-start gap-2 px-3.5 pt-3 pb-1">
          <label htmlFor="quick-add-input" className="sr-only">
            Task title
          </label>
          <div
            className="flex min-h-[28px] min-w-0 flex-1 cursor-text flex-wrap items-center gap-x-1 gap-y-1.5 py-0.5"
            onClick={focusInput}
            data-testid="quick-add-editor"
          >
            {segments.map((segment, index) =>
              segment.kind === 'text' ? (
                <span
                  key={`text-${index}`}
                  className="min-w-0 max-w-full text-[14px] leading-6 break-words whitespace-pre-wrap text-ink"
                >
                  {segment.value}
                </span>
              ) : (
                <TagPill
                  key={`tag-${segment.tag}-${index}`}
                  tag={segment.tag}
                  onRemove={() => handleRemoveTag(index)}
                />
              ),
            )}
            <input
              ref={inputRef}
              id="quick-add-input"
              value={input}
              onChange={handleInputChange}
              onKeyDown={handleInputKeyDown}
              onFocus={() => {
                setFocused(true);
                setSuggestionsDismissed(false);
              }}
              onBlur={() => setFocused(false)}
              maxLength={800}
              placeholder={segments.length === 0 ? 'Add a task, e.g. "Email Sam #work"' : ''}
              className="min-w-[72px] flex-1 bg-transparent text-[14px] leading-6 text-ink outline-none placeholder:text-faint"
              autoComplete="off"
              spellCheck={false}
              role="combobox"
              aria-haspopup="listbox"
              aria-expanded={showSuggestions}
              aria-controls="quick-add-tag-listbox"
              aria-autocomplete="list"
              aria-activedescendant={
                activeSuggestion ? `quick-add-tag-option-${highlightedIndex}` : undefined
              }
              aria-invalid={error ? 'true' : undefined}
              aria-describedby={error ? 'quick-add-error' : 'quick-add-hint'}
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="icon-btn -mt-1 -mr-1.5 h-7 w-7 shrink-0"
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

          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-1 sm:inline-flex" aria-hidden="true">
              <Kbd>Ctrl</Kbd>
              <Kbd>Enter</Kbd>
              <span className="ml-0.5 text-[11px] text-faint">subtasks</span>
            </span>
            <button
              type="submit"
              className="btn btn-primary h-8 rounded-lg px-3 py-1 text-[13px]"
              title="Add task (Ctrl+Enter adds it and starts adding subtasks)"
            >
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
            Type a task title. Type # to open tag suggestions, then use the up and down arrows or
            Tab to cycle suggestions. Press Enter to select a tag without adding the task, or
            Space to finish the tag and add a space. Press Enter with no suggestion open to add
            the task, or Control+Enter to add the task and start adding subtasks. Press Escape to
            close quick add.
          </p>
        )}
      </form>

      <div
        className={cn(
          'absolute inset-x-0 top-full z-40 mt-1.5 overflow-hidden rounded-xl border border-line bg-canvas shadow-pop',
          showSuggestions ? 'block' : 'hidden',
        )}
        data-testid="tag-suggestions"
      >
        <div
          ref={listboxRef}
          id="quick-add-tag-listbox"
          role="listbox"
          aria-label="Tag suggestions"
          className="max-h-[224px] overflow-y-auto p-1.5"
        >
          {showSuggestions &&
            suggestions.map((tag, index) => {
              const highlighted = index === highlightedIndex;
              return (
                <button
                  key={tag.name}
                  id={`quick-add-tag-option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={highlighted}
                  tabIndex={-1}
                  data-suggestion-index={index}
                  data-testid="tag-suggestion"
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => selectTag(tag.name)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors',
                    highlighted ? 'bg-accent-soft' : 'hover:bg-hover',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <TagPill tag={tag.name} />
                    <span className="truncate text-[11px] text-faint">
                      {tag.openCount > 0 ? `${tag.openCount} open` : 'on done tasks'}
                    </span>
                  </span>
                  {highlighted && (
                    <CornerDownLeft
                      size={13}
                      className="shrink-0 text-accent"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
        </div>
        {showSuggestions && (
          <div className="flex items-center justify-between gap-2 border-t border-line bg-sidebar px-3 py-2 text-[11px] text-faint">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              <Kbd>Tab</Kbd>
              <span className="ml-0.5">cycle</span>
            </span>
            <span className="flex items-center gap-1">
              <Kbd>Enter</Kbd>
              <span>select</span>
              <span className="mx-0.5 text-line-strong">·</span>
              <Kbd>Space</Kbd>
              <span>finish</span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
