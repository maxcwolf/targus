import { type RefObject, useLayoutEffect, useRef } from 'react';

import type { Region } from './changed-regions.ts';
import type { Size } from './stage-sizes.ts';
import { usePerSnapshot } from './usePerSnapshot.ts';
import {
  type Anchor,
  drawnScale,
  middleAnchor,
  place,
  type Point,
  regionAnchor,
  scaleFor,
  syncFrames,
} from './viewport.ts';

/** `fit` shows the whole capture; a number is a scale, 1 being the size it had on the device. */
export type ZoomLevel = 'fit' | number;

export interface Zoom {
  readonly level: ZoomLevel;
  /** For the element around the viewer's frames. */
  readonly pane: RefObject<HTMLDivElement | null>;
  /** The scale the captures are drawn at now, `fit` included. */
  readonly scale: () => number;
  /** Zoom to a level, keeping what is in the middle of the frame there. */
  readonly set: (level: ZoomLevel) => void;
  /** One step in (1) or out (-1). */
  readonly step: (direction: 1 | -1) => void;
  /** Zoom to a scale, keeping the anchor's spot where it is: the wheel and a pinch. */
  readonly around: (scale: number, anchor: Anchor) => void;
  /** Bring a region of the canvas to the middle, as large as is useful. */
  readonly show: (region: Region) => void;
  /** A frame was scrolled: the other one follows. */
  readonly onScroll: (frame: HTMLElement) => void;
}

const steps: readonly number[] = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
const minScale = 0.1;
const maxScale = 8;

/** The next step from a scale; past the last one, that one. */
function stepFrom(scale: number, direction: 1 | -1): number {
  return direction === 1
    ? (steps.find((step) => step > scale * 1.01) ?? maxScale)
    : (steps.findLast((step) => step < scale * 0.99) ?? minScale);
}

interface Kept {
  readonly snapshotId: string;
  readonly spot: Point;
}

/**
 * The zoom of the viewer and what it does to the frames' scroll. Every snapshot opens at `fit`, so
 * a decision is never about the corner the last one was zoomed in on. `mode` is what else redraws
 * the frames: switching from 2 up to 1 up keeps looking at the same spot.
 */
export function useZoom(
  snapshotId: string,
  canvas: (Size & { readonly pixelRatio: number }) | null,
  mode: string,
): Zoom {
  const pane = useRef<HTMLDivElement>(null);
  const [level, setLevel] = usePerSnapshot<ZoomLevel>(snapshotId, 'fit');
  /** A change of zoom that React has not drawn yet. */
  const pending = useRef<{ readonly scale: number; readonly anchor: Anchor } | null>(null);
  /** The spot in the middle of the frames, as last scrolled to. */
  const kept = useRef<Kept | null>(null);

  useLayoutEffect(() => {
    const spot = kept.current?.snapshotId === snapshotId ? kept.current.spot : undefined;
    const anchor = pending.current?.anchor ?? (spot && { spot, frame: null, at: null });
    pending.current = null;
    if (anchor) place(pane.current, anchor);
  }, [snapshotId, level, mode]);

  const scale = (): number =>
    pending.current?.scale ??
    drawnScale(pane.current, canvas ? canvas.width / canvas.pixelRatio : 0);
  const around = (wanted: number, anchor: Anchor): void => {
    const next = Math.min(maxScale, Math.max(minScale, wanted));
    if (next === level) {
      place(pane.current, anchor);
      return;
    }
    pending.current = { scale: next, anchor };
    setLevel(next);
  };
  return {
    level,
    pane,
    scale,
    around,
    set: (wanted) => {
      if (wanted === 'fit') setLevel('fit');
      else around(wanted, middleAnchor(pane.current));
    },
    step: (direction) => {
      around(stepFrom(scale(), direction), middleAnchor(pane.current));
    },
    show: (region) => {
      if (canvas) around(scaleFor(pane.current, region, canvas), regionAnchor(region, canvas));
    },
    onScroll: (frame) => {
      syncFrames(pane.current, frame);
      kept.current = { snapshotId, spot: middleAnchor(pane.current).spot };
    },
  };
}
