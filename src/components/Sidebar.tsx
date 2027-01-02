import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  BarChart3,
  Calendar,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Command as CommandIcon,
  Download,
  Flame,
  Inbox,
  Keyboard,
  ListChecks,
  MoreHorizontal,
  Plus,
  Settings2,
  Tag as TagIcon,
  Timer,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { getHabitTasks } from '../lib/habits';
import {
  getAllTasksCount,
  getCompletedCount,
  getInboxOpenCount,
  getTodayCount,
  tagMatches,
} from '../lib/selectors';
import { isViewActive } from '../lib/router';
import { summarizeTags, tagColorIndex, type TagSummary } from '../lib/tags';
import type { AppData, Task, View } from '../types';
import { Kbd } from './Kbd';
import { Logo } from './Logo';
import { SyncControl } from './SyncDialog';
import { TagColorMenu } from './TagColorMenu';
import { useOptionalTasks } from '../lib/store';

export interface SidebarProps {
  data: AppData;
  view: View;
  today: string;
  onNavigate: (view: View) => void;
  onOpenQuickAdd: () => void;
  onOpenCommands: () => void;
  onOpenFocus: () => void;
  onExportBackup: () => void;
  onRequestImport: () => void;
  onOpenShortcuts: () => void;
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
        className={cn(
          'flex h-[18px] w-[18px] shrink-0 items-center justify-center',
          active ? 'text-accent' : 'text-muted',
        )}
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

interface TagTreeNode {
  segment: string;
  path: string;
  summary?: TagSummary;
  children: Map<string, TagTreeNode>;
}

function buildTagTree(tags: TagSummary[]): Map<string, TagTreeNode> {
  const roots = new Map<string, TagTreeNode>();

  for (const tag of tags) {
    const segments = tag.name.split('/');
    let level = roots;
    let path = '';
    let node: TagTreeNode | undefined;

    for (const segment of segments) {
      path = path ? `${path}/${segment}` : segment;
      node = level.get(segment);
      if (!node) {
        node = { segment, path, children: new Map() };
        level.set(segment, node);
      }
      level = node.children;
    }

    if (node) node.summary = tag;
  }

  return roots;
}

function branchOpenCount(tasks: Task[], path: string): number {
  return tasks.filter(
    (task) =>
      task.parentId === null &&
      task.status !== 'done' &&
      tagMatches(task.tags, path),
  ).length;
}

export function SidebarContent({
  data,
  view,
  today,
  onNavigate,
  onOpenQuickAdd,
  onOpenCommands,
  onOpenFocus,
  onExportBackup,
  onRequestImport,
  onOpenShortcuts,
  onCloseMobile,
}: SidebarProps) {
  const [collapsedTags, setCollapsedTags] = useState<Set<string>>(() => new Set());
  const [colorMenu, setColorMenu] = useState<{ tag: string; x: number; y: number } | null>(null);
  const tasksContext = useOptionalTasks();
  const tags = useMemo(() => summarizeTags(data.tasks), [data.tasks]);
  const tagTree = useMemo(() => buildTagTree(tags), [tags]);
  const inboxCount = getInboxOpenCount(data);
  const allTasksCount = getAllTasksCount(data);
  const todayCount = getTodayCount(data.tasks, today);
  const habitsCount = getHabitTasks(data.tasks).length;
  const completedCount = getCompletedCount(data.tasks);

  const go = (target: View) => onNavigate(target);

  function toggleTag(path: string) {
    setCollapsedTags((current) => {
      const next = new Set(current);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  }

  function openTagColorMenu(tag: string, event: ReactMouseEvent<HTMLElement>) {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    setColorMenu({
      tag,
      x: event.clientX || rect.left + Math.min(rect.width / 2, 60),
      y: event.clientY || rect.bottom,
    });
  }

  function renderTagNodes(
    nodes: Map<string, TagTreeNode>,
    depth = 0,
  ): ReactNode {
    const sorted = [...nodes.values()].sort((a, b) => a.segment.localeCompare(b.segment));
    return sorted.map((node) => {
      const children = [...node.children.values()];
      const hasChildren = children.length > 0;
      const collapsed = collapsedTags.has(node.path);
      const active = isViewActive(view, { kind: 'tag', tag: node.path });
      const count = branchOpenCount(data.tasks, node.path);
      const colorIndex = tagColorIndex(node.path, data.tagColors);

      return (
        <li key={node.path}>
          <div
            className="flex items-center"
            onContextMenu={(event) => openTagColorMenu(node.path, event)}
          >
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleTag(node.path)}
                aria-label={`${collapsed ? 'Expand' : 'Collapse'} tag #${node.path}`}
                aria-expanded={!collapsed}
                data-testid={`tag-toggle-${node.path}`}
                className="flex h-7 w-6 shrink-0 items-center justify-center rounded-md text-faint transition-colors hover:bg-hover hover:text-ink"
              >
                {collapsed ? (
                  <ChevronRight size={13} aria-hidden="true" />
                ) : (
                  <ChevronDown size={13} aria-hidden="true" />
                )}
              </button>
            ) : (
              <span className="h-7 w-6 shrink-0" aria-hidden="true" />
            )}
            <button
              type="button"
              onClick={() => go({ kind: 'tag', tag: node.path })}
              aria-current={active ? 'page' : undefined}
              title={`#${node.path}`}
              className={cn(
                'flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13.5px] font-medium transition-colors outline-none',
                active ? 'bg-accent-soft text-accent' : 'text-ink hover:bg-hover',
              )}
              data-testid={`nav-tag-${node.path}`}
              data-depth={depth}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'flex h-[18px] w-[18px] shrink-0 items-center justify-center',
                  `tag-glyph-${colorIndex}`,
                )}
              >
                <TagIcon size={15} />
              </span>
              <span className="min-w-0 flex-1 truncate">
                <span className={`tag-glyph-${colorIndex}`}>#{node.segment}</span>
              </span>
              {count > 0 && (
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
          </div>
          {hasChildren && !collapsed && (
            <ul
              className="mt-0.5 ml-3 space-y-0.5 border-l border-line pl-2"
              data-testid={`tag-children-${node.path}`}
            >
              {renderTagNodes(node.children, depth + 1)}
            </ul>
          )}
        </li>
      );
    });
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar" data-testid="sidebar">
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <Logo />
        {onCloseMobile && (
          <button
            type="button"
            className="icon-btn"
            onClick={onCloseMobile}
            aria-label="Close navigation"
          >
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
        <button
          type="button"
          onClick={onOpenFocus}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13.5px] font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
          data-testid="sidebar-focus"
        >
          <span aria-hidden="true" className="flex h-[18px] w-[18px] shrink-0 items-center justify-center">
            <Timer size={16} />
          </span>
          <span className="flex-1">Focus</span>
          <Kbd>F</Kbd>
        </button>
      </div>

      <div className="mx-3 my-3.5 h-px shrink-0 bg-line" />

      <nav aria-label="Main navigation" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        <ul className="space-y-0.5">
          <li>
            <NavRow
              active={isViewActive(view, { kind: 'inbox' })}
              icon={<Inbox size={17} />}
              label="Inbox"
              count={inboxCount}
              onClick={() => go({ kind: 'inbox' })}
              testId="nav-inbox"
            />
          </li>
          <li>
            <NavRow
              active={isViewActive(view, { kind: 'all' })}
              icon={<ListChecks size={17} />}
              label="All tasks"
              count={allTasksCount}
              onClick={() => go({ kind: 'all' })}
              testId="nav-all"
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
              active={isViewActive(view, { kind: 'habits' })}
              icon={<Flame size={17} />}
              label="Habits"
              count={habitsCount}
              onClick={() => go({ kind: 'habits' })}
              testId="nav-habits"
            />
          </li>
          <li>
            <NavRow
              active={isViewActive(view, { kind: 'calendar' })}
              icon={<Calendar size={17} />}
              label="Calendar"
              onClick={() => go({ kind: 'calendar' })}
              testId="nav-calendar"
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
          <li>
            <NavRow
              active={isViewActive(view, { kind: 'insights' })}
              icon={<BarChart3 size={17} />}
              label="Insights"
              onClick={() => go({ kind: 'insights' })}
              testId="nav-insights"
            />
          </li>
        </ul>

        <div className="mt-6 mb-1.5 flex items-center justify-between pr-1 pl-3">
          <h2 className="text-[11px] font-semibold tracking-[0.06em] text-faint uppercase">Tags</h2>
        </div>
        {tags.length === 0 ? (
          <p className="px-3 py-1 text-xs leading-5 text-faint">
            Add tags with # in quick add. Nest them with / like #work/client.
          </p>
        ) : (
          <ul className="space-y-0.5">{renderTagNodes(tagTree)}</ul>
        )}
      </nav>

      <div className="shrink-0 border-t border-line px-3 py-3">
        <SyncControl />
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
              <DropdownMenu.Separator className="menu-separator" />
              <DropdownMenu.Item className="menu-item" onSelect={onOpenShortcuts}>
                <Keyboard size={15} className="text-muted" aria-hidden="true" />
                Keyboard shortcuts
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="menu-separator" />
              <DropdownMenu.Label className="px-2.5 py-1.5 text-[11px] leading-4 text-faint">
                Local-first. Optional encrypted sync is available above.
              </DropdownMenu.Label>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        <p className="mt-1.5 px-3 text-[11px] leading-4 text-faint">
          Local-first. Export backups regularly.
        </p>
      </div>
      {colorMenu && (
        <TagColorMenu
          tag={colorMenu.tag}
          x={colorMenu.x}
          y={colorMenu.y}
          selectedColor={data.tagColors[colorMenu.tag] ?? null}
          onSelect={(colorIndex) => {
            tasksContext?.setTagColor(colorMenu.tag, colorIndex);
            setColorMenu(null);
          }}
          onClose={() => setColorMenu(null)}
        />
      )}
    </div>
  );
}
