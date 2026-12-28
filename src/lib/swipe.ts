import { useEffect, useRef, type RefObject } from 'react';
import type { View } from '../types';

export const SWIPE_SLOP = 12;
export const SWIPE_HORIZONTAL_THRESHOLD = 56;
export const SWIPE_DOWN_THRESHOLD = 64;

export type SwipeDirection = 'left' | 'right' | 'down';
export type SwipeAxis = 'horizontal' | 'vertical';

const PRIMARY_VIEWS: readonly View[] = [
  { kind: 'inbox' },
  { kind: 'today' },
  { kind: 'week' },
  { kind: 'upcoming' },
  { kind: 'completed' },
];

/** Returns the swipe action for a completed gesture, or null below threshold. */
export function resolveSwipe(dx: number, dy: number): SwipeDirection | null {
  const horizontal = Math.abs(dx);
  const vertical = Math.abs(dy);

  if (horizontal >= SWIPE_HORIZONTAL_THRESHOLD && horizontal > vertical) {
    return dx < 0 ? 'left' : 'right';
  }
  if (dy >= SWIPE_DOWN_THRESHOLD && vertical > horizontal) {
    return 'down';
  }
  return null;
}

/** Cycles through the primary navigation views in sidebar order. */
export function cyclePrimaryView(view: View, direction: 'next' | 'prev'): View {
  const index = PRIMARY_VIEWS.findIndex((candidate) => candidate.kind === view.kind);
  const step = direction === 'next' ? 1 : -1;
  const nextIndex =
    index === -1
      ? direction === 'next'
        ? 0
        : PRIMARY_VIEWS.length - 1
      : (index + step + PRIMARY_VIEWS.length) % PRIMARY_VIEWS.length;

  return PRIMARY_VIEWS[nextIndex];
}

const INTERACTIVE_SELECTOR = [
  'button',
  'a',
  'input',
  'textarea',
  'select',
  'option',
  'label',
  '[contenteditable="true"]',
  '[role="button"]',
  '[role="link"]',
  '[role="menuitem"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[draggable="true"]',
  '[data-swipe-ignore]',
].join(', ');

function hasHorizontalScrollAncestor(target: Element, boundary: HTMLElement): boolean {
  let current: Element | null = target;
  while (current && current !== boundary) {
    if (current instanceof HTMLElement) {
      const overflowX = getComputedStyle(current).overflowX;
      if (
        (overflowX === 'auto' || overflowX === 'scroll') &&
        current.scrollWidth > current.clientWidth + 1
      ) {
        return true;
      }
    }
    current = current.parentElement;
  }
  return false;
}

interface GestureState {
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  axis: SwipeAxis | null;
  startTarget: Element;
}

export interface SwipeActionsOptions {
  enabled?: boolean;
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
  onSwipeDown: () => void;
}

/**
 * Touch-only swipe gestures for the main content area:
 * - swipe left/right cycles the primary views
 * - swipe down opens quick add, but only at the top of the scroll area
 *
 * Gestures that start on controls, editable fields, draggable rows, or inside
 * horizontally scrollable boards are left to their native behavior.
 */
export function useSwipeActions<T extends HTMLElement>({
  enabled = true,
  onSwipeLeft,
  onSwipeRight,
  onSwipeDown,
}: SwipeActionsOptions): RefObject<T | null> {
  const ref = useRef<T>(null);
  const callbacks = useRef({ onSwipeLeft, onSwipeRight, onSwipeDown });
  callbacks.current = { onSwipeLeft, onSwipeRight, onSwipeDown };

  useEffect(() => {
    if (!enabled) return;
    const element = ref.current;
    if (!element) return;
    const container: HTMLElement = element;

    let gesture: GestureState | null = null;

    function cancelGesture() {
      gesture = null;
    }

    function handleTouchStart(event: TouchEvent) {
      if (event.touches.length !== 1) {
        cancelGesture();
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest(INTERACTIVE_SELECTOR)) return;

      const touch = event.touches[0];
      gesture = {
        startX: touch.clientX,
        startY: touch.clientY,
        lastX: touch.clientX,
        lastY: touch.clientY,
        axis: null,
        startTarget: target,
      };
    }

    function handleTouchMove(event: TouchEvent) {
      if (!gesture) return;
      if (event.touches.length !== 1) {
        cancelGesture();
        return;
      }

      const touch = event.touches[0];
      gesture.lastX = touch.clientX;
      gesture.lastY = touch.clientY;
      const dx = gesture.lastX - gesture.startX;
      const dy = gesture.lastY - gesture.startY;

      if (gesture.axis === null) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_SLOP) return;

        if (Math.abs(dx) > Math.abs(dy)) {
          if (hasHorizontalScrollAncestor(gesture.startTarget, container)) {
            cancelGesture();
            return;
          }
          gesture.axis = 'horizontal';
        } else {
          // Swiping down only creates a task when the content is already at the top;
          // otherwise let the browser scroll the list normally.
          if (dy < 0 || container.scrollTop > 0) {
            cancelGesture();
            return;
          }
          gesture.axis = 'vertical';
        }
      }

      if (event.cancelable) {
        event.preventDefault();
      }
    }

    function handleTouchEnd(event: TouchEvent) {
      if (!gesture) return;
      const current = gesture;
      gesture = null;

      const touch = event.changedTouches[0];
      if (touch) {
        current.lastX = touch.clientX;
        current.lastY = touch.clientY;
      }

      const direction = resolveSwipe(
        current.lastX - current.startX,
        current.lastY - current.startY,
      );
      if (!direction) return;

      const matchesAxis =
        (current.axis === 'horizontal' && direction !== 'down') ||
        (current.axis === 'vertical' && direction === 'down');
      if (!matchesAxis) return;

      if (event.cancelable) {
        event.preventDefault();
      }

      if (direction === 'left') callbacks.current.onSwipeLeft();
      else if (direction === 'right') callbacks.current.onSwipeRight();
      else callbacks.current.onSwipeDown();
    }

    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    container.addEventListener('touchmove', handleTouchMove, { passive: false });
    container.addEventListener('touchend', handleTouchEnd, { passive: false });
    container.addEventListener('touchcancel', cancelGesture);

    return () => {
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
      container.removeEventListener('touchcancel', cancelGesture);
    };
  }, [enabled]);

  return ref;
}
