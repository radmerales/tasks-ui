import { useEffect, useRef, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { View } from '../types';

export const SWIPE_SLOP = 12;
export const SWIPE_HORIZONTAL_THRESHOLD = 56;
export const SWIPE_DOWN_THRESHOLD = 64;

export type SwipeDirection = 'left' | 'right' | 'down';
export type SwipeAxis = 'horizontal' | 'vertical';
export type CarouselDirection = 'next' | 'prev';

const PRIMARY_VIEWS: readonly View[] = [
  { kind: 'inbox' },
  { kind: 'all' },
  { kind: 'today' },
  { kind: 'upcoming' },
  { kind: 'calendar' },
  { kind: 'completed' },
  { kind: 'insights' },
];

const QUICK_HORIZONTAL_THRESHOLD = 36;
const QUICK_DOWN_THRESHOLD = 44;
const FLICK_SPEED = 0.65; // px per ms

const SWIPE_EASE_OUT = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const CAROUSEL_EASE = 'cubic-bezier(0.22, 0.85, 0.25, 1)';
const VERTICAL_DRAG_LIMIT = 40;
const DRAG_FREE_DISTANCE = 32;
const DRAG_RESISTANCE = 0.28;

// Carousel anchoring: drag a page far enough, or flick it, and it snaps to the neighbor.
const CAROUSEL_SNAP_RATIO = 0.2;
const CAROUSEL_FLICK_RATIO = 0.12;
const CAROUSEL_FLICK_MIN = 32;
const CAROUSEL_FLICK_SPEED = 0.45; // px per ms
const CAROUSEL_SETTLE_DURATION = 260;
const CAROUSEL_SNAP_BACK_DURATION = 220;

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

/**
 * Decides whether a horizontal drag should anchor to the neighboring page.
 * Returns the direction to reveal, or null when the drag should spring back.
 */
export function resolveCarouselCommit(
  dx: number,
  elapsedMs: number,
  width: number,
): CarouselDirection | null {
  if (!Number.isFinite(width) || width <= 0) return null;
  const distance = Math.abs(dx);
  const ratio = distance / width;
  const velocity = elapsedMs > 0 ? distance / elapsedMs : 0;
  const flickMinimum = Math.max(CAROUSEL_FLICK_MIN, width * CAROUSEL_FLICK_RATIO);
  const shouldCommit =
    ratio >= CAROUSEL_SNAP_RATIO ||
    (distance >= flickMinimum && velocity >= CAROUSEL_FLICK_SPEED);
  if (!shouldCommit) return null;
  return dx < 0 ? 'next' : 'prev';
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
  startTime: number;
  lastX: number;
  lastY: number;
  axis: SwipeAxis | null;
  startTarget: Element;
}

export interface SwipeActionsOptions {
  enabled?: boolean;
  onNavigate: (direction: CarouselDirection) => void;
  onSwipeDown: () => void;
  /** Called when a horizontal drag starts and neighbor pages need to be mounted. */
  onCarouselStart: () => void;
  /** Called once the carousel has settled back onto a single page. */
  onCarouselEnd: () => void;
}

/**
 * Touch-only gestures for the main content area:
 * - horizontal drags move a paged carousel one-to-one with the finger and
 *   anchor onto the neighboring tab on release (no action-preview cues)
 * - swipe down at the top of the scroll area opens quick add
 *
 * The carousel renders the previous and next views side by side while a drag
 * is active, so pages slide in directly under the finger and snap into place.
 */
export function useSwipeActions<T extends HTMLElement>({
  enabled = true,
  onNavigate,
  onSwipeDown,
  onCarouselStart,
  onCarouselEnd,
}: SwipeActionsOptions): RefObject<T | null> {
  const ref = useRef<T>(null);
  const callbacks = useRef({ onNavigate, onSwipeDown, onCarouselStart, onCarouselEnd });
  callbacks.current = { onNavigate, onSwipeDown, onCarouselStart, onCarouselEnd };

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
    let sequence = 0;
    let committing = false;
    let carouselOpen = false;
    let carouselWidth = 0;
    let carouselOffset = 0;

    function getTrack(): HTMLElement | null {
      return container.querySelector<HTMLElement>('[data-carousel-track]');
    }

    function openCarousel() {
      if (carouselOpen) return;
      carouselOpen = true;
      // Neighbor pages must be in the DOM before the first drag frame paints.
      flushSync(() => callbacks.current.onCarouselStart());
    }

    function closeCarousel() {
      if (!carouselOpen) return;
      carouselOpen = false;
      callbacks.current.onCarouselEnd();
    }

    function resetTrackVisual() {
      const track = getTrack();
      if (track) {
        track.style.removeProperty('transform');
        track.style.removeProperty('will-change');
      }
      carouselWidth = 0;
      carouselOffset = 0;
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
      if (activeAnimation) {
        const animation = activeAnimation;
        activeAnimation = null;
        animation.cancel();
      }
    }

    function applyCarouselOffset(offset: number, width: number) {
      const track = getTrack();
      if (!track) return;
      track.style.willChange = 'transform';
      track.style.transform = `translate3d(${-width + offset}px, 0, 0)`;
    }

    function updateVerticalDragVisual(dy: number, elapsedMs: number) {
      if (!surface) return;
      const distance = Math.max(0, dy);
      const threshold = thresholdForDown(distance, elapsedMs);
      const progress = Math.min(1, distance / threshold);
      const ready = resolveSwipe(0, dy, elapsedMs) === 'down';

      surface.style.willChange = 'transform';
      surface.style.transform = `translate3d(0, ${dampedDistance(distance, VERTICAL_DRAG_LIMIT)}px, 0)`;
      root.dataset.swipeAxis = 'vertical';
      root.dataset.swipeDirection = 'down';
      root.style.setProperty('--swipe-progress', progress.toFixed(3));
      if (ready) root.dataset.swipeReady = 'true';
      else delete root.dataset.swipeReady;
    }

    function thresholdForDown(distance: number, elapsedMs: number): number {
      const isFlick = elapsedMs > 0 && distance / elapsedMs >= FLICK_SPEED;
      return isFlick ? QUICK_DOWN_THRESHOLD : SWIPE_DOWN_THRESHOLD;
    }

    function animateVerticalSpringBack(quick: boolean) {
      clearCueState();
      if (!surface) {
        clearSurfaceVisual();
        return;
      }

      const currentTransform = surface.style.transform || 'translate3d(0, 0, 0)';
      surface.style.removeProperty('transform');
      surface.style.removeProperty('will-change');

      if (prefersReducedMotion()) {
        surface.style.removeProperty('opacity');
        return;
      }

      const animation = surface.animate(
        [
          { transform: currentTransform, opacity: 1 },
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

    function finishCarouselNavigation(direction: CarouselDirection) {
      const track = getTrack();
      if (track) {
        track.style.removeProperty('transform');
        track.style.removeProperty('will-change');
      }
      carouselWidth = 0;
      carouselOffset = 0;
      committing = false;
      pendingFinish = null;
      flushSync(() => {
        callbacks.current.onNavigate(direction);
        if (carouselOpen) {
          carouselOpen = false;
          callbacks.current.onCarouselEnd();
        }
      });
    }

    function commitCarousel(direction: CarouselDirection, quick: boolean) {
      committing = true;
      const track = getTrack();
      if (!track || carouselWidth <= 0 || prefersReducedMotion()) {
        finishCarouselNavigation(direction);
        return;
      }

      const width = carouselWidth;
      const current = -width + carouselOffset;
      const target = direction === 'next' ? -width * 2 : 0;
      const seq = ++sequence;
      const animation = track.animate(
        [
          { transform: `translate3d(${current}px, 0, 0)` },
          { transform: `translate3d(${target}px, 0, 0)` },
        ],
        {
          duration: quick ? 190 : CAROUSEL_SETTLE_DURATION,
          easing: CAROUSEL_EASE,
        },
      );
      activeAnimation = animation;

      let settled = false;
      const finish = (immediate: boolean) => {
        if (settled) return;
        settled = true;
        pendingFinish = null;
        if (activeAnimation === animation) activeAnimation = null;
        if (!immediate && seq !== sequence) return;
        animation.cancel();
        finishCarouselNavigation(direction);
      };

      pendingFinish = () => finish(true);
      animation.finished.then(() => finish(false)).catch(() => {});
    }

    function snapBackCarousel(quick: boolean) {
      committing = true;
      const track = getTrack();
      if (!track || carouselWidth <= 0 || prefersReducedMotion()) {
        resetTrackVisual();
        committing = false;
        closeCarousel();
        return;
      }

      const width = carouselWidth;
      const current = -width + carouselOffset;
      const seq = ++sequence;
      const animation = track.animate(
        [
          { transform: `translate3d(${current}px, 0, 0)` },
          { transform: `translate3d(${-width}px, 0, 0)` },
        ],
        {
          duration: quick ? 160 : CAROUSEL_SNAP_BACK_DURATION,
          easing: SWIPE_EASE_OUT,
        },
      );
      activeAnimation = animation;

      const settle = () => {
        if (activeAnimation === animation) activeAnimation = null;
        if (seq !== sequence) return;
        resetTrackVisual();
        committing = false;
        closeCarousel();
      };

      pendingFinish = settle;
      animation.finished.then(settle).catch(() => {});
    }

    function commitDown(quick: boolean) {
      committing = true;
      clearCueState();

      if (prefersReducedMotion() || !surface) {
        committing = false;
        clearSurfaceVisual();
        callbacks.current.onSwipeDown();
        return;
      }

      const currentTransform = surface.style.transform || 'translate3d(0, 0, 0)';
      surface.style.removeProperty('transform');
      surface.style.removeProperty('opacity');
      surface.style.removeProperty('will-change');
      committing = false;

      const animation = surface.animate(
        [
          { transform: currentTransform, opacity: 1 },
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
      callbacks.current.onSwipeDown();
    }

    function abortGesture() {
      const hadVerticalVisual = gesture?.axis === 'vertical';
      gesture = null;
      if (hadVerticalVisual) animateVerticalSpringBack(false);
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
        committing = false;
      }

      // Keep taps and quick repeat swipes responsive while a page is settling in.
      if (activeAnimation) {
        cancelActiveAnimation();
        resetTrackVisual();
        clearSurfaceVisual();
        closeCarousel();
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
          openCarousel();
          carouselWidth = container.clientWidth || window.innerWidth;
          carouselOffset = 0;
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

      if (gesture.axis === 'horizontal') {
        const width = carouselWidth || 1;
        carouselOffset = Math.max(-width, Math.min(width, dx));
        applyCarouselOffset(carouselOffset, width);
      } else {
        updateVerticalDragVisual(dy, elapsed);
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

      const elapsed = Math.max(1, performance.now() - current.startTime);
      const dx = current.lastX - current.startX;
      const dy = current.lastY - current.startY;

      if (current.axis === 'horizontal') {
        if (event.cancelable) event.preventDefault();
        const quick = elapsed <= 180 || Math.abs(dx) / elapsed >= FLICK_SPEED;
        const direction = resolveCarouselCommit(dx, elapsed, carouselWidth);
        if (direction) commitCarousel(direction, quick);
        else snapBackCarousel(quick);
        return;
      }

      if (current.axis !== 'vertical') return;

      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      const quick = elapsed <= 180 || distance / elapsed >= FLICK_SPEED;
      const direction = resolveSwipe(dx, dy, elapsed);
      if (direction !== 'down') {
        animateVerticalSpringBack(quick);
        return;
      }

      if (event.cancelable) event.preventDefault();
      commitDown(quick);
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
      resetTrackVisual();
      if (carouselOpen) {
        carouselOpen = false;
        callbacks.current.onCarouselEnd();
      }
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
      container.removeEventListener('touchcancel', abortGesture);
    };
  }, [enabled]);

  return ref;
}
