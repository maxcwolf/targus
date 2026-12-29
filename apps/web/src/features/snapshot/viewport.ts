import type { Region } from './changed-regions.ts';
import { isTall, type Size } from './stage-sizes.ts';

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
  /** The height of what is around the spot, as a share of the canvas's. */
  readonly height?: number;
  /** Scroll the page too, if the frame is not all in the window. */
  readonly reveal?: boolean;
}

/** Room left around a change, as the share of the frame it may take up. */
const changeShare = 0.5;
/** A tiny change is not blown up further than this. */
const maxChangeScale = 4;
/** The CSS pixels above a change that is taller than the frame. */
const roomAbove = 16;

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

/** Bring the middle of a region of the canvas to the middle of the frames, or its top to theirs. */
export function regionAnchor(region: Region, canvas: Size): Anchor {
  const spot = {
    x: (region.x + region.width / 2) / canvas.width,
    y: (region.y + region.height / 2) / canvas.height,
  };
  const height = region.height / canvas.height;
  return { spot, frame: null, at: null, height, reveal: true };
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

/**
 * Where in the window an anchor's spot goes. A region taller than the frame starts at its top:
 * with its middle in the middle, neither end of it would be in sight.
 */
function targetOf(frame: HTMLElement, { at, height = 0 }: Anchor, stage: DOMRect): Point {
  if (at !== null) return at;
  const middle = middleOf(frame);
  const over = (height * stage.height - frame.clientHeight) / 2;
  return over > 0 ? { x: middle.x, y: middle.y + over + roomAbove } : middle;
}

/** Scroll the pane's frames until the anchor's spot is where it should be. */
export function place(pane: HTMLElement | null, anchor: Anchor): void {
  const [first] = framesIn(pane);
  const frame = anchor.frame?.isConnected ? anchor.frame : first;
  if (!frame) return;
  const box = stageBox(frame);
  const at = targetOf(frame, anchor, box);
  frame.scrollLeft += box.left + anchor.spot.x * box.width - at.x;
  frame.scrollTop += box.top + anchor.spot.y * box.height - at.y;
  syncFrames(pane, frame);
  if (anchor.reveal) frame.scrollIntoView({ block: 'nearest' });
}

/** Whether nobody has scrolled the frames yet, and a region of the canvas starts below them. */
export function startsBelow(pane: HTMLElement | null, region: Region, canvas: Size): boolean {
  const [frame] = framesIn(pane);
  if (!frame || frame.scrollTop > 0) return false;
  const stage = stageBox(frame);
  const top = stage.top + (region.y / canvas.height) * stage.height;
  return top >= frame.getBoundingClientRect().bottom;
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
 * The zoom that shows a region with some of what is around it, in frames as large as the pane lets
 * them be: never smaller than Fit, which for a long page is its width, nor so large that it blurs.
 */
export function scaleFor(
  pane: HTMLElement | null,
  region: Region,
  canvas: Size & { readonly pixelRatio: number },
): number | 'fit' {
  const frames = framesIn(pane);
  const [frame] = frames;
  if (!pane || !frame) return 1;
  const width = pane.clientWidth / frames.length;
  const height = Number.parseFloat(getComputedStyle(frame).maxHeight) || frame.clientHeight;
  const fitting = (w: number, h: number): number =>
    Math.min((width * canvas.pixelRatio) / w, (height * canvas.pixelRatio) / h);
  const whole = fitting(canvas.width, canvas.height);
  const fit = Math.min(1, isTall(canvas) ? (width * canvas.pixelRatio) / canvas.width : whole);
  const close = changeShare * fitting(region.width, region.height);
  return close <= fit ? 'fit' : Math.min(maxChangeScale, close);
}
