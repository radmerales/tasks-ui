import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  CalendarDays,
  CalendarRange,
  CircleCheck,
  Download,
  Inbox,
  Keyboard,
  List as ListIcon,
  MoreHorizontal,
  Pencil,
  Plus,
  Settings2,
  Sparkles,
  Tag as TagIcon,
  Trash2,
  Upload,
  X,
  Command as CommandIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import {
  getCompletedCount,
  getInboxOpenCount,
  getInboxList,
  getListTaskCount,
  getTodayCount,
} from '../lib/selectors';
import { isViewActive } from '../lib/router';
import { summarizeTags } from '../lib/tags';
import type { AppData, TaskList, View } from '../types';
import { INBOX_ID } from '../types';
import { Kbd } from './Kbd';
import { Logo } from './Logo';

export interface SidebarProps {
  data: AppData;
  view: View;
  today: string;
  onNavigate: (view: View) => void;
  onOpenQuickAdd: () => void;
  onOpenCommands: () => void;
  onOpenCreateList: () => void;
  onOpenEditList: (list: TaskList) => void;
  onRequestDeleteList: (list: TaskList) => void;
  onExportBackup: () => void;
  onRequestImport: () => void;
  onExportIcs: () => void;
  onOpenShortcuts: () => void;
  onLoadSamples: () => void;
  onCloseMobile?: () => void;
}

interface NavRowProps {
  active: boolean;
  icon: ReactNode;
  label: string;
  count?: number;
  onClick: () => void;
  testId?: string;
}

const navRowBase =
  'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13.5px] font-medium transition-colors outline-none';

