import type { Zoom } from './useZoom.ts';
import { type Anchor, type Point, scrollsSideways, spotAt } from './viewport.ts';

// What a mouse, a trackpad or a finger does to the captures. Listeners on the pane itself, not
// React's: React's wheel and touch listeners are passive, and could not keep the browser from
// zooming the whole page.

/** Which capture a tap or swipe in 1 up asks for: the other one, or the one on that side. */
export type Flip = 'other' | 'baseline' | 'current';

/** A pane to listen on, until `signal` aborts. The functions read the latest render's state. */
export interface PaneTarget {
  readonly pane: HTMLElement;
  readonly signal: AbortSignal;
  readonly zoom: () => Zoom;
  readonly flip: (to: Flip) => void;
}

/** Safari's own pinch event on a trackpad, which no other browser has. */
interface GestureEvent extends UIEvent {
  readonly scale: number;
  readonly clientX: number;
  readonly clientY: number;
}

/** A finger that moves less than `tapPx` has tapped; a swipe goes at least `swipePx` sideways. */
const tapPx = 10;
const swipePx = 40;
/** A press held longer is the browser's own: its menu to save the image. */
const tapMs = 500;
/** The most one wheel event zooms by, as a mouse's wheel sends far larger steps than a trackpad. */
const maxWheelStep = 25;

const frameOf = (event: Event): HTMLElement | null =>
  event.target instanceof Element ? event.target.closest<HTMLElement>('.frame') : null;

/** A press on a control inside the frame (the slider, Try again) is that control's. */
const onControl = (event: Event): boolean =>
  event.target instanceof Element && event.target.closest('button, input') !== null;

const pointOf = (at: { readonly clientX: number; readonly clientY: number }): Point => ({
  x: at.clientX,
  y: at.clientY,
});

const anchorAt = (frame: HTMLElement, at: Point): Anchor => ({
  spot: spotAt(frame, at),
  frame,
  at,
});

