import type { Snapshot } from '@targus/core/browser';
import type { CSSProperties, ReactElement } from 'react';

import { DiffFilter } from './Stage.tsx';
import { captureNames } from './stage-layers.ts';
import { sizeChange } from './stage-sizes.ts';
import { usePaneGestures } from './usePaneGestures.ts';
import type { ViewerState } from './useViewer.ts';
import { ViewerBody, type ViewerLabels } from './ViewerModes.tsx';
import { ViewerTools } from './ViewerTools.tsx';
import './viewer.css';

/** Which capture 1 up shows, and the build that is from. */
function SideSwitch(props: {
  readonly viewer: ViewerState;
  readonly labels: ViewerLabels;
  readonly touchHint: boolean;
}): ReactElement {
  const { viewer, labels, touchHint } = props;
  return (
    <div className="side-switch">
      <div className="segmented small" role="group" aria-label="Image">
        {(['baseline', 'current'] as const).map((side) => (
          <button
            key={side}
            type="button"
            className="segment"
            aria-pressed={viewer.side === side}
            aria-keyshortcuts="s"
            title="Switch (s)"
            onClick={() => {
              viewer.setSide(side);
            }}
          >
            {captureNames[side]}
          </button>
        ))}
      </div>
      <span className="side-label">{labels[viewer.side]}</span>
      {touchHint ? <span className="touch-hint">Tap the image to switch</span> : null}
    </div>
  );
}

/** Says so when the two captures differ in size, which the shared canvas would otherwise hide. */
function SizeNote({ viewer }: { readonly viewer: ViewerState }): ReactElement | null {
  const change = sizeChange(viewer.stage.baseline, viewer.stage.current);
  if (change === null) return null;
  return (
    <p className="size-note" role="note">
      <strong>Size changed</strong> {change}. Both are shown at one scale, aligned top left.
    </p>
  );
}

/**
 * The icon tools, then the captures. "100%" shows them at the size they had on the device, each
 * image pixel divided by the build's `pixelRatio` (`displayPixelRatio`, ADR 0036); "Fit" shrinks
 * that, never enlarges it, until the comparison fits the pane both ways.
 */
export function SnapshotViewer(props: {
  readonly snapshot: Snapshot;
  readonly viewer: ViewerState;
  readonly labels: ViewerLabels;
  readonly pixelRatio: number;
}): ReactElement {
  const { snapshot, viewer, labels, pixelRatio } = props;
  const { level, pane } = viewer.zoom;
  const hasBoth = snapshot.baselineHash !== null && snapshot.imageHash !== null;
  usePaneGestures(viewer.zoom, (to) => {
    if (viewer.mode !== 'one-up' || !hasBoth) return;
    const other = viewer.side === 'current' ? 'baseline' : 'current';
    viewer.setSide(to === 'other' ? other : to);
  });
  const style = {
    '--pixel-ratio': String(pixelRatio),
    '--zoom': level === 'fit' ? undefined : String(level),
  } as CSSProperties;
  // Drawn larger than the screen's own pixels, an image pixel is shown as the square it is.
  const pixelated = level !== 'fit' && level >= 2 * pixelRatio ? ' pixelated' : '';
  return (
    <div className="viewer">
      <div className="viewer-head">
        {viewer.mode === 'one-up' ? (
          <SideSwitch viewer={viewer} labels={labels} touchHint={hasBoth} />
        ) : null}
        <SizeNote viewer={viewer} />
        <ViewerTools viewer={viewer} />
      </div>
      <DiffFilter />
      <div
        ref={pane}
        className={`viewer-pane ${level === 'fit' ? 'zoom-fit' : 'zoom-scaled'}${pixelated}`}
        data-zoom={level}
        style={style}
      >
        {/* Keyed, so the slider and the scroll of each snapshot start over. */}
        <ViewerBody key={snapshot.id} snapshot={snapshot} viewer={viewer} labels={labels} />
      </div>
    </div>
  );
}
