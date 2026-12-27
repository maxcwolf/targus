import type { Snapshot } from '@targus/core/browser';
import { useState } from 'react';

import { imageUrl } from '../../api-client/index.ts';
import { isPhone } from '../../components/breakpoints.ts';
import { isTall, type StageSizes, stageSizes } from './stage-sizes.ts';
import { type Changes, useChanges } from './useChanges.ts';
import { useHotkeys } from '../../components/useHotkeys.ts';
import { useImages, type ViewerImages } from './useImages.ts';
import { usePerSnapshot } from './usePerSnapshot.ts';
import { useZoom, type Zoom } from './useZoom.ts';

export type ViewerMode = 'one-up' | 'two-up' | 'slider';
export type ImageKind = 'baseline' | 'current';
/**
 * How Diff shows the changed pixels: tinted (`highlight`), tinted and blinking (`strobe`), or
 * left as they are while the rest of the capture is dimmed (`focus`).
 */
export type DiffStyle = 'highlight' | 'focus' | 'strobe';

/** Whether the images a decision is about have been on screen. */
export type ImagesState = 'loading' | 'failed' | 'loaded';

export interface ViewerState extends Pick<ViewerImages, 'failed' | 'onImageLoad' | 'onImageError'> {
  readonly mode: ViewerMode;
  /** The capture 1 up shows. */
  readonly side: ImageKind;
  readonly diff: boolean;
  readonly opacity: number;
  readonly diffStyle: DiffStyle;
  /** Whether the Diff toggle can do anything for this snapshot and mode. */
  readonly diffAvailable: boolean;
  /** `loaded` too for a snapshot that has no images to show. */
  readonly images: ImagesState;
  /** The sizes of this snapshot's images and the canvas they share. */
  readonly stage: StageSizes;
  readonly zoom: Zoom;
  readonly changes: Changes;
  readonly setMode: (mode: ViewerMode) => void;
  readonly setSide: (side: ImageKind) => void;
  readonly toggleDiff: () => void;
  readonly setOpacity: (opacity: number) => void;
  readonly setDiffStyle: (style: DiffStyle) => void;
}

/** Opacity of the highlight at first: the capture under it stays readable. */
const defaultDiffOpacity = 60;

/** Side by side, but one at a time on a phone, where two captures would be two slivers. */
function firstMode(): ViewerMode {
  return isPhone() ? 'one-up' : 'two-up';
}

/** Whether a snapshot has a pixelmatch diff to lay over its new capture. */
function hasDiff(snapshot: Snapshot): boolean {
  return snapshot.diffHash !== null && snapshot.imageHash !== null;
}

interface Shown {
  readonly mode: ViewerMode;
  readonly side: ImageKind;
  readonly diff: boolean;
}

/**
 * The state of the images a decision rests on: the new capture always, whichever side 1 up is
 * showing, and the baseline and the diff where they are on screen too.
 */
function imagesState(snapshot: Snapshot, shown: Shown, images: ViewerImages): ImagesState {
  const lone = shown.mode === 'one-up' ? shown.side : null;
  const urls = [
    snapshot.imageHash,
    lone === 'current' ? null : snapshot.baselineHash,
    shown.diff && lone !== 'baseline' ? snapshot.diffHash : null,
  ]
    .filter((hash): hash is string => hash !== null)
    .map(imageUrl);
  if (urls.some((url) => images.failed.has(url))) return 'failed';
  return urls.every((url) => images.loaded.has(url)) ? 'loaded' : 'loading';
}

/**
 * The Diff overlay: whether it is on, how it marks the changes and how strongly. It starts on, or a
 * reviewer would have to look for a small change in two captures that are nearly the same.
 */
function useDiff(snapshot: Snapshot) {
  const [on, setOn] = useState(true);
  const [opacity, setOpacity] = useState(defaultDiffOpacity);
  const [diffStyle, setDiffStyle] = useState<DiffStyle>('highlight');
  const diffAvailable = hasDiff(snapshot);
  const toggleDiff = (): void => {
    if (diffAvailable) setOn(!on);
  };
  return {
    diff: on && diffAvailable,
    diffAvailable,
    toggleDiff,
    opacity,
    setOpacity,
    diffStyle,
    setDiffStyle,
  };
}

/** `1` 1 up, and in 1 up the other capture as `s` does, `2` 2 up, `3` Diff, `+` `-` `0` the zoom. */
function useViewerKeys(
  viewer: Pick<ViewerState, 'mode' | 'setMode' | 'toggleDiff' | 'zoom'> & {
    readonly flip: () => void;
  },
): void {
  const zoomIn = (): void => {
    viewer.zoom.step(1);
  };
  useHotkeys({
    '1': () => {
      if (viewer.mode === 'one-up') viewer.flip();
      else viewer.setMode('one-up');
    },
    '2': () => {
      viewer.setMode('two-up');
    },
    '3': viewer.toggleDiff,
    s: viewer.flip,
    '+': zoomIn,
    // The same key without Shift.
    '=': zoomIn,
    '-': () => {
      viewer.zoom.step(-1);
    },
    '0': () => {
      viewer.zoom.set('fit');
    },
  });
}

/**
 * The viewer's state. The mode and the Diff overlay stay as the reviewer moves on. The zoom, the
 * side 1 up shows and the change zoomed to start over with each snapshot, so that it opens on its
 * whole new capture, or a long page at its first change: a decision is never made on a baseline or a corner of the last one.
 */
export function useViewer(
  snapshot: Snapshot,
  pixelRatio: number,
  notify: (message: string) => void,
): ViewerState {
  const [mode, setMode] = useState<ViewerMode>(firstMode);
  const [side, setSide] = usePerSnapshot<ImageKind>(
    snapshot.id,
    snapshot.imageHash === null && snapshot.baselineHash !== null ? 'baseline' : 'current',
  );
  const diff = useDiff(snapshot);
  const images = useImages();
  const stage = stageSizes(snapshot, images.loaded);
  const zoom = useZoom(snapshot.id, stage.canvas && { ...stage.canvas, pixelRatio }, mode);
  const shown = imagesState(snapshot, { mode, side, diff: diff.diff }, images);
  const isLongPage = shown === 'loaded' && stage.canvas !== null && isTall(stage.canvas);
  const changes = useChanges(snapshot, zoom, isLongPage, notify);
  const flip = (): void => {
    if (mode === 'one-up') setSide(side === 'current' ? 'baseline' : 'current');
  };
  const toggleDiff = (): void => {
    // The changes are marked on the new capture: with the baseline up, nothing would be seen of it.
    if (!diff.diff && diff.diffAvailable) setSide('current');
    diff.toggleDiff();
  };
  useViewerKeys({ mode, setMode, toggleDiff, zoom, flip });
  return {
    ...diff,
    toggleDiff,
    mode,
    side,
    images: shown,
    stage,
    zoom,
    changes,
    failed: images.failed,
    onImageLoad: images.onImageLoad,
    onImageError: images.onImageError,
    setMode,
    setSide,
  };
}