/** Ctrl or Cmd with the wheel, which is also what a trackpad pinch sends. */
export function zoomByWheel({ pane, signal, zoom }: PaneTarget): void {
  const onWheel = (event: WheelEvent): void => {
    const frame = frameOf(event);
    if (!frame || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    const step = Math.min(maxWheelStep, Math.max(-maxWheelStep, event.deltaY));
    zoom().around(zoom().scale() * Math.exp(-step / 100), anchorAt(frame, pointOf(event)));
  };
  pane.addEventListener('wheel', onWheel, { signal, passive: false });
}

/** Safari sends a trackpad's pinch as gestures. An iPhone sends both those and touches. */
export function zoomByGesture({ pane, signal, zoom }: PaneTarget): void {
  if (navigator.maxTouchPoints > 0) return;
  let from = 1;
  const onStart = (event: Event): void => {
    event.preventDefault();
    from = zoom().scale();
  };
  const onChange = (event: Event): void => {
    event.preventDefault();
    const frame = frameOf(event);
    const gesture = event as GestureEvent;
    if (frame) zoom().around(from * gesture.scale, anchorAt(frame, pointOf(gesture)));
  };
  pane.addEventListener('gesturestart', onStart, { signal, passive: false });
  pane.addEventListener('gesturechange', onChange, { signal, passive: false });
}

/** Drag with the mouse to move a zoomed capture. A finger scrolls it without our help. */
export function panByDrag({ pane, signal }: PaneTarget): void {
  let drag: ({ readonly frame: HTMLElement } & Point) | null = null;
  const onDown = (event: PointerEvent): void => {
    const frame = frameOf(event);
    if (!frame || event.pointerType !== 'mouse' || event.button !== 0 || onControl(event)) return;
    // Where the pointer would be if nothing were scrolled; the browser rounds each step it scrolls.
    drag = { frame, x: event.clientX + frame.scrollLeft, y: event.clientY + frame.scrollTop };
    frame.setPointerCapture(event.pointerId);
  };
  const onMove = (event: PointerEvent): void => {
    if (!drag) return;
    drag.frame.scrollLeft = drag.x - event.clientX;
    drag.frame.scrollTop = drag.y - event.clientY;
  };
  const onEnd = (): void => {
    drag = null;
  };
  pane.addEventListener('pointerdown', onDown, { signal });
  pane.addEventListener('pointermove', onMove, { signal });
  pane.addEventListener('pointerup', onEnd, { signal });
  pane.addEventListener('pointercancel', onEnd, { signal });
}

/** The distance between two fingers and the point between them; null with one finger. */
function spread(event: TouchEvent): { readonly distance: number; readonly middle: Point } | null {
  const [one, two] = event.touches;
  if (!one || !two) return null;
  return {
    distance: Math.max(1, Math.hypot(one.clientX - two.clientX, one.clientY - two.clientY)),
    middle: { x: (one.clientX + two.clientX) / 2, y: (one.clientY + two.clientY) / 2 },
  };
}

/** Two fingers zoom the capture and move it with them. */
export function zoomByPinch({ pane, signal, zoom }: PaneTarget): void {
  let pinch: { distance: number; scale: number; anchor: Anchor } | null = null;
  const onStart = (event: TouchEvent): void => {
    const frame = frameOf(event);
    const fingers = spread(event);
    if (!frame || !fingers) return;
    event.preventDefault();
    const { distance, middle } = fingers;
    pinch = { distance, scale: zoom().scale(), anchor: anchorAt(frame, middle) };
  };
  const onMove = (event: TouchEvent): void => {
    const fingers = spread(event);
    if (!pinch || !fingers) return;
    event.preventDefault();
    const scale = (pinch.scale * fingers.distance) / pinch.distance;
    zoom().around(scale, { ...pinch.anchor, at: fingers.middle });
  };
  const onEnd = (event: TouchEvent): void => {
    if (event.touches.length < 2) pinch = null;
  };
  pane.addEventListener('touchstart', onStart, { signal, passive: false });
  pane.addEventListener('touchmove', onMove, { signal, passive: false });
  pane.addEventListener('touchend', onEnd, { signal });
  pane.addEventListener('touchcancel', onEnd, { signal });
}

/** What a finger that went from one point to another asked for, if anything. */
function flipOf(from: Point, to: Point, frame: HTMLElement): Flip | null {
  const x = to.x - from.x;
  const y = to.y - from.y;
  if (Math.abs(x) < tapPx && Math.abs(y) < tapPx) return 'other';
  if (Math.abs(x) < swipePx || Math.abs(x) < 2 * Math.abs(y) || scrollsSideways(frame)) return null;
  return x < 0 ? 'current' : 'baseline';
}

/**
 * One finger that taps or swipes switches the capture. Touch events, because a pointer's are
 * cancelled as soon as the browser takes the finger for a scroll.
 */
export function flipByTouch({ pane, signal, flip }: PaneTarget): void {
  let start: { readonly at: Point; readonly time: number } | null = null;
  const onStart = (event: TouchEvent): void => {
    const [touch, second] = event.touches;
    start =
      touch && !second && !onControl(event) ? { at: pointOf(touch), time: event.timeStamp } : null;
  };
  const onEnd = (event: TouchEvent): void => {
    const [touch] = event.changedTouches;
    const frame = frameOf(event);
    if (start && touch && frame && event.timeStamp - start.time < tapMs) {
      const to = flipOf(start.at, pointOf(touch), frame);
      if (to) flip(to);
    }
    start = null;
  };
  pane.addEventListener('touchstart', onStart, { signal, passive: true });
  pane.addEventListener('touchend', onEnd, { signal });
}

/** Keeps the frames of 2 up in step, whatever scrolled one of them. */
export function followScroll({ pane, signal, zoom }: PaneTarget): void {
  const onScroll = (event: Event): void => {
    const frame = frameOf(event);
    if (frame) zoom().onScroll(frame);
  };
  // Scrolling does not bubble, but it can be caught on the way down.
  pane.addEventListener('scroll', onScroll, { signal, capture: true });
}
