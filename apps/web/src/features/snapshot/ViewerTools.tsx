import type { ReactElement } from 'react';

import { useIsPhone } from '../../components/breakpoints.ts';
import { IconButton } from '../../components/IconButton.tsx';
import {
  DiffIcon,
  FitIcon,
  SettingsIcon,
  TargetIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '../../components/icons.tsx';
import { Menu, MenuChoice } from '../../components/Menu.tsx';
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

const opacities = ['30', '60', '100'].map((id) => ({ id, label: `${id}%` }));

/** How the diff is drawn, where there is no room for its controls: in a menu. */
function DiffMenu({ viewer }: { readonly viewer: ViewerState }): ReactElement {
  return (
    <Menu label="Diff options" trigger={<SettingsIcon />}>
      <MenuChoice
        label="Diff style"
        options={diffStyles}
        value={viewer.diffStyle}
        onChange={viewer.setDiffStyle}
      />
      <MenuChoice
        label="Diff opacity"
        options={opacities}
        value={String(viewer.opacity)}
        onChange={(opacity) => {
          viewer.setOpacity(Number(opacity));
        }}
      />
    </Menu>
  );
}

function DiffControls({ viewer }: { readonly viewer: ViewerState }): ReactElement {
  return (
    <>
      <Tabs
        label="Diff style"
        segmented
        small
        items={diffStyles}
        active={viewer.diffStyle}
        onSelect={viewer.setDiffStyle}
      />
      <OpacityRange viewer={viewer} />
    </>
  );
}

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

function FitButton({ zoom }: { readonly zoom: Zoom }): ReactElement {
  return (
    <IconButton
      label="Fit"
      tooltip="Fit to the pane (0)"
      aria-pressed={zoom.level === 'fit'}
      onClick={() => {
        zoom.set('fit');
      }}
    >
      <FitIcon />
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
      <FitButton zoom={zoom} />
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

/**
 * Diff and how it marks the changes, the way to the next change, and the zoom. A phone has one row
 * for them all, or they would push the capture off the screen: there two fingers zoom.
 */
export function ViewerTools({ viewer }: { readonly viewer: ViewerState }): ReactElement {
  const phone = useIsPhone();
  const how = phone ? <DiffMenu viewer={viewer} /> : <DiffControls viewer={viewer} />;
  return (
    <div className="viewer-tools">
      {viewer.diff ? how : null}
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
      {phone ? <FitButton zoom={viewer.zoom} /> : <ZoomTools zoom={viewer.zoom} />}
    </div>
  );
}