function NavRow({ active, icon, label, count, onClick, testId }: NavRowProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        navRowBase,
        active ? 'bg-accent-soft text-accent' : 'text-ink hover:bg-hover',
      )}
      data-testid={testId}
    >
      <span
        aria-hidden="true"
        className={cn('flex h-[18px] w-[18px] shrink-0 items-center justify-center', active ? 'text-accent' : 'text-muted')}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && count > 0 && (
        <span
          className={cn(
            'text-[11px] font-medium tabular-nums',
            active ? 'text-accent' : 'text-faint',
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}

export function SidebarContent({
  data,
  view,
  today,
  onNavigate,
  onOpenQuickAdd,
  onOpenCommands,
  onOpenCreateList,
  onOpenEditList,
  onRequestDeleteList,
  onExportBackup,
  onRequestImport,
  onExportIcs,
  onOpenShortcuts,
  onLoadSamples,
  onCloseMobile,
}: SidebarProps) {
  const inbox = getInboxList(data.lists);
  const customLists = data.lists.filter((list) => list.id !== INBOX_ID);
  const tags = summarizeTags(data.tasks);
  const inboxCount = getInboxOpenCount(data);
  const todayCount = getTodayCount(data.tasks, today);
  const completedCount = getCompletedCount(data.tasks);

  const go = (target: View) => onNavigate(target);

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar" data-testid="sidebar">
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <Logo />
        {onCloseMobile && (
          <button type="button" className="icon-btn" onClick={onCloseMobile} aria-label="Close navigation">
            <X size={18} />
          </button>
        )}
      </div>

      <div className="space-y-0.5 px-3">
        <button
          type="button"
          onClick={onOpenQuickAdd}
          className="group flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13.5px] font-semibold text-accent transition-colors hover:bg-accent-soft"
          data-testid="sidebar-add-task"
        >
          <span
            aria-hidden="true"
            className="flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-full bg-accent text-white transition-colors group-hover:bg-accent-hover"
          >
            <Plus size={14} strokeWidth={2.75} />
          </span>
          <span className="flex-1">Add task</span>
          <Kbd className="border-accent/25 bg-canvas text-accent">T</Kbd>
        </button>
        <button
          type="button"
          onClick={onOpenCommands}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13.5px] font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
          data-testid="sidebar-commands"
        >
          <span aria-hidden="true" className="flex h-[18px] w-[18px] shrink-0 items-center justify-center">
            <CommandIcon size={16} />
          </span>
          <span className="flex-1">Commands</span>
          <Kbd>/</Kbd>
        </button>
      </div>

      <div className="mx-3 my-3.5 h-px shrink-0 bg-line" />

      <nav aria-label="Main navigation" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        <ul className="space-y-0.5">
          <li>
            <NavRow
              active={isViewActive(view, { kind: 'inbox' })}
              icon={<Inbox size={17} />}
              label={inbox.name}
              count={inboxCount}
              onClick={() => go({ kind: 'inbox' })}
              testId="nav-inbox"
            />
          </li>
          <li>
            <NavRow
              active={isViewActive(view, { kind: 'today' })}
              icon={<CalendarDays size={17} />}
              label="Today"
              count={todayCount}
              onClick={() => go({ kind: 'today' })}
              testId="nav-today"
            />
          </li>
          <li>
            <NavRow
              active={isViewActive(view, { kind: 'upcoming' })}
              icon={<CalendarRange size={17} />}
              label="Upcoming"
              onClick={() => go({ kind: 'upcoming' })}
              testId="nav-upcoming"
            />
          </li>
          <li>
            <NavRow
              active={isViewActive(view, { kind: 'completed' })}
              icon={<CircleCheck size={17} />}
              label="Completed"
              count={completedCount}
              onClick={() => go({ kind: 'completed' })}
              testId="nav-completed"
            />
          </li>
        </ul>

        <div className="mt-6 mb-1.5 flex items-center justify-between pr-1 pl-3">
          <h2 className="text-[11px] font-semibold tracking-[0.06em] text-faint uppercase">Lists</h2>
          <button
            type="button"
            onClick={onOpenCreateList}
            className="flex h-6 w-6 items-center justify-center rounded-md text-faint transition-colors hover:bg-hover hover:text-ink"
            aria-label="Add list"
            title="Add list"
            data-testid="add-list-button"
          >
            <Plus size={15} />
          </button>
        </div>

        {customLists.length === 0 ? (
          <p className="px-3 py-1 text-xs leading-5 text-faint">
            Create a list to group related tasks.
          </p>
        ) : (
          <ul className="space-y-0.5">
            {customLists.map((list) => {
              const active = isViewActive(view, { kind: 'list', listId: list.id });
              const count = getListTaskCount(data, list.id);
              return (
                <li key={list.id} className="group/list relative">
                  <button
                    type="button"
                    onClick={() => go({ kind: 'list', listId: list.id })}
                    aria-current={active ? 'page' : undefined}
                    className={cn(navRowBase, 'pr-9', active ? 'bg-accent-soft text-accent' : 'text-ink hover:bg-hover')}
                    data-testid={`nav-list-${list.id}`}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'flex h-[18px] w-[18px] shrink-0 items-center justify-center',
                        active ? 'text-accent' : 'text-muted',
                      )}
                    >
                      <ListIcon size={16} />
                    </span>
                    <span className="min-w-0 flex-1 truncate">{list.name}</span>
                    {count > 0 && (
                      <span className={cn('text-[11px] font-medium tabular-nums', active ? 'text-accent' : 'text-faint')}>
                        {count}
                      </span>
                    )}
                  </button>

                  <DropdownMenu.Root modal={false}>
                    <DropdownMenu.Trigger asChild>
                      <button
                        type="button"
                        className="absolute top-1/2 right-1.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-faint opacity-0 transition-all hover:bg-black/5 hover:text-ink focus-visible:opacity-100 group-hover/list:opacity-100 data-[state=open]:opacity-100 max-md:opacity-100"
                        aria-label={`Actions for list "${list.name}"`}
                      >
                        <MoreHorizontal size={15} />
                      </button>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Portal>
                      <DropdownMenu.Content className="menu-content" sideOffset={4} align="start" collisionPadding={12}>
                        <DropdownMenu.Item className="menu-item" onSelect={() => onOpenEditList(list)}>
                          <Pencil size={15} className="text-muted" aria-hidden="true" />
                          Rename list
                        </DropdownMenu.Item>
                        <DropdownMenu.Separator className="menu-separator" />
                        <DropdownMenu.Item
                          className="menu-item text-danger focus:bg-danger-soft"
                          onSelect={() => onRequestDeleteList(list)}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                          Delete list
                        </DropdownMenu.Item>
                      </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Root>
                </li>
              );
            })}
          </ul>
        )}

        {tags.length > 0 && (
          <>
            <div className="mt-6 mb-1.5 px-3">
              <h2 className="text-[11px] font-semibold tracking-[0.06em] text-faint uppercase">Tags</h2>
            </div>
            <ul className="space-y-0.5">
              {tags.map((tag) => {
                const active = isViewActive(view, { kind: 'tag', tag: tag.name });
                return (
                  <li key={tag.name}>
                    <button
                      type="button"
                      onClick={() => go({ kind: 'tag', tag: tag.name })}
                      aria-current={active ? 'page' : undefined}
                      className={cn(navRowBase, active ? 'bg-accent-soft text-accent' : 'text-ink hover:bg-hover')}
                      data-testid={`nav-tag-${tag.name}`}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'flex h-[18px] w-[18px] shrink-0 items-center justify-center',
                          active ? 'text-accent' : 'text-muted',
                        )}
                      >
                        <TagIcon size={15} />
                      </span>
                      <span className="min-w-0 flex-1 truncate">#{tag.name}</span>
                      <span className={cn('text-[11px] font-medium tabular-nums', active ? 'text-accent' : 'text-faint')}>
                        {tag.openCount}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </nav>

      <div className="shrink-0 border-t border-line px-3 py-3">
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-muted transition-colors hover:bg-hover hover:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink"
              data-testid="data-menu-button"
            >
              <Settings2 size={16} aria-hidden="true" />
              <span className="flex-1 text-left">Data & shortcuts</span>
              <MoreHorizontal size={16} className="text-faint" aria-hidden="true" />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="menu-content w-[248px]" side="top" align="start" sideOffset={6} collisionPadding={12}>
              <DropdownMenu.Item className="menu-item" onSelect={onExportBackup}>
                <Download size={15} className="text-muted" aria-hidden="true" />
                Export backup (.json)
              </DropdownMenu.Item>
              <DropdownMenu.Item className="menu-item" onSelect={onRequestImport}>
                <Upload size={15} className="text-muted" aria-hidden="true" />
                Import backup
              </DropdownMenu.Item>
              <DropdownMenu.Item className="menu-item" onSelect={onExportIcs}>
                <CalendarDays size={15} className="text-muted" aria-hidden="true" />
                Export calendar (.ics)
              </DropdownMenu.Item>
              {data.tasks.length === 0 && (
                <DropdownMenu.Item className="menu-item" onSelect={onLoadSamples}>
                  <Sparkles size={15} className="text-muted" aria-hidden="true" />
                  Load sample tasks
                </DropdownMenu.Item>
              )}
              <DropdownMenu.Separator className="menu-separator" />
              <DropdownMenu.Item className="menu-item" onSelect={onOpenShortcuts}>
                <Keyboard size={15} className="text-muted" aria-hidden="true" />
                Keyboard shortcuts
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="menu-separator" />
              <DropdownMenu.Label className="px-2.5 py-1.5 text-[11px] leading-4 text-faint">
                Your tasks stay in this browser. Nothing is uploaded.
              </DropdownMenu.Label>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        <p className="mt-1.5 px-3 text-[11px] leading-4 text-faint">
          Local to this browser. Export backups regularly.
        </p>
      </div>
    </div>
  );
}
