import { Check } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../lib/cn';
import { useOptionalTasks } from '../lib/store';
import { TAG_COLOR_COUNT, TAG_COLOR_NAMES } from '../lib/tags';

export interface TagColorMenuProps {
  tag: string;
  x: number;
  y: number;
  selectedColor: number | null;
  onSelect: (colorIndex: number | null) => void;
  onClose: () => void;
}

const MENU_WIDTH = 196;
const MENU_HEIGHT = 188;

export function TagColorMenu({
  tag,
  x,
  y,
  selectedColor,
  onSelect,
  onClose,
}: TagColorMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  const position = useMemo(() => {
    const viewportWidth = typeof window === 'undefined' ? 1024 : window.innerWidth;
    const viewportHeight = typeof window === 'undefined' ? 768 : window.innerHeight;
    return {
      left: Math.max(8, Math.min(x, viewportWidth - MENU_WIDTH - 8)),
      top: Math.max(8, Math.min(y, viewportHeight - MENU_HEIGHT - 8)),
    };
  }, [x, y]);

  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const preferred =
      menu.querySelector<HTMLElement>('[aria-checked="true"]') ??
      menu.querySelector<HTMLElement>('[role^="menuitem"]');
    preferred?.focus();
  }, [tag]);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }
    function handleContextMenu(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    }
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('contextmenu', handleContextMenu, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('scroll', onClose, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('contextmenu', handleContextMenu, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [onClose]);

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitemradio"], [role="menuitem"]',
      ) ?? [],
    );
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % items.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + items.length) % items.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = items.length - 1;
    }
    if (nextIndex !== null) {
      event.preventDefault();
      items[nextIndex]?.focus();
    }
  }

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Color for #${tag}`}
      data-state="open"
      data-testid="tag-color-menu"
      className="menu-content context-menu fixed z-[90] w-[196px] p-2"
      style={{ left: position.left, top: position.top }}
      onKeyDown={handleMenuKeyDown}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <div className="truncate px-1.5 pt-0.5 pb-2 text-[11px] leading-4 font-semibold tracking-[0.04em] text-faint uppercase">
        #{tag} color
      </div>
      <div className="grid grid-cols-4 gap-1.5 px-1 pb-2">
        {Array.from({ length: TAG_COLOR_COUNT }, (_, index) => {
          const name = TAG_COLOR_NAMES[index];
          const selected = selectedColor === index;
          return (
            <button
              key={index}
              type="button"
              role="menuitemradio"
              aria-checked={selected}
              aria-label={name}
              title={name}
              data-testid={`tag-color-option-${index}`}
              onClick={() => onSelect(index)}
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-full transition-transform outline-none hover:scale-105 focus-visible:ring-2 focus-visible:ring-ink/50 focus-visible:ring-offset-2',
                `tag-tone-${index}`,
                selected && 'ring-2 ring-ink/40 ring-offset-2',
              )}
            >
              {selected && <Check size={15} strokeWidth={3} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <div className="mx-0.5 my-1 h-px bg-line" />
      <button
        type="button"
        role="menuitem"
        data-testid="tag-color-default"
        onClick={() => onSelect(null)}
        className="menu-item text-xs text-muted"
      >
        Default color
      </button>
    </div>,
    document.body,
  );
}

interface MenuPosition {
  x: number;
  y: number;
}

/**
 * Shared right-click state for a single tag surface (task pill, etc.).
 */
export function useTagColorMenu(tag: string) {
  const tasks = useOptionalTasks();
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const override = tasks?.data.tagColors?.[tag];
  const selectedColor = typeof override === 'number' ? override : null;

  const openMenu = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    setPosition({
      x: event.clientX || rect.left + Math.min(rect.width / 2, 40),
      y: event.clientY || rect.bottom,
    });
  }, []);

  const closeMenu = useCallback(() => setPosition(null), []);

  const selectColor = useCallback(
    (colorIndex: number | null) => {
      tasks?.setTagColor(tag, colorIndex);
      setPosition(null);
    },
    [tag, tasks],
  );

  return {
    openMenu,
    closeMenu,
    selectedColor,
    menu: position ? (
      <TagColorMenu
        tag={tag}
        x={position.x}
        y={position.y}
        selectedColor={selectedColor}
        onSelect={selectColor}
        onClose={closeMenu}
      />
    ) : null,
  };
}
