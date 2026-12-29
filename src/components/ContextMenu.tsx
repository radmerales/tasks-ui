import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/cn';

export interface ContextMenuItem {
  kind?: 'item';
  id: string;
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export interface ContextMenuSeparator {
  kind: 'separator';
  id?: string;
}

export interface ContextMenuLabel {
  kind: 'label';
  id?: string;
  label: string;
}

export type ContextMenuEntry = ContextMenuItem | ContextMenuSeparator | ContextMenuLabel;

export interface ContextMenuProps {
  x: number;
  y: number;
  label: string;
  items: ContextMenuEntry[];
  onClose: () => void;
  testId?: string;
}

const VIEWPORT_MARGIN = 6;

/**
 * Desktop-style right-click menu. Rendered at the pointer and flipped/clamped
 * inside the viewport, with roving focus, typeahead-free arrow navigation and
 * standard menu dismissal semantics.
 */
export function ContextMenu({
  x,
  y,
  label,
  items,
  onClose,
  testId = 'context-menu',
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number; ready: boolean }>({
    left: x,
    top: y,
    ready: false,
  });

  const enabledItems = () => {
    const menu = menuRef.current;
    if (!menu) return [] as HTMLElement[];
    return Array.from(
      menu.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled]):not([aria-disabled="true"])',
      ),
    );
  };

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    let left = x;
    let top = y;
    if (left + rect.width > viewportWidth - VIEWPORT_MARGIN) {
      left = Math.max(VIEWPORT_MARGIN, x - rect.width);
    } else {
      left = Math.max(VIEWPORT_MARGIN, left);
    }
    if (top + rect.height > viewportHeight - VIEWPORT_MARGIN) {
      top = Math.max(VIEWPORT_MARGIN, y - rect.height);
    } else {
      top = Math.max(VIEWPORT_MARGIN, top);
    }
    setPosition({ left, top, ready: true });
  }, [items, x, y]);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = enabledItems()[0];
    first?.focus();

    function handlePointerDown(event: PointerEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    }
    function handleContextMenu(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    }
    function handleWindowChange() {
      onClose();
    }

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('contextmenu', handleContextMenu, true);
    window.addEventListener('resize', handleWindowChange);
    window.addEventListener('blur', handleWindowChange);
    window.addEventListener('scroll', handleWindowChange, true);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('contextmenu', handleContextMenu, true);
      window.removeEventListener('resize', handleWindowChange);
      window.removeEventListener('blur', handleWindowChange);
      window.removeEventListener('scroll', handleWindowChange, true);
      previousFocusRef.current?.focus?.();
    };
  }, [onClose]);

  function focusRelative(delta: number) {
    const list = enabledItems();
    if (list.length === 0) return;
    const active = document.activeElement;
    const currentIndex = list.findIndex((item) => item === active);
    const start = currentIndex === -1 ? (delta > 0 ? -1 : 0) : currentIndex;
    const nextIndex = (start + delta + list.length) % list.length;
    list[nextIndex]?.focus();
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        onClose();
        break;
      case 'ArrowDown':
        event.preventDefault();
        focusRelative(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusRelative(-1);
        break;
      case 'Home': {
        event.preventDefault();
        enabledItems()[0]?.focus();
        break;
      }
      case 'End': {
        event.preventDefault();
        const list = enabledItems();
        list[list.length - 1]?.focus();
        break;
      }
      case 'Tab':
        event.preventDefault();
        onClose();
        break;
      default:
        break;
    }
  }

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      data-state="open"
      data-testid={testId}
      onKeyDown={handleKeyDown}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      className="context-menu fixed z-[95]"
      style={{
        left: position.left,
        top: position.top,
        visibility: position.ready ? 'visible' : 'hidden',
      }}
    >
      {items.map((entry, index) => {
        if (entry.kind === 'separator') {
          return (
            <div
              key={entry.id ?? `separator-${index}`}
              role="separator"
              className="context-menu-separator"
            />
          );
        }
        if (entry.kind === 'label') {
          return (
            <div
              key={entry.id ?? `label-${index}`}
              className="context-menu-label"
              role="presentation"
            >
              {entry.label}
            </div>
          );
        }
        return (
          <button
            key={entry.id}
            type="button"
            role="menuitem"
            className={cn('context-menu-item', entry.danger && 'is-danger')}
            disabled={entry.disabled}
            data-testid={`context-menu-item-${entry.id}`}
            onMouseEnter={(event) => event.currentTarget.focus()}
            onClick={(event) => {
              event.stopPropagation();
              if (entry.disabled) return;
              onClose();
              entry.onSelect();
            }}
          >
            <span className="context-menu-icon" aria-hidden="true">
              {entry.icon}
            </span>
            <span className="context-menu-text">{entry.label}</span>
            {entry.shortcut && (
              <span className="context-menu-shortcut" aria-hidden="true">
                {entry.shortcut}
              </span>
            )}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

export interface OpenContextMenuOptions {
  x: number;
  y: number;
  label: string;
  items: ContextMenuEntry[];
  testId?: string;
}

/** Shared state helper for components that open a context menu at the pointer. */
export function useContextMenu() {
  const [request, setRequest] = useState<OpenContextMenuOptions | null>(null);
  const close = useCallback(() => setRequest(null), []);

  const open = useCallback(
    (event: ReactMouseEvent<HTMLElement>, options: Omit<OpenContextMenuOptions, 'x' | 'y'>) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.closest('input, textarea, [contenteditable="true"]') !== null)
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      const keyboardTriggered = event.clientX === 0 && event.clientY === 0;
      setRequest({
        ...options,
        x: keyboardTriggered
          ? rect.left + Math.min(rect.width / 2, 96)
          : event.clientX,
        y: keyboardTriggered
          ? rect.top + Math.min(rect.height / 2, 28)
          : event.clientY,
      });
    },
    [],
  );

  const menu = request ? (
    <ContextMenu
      key={`${request.x}:${request.y}:${request.label}`}
      x={request.x}
      y={request.y}
      label={request.label}
      items={request.items}
      testId={request.testId}
      onClose={close}
    />
  ) : null;

  return { open, close, menu, isOpen: request !== null };
}
