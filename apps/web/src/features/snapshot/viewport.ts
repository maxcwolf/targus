import type { Region } from './changed-regions.ts';

// The geometry of the viewer's frames. A frame (`.frame`) is a scrolling box around one stage
// (`.stage`); in 2 up there are two, of the same size, which always scroll together.

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Keep a spot of the capture in place while the zoom changes. */
export interface Anchor {
  /** The spot, as a share (0 to 1) of the canvas's width and height. */
  readonly spot: Point;
  /** The frame it was pointed at in, and where in the window it goes; the frame's middle if null. */
  readonly frame: HTMLElement | null;
  readonly at: Point | null;
  /** Scroll the page too, if the frame is not all in the window. */
  readonly reveal?: boolean;
}

/** Room left around a change, as the share of the frame it may take up. */
const changeShare = 0.5;
/** A tiny change is not blown up further than this. */
const maxChangeScale = 4;

function framesIn(pane: HTMLElement | null): HTMLElement[] {
  return pane ? [...pane.querySelectorAll<HTMLElement>('.frame')] : [];
}

function stageBox(frame: HTMLElement): DOMRect {
  return (frame.querySelector('.stage') ?? frame).getBoundingClientRect();
}

function middleOf(frame: HTMLElement): Point {
  const box = frame.getBoundingClientRect();
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

const share = (part: number, whole: number): number =>
  whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 0.5;

/** Which spot of the capture is at this point of the window. */
export function spotAt(frame: HTMLElement, point: Point): Point {
  const box = stageBox(frame);
  return { x: share(point.x - box.left, box.width), y: share(point.y - box.top, box.height) };
}

/** Keep what is in the middle of the frames in the middle. */
export function middleAnchor(pane: HTMLElement | null): Anchor {
  const [frame] = framesIn(pane);
  const spot = frame ? spotAt(frame, middleOf(frame)) : { x: 0.5, y: 0.5 };
  return { spot, frame: null, at: null };
}

/** Bring the middle of a region of the canvas to the middle of the frames. */
export function regionAnchor(
  region: Region,
  canvas: { readonly width: number; readonly height: number },
): Anchor {
  const spot = {
    x: (region.x + region.width / 2) / canvas.width,
    y: (region.y + region.height / 2) / canvas.height,
  };
  return { spot, frame: null, at: null, reveal: true };
}

/** Where a frame was last put to follow the other one. */
const ledTo = new WeakMap<HTMLElement, Point>();

/**
 * Scroll every other frame of the pane to where this one is. Its scroll event comes later, when
 * the frame it follows may be further on: that event must not pull it back.
 */
export function syncFrames(pane: HTMLElement | null, source: HTMLElement): void {
  const led = ledTo.get(source);
  if (led?.x === source.scrollLeft && led.y === source.scrollTop) return;
  ledTo.delete(source);
  for (const frame of framesIn(pane)) {
    if (frame === source) continue;
    frame.scrollLeft = source.scrollLeft;
    frame.scrollTop = source.scrollTop;
    // Read back: the browser rounds.
    ledTo.set(frame, { x: frame.scrollLeft, y: frame.scrollTop });
  }
}

/** Scroll the pane's frames until the anchor's spot is where it should be. */
export function place(pane: HTMLElement | null, anchor: Anchor): void {
  const [first] = framesIn(pane);
  const frame = anchor.frame?.isConnected ? anchor.frame : first;
  if (!frame) return;
  const at = anchor.at ?? middleOf(frame);
  const box = stageBox(frame);
  frame.scrollLeft += box.left + anchor.spot.x * box.width - at.x;
  frame.scrollTop += box.top + anchor.spot.y * box.height - at.y;
  syncFrames(pane, frame);
  if (anchor.reveal) frame.scrollIntoView({ block: 'nearest' });
}

/** How large the capture is drawn now, 1 being its actual size, `cssWidth` wide. */
export function drawnScale(pane: HTMLElement | null, cssWidth: number): number {
  const [frame] = framesIn(pane);
  const width = frame ? stageBox(frame).width : 0;
  return width > 0 && cssWidth > 0 ? width / cssWidth : 1;
}

/** Whether there is more of the capture to the left or the right than the frame shows. */
export function scrollsSideways(frame: HTMLElement): boolean {
  return frame.scrollWidth > frame.clientWidth + 1;
}

/**
 * The scale that shows a region with some of what is around it, in frames as large as the pane
 * lets them be. Never smaller than the whole capture would be, nor so large that it blurs.
 */
export function scaleFor(
  pane: HTMLElement | null,
  region: Region,
  canvas: { readonly width: number; readonly height: number; readonly pixelRatio: number },
): number {
  const frames = framesIn(pane);
  const [frame] = frames;
  if (!pane || !frame) return 1;
  const width = pane.clientWidth / frames.length;
  const height = Number.parseFloat(getComputedStyle(frame).maxHeight) || frame.clientHeight;
  const fitting = (w: number, h: number): number =>
    Math.min((width * canvas.pixelRatio) / w, (height * canvas.pixelRatio) / h);
  const whole = Math.min(1, fitting(canvas.width, canvas.height));
  const close = changeShare * fitting(region.width, region.height);
  return Math.max(whole, Math.min(maxChangeScale, close));
}
