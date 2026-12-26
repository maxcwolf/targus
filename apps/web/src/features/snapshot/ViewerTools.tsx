import type { ReactElement } from 'react';

import { IconButton } from '../../components/IconButton.tsx';
import { DiffIcon, FitIcon, TargetIcon, ZoomInIcon, ZoomOutIcon } from '../../components/icons.tsx';
import { releaseFocusOnPointerUp } from '../../components/releaseFocus.ts';
import { type TabItem, Tabs } from '../../components/Tabs.tsx';
import type { Zoom } from './useZoom.ts';
import type { DiffStyle, ViewerState } from './useViewer.ts';

function OpacityRange({ viewer }: { readonly viewer: ViewerState }): ReactElement {
  return (
    <label className="toolbar-range">
      Diff opacity
      <input
        type="range"
        min={0}
        max={100}
        value={viewer.opacity}
        onPointerDown={releaseFocusOnPointerUp}
        onChange={(event) => {
          viewer.setOpacity(Number(event.target.value));
        }}
      />
    </label>
  );
}

const diffStyles: readonly TabItem<DiffStyle>[] = [
  { id: 'highlight', label: 'Highlight', tooltip: 'Tint the changed pixels' },
  { id: 'focus', label: 'Focus', tooltip: 'Dim everything but the changes' },
  { id: 'strobe', label: 'Strobe', tooltip: 'Blink the tint, to find a small change' },
];

function ChangeButton({ viewer }: { readonly viewer: ViewerState }): ReactElement {
  const { shown, next } = viewer.changes;
  return (
    <IconButton
      label="Go to change"
      tooltip="Zoom to what changed, then to the next change (c)"
      disabled={!viewer.diffAvailable}
      onClick={next}
    >
      <TargetIcon />
      {shown ? (
        <span className="tool-text">
          {shown.index + 1} of {shown.regions.length}
        </span>
      ) : null}
    </IconButton>
  );
}

function ZoomTools({ zoom }: { readonly zoom: Zoom }): ReactElement {
  const { level } = zoom;
  return (
    <div className="zoom-tools" role="group" aria-label="Zoom">
      <IconButton
        label="Zoom out"
        tooltip="Zoom out (-)"
        onClick={() => {
          zoom.step(-1);
        }}
      >
        <ZoomOutIcon />
      </IconButton>
      <span className="zoom-level">{level === 'fit' ? 'Fit' : `${Math.round(level * 100)}%`}</span>
      <IconButton
        label="Zoom in"
        tooltip="Zoom in (+)"
        onClick={() => {
          zoom.step(1);
        }}
      >
        <ZoomInIcon />
      </IconButton>
      <IconButton
        label="Fit"
        tooltip="Fit to the pane (0)"
        aria-pressed={level === 'fit'}
        onClick={() => {
          zoom.set('fit');
        }}
      >
        <FitIcon />
      </IconButton>
      <IconButton
        label="100%"
        tooltip="Actual size"
        aria-pressed={level === 1}
        onClick={() => {
          zoom.set(1);
        }}
      >
        <span className="tool-text">100%</span>
      </IconButton>
    </div>
  );
}

/** Diff and how it marks the changes, the way to the next change, and the zoom. */
export function ViewerTools({ viewer }: { readonly viewer: ViewerState }): ReactElement {
  return (
    <div className="viewer-tools">
      {viewer.diff ? (
        <Tabs
          label="Diff style"
          segmented
          small
          items={diffStyles}
          active={viewer.diffStyle}
          onSelect={viewer.setDiffStyle}
        />
      ) : null}
      {viewer.diff ? <OpacityRange viewer={viewer} /> : null}
      <IconButton
        label="Diff"
        tooltip="Mark the changed pixels over the new image (3)"
        aria-pressed={viewer.diff}
        disabled={!viewer.diffAvailable}
        onClick={viewer.toggleDiff}
      >
        <DiffIcon />
        <span className="tool-text">Diff</span>
      </IconButton>
      <ChangeButton viewer={viewer} />
      <ZoomTools zoom={viewer.zoom} />
    </div>
  );
}
