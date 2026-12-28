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

const SWIPE_EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SWIPE_EASE_IN = 'cubic-bezier(0.4, 0, 1, 1)';
const HORIZONTAL_DRAG_LIMIT = 96;
const VERTICAL_DRAG_LIMIT = 56;
const DRAG_FREE_DISTANCE = 40;
const DRAG_RESISTANCE = 0.34;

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

function dampedDistance(distance: number, limit: number): number {
  const absolute = Math.abs(distance);
  const damped =
    absolute <= DRAG_FREE_DISTANCE
      ? absolute
      : DRAG_FREE_DISTANCE + (absolute - DRAG_FREE_DISTANCE) * DRAG_RESISTANCE;
  return Math.sign(distance) * Math.min(limit, damped);
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
 * Content follows the finger while dragging, springs back below threshold,
 * and animates out/in when a view change is committed. Gestures that start on
 * controls, editable fields, draggable rows, or inside horizontally scrollable
 * boards are left to their native behavior.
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
    const root = container.closest<HTMLElement>('[data-swipe-root]') ?? container;
    const surface = container.querySelector<HTMLElement>('[data-swipe-surface]');

    let gesture: GestureState | null = null;
    let activeAnimation: Animation | null = null;
    let enterFrame = 0;
    let sequence = 0;
    let committing = false;

    function invoke(direction: SwipeDirection) {
      if (direction === 'left') callbacks.current.onSwipeLeft();
      else if (direction === 'right') callbacks.current.onSwipeRight();
      else callbacks.current.onSwipeDown();
    }

    function clearCueState() {
      delete root.dataset.swipeAxis;
      delete root.dataset.swipeDirection;
      delete root.dataset.swipeReady;
      root.style.removeProperty('--swipe-progress');
    }

    function clearSurfaceVisual() {
      if (surface) {
        surface.style.removeProperty('transform');
        surface.style.removeProperty('opacity');
        surface.style.removeProperty('will-change');
      }
      clearCueState();
    }

    function cancelActiveAnimation() {
      sequence += 1;
      if (enterFrame) {
        cancelAnimationFrame(enterFrame);
        enterFrame = 0;
      }
      if (activeAnimation) {
        const animation = activeAnimation;
        activeAnimation = null;
        animation.cancel();
      }
    }

    function resetAll() {
      cancelActiveAnimation();
      committing = false;
      clearSurfaceVisual();
    }

    function updateDragVisual(axis: SwipeAxis, dx: number, dy: number) {
      if (!surface) return;

      const direction: SwipeDirection =
        axis === 'horizontal' ? (dx < 0 ? 'left' : 'right') : 'down';
      const distance =
        axis === 'horizontal' ? Math.abs(dx) : Math.max(0, dy);
      const threshold =
        axis === 'horizontal' ? SWIPE_HORIZONTAL_THRESHOLD : SWIPE_DOWN_THRESHOLD;
      const progress = Math.min(1, distance / threshold);
      const ready = resolveSwipe(dx, dy) === direction;
      const transform =
        axis === 'horizontal'
          ? `translate3d(${dampedDistance(dx, HORIZONTAL_DRAG_LIMIT)}px, 0, 0)`
          : `translate3d(0, ${dampedDistance(Math.max(0, dy), VERTICAL_DRAG_LIMIT)}px, 0)`;

      surface.style.transform = transform;
      surface.style.opacity =
        axis === 'horizontal' ? String(1 - progress * 0.08) : '1';
      surface.style.willChange = 'transform, opacity';
      root.dataset.swipeAxis = axis;
      root.dataset.swipeDirection = direction;
      root.style.setProperty('--swipe-progress', progress.toFixed(3));
      if (ready) root.dataset.swipeReady = 'true';
      else delete root.dataset.swipeReady;
    }

    function animateSpringBack() {
      clearCueState();
      if (!surface) {
        clearSurfaceVisual();
        return;
      }

      const currentTransform = surface.style.transform || 'translate3d(0, 0, 0)';
      const currentOpacity = surface.style.opacity || '1';
      surface.style.removeProperty('transform');
      surface.style.removeProperty('opacity');
      surface.style.removeProperty('will-change');

      if (prefersReducedMotion()) {
        return;
      }

      const animation = surface.animate(
        [
          { transform: currentTransform, opacity: currentOpacity },
          { transform: 'translate3d(0, 0, 0)', opacity: 1 },
        ],
        { duration: 220, easing: SWIPE_EASE_OUT },
      );
      activeAnimation = animation;
      animation.finished
        .then(() => {
          if (activeAnimation === animation) activeAnimation = null;
        })
        .catch(() => {});
    }

    function commitSwipe(direction: SwipeDirection) {
      committing = true;
      clearCueState();

      if (prefersReducedMotion() || !surface) {
        committing = false;
        clearSurfaceVisual();
        invoke(direction);
        return;
      }

      if (direction === 'down') {
        const currentTransform = surface.style.transform || 'translate3d(0, 0, 0)';
        const currentOpacity = surface.style.opacity || '1';
        surface.style.removeProperty('transform');
        surface.style.removeProperty('opacity');
        surface.style.removeProperty('will-change');
        committing = false;

        const animation = surface.animate(
          [
            { transform: currentTransform, opacity: currentOpacity },
            { transform: 'translate3d(0, 0, 0)', opacity: 1 },
          ],
          { duration: 240, easing: SWIPE_EASE_OUT },
        );
        activeAnimation = animation;
        animation.finished
          .then(() => {
            if (activeAnimation === animation) activeAnimation = null;
          })
          .catch(() => {});
        invoke('down');
        return;
      }

      const seq = ++sequence;
      const sign = direction === 'left' ? -1 : 1;
      const viewportWidth = window.innerWidth || 390;
      const exitDistance = Math.min(160, Math.max(72, viewportWidth * 0.4));
      const enterDistance = Math.min(96, Math.max(36, viewportWidth * 0.24));
      const exitX = sign * exitDistance;
      const enterX = -sign * enterDistance;
      const currentTransform = surface.style.transform || 'translate3d(0, 0, 0)';
      const currentOpacity = surface.style.opacity || '1';

      const exitAnimation = surface.animate(
        [
          { transform: currentTransform, opacity: currentOpacity },
          { transform: `translate3d(${exitX}px, 0, 0)`, opacity: 0 },
        ],
        { duration: 160, easing: SWIPE_EASE_IN, fill: 'forwards' },
      );
      activeAnimation = exitAnimation;

      exitAnimation.finished
        .then(() => {
          if (seq !== sequence) return;
          activeAnimation = null;
          exitAnimation.cancel();
          committing = false;
          if (!surface.isConnected) {
            invoke(direction);
            return;
          }

          // Position the incoming view on the opposite edge before navigating.
          surface.style.transform = `translate3d(${enterX}px, 0, 0)`;
          surface.style.opacity = '0';
          surface.style.willChange = 'transform, opacity';
          invoke(direction);

          enterFrame = requestAnimationFrame(() => {
            enterFrame = 0;
            if (seq !== sequence || !surface.isConnected) return;
            const enterAnimation = surface.animate(
              [
                { transform: `translate3d(${enterX}px, 0, 0)`, opacity: 0 },
                { transform: 'translate3d(0, 0, 0)', opacity: 1 },
              ],
              { duration: 230, easing: SWIPE_EASE_OUT },
            );
            activeAnimation = enterAnimation;
            surface.style.removeProperty('transform');
            surface.style.removeProperty('opacity');
            surface.style.removeProperty('will-change');
            enterAnimation.finished
              .then(() => {
                if (activeAnimation === enterAnimation) activeAnimation = null;
              })
              .catch(() => {});
          });
        })
        .catch(() => {});
    }

    function abortGesture() {
      const hadVisual = gesture?.axis !== null && gesture?.axis !== undefined;
      gesture = null;
      if (hadVisual) animateSpringBack();
      else clearCueState();
    }

    function handleTouchStart(event: TouchEvent) {
      if (event.touches.length !== 1) {
        abortGesture();
        return;
      }

      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest(INTERACTIVE_SELECTOR)) return;
      if (committing) return;

      // Keep taps responsive even if the previous swipe is still settling in.
      if (activeAnimation || enterFrame) {
        resetAll();
      }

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
        abortGesture();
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
            gesture = null;
            return;
          }
          gesture.axis = 'horizontal';
        } else {
          // Swiping down only creates a task when the content is already at the top;
          // otherwise let the browser scroll the list normally.
          if (dy < 0 || container.scrollTop > 0) {
            gesture = null;
            return;
          }
          gesture.axis = 'vertical';
        }
      }

      if (event.cancelable) {
        event.preventDefault();
      }
      updateDragVisual(gesture.axis, dx, dy);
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
      const matchesAxis =
        direction !== null &&
        ((current.axis === 'horizontal' && direction !== 'down') ||
          (current.axis === 'vertical' && direction === 'down'));

      if (!matchesAxis) {
        if (current.axis !== null) animateSpringBack();
        return;
      }

      if (event.cancelable) {
        event.preventDefault();
      }
      commitSwipe(direction);
    }

    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    container.addEventListener('touchmove', handleTouchMove, { passive: false });
    container.addEventListener('touchend', handleTouchEnd, { passive: false });
    container.addEventListener('touchcancel', abortGesture);

    return () => {
      gesture = null;
      cancelActiveAnimation();
      clearSurfaceVisual();
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
      container.removeEventListener('touchcancel', abortGesture);
    };
  }, [enabled]);

  return ref;
}
