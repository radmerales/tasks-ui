import { useEffect, useRef, type RefObject } from 'react';
import type { View } from '../types';

export const SWIPE_SLOP = 12;
export const SWIPE_HORIZONTAL_THRESHOLD = 56;
export const SWIPE_DOWN_THRESHOLD = 64;

export type SwipeDirection = 'left' | 'right' | 'down';
export type SwipeAxis = 'horizontal' | 'vertical';

const PRIMARY_VIEWS: readonly View[] = [
  { kind: 'inbox' },
  { kind: 'all' },
  { kind: 'today' },
  { kind: 'upcoming' },
  { kind: 'calendar' },
  { kind: 'completed' },
];

const QUICK_HORIZONTAL_THRESHOLD = 36;
const QUICK_DOWN_THRESHOLD = 44;
const FLICK_SPEED = 0.65; // px per ms

const SWIPE_EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const SWIPE_EASE_IN = 'cubic-bezier(0.4, 0, 1, 1)';
const HORIZONTAL_DRAG_LIMIT = 64;
const VERTICAL_DRAG_LIMIT = 40;
const DRAG_FREE_DISTANCE = 32;
const DRAG_RESISTANCE = 0.28;

/** Returns the swipe action for a completed gesture, or null below threshold. */
export function resolveSwipe(
  dx: number,
  dy: number,
  elapsedMs?: number,
): SwipeDirection | null {
  const horizontal = Math.abs(dx);
  const vertical = Math.abs(dy);
  const distance = Math.max(horizontal, vertical);
  const isFlick =
    elapsedMs !== undefined && elapsedMs > 0 && distance / elapsedMs >= FLICK_SPEED;
  const horizontalThreshold = isFlick
    ? QUICK_HORIZONTAL_THRESHOLD
    : SWIPE_HORIZONTAL_THRESHOLD;
  const downThreshold = isFlick ? QUICK_DOWN_THRESHOLD : SWIPE_DOWN_THRESHOLD;

  if (horizontal >= horizontalThreshold && horizontal > vertical) {
    return dx < 0 ? 'left' : 'right';
  }
  if (dy >= downThreshold && vertical > horizontal) {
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

function thresholdForSwipe(axis: SwipeAxis, distance: number, elapsedMs: number): number {
  const isFlick = elapsedMs > 0 && distance / elapsedMs >= FLICK_SPEED;
  if (axis === 'horizontal') {
    return isFlick ? QUICK_HORIZONTAL_THRESHOLD : SWIPE_HORIZONTAL_THRESHOLD;
  }
  return isFlick ? QUICK_DOWN_THRESHOLD : SWIPE_DOWN_THRESHOLD;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface GestureState {
  startX: number;
  startY: number;
  startTime: number;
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
 * Content follows the finger with light resistance, springs back below
 * threshold, and settles with a short, subtle transition when committed.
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
    const root = container.closest<HTMLElement>('[data-swipe-root]') ?? container;
    const surface = container.querySelector<HTMLElement>('[data-swipe-surface]');

    let gesture: GestureState | null = null;
    let activeAnimation: Animation | null = null;
    let pendingFinish: (() => void) | null = null;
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
      pendingFinish = null;
      cancelActiveAnimation();
      committing = false;
      clearSurfaceVisual();
    }

    function updateDragVisual(
      axis: SwipeAxis,
      dx: number,
      dy: number,
      elapsedMs: number,
    ) {
      if (!surface) return;

      const direction: SwipeDirection =
        axis === 'horizontal' ? (dx < 0 ? 'left' : 'right') : 'down';
      const distance = axis === 'horizontal' ? Math.abs(dx) : Math.max(0, dy);
      const threshold = thresholdForSwipe(axis, distance, elapsedMs);
      const progress = Math.min(1, distance / threshold);
      const ready = resolveSwipe(dx, dy, elapsedMs) === direction;
      const transform =
        axis === 'horizontal'
          ? `translate3d(${dampedDistance(dx, HORIZONTAL_DRAG_LIMIT)}px, 0, 0)`
          : `translate3d(0, ${dampedDistance(Math.max(0, dy), VERTICAL_DRAG_LIMIT)}px, 0)`;

      surface.style.willChange = 'transform, opacity';
      surface.style.transform = transform;
      surface.style.opacity =
        axis === 'horizontal' ? String(1 - progress * 0.04) : '1';
      root.dataset.swipeAxis = axis;
      root.dataset.swipeDirection = direction;
      root.style.setProperty('--swipe-progress', progress.toFixed(3));
      if (ready) root.dataset.swipeReady = 'true';
      else delete root.dataset.swipeReady;
    }

    function animateSpringBack(quick: boolean) {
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
        { duration: quick ? 140 : 190, easing: SWIPE_EASE_OUT },
      );
      activeAnimation = animation;
      animation.finished
        .then(() => {
          if (activeAnimation === animation) activeAnimation = null;
        })
        .catch(() => {});
    }

    function startHorizontalCommit(direction: 'left' | 'right', quick: boolean) {
      if (!surface) {
        committing = false;
        invoke(direction);
        return;
      }

      const seq = ++sequence;
      const sign = direction === 'left' ? -1 : 1;
      const exitX = sign * (quick ? 40 : 52);
      const enterX = -sign * (quick ? 12 : 16);
      const exitDuration = quick ? 75 : 110;
      const enterDuration = quick ? 120 : 165;
      const currentTransform = surface.style.transform || 'translate3d(0, 0, 0)';
      const currentOpacity = surface.style.opacity || '1';

      const exitAnimation = surface.animate(
        [
          { transform: currentTransform, opacity: currentOpacity },
          { transform: `translate3d(${exitX}px, 0, 0)`, opacity: 0 },
        ],
        { duration: exitDuration, easing: SWIPE_EASE_IN, fill: 'forwards' },
      );
      activeAnimation = exitAnimation;

      let settled = false;
      const finish = (animateEnter: boolean) => {
        if (settled) return;
        settled = true;
        pendingFinish = null;
        if (activeAnimation === exitAnimation) activeAnimation = null;
        exitAnimation.cancel();
        if (seq !== sequence) return;
        committing = false;

        if (!animateEnter || !surface.isConnected) {
          clearSurfaceVisual();
          invoke(direction);
          return;
        }

        // Position the incoming view slightly toward the opposite edge before navigating.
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
            { duration: enterDuration, easing: SWIPE_EASE_OUT },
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
      };

      pendingFinish = () => finish(false);
      exitAnimation.finished.then(() => finish(true)).catch(() => {});
    }

    function commitSwipe(direction: SwipeDirection, quick: boolean) {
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
          { duration: quick ? 150 : 190, easing: SWIPE_EASE_OUT },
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

      startHorizontalCommit(direction, quick);
    }

    function abortGesture() {
      const hadVisual = gesture?.axis !== null && gesture?.axis !== undefined;
      gesture = null;
      if (hadVisual) animateSpringBack(false);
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

      // A rapid follow-up swipe should never be swallowed while the previous
      // transition is finishing: settle that navigation immediately and continue.
      if (committing) {
        pendingFinish?.();
      }

      // Keep taps and quick repeat swipes responsive while a view is settling in.
      if (activeAnimation || enterFrame) {
        resetAll();
      }

      const touch = event.touches[0];
      gesture = {
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: performance.now(),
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
      const elapsed = Math.max(1, performance.now() - gesture.startTime);
      updateDragVisual(gesture.axis, dx, dy, elapsed);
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

      const elapsed = Math.max(1, performance.now() - current.startTime);
      const dx = current.lastX - current.startX;
      const dy = current.lastY - current.startY;
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      const quick = elapsed <= 180 || distance / elapsed >= FLICK_SPEED;
      const direction = resolveSwipe(dx, dy, elapsed);
      const matchesAxis =
        direction !== null &&
        ((current.axis === 'horizontal' && direction !== 'down') ||
          (current.axis === 'vertical' && direction === 'down'));

      if (!matchesAxis) {
        if (current.axis !== null) animateSpringBack(quick);
        return;
      }

      if (event.cancelable) {
        event.preventDefault();
      }
      commitSwipe(direction, quick);
    }

    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    container.addEventListener('touchmove', handleTouchMove, { passive: false });
    container.addEventListener('touchend', handleTouchEnd, { passive: false });
    container.addEventListener('touchcancel', abortGesture);

    return () => {
      gesture = null;
      pendingFinish = null;
      committing = false;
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
