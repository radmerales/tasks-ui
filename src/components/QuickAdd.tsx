import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import {
  CalendarDays,
  Check,
  CornerDownLeft,
  ListTree,
  Plus,
  Repeat,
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
import { formatDateRangeLabel, formatWeekdayDate } from '../lib/dates';
import {
  appendText,
  collectTagSuggestions,
  consumePlainTextValue,
  consumeQuickAddValue,
  filterDateSuggestions,
  filterTagSuggestions,
  finalizePlainTextTitle,
  finalizeQuickAdd,
  getActiveDateQuery,
  getActiveTagQuery,
  getDateSuggestions,
  removeLastCharacter,
  removeTagAt,
  type DateSuggestion,
  type QuickAddSegment,
} from '../lib/quick-add';
import { RECURRENCE_SHORT_LABELS, normalizeRecurrence } from '../lib/recurrence';
import { useTasks } from '../lib/store';
import { RECURRENCE_OPTIONS, type Recurrence, type Task, type View } from '../types';
import { DatePickerContent } from './DatePickerContent';
import { Kbd } from './Kbd';
import { TagPill } from './TagPill';

interface QuickAddProps {
  view: View;
  today: string;
  focusToken: number;
  onClose: () => void;
  onCreated: (task: Task) => void;
}

function initialContext(view: View, today: string) {
  switch (view.kind) {
    case 'today':
    case 'calendar':
      return {
        dueDate: today as string | null,
        tag: null as string | null,
      };
    case 'tag':
      return {
        dueDate: null as string | null,
        tag: view.tag as string | null,
      };
    default:
      return {
        dueDate: null as string | null,
        tag: null as string | null,
      };
  }
}

function contextSegments(tag: string | null): QuickAddSegment[] {
  return tag ? [{ kind: 'tag', tag }] : [];
}

function dateSuggestionSubtitle(suggestion: DateSuggestion, today: string): string {
  const weekday = formatWeekdayDate(suggestion.date);
  const year = suggestion.date.slice(0, 4);
  return year === today.slice(0, 4) ? weekday : `${weekday}, ${year}`;
}

export function QuickAdd({
  view,
  today,
  focusToken,
  onClose,
  onCreated,
}: QuickAddProps) {
  const { data, addTask, addSubtask } = useTasks();
  const initial = useMemo(() => initialContext(view, today), [today, view]);

  const [segments, setSegments] = useState<QuickAddSegment[]>(() =>
    contextSegments(initial.tag),
  );
  const [contextTag, setContextTag] = useState<string | null>(initial.tag);
  const [input, setInput] = useState('');
  const [dueDate, setDueDate] = useState<string | null>(initial.dueDate);
  const [endDate, setEndDate] = useState<string | null>(null);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [recurrence, setRecurrence] = useState<Recurrence | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** When set, quick add stays inline and adds subtasks directly to this main task. */
  const [subtaskParent, setSubtaskParent] = useState<Task | null>(null);
  const [addedSubtaskCount, setAddedSubtaskCount] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);

  const allSuggestions = useMemo(() => collectTagSuggestions(data.tasks), [data.tasks]);
  const allDateSuggestions = useMemo(() => getDateSuggestions(today), [today]);
  const activeQuery = getActiveTagQuery(input);
  const activeDateQuery = getActiveDateQuery(input);
  const tagSuggestions = useMemo(
    () => (activeQuery !== null ? filterTagSuggestions(allSuggestions, activeQuery) : []),
    [activeQuery, allSuggestions],
  );
  const dateSuggestions = useMemo(
    () =>
      activeDateQuery !== null
        ? filterDateSuggestions(allDateSuggestions, activeDateQuery)
        : [],
    [activeDateQuery, allDateSuggestions],
  );
  const suggestionMode: 'tag' | 'date' | null = subtaskParent
    ? null
    : activeQuery !== null && tagSuggestions.length > 0
      ? 'tag'
      : activeDateQuery !== null && dateSuggestions.length > 0
        ? 'date'
        : null;
  const suggestionCount =
    suggestionMode === 'date'
      ? dateSuggestions.length
      : suggestionMode === 'tag'
        ? tagSuggestions.length
        : 0;
  const showSuggestions =
    focused && !suggestionsDismissed && suggestionMode !== null && suggestionCount > 0;
  const highlightedIndex = Math.min(activeIndex, Math.max(0, suggestionCount - 1));
  const suggestionListboxId =
    suggestionMode === 'date' ? 'quick-add-date-listbox' : 'quick-add-tag-listbox';
  const activeSuggestionId = showSuggestions
    ? `${suggestionMode === 'date' ? 'quick-add-date' : 'quick-add-tag'}-option-${highlightedIndex}`
    : undefined;

  useEffect(() => {
    inputRef.current?.focus();
  }, [focusToken]);

  // Clicking anywhere outside quick add (including portaled date popovers) dismisses it.
  useEffect(() => {
    function handleDocumentClick(event: MouseEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (containerRef.current?.contains(target)) return;
      if (target.closest('[data-quick-add-popover]')) return;
      onClose();
    }

    document.addEventListener('click', handleDocumentClick, true);
    return () => document.removeEventListener('click', handleDocumentClick, true);
  }, [onClose]);

  useEffect(() => {
    if (!showSuggestions) return;
    const active = listboxRef.current?.querySelector<HTMLElement>(
      `[data-suggestion-index="${highlightedIndex}"]`,
    );
    active?.scrollIntoView?.({ block: 'nearest' });
  }, [highlightedIndex, showSuggestions, suggestionMode]);

  const dueLabel = dueDate ? formatDateRangeLabel(dueDate, endDate, today) : 'Due date';

  function focusInput() {
    inputRef.current?.focus();
  }

  function selectTag(tag: string) {
    setSegments((current) => {
      const next: QuickAddSegment[] = current.some(
        (segment) => segment.kind === 'tag' && segment.tag === tag,
      )
        ? current
        : [...current, { kind: 'tag', tag }];
      return appendText(next, ' ');
    });
    setInput('');
    setActiveIndex(0);
    setSuggestionsDismissed(false);
    setError(null);
    focusInput();
  }

  function selectDate(date: string) {
    setDueDate(date);
    setEndDate(null);
    setInput('');
    setActiveIndex(0);
    setSuggestionsDismissed(false);
    setError(null);
    focusInput();
  }

  function enterSubtaskMode(task: Task) {
    setSubtaskParent(task);
    setAddedSubtaskCount(0);
    setSegments([]);
    setInput('');
    setActiveIndex(0);
    setSuggestionsDismissed(false);
    setError(null);
    focusInput();
  }

  function exitSubtaskMode() {
    setSubtaskParent(null);
    setAddedSubtaskCount(0);
    setSegments(contextSegments(contextTag));
    setInput('');
    setDueDate(initial.dueDate);
    setEndDate(null);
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

    if (subtaskParent) {
      const consumed = consumePlainTextValue(segments, value);
      setSegments(consumed.segments);
      setInput(consumed.pending);
      return;
    }

    const consumed = consumeQuickAddValue(segments, value, { today });
    setSegments(consumed.segments);
    if (consumed.dueDate) {
      setDueDate(consumed.dueDate);
      setEndDate(null);
    }
    setInput(consumed.pending);
  }

  function handleInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;

    // Ctrl/Cmd+Enter starts inline subtask entry, or adds another subtask under the main task.
    if (event.key === 'Enter' && !event.altKey && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (subtaskParent) {
        submitSubtask();
      } else {
        submitQuickAdd(true);
      }
      return;
    }

    if (showSuggestions) {
      const count = suggestionCount;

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
        // Select the highlighted tag or date; never submit the task from this branch.
        event.preventDefault();
        if (suggestionMode === 'date') {
          const suggestion = dateSuggestions[highlightedIndex];
          if (suggestion) selectDate(suggestion.date);
        } else {
          const suggestion = tagSuggestions[highlightedIndex];
          if (suggestion) selectTag(suggestion.name);
        }
        return;
      }
      if (event.key === ' ' && suggestionMode === 'date') {
        event.preventDefault();
        const suggestion = dateSuggestions[highlightedIndex];
        if (suggestion) selectDate(suggestion.date);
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
    if (subtaskParent) {
      submitSubtask();
    } else {
      submitQuickAdd(false);
    }
  }

  function submitQuickAdd(enterSubtasks: boolean) {
    const finalized = finalizeQuickAdd(segments, input, { today });
    const effectiveDueDate = finalized.dueDate ?? dueDate;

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
      dueDate: effectiveDueDate,
      endDate: finalized.dueDate ? null : endDate,
      recurrence,
    });

    if (!task) {
      setError("Couldn't add that task right now. Try again.");
      return;
    }

    if (finalized.dueDate) {
      setDueDate(finalized.dueDate);
      setEndDate(null);
    }
    setSegments(contextSegments(contextTag));
    setInput('');
    setActiveIndex(0);
    setSuggestionsDismissed(false);
    setError(null);
    onCreated(task);

    if (enterSubtasks) {
      // Stay in the task addition area: no pop-up, just inline subtask entry.
      enterSubtaskMode(task);
    } else {
      focusInput();
    }
  }

  function submitSubtask() {
    if (!subtaskParent) return;
    const title = finalizePlainTextTitle(segments, input);

    if (!title) {
      setError('Add a title for your subtask.');
      focusInput();
      return;
    }
    if (title.length > LIMITS.taskTitle) {
      setError(`Titles can be up to ${LIMITS.taskTitle} characters.`);
      focusInput();
      return;
    }

    const created = addSubtask(subtaskParent.id, title);
    if (!created) {
      setError("Couldn't add that subtask right now. Try again.");
      return;
    }

    setSegments([]);
    setInput('');
    setActiveIndex(0);
    setSuggestionsDismissed(false);
    setError(null);
    setAddedSubtaskCount((count) => count + 1);
    focusInput();
  }

  function handleFormKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      onClose();
    }
  }

  return (
    <div ref={containerRef} className="relative mb-3 animate-quick-add-in">
      <form
        onSubmit={handleFormSubmit}
        onKeyDown={handleFormKeyDown}
        aria-label={subtaskParent ? 'Quick add subtask' : 'Quick add task'}
        className="rounded-xl border border-line-strong bg-canvas shadow-card transition-[border-color,box-shadow] focus-within:border-accent/50 focus-within:shadow-[0_3px_16px_rgb(0_0_0/0.08),0_0_0_3px_rgb(220_76_62/0.08)]"
        data-testid="quick-add"
      >
        {subtaskParent && (
          <div
            className="flex items-center justify-between gap-3 rounded-t-xl border-b border-line bg-sidebar px-3.5 py-2"
            data-testid="quick-add-subtask-mode"
          >
            <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
              <ListTree size={14} className="shrink-0 text-accent" aria-hidden="true" />
              <span className="truncate">
                Adding subtasks to{' '}
                <span className="font-medium text-ink">{subtaskParent.title}</span>
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {addedSubtaskCount > 0 && (
                <span
                  className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent"
                  data-testid="quick-add-subtask-count"
                >
                  {addedSubtaskCount} added
                </span>
              )}
              <button
                type="button"
                onClick={exitSubtaskMode}
                className="rounded-md px-2 py-1 text-[11px] font-semibold text-muted transition-colors hover:bg-hover hover:text-ink"
              >
                Done
              </button>
            </div>
          </div>
        )}
        <div className="flex items-start gap-2 px-3.5 pt-3 pb-1">
          <label htmlFor="quick-add-input" className="sr-only">
            {subtaskParent ? 'Subtask title' : 'Task title'}
          </label>
          <div
            className="flex min-h-[28px] min-w-0 flex-1 cursor-text flex-wrap items-center gap-y-1.5 py-0.5"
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
              placeholder={
                subtaskParent
                  ? 'Add a subtask, e.g. "Book flights"'
                  : segments.length === 0
                    ? 'Add a task, e.g. "Email Sam #work @tomorrow"'
                    : ''
              }
              className="min-w-[72px] flex-1 bg-transparent text-[14px] leading-6 text-ink outline-none placeholder:text-faint"
              autoComplete="off"
              spellCheck={false}
              role="combobox"
              aria-haspopup="listbox"
              aria-expanded={showSuggestions}
              aria-controls={suggestionListboxId}
              aria-autocomplete="list"
              aria-activedescendant={activeSuggestionId}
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

        {subtaskParent ? (
          <div className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5 pb-3">
            <span className="text-[11px] text-faint">
              Subtasks are added directly under the main task.
            </span>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden items-center gap-1 sm:inline-flex" aria-hidden="true">
                <Kbd>Ctrl</Kbd>
                <Kbd>Enter</Kbd>
                <span className="ml-0.5 text-[11px] text-faint">add subtask</span>
              </span>
              <button
                type="submit"
                className="btn btn-primary h-8 rounded-lg px-3 py-1 text-[13px]"
                title="Add subtask (Ctrl+Enter adds it and keeps adding subtasks)"
              >
                <Plus size={15} strokeWidth={2.5} aria-hidden="true" />
                Add subtask
              </button>
            </div>
          </div>
        ) : (
        <div className="flex flex-wrap items-center gap-1.5 px-3 pt-1.5 pb-3">
          <Popover.Root open={datePickerOpen} onOpenChange={setDatePickerOpen}>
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
            <DatePickerContent
              key={datePickerOpen ? 'date-picker-open' : 'date-picker-closed'}
              value={dueDate}
              endValue={endDate}
              today={today}
              onRangeChange={(start, end) => {
                setDueDate(start);
                setEndDate(start && end && end > start ? end : null);
              }}
              onCloseAfterSelect={() => setDatePickerOpen(false)}
              quickAdd
            />
          </Popover.Root>

          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                data-testid="quick-add-repeat-trigger"
                aria-label={
                  recurrence
                    ? `Repeats ${RECURRENCE_SHORT_LABELS[recurrence].toLowerCase()}. Change repeat`
                    : 'Set repeat'
                }
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-xs font-medium transition-colors hover:bg-hover data-[state=open]:bg-hover',
                  recurrence ? 'text-today' : 'text-muted hover:text-ink',
                )}
              >
                <Repeat size={14} className="shrink-0" aria-hidden="true" />
                <span>{recurrence ? RECURRENCE_SHORT_LABELS[recurrence] : 'Repeat'}</span>
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                className="menu-content"
                data-quick-add-popover="true"
                align="start"
                sideOffset={4}
                collisionPadding={12}
              >
                <DropdownMenu.RadioGroup
                  value={recurrence ?? 'none'}
                  onValueChange={(value) => {
                    const next = value === 'none' ? null : normalizeRecurrence(value);
                    setRecurrence(next);
                    if (next !== null && !dueDate) setDueDate(today);
                  }}
                >
                  <DropdownMenu.RadioItem
                    value="none"
                    className="menu-item"
                    data-testid="quick-add-repeat-none"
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
                      data-testid={`quick-add-repeat-${option}`}
                    >
                      <Repeat size={15} className="text-muted" aria-hidden="true" />
                      <span className="flex-1">{RECURRENCE_SHORT_LABELS[option]}</span>
                      <DropdownMenu.ItemIndicator>
                        <Check size={14} className="text-accent" aria-hidden="true" />
                      </DropdownMenu.ItemIndicator>
                    </DropdownMenu.RadioItem>
                  ))}
                </DropdownMenu.RadioGroup>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>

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
        )}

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
            Type a task title. Type # to open tag suggestions or @ to pick a due date, then use
            the up and down arrows or Tab to cycle suggestions. Press Enter to select a suggestion
            without adding the task. In tag suggestions, Space finishes the tag and adds a space;
            in date suggestions, Space selects the highlighted date. Press Enter with no
            suggestion open to add the task or subtask. Press Control+Enter to add the task and
            start adding subtasks inline, or add another subtask while in subtask mode. Press
            Escape to close quick add.
          </p>
        )}
      </form>

      <div
        className={cn(
          'absolute inset-x-0 top-full z-40 mt-1.5 animate-popup-in overflow-hidden rounded-xl border border-line bg-canvas shadow-pop',
          showSuggestions ? 'block' : 'hidden',
        )}
        data-testid={suggestionMode === 'date' ? 'date-suggestions' : 'tag-suggestions'}
      >
        {suggestionMode === 'date' ? (
          <div
            ref={listboxRef}
            id="quick-add-date-listbox"
            role="listbox"
            aria-label="Date suggestions"
            className="max-h-[264px] overflow-y-auto p-1.5"
          >
            {showSuggestions &&
              dateSuggestions.map((suggestion, index) => {
                const highlighted = index === highlightedIndex;
                return (
                  <button
                    key={suggestion.id}
                    id={`quick-add-date-option-${index}`}
                    type="button"
                    role="option"
                    aria-selected={highlighted}
                    tabIndex={-1}
                    data-suggestion-index={index}
                    data-testid="date-suggestion"
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectDate(suggestion.date)}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors',
                      highlighted ? 'bg-accent-soft' : 'hover:bg-hover',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                        <CalendarDays size={14} aria-hidden="true" />
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-[13px] font-medium text-ink">
                          {suggestion.label}
                        </span>
                        <span className="truncate text-[11px] text-faint">
                          {dateSuggestionSubtitle(suggestion, today)}
                        </span>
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
        ) : (
          <div
            ref={listboxRef}
            id="quick-add-tag-listbox"
            role="listbox"
            aria-label="Tag suggestions"
            className="max-h-[224px] overflow-y-auto p-1.5"
          >
            {showSuggestions &&
              tagSuggestions.map((tag, index) => {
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
        )}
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
              <span>{suggestionMode === 'date' ? 'pick' : 'finish'}</span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
