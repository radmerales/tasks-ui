import * as Dialog from '@radix-ui/react-dialog';
import { CornerDownLeft, Search } from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { cn } from '../lib/cn';
import { Kbd } from './Kbd';

export interface CommandItem {
  id: string;
  group: string;
  label: string;
  description?: string;
  keywords?: string;
  icon: ReactNode;
  onSelect: () => void;
}

interface CommandPanelProps {
  commands: CommandItem[];
  open: boolean;
  onClose: () => void;
}

function matchesQuery(command: CommandItem, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = `${command.label} ${command.group} ${command.keywords ?? ''}`.toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export function CommandPanel({ commands, open, onClose }: CommandPanelProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
  }, [open]);

  const filtered = useMemo(
    () => commands.filter((command) => matchesQuery(command, query)),
    [commands, query],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>(
      `[data-command-index="${activeIndex}"]`,
    );
    active?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex]);

  const groups = useMemo(() => {
    const result: Array<{ name: string; items: Array<{ command: CommandItem; index: number }> }> = [];
    filtered.forEach((command, index) => {
      let group = result.find((entry) => entry.name === command.group);
      if (!group) {
        group = { name: command.group, items: [] };
        result.push(group);
      }
      group.items.push({ command, index });
    });
    return result;
  }, [filtered]);

  function run(command: CommandItem | undefined) {
    if (!command) return;
    onClose();
    command.onSelect();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filtered.length > 0) setActiveIndex((index) => (index + 1) % filtered.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filtered.length > 0) {
        setActiveIndex((index) => (index - 1 + filtered.length) % filtered.length);
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      run(filtered[activeIndex]);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(Math.max(0, filtered.length - 1));
    }
  }

  const activeCommand = filtered[activeIndex];
  const activeId = activeCommand ? `command-option-${activeCommand.id}` : undefined;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="command-content" aria-describedby="command-panel-description">
          <Dialog.Title className="sr-only">Command panel</Dialog.Title>
          <Dialog.Description id="command-panel-description" className="sr-only">
            Search for a command, then press Enter to run it.
          </Dialog.Description>

          <div className="flex items-center gap-3 border-b border-line px-4">
            <Search size={18} className="shrink-0 text-faint" aria-hidden="true" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Type a command…"
              role="combobox"
              aria-expanded="true"
              aria-controls="command-listbox"
              aria-activedescendant={activeId}
              aria-autocomplete="list"
              aria-label="Search commands"
              className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-faint"
              autoComplete="off"
              spellCheck={false}
              data-testid="command-input"
            />
            <Kbd className="hidden sm:inline-flex">Esc</Kbd>
          </div>

          <div
            ref={listRef}
            id="command-listbox"
            role="listbox"
            aria-label="Commands"
            className="max-h-[min(56vh,430px)] overflow-y-auto p-2"
          >
            {filtered.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-sm font-medium text-ink">No matching commands</p>
                <p className="mt-1 text-xs text-muted">
                  Try “today”, “export”, “list”, or clear the search.
                </p>
              </div>
            ) : (
              groups.map((group) => (
                <div key={group.name} role="group" aria-label={group.name}>
                  <div className="px-3 pt-2.5 pb-1.5 text-[11px] font-semibold tracking-[0.06em] text-faint uppercase">
                    {group.name}
                  </div>
                  {group.items.map(({ command, index }) => {
                    const active = index === activeIndex;
                    return (
                      <button
                        key={command.id}
                        id={`command-option-${command.id}`}
                        type="button"
                        role="option"
                        aria-selected={active}
                        tabIndex={-1}
                        data-command-index={index}
                        onMouseMove={() => {
                          if (!active) setActiveIndex(index);
                        }}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => run(command)}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors',
                          active ? 'bg-accent-soft' : 'hover:bg-hover',
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors',
                            active ? 'bg-canvas text-accent shadow-soft' : 'bg-hover text-muted',
                          )}
                        >
                          {command.icon}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-medium text-ink">
                            {command.label}
                          </span>
                          {command.description && (
                            <span className="mt-0.5 block truncate text-xs text-muted">
                              {command.description}
                            </span>
                          )}
                        </span>
                        {active && (
                          <CornerDownLeft
                            size={14}
                            className="shrink-0 text-accent"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-line bg-sidebar px-4 py-2.5 text-[11px] text-faint">
            <span className="flex items-center gap-2">
              <span className="flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>
              </span>
              <span>navigate</span>
              <span className="mx-1 text-line-strong">·</span>
              <span className="flex items-center gap-1">
                <Kbd>Enter</Kbd>
                <span>run</span>
              </span>
            </span>
            <span>{filtered.length} available</span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
